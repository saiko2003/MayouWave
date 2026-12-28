import { randomUUID } from 'node:crypto';
import { playable, type ImportCandidate, type ImportedTrack, type ImportJob, type ImportRow, type Track } from '@shared/types';
import { matchTrack } from '@shared/text';
import { parsePlaylistFile, toCsv } from '@shared/playlistFormats';
import type { Db } from '../db';
import type { Library } from '../library';
import { getJson, NetError } from '../net';
import { deezerIsrc } from '../providers/others';
import type { Provider } from '../providers/types';
import type { Collection } from './collection';

interface JobRow { id: string; data: string; state: ImportJob['state']; playlist_id: string | null; created_at: number }
interface ItemRow { idx: number; raw: string; status: ImportRow['status']; chosen: string | null; candidates: string }

/** Import en étapes persistées : une interruption reprend exactement là où elle s'est arrêtée. */
export class Imports {
  onChange: (j: ImportJob) => void = () => {};
  private active = new Map<string, AbortController>();
  constructor(private db: Db, private lib: Library, private col: Collection, private providers: () => Provider[], private links: () => Provider[] = providers) {}

  get(id: string): ImportJob | null {
    const j = this.db.get<JobRow>('SELECT * FROM import_jobs WHERE id=?', id);
    if (!j) return null;
    const rows = this.db.all<ItemRow>('SELECT idx, raw, status, chosen, candidates FROM import_rows WHERE job_id=? ORDER BY idx', id).map((r): ImportRow => ({ index: r.idx, raw: JSON.parse(r.raw) as ImportedTrack, status: r.status, chosen: r.chosen ? (JSON.parse(r.chosen) as Track) : null, candidates: JSON.parse(r.candidates) as ImportCandidate[] }));
    const n = (s: string) => rows.filter((r) => r.status === s).length;
    const d = JSON.parse(j.data) as { name: string; source: string };
    return { id, name: d.name, source: d.source, state: j.state, total: rows.length, done: rows.length - n('pending'), sure: n('sure'), review: n('review'), missing: n('missing'), playlistId: j.playlist_id, createdAt: j.created_at, rows };
  }
  list(): Omit<ImportJob, 'rows'>[] { return this.db.all<{ id: string }>('SELECT id FROM import_jobs ORDER BY created_at DESC LIMIT 30').flatMap((r) => { const j = this.get(r.id); if (!j) return []; const { rows: _r, ...rest } = j; return [rest]; }); }
  private changed(id: string): void { const j = this.get(id); if (j) this.onChange(j); }
  private state(id: string, s: ImportJob['state']): void { this.db.run('UPDATE import_jobs SET state=? WHERE id=?', s, id); this.changed(id); }

  create(name: string, source: string, tracks: ImportedTrack[]): string {
    if (!tracks.length) throw new Error('Aucun titre trouvé dans cette source.');
    if (tracks.length > 20000) throw new Error('Cette playlist dépasse 20 000 titres.');
    const id = randomUUID();
    this.db.tx(() => {
      this.db.run('INSERT INTO import_jobs(id,data,state,created_at) VALUES(?,?,?,?)', id, JSON.stringify({ name, source }), 'preview', Date.now());
      tracks.forEach((t, i) => this.db.run('INSERT INTO import_rows(job_id,idx,raw) VALUES(?,?,?)', id, i, JSON.stringify(t)));
    });
    return id;
  }
  /** Un lien de playlist donne déjà chaque titre : ce sont eux, exactement, sans rien rechercher. */
  private exact(id: string, tracks: Track[]): string {
    this.db.tx(() => tracks.forEach((t, i) => this.db.run("UPDATE import_rows SET status='sure', chosen=?, candidates=? WHERE job_id=? AND idx=?", JSON.stringify(t), JSON.stringify([{ track: t, score: 1, reasons: ['titre exact de la playlist'] }]), id, i)));
    this.state(id, 'ready'); return id;
  }
  /** Le titre désigné par le lien ou le code ISRC de la ligne : l'enregistrement exact, quand il existe. */
  private async named(raw: ImportedTrack): Promise<Track | null> {
    let u: URL | null = null; try { u = raw.url ? new URL(raw.url) : null; } catch { /* simple nom de fichier */ }
    if (u?.protocol === 'https:' && u.hostname !== 'open.spotify.com') for (const p of this.links()) { const t = await p.link?.(u).then((r) => r?.tracks?.[0], () => null); if (t && (playable(t.playability) || t.provider === 'deezer')) return t; }
    return raw.isrc ? deezerIsrc(raw.isrc).catch(() => null) : null;
  }
  fromFile(name: string, text: string): string[] { return parsePlaylistFile(name, text).filter((p) => p.tracks.length).map((p) => this.create(p.name, p.format.toUpperCase(), p.tracks)); }
  /** Lien public : Audius en entier, SoundCloud et Spotify selon les accès disponibles. */
  async fromLink(link: string, spotify: (id: string) => Promise<{ name: string; tracks: ImportedTrack[] }>): Promise<string> {
    let u: URL;
    try { u = new URL(link.trim()); } catch { throw new Error('Ce lien n’est pas valide.'); }
    if (u.hostname === 'open.spotify.com') {
      const m = /\/playlist\/([A-Za-z0-9]+)/.exec(u.pathname);
      if (!m) throw new Error('Colle le lien d’une playlist Spotify.');
      const p = await spotify(m[1]!);
      return this.create(p.name, 'Spotify', p.tracks);
    }
    for (const p of this.links()) {
      const r = await p.link?.(u);
      if (r?.album && p.album) { const a = await p.album(r.album.key.slice(r.album.key.indexOf(':') + 1)); return this.exact(this.create(a.title, p.name, a.tracks.map((t) => ({ title: t.title, artist: t.artist, album: t.album, durationMs: t.durationMs, isrc: t.isrc ?? null, url: t.externalUrl ?? null }))), a.tracks); }
    }
    if (/soundcloud\.com$/.test(u.hostname)) {
      const r = await getJson<{ title?: string }>(`https://soundcloud.com/oembed?${new URLSearchParams({ format: 'json', url: `${u.origin}${u.pathname}` })}`).catch(() => null);
      throw new Error(`${r?.title ? `« ${r.title} » est bien reconnue. ` : ''}SoundCloud ne donne la liste des titres qu’aux applications approuvées. Exporte-la en CSV, puis importe le fichier.`);
    }
    throw new Error('Ce service n’est pas pris en charge par lien. Importe un fichier M3U, PLS, CSV ou JSON.');
  }

  start(id: string): void {
    if (this.active.has(id)) return;
    const ctl = new AbortController();
    this.active.set(id, ctl);
    this.state(id, 'matching');
    void this.run(id, ctl.signal).catch((e: unknown) => { console.warn('[import]', (e as Error).message); this.state(id, 'paused'); }).finally(() => this.active.delete(id));
  }
  pause(id: string): void { this.active.get(id)?.abort(); this.state(id, 'paused'); }
  cancel(id: string): void { this.active.get(id)?.abort(); this.db.run('DELETE FROM import_jobs WHERE id=? AND state<>?', id, 'done'); }
  /** Au lancement, un import interrompu redevient simplement « en pause ». */
  recover(): void { this.db.run("UPDATE import_jobs SET state='paused' WHERE state='matching'"); }

  private async run(id: string, signal: AbortSignal): Promise<void> {
    let offline = 0;
    for (;;) {
      const rows = this.db.all<{ idx: number; raw: string }>("SELECT idx, raw FROM import_rows WHERE job_id=? AND status='pending' ORDER BY idx LIMIT 3", id);
      if (!rows.length) break;
      if (signal.aborted) return;
      await Promise.all(rows.map(async (r) => {
        const raw = JSON.parse(r.raw) as ImportedTrack;
        const c = await this.candidates(raw, signal);
        if (signal.aborted) return;
        offline = c.offline ? offline + 1 : 0;
        const top = c.list[0];
        const second = c.list[1];
        // Deux candidats équivalents dans des versions distinctes demandent un choix humain.
        const tie = top && second && second.track.version !== top.track.version && top.score - second.score < 0.02;
        const status = !top || top.score < 0.5 ? 'missing' : !tie && (top.score === 1 || matchTrack(raw, top.track).status === 'sure') ? 'sure' : 'review';
        this.db.run('UPDATE import_rows SET status=?, chosen=?, candidates=? WHERE job_id=? AND idx=?', status, status === 'sure' ? JSON.stringify(top!.track) : null, JSON.stringify(c.list), id, r.idx);
      }));
      this.changed(id);
      if (offline > 8) { this.state(id, 'paused'); throw new NetError('offline', 'Import mis en pause : services injoignables.'); }
    }
    if (!signal.aborted) this.state(id, 'ready');
  }
  async candidates(raw: ImportedTrack, signal?: AbortSignal): Promise<{ list: ImportCandidate[]; offline: boolean }> {
    const found: Track[] = [];
    if (raw.path) { const r = this.db.get<{ id: string }>('SELECT id FROM tracks WHERE path=? COLLATE NOCASE', raw.path); const t = r && this.db.track(r.id); if (t) return { list: [{ track: t, score: 1, reasons: ['même fichier'] }], offline: false }; }
    found.push(...this.lib.search(`${raw.title} ${raw.artist}`, 12));
    if (found.length < 2) found.push(...this.lib.search(raw.title, 12));
    let failed = 0, asked = 0;
    const local = found.some((t) => matchTrack(raw, t).status === 'sure'), same = local ? null : await this.named(raw);
    if (same) return { list: [{ track: same, score: 1, reasons: [raw.isrc && same.isrc ? 'ISRC identique' : 'titre exact de la playlist'] }], offline: false };
    if (!local) {
      const net = this.providers().filter((p) => p.id === 'audius' || p.id === 'jamendo' || p.id === 'deezer');
      // Seuls le titre et l'artiste recherchés sont transmis, jamais la playlist entière.
      const res = await Promise.allSettled(net.map((p) => p.search(`${raw.title} ${raw.artist}`.slice(0, 160).trim(), { limit: 10, offset: 0, ...(signal ? { signal } : {}) })));
      asked = net.length;
      for (const r of res) if (r.status === 'fulfilled') found.push(...(r.value.tracks ?? [])); else if (r.reason instanceof NetError && r.reason.code === 'offline') failed++;
    }
    const seen = new Set<string>();
    const list = found.filter((t) => !seen.has(t.id) && !!seen.add(t.id)).map((track) => { const m = matchTrack(raw, track); return { track, score: m.score, reasons: m.reasons }; })
      .filter((c) => c.score >= 0.42).sort((a, b) => b.score + (b.track.playability === 'full' ? 0.03 : 0) - (a.score + (a.track.playability === 'full' ? 0.03 : 0))).slice(0, 6);
    return { list, offline: asked > 0 && failed === asked };
  }
  choose(id: string, index: number, trackId: string | null): void {
    const row = this.get(id)?.rows[index];
    if (!row) return;
    const t = trackId ? (row.candidates.find((c) => c.track.id === trackId)?.track ?? this.db.track(trackId)) : null;
    this.db.run('UPDATE import_rows SET status=?, chosen=? WHERE job_id=? AND idx=?', t ? 'sure' : 'missing', t ? JSON.stringify(t) : null, id, index);
    this.changed(id);
  }
  /** Crée la playlist. L'opération est atomique et ne peut pas se produire deux fois. */
  commit(id: string): string {
    const j = this.get(id);
    if (!j) throw new Error('Import introuvable.');
    if (j.playlistId) return j.playlistId;
    return this.db.tx(() => {
      const pid = this.col.create(j.name, { description: `Importée depuis ${j.source}` });
      for (const r of j.rows) this.col.addRaw(pid, r.raw, r.chosen, r.status === 'pending' ? 'missing' : r.status, (r.index + 1) * 1000);
      this.db.run("UPDATE import_jobs SET state='done', playlist_id=? WHERE id=?", pid, id);
      return pid;
    });
  }
  report(id: string): string {
    const j = this.get(id)!, label = { sure: 'Correspondance sûre', review: 'À vérifier', missing: 'Introuvable', pending: 'En attente' };
    return toCsv([['N°', 'Titre demandé', 'Artiste demandé', 'Statut', 'Titre retenu', 'Artiste retenu', 'Version', 'Source', 'Score'], ...j.rows.map((r) => { const c = r.candidates.find((x) => x.track.id === r.chosen?.id); return [r.index + 1, r.raw.title, r.raw.artist, label[r.status], r.chosen?.title, r.chosen?.artist, r.chosen?.version, r.chosen?.provider, c ? Math.round(c.score * 100) + ' %' : '']; })]);
  }
}
