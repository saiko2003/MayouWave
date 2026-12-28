import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { parseFile } from 'music-metadata';
import { parse as parseYaml } from 'yaml';
import type { LyricLine, Lyrics, LyricsState, Settings, Track } from '@shared/types';
import { parseAny, parseLyricsFile, toLrc } from '@shared/lyrics';
import { coreTitle, matchTrack, splitArtists, detectVersion } from '@shared/text';
import type { Db } from '../db';
import type { Library } from '../library';
import { getJson, NetError } from '../net';

interface LrcLib { id: number; trackName: string; artistName: string; albumName: string; duration: number; instrumental: boolean; hasWordSync?: boolean; plainLyrics: string | null; syncedLyrics: string | null; lyricsfile?: string }
const HEAD = { 'Lrclib-Client': 'MayouWave v0.1.0' };
const KIND = { word: 3, line: 2, plain: 1, instrumental: 0 } as const;

export class LyricsService {
  private mem = new Map<string, Lyrics[]>();
  private loading = new Map<string, Promise<LyricsState>>();
  constructor(private db: Db, private lib: Library, private settings: () => Settings) {}

  get(t: Track, refresh = false): Promise<LyricsState> {
    const k = t.id;
    if (!refresh) { const j = this.loading.get(k); if (j) return j; }
    const p = this.load(t, refresh).finally(() => this.loading.delete(k));
    this.loading.set(k, p);
    return p;
  }
  private state(t: Track, message?: string): LyricsState {
    const list = this.mem.get(t.id) ?? [];
    const pref = this.db.get<{ source_id: string | null; offset_ms: number }>('SELECT source_id, offset_ms FROM lyrics_prefs WHERE track_id=?', t.id);
    const chosen = list.find((l) => l.sourceId === pref?.source_id) ?? list[0] ?? null;
    return { trackId: t.id, status: chosen ? 'ok' : message ? 'error' : 'none', lyrics: chosen, offsetMs: pref?.offset_ms ?? 0, alternatives: list.map((l) => ({ id: l.sourceId, source: l.source, kind: l.kind, label: l.note ?? l.source })), ...(message ? { message } : {}) };
  }
  private async load(t: Track, refresh: boolean): Promise<LyricsState> {
    if (!refresh && this.mem.has(t.id)) return this.state(t);
    const out: Lyrics[] = [];
    for (const r of this.db.all<{ data: string }>("SELECT data FROM lyrics_cache WHERE track_id=? AND source='Personnel'", t.id)) out.push(JSON.parse(r.data) as Lyrics);
    if (t.provider === 'local') out.push(...(await this.fromFile(t)));
    let message: string | undefined;
    if (this.settings().lyricsView.online && !t.live && t.title && (refresh || !out.some((l) => l.kind === 'word' || l.kind === 'line'))) {
      try { out.push(...(await this.fromLrclib(t, refresh))); } catch (e) { if (!(e instanceof NetError && e.status === 404)) message = (e as Error).message; }
    }
    if (this.mem.size > 60) this.mem.delete(this.mem.keys().next().value!);
    if (!message || out.length) this.mem.set(t.id, out);
    return this.state(t, out.length ? undefined : message);
  }
  /** Fichiers voisins (LRC, SRT, TTML), puis tags intégrés. */
  private async fromFile(t: Track): Promise<Lyrics[]> {
    const file = this.lib.filePath(t.id);
    if (!file) return [];
    const out: Lyrics[] = [], stem = file.slice(0, -path.extname(file).length);
    for (const ext of ['.ttml', '.lrc', '.elrc', '.srt', '.txt']) {
      const p = stem + ext;
      try {
        if (!existsSync(p) || statSync(p).size > 2_000_000) continue;
        const buf = readFileSync(p);
        const text = buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le') : buf.toString('utf8').includes('\uFFFD') ? buf.toString('latin1') : buf.toString('utf8');
        const r = parseAny(text, p);
        if (r.lines.length) out.push({ ...r, source: 'Fichier local', sourceId: `file:${ext}`, note: `Fichier ${ext.slice(1).toUpperCase()}` });
      } catch { /* fichier de paroles illisible */ }
    }
    try {
      const m = await parseFile(file, { skipCovers: true });
      m.common.lyrics?.forEach((l, i) => {
        const lines: LyricLine[] = (l.syncText ?? []).filter((s) => s.timestamp != null).map((s) => ({ start: s.timestamp!, end: 0, text: s.text.trim() }));
        lines.forEach((x, k) => { x.end = lines[k + 1]?.start ?? x.start + 6000; });
        const r = lines.length > 1 ? { kind: 'line' as const, lines } : l.text ? parseAny(l.text) : null;
        if (r?.lines.length) out.push({ ...r, source: 'Tags du fichier', sourceId: `tag:${i}`, note: 'Paroles intégrées' });
      });
    } catch { /* tags illisibles */ }
    return out.sort((a, b) => KIND[b.kind] - KIND[a.kind]);
  }
  private convert(r: LrcLib): Lyrics | null {
    const base = { source: 'LRCLIB', sourceId: `lrclib:${r.id}` };
    const label = `${r.artistName} — ${r.trackName}${r.albumName ? ` (${r.albumName})` : ''}`;
    if (r.instrumental) return { kind: 'instrumental', lines: [], ...base, note: label };
    if (r.hasWordSync && r.lyricsfile) { try { const lines = parseLyricsFile(parseYaml(r.lyricsfile) as Parameters<typeof parseLyricsFile>[0]); if (lines.some((l) => l.words?.length)) return { kind: 'word', lines, ...base, note: label }; } catch { /* document inattendu */ } }
    const txt = r.syncedLyrics || r.plainLyrics;
    if (!txt) return null;
    const p = parseAny(txt);
    return p.lines.length ? { ...p, ...base, note: label } : null;
  }
  private async fromLrclib(t: Track, refresh: boolean): Promise<Lyrics[]> {
    if (!refresh) {
      const c = this.db.all<{ data: string }>("SELECT data FROM lyrics_cache WHERE track_id=? AND source='LRCLIB' AND fetched_at>? ORDER BY rowid", t.id, Date.now() - 30 * 86400000);
      if (c.length) return c.map((r) => JSON.parse(r.data) as Lyrics);
    }
    const artist = t.artists[0] ?? splitArtists(t.artist)[0] ?? t.artist;
    const opt = { headers: HEAD, timeoutMs: 9000 };
    let list = await getJson<LrcLib[]>(`https://lrclib.net/api/search?${new URLSearchParams({ track_name: t.title, artist_name: artist })}`, opt);
    if (!list.length && coreTitle(t.title) !== t.title.toLowerCase()) list = await getJson<LrcLib[]>(`https://lrclib.net/api/search?${new URLSearchParams({ track_name: coreTitle(t.title), artist_name: artist })}`, opt);
    const scored = list.map((r) => {
      const m = matchTrack({ title: t.title, artist: t.artist, album: t.album, durationMs: t.durationMs }, { title: r.trackName, artist: r.artistName, artists: splitArtists(r.artistName), album: r.albumName, durationMs: r.duration * 1000, isrc: null, version: detectVersion(r.trackName) });
      const gap = t.durationMs ? Math.abs(r.duration * 1000 - t.durationMs) : 0;
      return { l: this.convert(r), s: m.score, ok: m.status !== 'missing' && (!t.durationMs || gap < 8000) };
    }).filter((x) => x.l && x.ok).sort((a, b) => b.s + KIND[b.l!.kind] * 0.05 - (a.s + KIND[a.l!.kind] * 0.05)).slice(0, 8);
    const out = scored.map((x) => x.l!);
    this.db.tx(() => {
      this.db.run("DELETE FROM lyrics_cache WHERE track_id=? AND source='LRCLIB'", t.id);
      for (const l of out) this.db.run('INSERT OR REPLACE INTO lyrics_cache(track_id,source_id,source,kind,data,label,fetched_at) VALUES(?,?,?,?,?,?,?)', t.id, l.sourceId, 'LRCLIB', l.kind, JSON.stringify(l), l.note ?? '', Date.now());
    });
    return out;
  }
  private pref(id: string, p: { source?: string | null; offset?: number }): void {
    this.db.run('INSERT OR IGNORE INTO lyrics_prefs(track_id) VALUES(?)', id);
    if (p.source !== undefined) this.db.run('UPDATE lyrics_prefs SET source_id=? WHERE track_id=?', p.source, id);
    if (p.offset !== undefined) this.db.run('UPDATE lyrics_prefs SET offset_ms=? WHERE track_id=?', p.offset, id);
  }
  choose(t: Track, source: string): LyricsState { this.pref(t.id, { source }); return this.state(t); }
  offset(t: Track, ms: number): LyricsState { this.pref(t.id, { offset: Math.max(-30000, Math.min(30000, Math.round(ms / 50) * 50)) }); return this.state(t); }
  savePersonal(t: Track, l: Pick<Lyrics, 'kind' | 'lines'>): LyricsState {
    const doc: Lyrics = { ...l, source: 'Personnel', sourceId: 'user:1', note: 'Mes paroles' };
    this.db.run('INSERT OR REPLACE INTO lyrics_cache(track_id,source_id,source,kind,data,label,fetched_at) VALUES(?,?,?,?,?,?,?)', t.id, doc.sourceId, 'Personnel', doc.kind, JSON.stringify(doc), doc.note!, Date.now());
    this.mem.set(t.id, [doc, ...(this.mem.get(t.id) ?? []).filter((x) => x.sourceId !== doc.sourceId)]);
    return this.choose(t, doc.sourceId);
  }
  removePersonal(t: Track): LyricsState { this.db.run("DELETE FROM lyrics_cache WHERE track_id=? AND source='Personnel'", t.id); this.mem.set(t.id, (this.mem.get(t.id) ?? []).filter((x) => x.source !== 'Personnel')); this.pref(t.id, { source: null }); return this.state(t); }
  exportLrc(t: Track): string | null { const s = this.state(t); return s.lyrics?.lines.length ? toLrc(s.lyrics.lines, { title: t.title, artist: t.artist, album: t.album }, s.offsetMs) : null; }
}
