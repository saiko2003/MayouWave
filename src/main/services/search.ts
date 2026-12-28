import { officialVideo } from '../providers/clips';
import { youtubeSong, type Memo } from '../providers/songs';
import type { AlbumRef, ArtistRef, Playlist, SearchHint, SearchResults, Settings, SourceId, Track, TrackSources } from '@shared/types';
import { playable } from '@shared/types';
import { coreTitle, fold, isMusic, matchTrack, parseUpload, recordingKey, respell, sameRecording, splitArtists } from '@shared/text';
import { favorOriginals, noPrefs, parseQuery, queryVariants, scoreName, scoreTrack, type Prefs, type Query } from '@shared/search';
import type { Db } from '../db';
import type { Library } from '../library';
import { NetError } from '../net';
import { deezerSuggest, directTrack } from '../providers/others';
import type { Provider, ProviderSearch } from '../providers/types';
import type { Collection } from './collection';

export const isUrl = (s: string): boolean => /^https?:\/\/\S+$/i.test(s.trim());
/** « youtube.com/watch… » collé sans protocole reste un lien. */
const asUrl = (s: string): string | null => { const t = s.trim(); return isUrl(t) ? t : /^(www\.|m\.|music\.)?(youtube\.com|youtu\.be|open\.spotify\.com|soundcloud\.com|audius\.co|deezer\.com|music\.apple\.com|archive\.org|hearthis\.at|mixcloud\.com|[\w-]+\.bandcamp\.com)\/\S+$/i.test(t) ? `https://${t}` : null; };
/** Sources capables de jouer un titre entier. */
const FULL = new Set(['audius', 'hearthis', 'openverse', 'jamendo', 'youtube', 'soundcloud']);
type Part = Partial<ProviderSearch>;
interface Session { q: Query; seq: number; parts: Map<string, Part>; status: SearchResults['providers']; offsets: Map<string, number>; corrected: string | null; push: (r: SearchResults) => void; ctl: AbortController; order: string[] }
const uniq = <T,>(list: T[], key: (x: T) => string): T[] => [...new Map(list.map((x) => [key(x), x]).reverse() as [string, T][]).values()].reverse();
const join = (a: Part, b: Part): Part => ({ tracks: uniq([...(a.tracks ?? []), ...(b.tracks ?? [])], (t) => t.id), albums: uniq([...(a.albums ?? []), ...(b.albums ?? [])], (x) => x.key), artists: uniq([...(a.artists ?? []), ...(b.artists ?? [])], (x) => x.key), playlists: uniq([...(a.playlists ?? []), ...(b.playlists ?? [])], (x) => x.key), radios: uniq([...(a.radios ?? []), ...(b.radios ?? [])], (t) => t.id) });
const count = (p: Part): number => (p.tracks?.length ?? 0) + (p.albums?.length ?? 0) + (p.radios?.length ?? 0) + (p.artists?.length ?? 0) + (p.playlists?.length ?? 0);

/** Recherche simultanée. Chaque source est un connecteur indépendant : une panne n'en bloque aucune autre. */
export class SearchService {
  private running: AbortController | null = null;
  private last: Session | null = null;
  private hinting: AbortController | null = null;
  private taste: { at: number; v: Prefs } | null = null;
  constructor(private db: Db, private lib: Library, private providers: Map<string, Provider>, private settings: () => Settings, private col: Collection) {}

  /** Sources activées et correctement configurées. */
  enabled(): Provider[] { const p = this.settings().providers; return [...this.providers.values()].filter((x) => p[x.id as SourceId] && (x.ready?.() ?? true)); }
  cancel(): void { this.running?.abort(); this.running = null; }

  /* ---------- Cache durable ---------- */
  private cached(p: Provider, key: string): { data: Part; fresh: boolean } | null {
    const r = this.db.get<{ at: number; data: string }>('SELECT at, data FROM search_cache WHERE provider=? AND query=?', p.id, key);
    if (!r) return null;
    const age = Date.now() - r.at, keep = Math.min(28 * 86400000, (p.ttlMs ?? 1800000) * 6);
    if (age > keep) return null;
    try { return { data: JSON.parse(r.data) as Part, fresh: age < (p.ttlMs ?? 1800000) }; } catch { return null; }
  }
  private store(p: Provider, key: string, data: Part): void {
    this.db.run('INSERT OR REPLACE INTO search_cache(provider,query,at,data) VALUES(?,?,?,?)', p.id, key, Date.now(), JSON.stringify(data));
    if (Math.random() < 0.05) { this.db.run('DELETE FROM search_cache WHERE at<?', Date.now() - 28 * 86400000); this.db.run('DELETE FROM search_cache WHERE rowid NOT IN (SELECT rowid FROM search_cache ORDER BY at DESC LIMIT 1500)'); }
  }
  clearCache(): void { this.db.run('DELETE FROM search_cache'); for (const [k, r] of this.fulls) if (!r.v) this.fulls.delete(k); this.rest.clear(); }
  private memo: Memo = { get: (k) => this.db.kvGet(k), set: (k, v) => this.db.kvSet(k, v) };
  private asking = new Map<string, Promise<Track | null>>();

  private prefs(): Prefs {
    const s = this.settings();
    if (s.privateSession) return noPrefs;
    if (this.taste && Date.now() - this.taste.at < 60000) return this.taste.v;
    const since = Date.now() - 120 * 86400000, artists = new Map<string, number>();
    const top = this.db.all<{ artist: string; ms: number }>('SELECT t.artist, SUM(h.listened_ms) ms FROM history h JOIN tracks t ON t.id=h.track_id WHERE h.started_at>? GROUP BY t.artist ORDER BY ms DESC LIMIT 60', since), max = top[0]?.ms || 1;
    for (const a of top) artists.set(fold(a.artist), 0.3 + (0.7 * a.ms) / max);
    for (const a of this.col.artists()) artists.set(fold(a.name), 1);
    for (const a of s.seedArtists) artists.set(fold(a), Math.max(0.7, artists.get(fold(a)) ?? 0));
    const v: Prefs = { artists, liked: new Set(this.db.all<{ track_id: string }>('SELECT track_id FROM likes').map((r) => r.track_id)), genres: new Set(this.db.all<{ genre: string }>('SELECT t.genre, COUNT(*) c FROM history h JOIN tracks t ON t.id=h.track_id WHERE t.genre IS NOT NULL AND h.started_at>? GROUP BY t.genre ORDER BY c DESC LIMIT 6', since).map((r) => fold(r.genre))), plays: new Map(this.db.all<{ track_id: string; c: number }>('SELECT track_id, COUNT(*) c FROM history WHERE started_at>? GROUP BY track_id ORDER BY c DESC LIMIT 400', since).map((r) => [r.track_id, r.c])) };
    this.taste = { at: Date.now(), v };
    return v;
  }

  /* ---------- Recherche ---------- */
  async run(query: string, seq: number, push: (r: SearchResults) => void): Promise<SearchResults> {
    this.cancel();
    const ctl = new AbortController(); this.running = ctl;
    const text = query.trim(), url = asUrl(text);
    if (url) return this.link(url, text, seq, push);
    const q = parseQuery(text), s: Session = { q, seq, parts: new Map(), status: {}, offsets: new Map(), corrected: null, push, ctl, order: [] };
    this.last = s;
    const variants = queryVariants(q), list = this.enabled();
    s.parts.set('local', this.local(text, q));
    const waiting: Provider[] = [];
    for (const p of list) {
      const hit = this.cached(p, fold(text));
      if (hit) { s.parts.set(p.id, hit.data); s.status[p.id] = { state: hit.fresh ? 'ok' : 'pending', count: count(hit.data), cached: true }; if (!hit.fresh) waiting.push(p); } else { s.status[p.id] = { state: 'pending' }; waiting.push(p); }
    }
    push(this.merge(s, !waiting.length));
    // Une frappe rapide ne déclenche qu'une vague de requêtes ; les quotas précieux attendent la fin de la saisie.
    await this.wait(waiting.length ? 180 : 0, ctl.signal);
    if (ctl.signal.aborted) return this.merge(s, false);
    let tick: NodeJS.Timeout | null = null;
    const soon = () => { tick ??= setTimeout(() => { tick = null; if (!ctl.signal.aborted) push(this.merge(s, false)); }, 40); };
    await Promise.all(waiting.map((p) => this.ask(s, p, variants, fold(text)).then(soon)));
    if (tick) clearTimeout(tick);
    if (ctl.signal.aborted) return this.merge(s, false);
    await this.widen(s, list, variants);
    const final = this.merge(s, true);
    if (!ctl.signal.aborted) push(final);
    return final;
  }
  private wait(ms: number, signal: AbortSignal): Promise<void> { return new Promise((r) => { if (!ms || signal.aborted) { r(); return; } const t = setTimeout(done, ms); function done() { clearTimeout(t); signal.removeEventListener('abort', done); r(); } signal.addEventListener('abort', done); }); }
  /** Source à court de quota : laissée tranquille jusqu'à l'heure qu'elle a donnée. */
  private rest = new Map<string, number>();
  private resting(p: Provider): boolean { return (this.rest.get(p.id) ?? 0) > Date.now(); }
  /** Une limite passagère est attendue une fois ; une longue met la source en pause. */
  private async polite(p: Provider, f: () => Promise<Part>, signal: AbortSignal): Promise<Part> {
    try { return await f(); } catch (e) {
      if (!(e instanceof NetError) || e.code !== 'rate') throw e;
      if (e.retryAfter <= 6) { await this.wait(Math.max(1, e.retryAfter) * 1000, signal); if (signal.aborted) throw e; return f(); }
      this.rest.set(p.id, Date.now() + Math.min(86400, e.retryAfter) * 1000); throw e;
    }
  }
  private async ask(s: Session, p: Provider, queries: string[], key: string | null): Promise<void> {
    const t = Date.now(), signal = s.ctl.signal;
    if (this.resting(p)) { s.status[p.id] = { state: 'disabled', message: 'Quota atteint pour le moment' }; return; }
    try {
      if (p.slow) await this.wait(520, signal);
      if (signal.aborted) return;
      // La source accepte une seule formulation si son quota est compté, deux sinon.
      const asked = p.single ? queries.slice(0, 1) : queries;
      const got = await Promise.allSettled(asked.map((q) => this.polite(p, () => p.search(q, { limit: p.page ?? 30, offset: 0, signal }), signal)));
      const ok = got.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
      if (!ok.length) throw (got[0] as PromiseRejectedResult).reason;
      if (signal.aborted) return;
      const all = ok.reduce(join, {} as Part);
      s.parts.set(p.id, key ? all : join(s.parts.get(p.id) ?? {}, all));
      s.status[p.id] = { state: 'ok', ms: Date.now() - t, count: count(s.parts.get(p.id)!) };
      if (key) this.store(p, key, all);
    } catch (e) {
      const n = e instanceof NetError ? e : null;
      if (n?.code === 'aborted' || signal.aborted) return;
      const old = s.parts.get(p.id);
      if (this.resting(p)) { s.status[p.id] = { state: 'disabled', message: 'Quota atteint pour le moment', ...(old ? { count: count(old), cached: true } : {}) }; return; }
      s.status[p.id] = { state: n?.code === 'offline' ? 'offline' : 'error', message: n?.message ?? 'Erreur inattendue', ms: Date.now() - t, ...(old ? { count: count(old), cached: true } : {}) };
    }
  }
  /** Deuxième vague, seulement si nécessaire : orthographe corrigée, puis artiste officiel du titre trouvé. */
  private async widen(s: Session, list: Provider[], sent: string[]): Promise<void> {
    const signal = s.ctl.signal, open = list.filter((p) => !p.slow && !['radio', 'itunes', 'spotify', 'mixcloud', 'musicbrainz'].includes(p.id) && s.status[p.id]?.state === 'ok');
    if (!open.length || signal.aborted) return;
    const words = [...s.parts.values()].flatMap((r) => [...(r.tracks ?? []).slice(0, 10).flatMap((t) => [t.title, t.artist]), ...(r.artists ?? []).slice(0, 5).map((x) => x.name)]);
    const fixed = respell(s.q.raw, words);
    const extra: string[] = [];
    if (fixed && fold(fixed) !== fold(s.q.raw)) { s.corrected = fixed; extra.push(fixed); }
    else {
      // Le meilleur titre vient d'un catalogue sans lecture complète : on cherche ce même enregistrement là où il s'écoute.
      const top = this.rank(s)[0];
      if (top && top.s > 0.6 && !playable(top.t.playability)) extra.push(`${coreTitle(top.t.title)} ${splitArtists(top.t.artist)[0]}${s.q.wants.length ? ` ${s.q.wants[0] === 'spedup' ? 'sped up' : s.q.wants[0]}` : ''}`);
    }
    const todo = extra.filter((x) => !sent.some((y) => fold(y) === fold(x)));
    if (todo.length) await Promise.all(open.map((p) => this.ask(s, p, todo, null)));
  }
  /** Page suivante, demandée à chaque source qui en a encore. */
  async more(): Promise<void> {
    const s = this.last;
    if (!s || s.ctl.signal.aborted) return;
    const list = this.enabled().filter((p) => s.status[p.id]?.state === 'ok' && s.offsets.get(p.id) !== -1);
    let tick: NodeJS.Timeout | null = null; const soon = () => { tick ??= setTimeout(() => { tick = null; if (!s.ctl.signal.aborted && this.last === s) s.push({ ...this.merge(s, true), more: true }); }, 250); };
    await Promise.all(list.map(async (p) => {
      const size = p.page ?? 30, at = s.offsets.get(p.id) || size;
      try {
        const r = await this.polite(p, () => p.search(s.corrected ?? s.q.raw, { limit: size, offset: at, signal: AbortSignal.any([s.ctl.signal, AbortSignal.timeout(7000)]) }), s.ctl.signal), before = count(s.parts.get(p.id) ?? {});
        s.parts.set(p.id, join(s.parts.get(p.id) ?? {}, r));
        s.offsets.set(p.id, count(s.parts.get(p.id)!) > before ? at + size : -1); s.status[p.id] = { ...s.status[p.id]!, count: count(s.parts.get(p.id)!) };
        soon();
      } catch { s.offsets.set(p.id, -1); }
    }));
    if (tick) clearTimeout(tick);
    if (!s.ctl.signal.aborted) s.push(this.merge(s, true));
  }

  private local(text: string, q: Query): Part & { mine: Playlist[]; lyrics: { track: Track; line: string }[] } {
    const words = fold(text).split(' ').filter((w) => w.length > 2);
    const mine = this.col.playlists().filter((p) => scoreName(q, p.name, p.description) > 0.5).slice(0, 8);
    let lyrics: { track: Track; line: string }[] = [];
    // Les paroles déjà consultées sont conservées localement : une phrase retrouve son morceau.
    if (words.length >= 3) lyrics = this.db.all<{ track_id: string; data: string }>(`SELECT track_id, data FROM lyrics_cache WHERE ${words.slice(0, 6).map(() => 'data LIKE ?').join(' AND ')} LIMIT 12`, ...words.slice(0, 6).map((w) => `%${text.split(/\s+/).find((x) => fold(x) === w) ?? w}%`)).flatMap((r) => {
      const track = this.db.track(r.track_id); if (!track) return [];
      const lines = (JSON.parse(r.data) as { lines?: { text: string }[] }).lines ?? [], want = fold(text), best = lines.map((l) => ({ l: l.text, n: words.filter((w) => fold(l.text).includes(w)).length + (fold(l.text).includes(want) ? 5 : 0) })).sort((a, b) => b.n - a.n)[0];
      return best && best.n >= Math.min(3, words.length) ? [{ track, line: best.l }] : [];
    });
    return { tracks: this.lib.search(text, 60), albums: this.lib.albums(text).slice(0, 12), artists: this.lib.artists(text).filter((r) => scoreName(q, r.who) > 0.5).slice(0, 8).map((r) => ({ key: `local:${r.who}`, provider: 'local' as const, name: r.who, artwork: r.art, trackCount: r.n })), playlists: [], mine, lyrics: uniq(lyrics, (x) => x.track.id).slice(0, 5) };
  }

  private rank(s: Session): { t: Track; s: number }[] {
    const prefs = this.prefs(), out: { t: Track; s: number }[] = [], twins: { t: Track; s: number }[] = [], order = this.settings().sourceOrder, only = this.settings().musicOnly, q = s.corrected ? { ...parseQuery(s.corrected), raw: s.q.raw } : s.q;
    for (const [id, r] of s.parts) (r.tracks ?? []).forEach((t, i) => {
      if (only && !isMusic(t)) return;
      const x = scoreTrack(q, t, prefs, Math.min(i, 30)), o = order.indexOf(t.provider);
      if (x.coverage < 0.5) return;
      out.push({ t, s: x.total + (id === 'local' ? 0.03 : 0) + (o >= 0 ? 0.012 / (1 + o) : 0) }); if (x.exact) twins.push(out.at(-1)!);
    });
    // Sans recherche YouTube, une fiche peu connue a peu de chances d'être trouvée en entier : ce qui s'écoute tout de suite passe devant.
    if (!this.enabled().some((p) => p.id === 'youtube')) for (const x of out) if (!playable(x.t.playability) || x.t.playability === 'preview') x.s -= (x.t.playability === 'preview' ? 0.1 : 0.24) * (1 - (x.t.popularity ?? 0));
    // Beaucoup d'homonymes exacts : entre eux seulement, le morceau connu passe avant l'inconnu.
    if (new Set(twins.map((x) => fold(x.t.artist))).size > 3) for (const x of twins) x.s += 0.16 * (x.t.popularity ?? 0) + (x.t.verified ? 0.03 : 0);
    return favorOriginals(out, q).sort((a, b) => b.s - a.s);
  }
  private merge(s: Session, done: boolean): SearchResults {
    const { q } = s, ranked = this.rank(s), variants: Record<string, Track[]> = {}, tracks: Track[] = [], scores: number[] = [];
    // Un même enregistrement n'apparaît qu'une fois ; ses autres sources et éditions restent proposées.
    const byKey = new Map<string, number[]>();
    for (const { t, s: v } of ranked) {
      const k = coreTitle(t.title), near = byKey.get(k) ?? [], twin = near.find((i) => sameRecording(tracks[i]!, t) || (variants[tracks[i]!.id] ?? []).some((x) => sameRecording(x, t)));
      if (twin === undefined) { near.push(tracks.length); byKey.set(k, near); tracks.push(t); scores.push(v); continue; }
      const lead = tracks[twin]!, more = (variants[lead.id] ??= []);
      if (!more.some((x) => x.id === t.id)) more.push(t);
    }
    // La musique, pas les clips : un clip se range derrière la version audio du même titre.
    if (this.settings().musicOnly) for (let i = tracks.length - 1; i >= 0; i--) {
      const c = tracks[i]!; if (c.provider !== 'youtube' || c.form !== 'clip') continue; const up = parseUpload(c.title, c.artist), k = coreTitle(up.title), who = [up.artist, c.artist, ...c.artists].map(fold);
      const j = tracks.findIndex((x, n) => n !== i && playable(x.playability) && x.form !== 'clip' && x.version === c.version && coreTitle(x.provider === 'youtube' ? parseUpload(x.title, x.artist).title : x.title) === k && [x.artist, ...x.artists, ...splitArtists(x.artist)].some((a) => who.includes(fold(a.replace(/\s-\s(Topic|Thème)$/i, '')))));
      if (j < 0) continue; const x = tracks[j]!; (variants[x.id] ??= []).push(c, ...(variants[c.id] ?? [])); delete variants[c.id]; if (i < j) { tracks[i] = x; tracks.splice(j, 1); scores.splice(j, 1); } else { tracks.splice(i, 1); scores.splice(i, 1); }
    }
    // Dans un groupe, la source lisible (puis préférée) passe devant : c'est exactement le même enregistrement.
    const order = this.settings().sourceOrder, worth = (t: Track): number => (t.playability === 'full' ? 0 : t.playability === 'embed' ? 20 + (t.form === 'clip' && this.settings().musicOnly ? 8 : 0) : t.playability === 'preview' ? 40 : 60) + (order.indexOf(t.provider) + 1 || 15);
    tracks.forEach((lead, i) => { const more = variants[lead.id]; if (!more) return; const all = [lead, ...more].sort((a, b) => worth(a) - worth(b)), first = all[0]!; if (first === lead) return; delete variants[lead.id]; tracks[i] = { ...first, artwork: first.artwork ?? lead.artwork, album: first.album ?? lead.album }; variants[first.id] = all.slice(1); });
    const all = <T,>(k: 'albums' | 'artists' | 'playlists'): T[] => [...s.parts.values()].flatMap((p) => (p[k] ?? []) as T[]);
    const pick = <T,>(list: T[], score: (x: T) => number, key: (x: T) => string, min: number): { x: T; s: number }[] => { const seen = new Set<string>(); return list.map((x) => ({ x, s: score(x) })).filter((r) => r.s > min).sort((a, b) => b.s - a.s).filter((r) => { const k = key(r.x); if (seen.has(k)) return false; seen.add(k); return true; }); };
    const fans = (a: ArtistRef): number => Math.min(1, Math.log10(1 + (a.followers ?? 0)) / 7), first = (p: string): number => (p === 'local' ? 0.12 : 0);
    const artists = pick<ArtistRef>(all('artists'), (a) => scoreName(q, a.name, '', fans(a)) + first(a.provider), (a) => (fold(a.name) === fold(q.raw) ? a.key : fold(a.name)), 0.42);
    const albums = pick<AlbumRef>(all('albums'), (a) => scoreName(q, a.title, a.artist) + first(a.provider), (a) => `${coreTitle(a.title)}|${fold(a.artist)}`, 0.4);
    const playlists = pick<AlbumRef>(all('playlists'), (a) => scoreName(q, a.title, a.artist) + Math.min(0.1, (a.trackCount ?? 0) / 500) + (FULL.has(a.provider) ? 0.12 : 0) - (a.trackCount != null && a.trackCount < 3 ? 0.3 : 0), (a) => a.key, 0.4);
    let best: SearchResults['best'] = tracks[0] ? { type: 'track', track: tracks[0] } : null;
    const top = scores[0] ?? 0, a0 = artists[0];
    if (a0 && fold(a0.x.name) === fold(q.raw) && ((a0.x.followers ?? 0) > 5000 || a0.x.provider === 'local' || fans(a0.x) > (tracks[0]?.popularity ?? 0))) best = { type: 'artist', artist: a0.x };
    else if (albums[0] && albums[0].s > 1.1 && top < 0.7) best = { type: 'album', album: albums[0].x }; else if (!best && a0) best = { type: 'artist', artist: a0.x }; else if (!best && albums[0]) best = { type: 'album', album: albums[0].x };
    const l = s.parts.get('local') as ReturnType<SearchService['local']> | undefined;
    return { query: q.raw, seq: s.seq, best, tracks: tracks.slice(0, 3000), albums: albums.map((a) => a.x).slice(0, 1000), artists: artists.map((a) => a.x).slice(0, 600), playlists: playlists.map((a) => a.x).slice(0, 1000), radios: [...s.parts.values()].flatMap((p) => p.radios ?? []).slice(0, 400), variants, mine: l?.mine ?? [], lyrics: l?.lyrics ?? [], corrected: s.corrected, wants: q.wants, providers: { ...s.status }, more: done && this.enabled().some((p) => s.status[p.id]?.state === 'ok' && s.offsets.get(p.id) !== -1), done };
  }

  /** Lien collé : reconnu par le connecteur concerné, sinon adresse audio directe. */
  private async link(q: string, raw: string, seq: number, push: (r: SearchResults) => void): Promise<SearchResults> {
    const ctl = this.running!, url = new URL(q);
    const res: SearchResults = { query: raw, seq, best: null, tracks: [], albums: [], artists: [], playlists: [], radios: [], variants: {}, mine: [], lyrics: [], corrected: null, wants: [], providers: { lien: { state: 'pending' } }, more: false, done: false };
    push(res);
    const finish = (p: Partial<SearchResults>): SearchResults => { const f = { ...res, providers: { lien: { state: 'ok' as const } }, ...p, done: true }; if (!ctl.signal.aborted) push(f); return f; };
    try {
      for (const p of this.providers.values()) {
        const r = await p.link?.(url);
        if (!r) continue;
        const t = r.tracks?.[0];
        if (!t) return finish({ albums: r.album?.kind === 'album' ? [r.album] : [], playlists: r.album?.kind === 'playlist' ? [r.album] : [], artists: r.artist ? [r.artist] : [], best: r.album ? { type: 'album', album: r.album } : r.artist ? { type: 'artist', artist: r.artist } : null });
        const base = finish({ tracks: r.tracks!, playlists: r.album?.kind === 'playlist' ? [r.album] : [], best: { type: 'track', track: t } });
        if (playable(t.playability) || !t.title) return base;
        // Le lien ne donne aucun son : on montre l'original, puis ce même titre là où il s'écoute vraiment.
        const found = await this.run(`${t.title} ${splitArtists(t.artist)[0] ?? ''}`.trim(), seq, (x) => push({ ...x, query: raw, tracks: [t, ...x.tracks.filter((y) => y.id !== t.id)], best: { type: 'track', track: t } }));
        return { ...found, query: raw, tracks: [t, ...found.tracks.filter((y) => y.id !== t.id)], best: { type: 'track', track: t } };
      }
      const t = directTrack(q);
      return finish({ tracks: [t], best: { type: 'track', track: t } });
    } catch (e) { return finish({ providers: { lien: { state: 'error', message: (e as Error).message } } }); }
  }

  /* ---------- Suggestions pendant la frappe ---------- */
  async suggest(text: string, online: boolean): Promise<SearchHint[]> {
    const f = fold(text), out: SearchHint[] = [];
    if (!online) this.hinting?.abort();
    if (!f) return this.history().slice(0, 8).map((h) => ({ kind: 'history', text: h }));
    for (const h of this.db.all<{ query: string }>('SELECT query FROM search_history ORDER BY at DESC LIMIT 60')) if (fold(h.query).startsWith(f) && fold(h.query) !== f) out.push({ kind: 'history', text: h.query });
    out.splice(3);
    const q = parseQuery(text), known = new Set(out.map((h) => fold(h.text)));
    const add = (h: SearchHint) => { const k = `${h.kind}|${fold(h.text)}|${fold(h.sub ?? '')}`; if (!known.has(k)) { known.add(k); out.push(h); } };
    for (const p of this.col.playlists()) if (scoreName(q, p.name) > 0.6) add({ kind: 'playlist', text: p.name, artwork: p.cover ?? p.covers[0] ?? null, key: p.id });
    for (const a of this.col.artists()) if (scoreName(q, a.name) > 0.6) add({ kind: 'artist', text: a.name, artwork: a.artwork, key: a.key });
    for (const t of this.lib.search(text, 4)) add({ kind: 'track', text: t.title, sub: t.artist, artwork: t.artwork, track: t });
    if (online && f.length > 1 && this.settings().providers.deezer && !asUrl(text)) {
      this.hinting?.abort();
      const ctl = (this.hinting = new AbortController());
      try {
        const r = await deezerSuggest(text, ctl.signal);
        const artist = r.artists.filter((a) => scoreName(q, a.name) > 0.55).slice(0, 2);
        for (const a of artist) add({ kind: 'artist', text: a.name, artwork: a.artwork, key: a.key });
        for (const t of r.tracks.slice(0, 5)) add({ kind: 'track', text: t.title, sub: t.artist, artwork: t.artwork });
      } catch { /* les suggestions locales suffisent */ }
    }
    return out.slice(0, 9);
  }

  /* ---------- Sources d'un même enregistrement ---------- */
  preferredFor(t: Track): Track | null { const r = this.db.get<{ track_id: string }>('SELECT track_id FROM preferred_sources WHERE key=?', recordingKey(t)); return r && r.track_id !== t.id ? this.db.track(r.track_id) : null; }
  prefer(t: Track, source: Track | null): void {
    const key = recordingKey(t);
    if (!source) { this.db.run('DELETE FROM preferred_sources WHERE key=?', key); return; }
    if (source.version !== t.version) throw new Error('Cette source est une autre version : ouvre-la comme un titre distinct.');
    if (source.provider !== 'local') this.db.upsertTrack(source);
    this.db.run('INSERT OR REPLACE INTO preferred_sources(key,track_id,at) VALUES(?,?,?)', key, source.id, Date.now()); this.fulls.delete(key);
  }
  /** `quick` : clip trouvé sans la clé. Il sert d'aperçu, puis la version audio est cherchée au moment de lire. */
  private fulls = new Map<string, { at: number; v: Track | null; quick?: boolean }>();
  private audioFirst(): boolean { return this.settings().musicOnly && this.enabled().some((p) => p.id === 'youtube' && !this.resting(p)); }
  /** Le même enregistrement, écoutable en entier. Undefined tant que la question n'a pas été posée. */
  knownFull(t: Track): Track | null | undefined {
    const key = recordingKey(t), r = this.fulls.get(key), audio = this.audioFirst(); if (r && Date.now() - r.at < 3600000 && !(audio && r.v && r.quick)) return r.v;
    // Une correspondance trouvée est gardée un mois : le titre repart aussitôt, même après un redémarrage.
    const k = this.db.kvGet<{ id: string; at: number; deep?: boolean }>(`full:${key}`), v = k && !(audio && !k.deep && k.id.startsWith('youtube:')) && Date.now() - k.at < 30 * 86400000 ? this.db.track(k.id) : null; if (v && !v.missing) { this.fulls.set(key, { at: Date.now(), v }); return v; }
    return undefined;
  }
  /** Regarde d'avance si les premiers résultats se lisent en entier, sans dépenser de recherche YouTube. */
  async probe(l: Track[]): Promise<Record<string, boolean>> { const out: Record<string, boolean> = {}; for (const t of l) { const f = await this.findFull(t, 6000, false).catch(() => null); if (f) out[t.id] = true; } return out; }
  /** La source trouvée n'est plus lisible : elle ne sera pas reproposée. */
  forgetFull(t: Track): void { for (const [k, r] of this.fulls) if (r.v?.id === t.id) this.fulls.set(k, { at: Date.now(), v: null }); this.db.run("DELETE FROM kv WHERE key LIKE 'full:%' AND json_extract(value,'$.id')=?", t.id); }
  /**
   * Un catalogue commercial ne donne qu'un extrait : on demande ce même titre aux sources qui le jouent en entier.
   * Artiste, version et durée doivent concorder. Un remix ou une reprise n'est jamais proposé à la place.
   */
  findFull(t: Track, waitMs: number, deep = true): Promise<Track | null> {
    const known = this.knownFull(t); if (known !== undefined) return Promise.resolve(known);
    // Le même titre demandé deux fois (clic et préparation) ne coûte qu'une recherche.
    const key = `${deep}${recordingKey(t)}`, now = this.asking.get(key); if (now) return now;
    const p = this.lookFull(t, waitMs, deep).finally(() => this.asking.delete(key)); this.asking.set(key, p); return p;
  }
  /** `deep` : autorise la recherche YouTube comptée (100 par jour). Sans clé, elle n'existe pas. */
  private async lookFull(t: Track, waitMs: number, deep: boolean): Promise<Track | null> {
    const tube = this.enabled().find((p) => p.id === 'youtube'), audio = this.audioFirst();
    const artist = splitArtists(t.artist)[0] ?? t.artist, tag = t.version === 'studio' ? '' : ` ${t.version === 'spedup' ? 'sped up' : t.version}`, text = `${coreTitle(t.title)} ${artist}${tag}`, order = this.settings().sourceOrder;
    const same = (x: Track): boolean => {
      if (!playable(x.playability) || x.live || x.id === t.id) return false;
      if (sameRecording(x, t)) return true;
      // Une vidéo ou une publication porte souvent « Artiste – Titre » : on lit ce nom avant de comparer.
      const up = parseUpload(x.title, x.artist), m = matchTrack({ title: t.title, artist: t.artist, durationMs: t.durationMs || null, isrc: t.isrc ?? null }, { ...x, title: up.title, artist: up.artist, artists: [up.artist, ...x.artists] });
      return m.status === 'sure' && x.version === t.version && (!t.durationMs || !x.durationMs || Math.abs(x.durationMs - t.durationMs) < 6000);
    };
    const found = this.lib.search(text, 10).filter((x) => same(x) && !x.missing); let asked = 0, answered = 0;
    if (!found.length) {
      const jobs = this.enabled().filter((p) => FULL.has(p.id) && p.id !== 'openverse' && p !== tube && !this.resting(p)).map(async (p) => { asked++; const key = fold(text), hit = this.cached(p, key), r = hit?.fresh ? hit.data : await p.search(text, { limit: p.page ?? 30, offset: 0, signal: AbortSignal.timeout(9000) }); if (!hit?.fresh) this.store(p, key, r); answered++; found.push(...(r.tracks ?? []).filter(same)); });
      // La vidéo officielle est demandée en même temps ; elle ne sert que si aucune source audio n'a le titre.
      const video = this.settings().providers.youtube ? officialVideo(t) : Promise.resolve({ track: null, sure: true }); let clip: Track | null = null; const asking = video.then((r) => { clip = r.track; if (!r.sure) asked++; }, () => { asked++; });
      await Promise.race([Promise.allSettled(jobs).then(() => (found.length ? undefined : asking)), new Promise((r) => setTimeout(r, tube && deep ? Math.min(waitMs, 3500) : waitMs))]);
      if (!found.length && clip && !(audio && deep)) found.push(clip);
      if (!found.length && tube && deep && !this.resting(tube)) {
        asked++;
        await Promise.race([youtubeSong(t, this.memo, audio).then((v) => { answered++; if (v) found.push(v); }, (e: unknown) => { if (e instanceof NetError && e.code === 'rate') this.rest.set('youtube', Date.now() + Math.max(600, e.retryAfter) * 1000); console.warn('[youtube]', (e as Error).message); }), new Promise((r) => setTimeout(r, waitMs))]);
        if (!found.length && clip) found.push(clip);
      }
    }
    const w = (x: Track): number => (x.playability === 'full' ? 0 : 20) + (order.indexOf(x.provider) + 1 || 15), best = [...found].sort((a, b) => w(a) - w(b))[0] ?? null;
    // Une réponse vide n'est retenue que si toutes les sources ont vraiment répondu.
    if (best) { if (best.provider !== 'local') this.db.upsertTrack(best); this.db.kvSet(`full:${recordingKey(t)}`, { id: best.id, at: Date.now(), deep: deep || !tube }); }
    if (best || (answered === asked && (deep || !tube))) { if (this.fulls.size > 2000) this.fulls.clear(); this.fulls.set(recordingKey(t), { at: Date.now(), v: best, quick: !deep && best?.provider === 'youtube' }); }
    return best;
  }
  async sources(t: Track): Promise<TrackSources> {
    const key = recordingKey(t), preferred = this.db.get<{ track_id: string }>('SELECT track_id FROM preferred_sources WHERE key=?', key)?.track_id ?? null, artist = splitArtists(t.artist)[0] ?? t.artist, text = `${coreTitle(t.title)} ${artist}${t.version === 'studio' ? '' : ` ${t.version === 'spedup' ? 'sped up' : t.version}`}`;
    const found = [t, ...this.lib.search(text, 10)];
    await Promise.allSettled(this.enabled().filter((p) => p.id !== 'radio' && !this.resting(p)).map(async (p) => { const hit = this.cached(p, fold(text)), r = hit?.fresh ? hit.data : await p.search(text, { limit: 15, offset: 0 }); if (!hit?.fresh) this.store(p, fold(text), r); found.push(...(r.tracks ?? [])); }));
    const same = uniq(found, (x) => x.id).filter((x) => { if (x.id === t.id || sameRecording(x, t)) return true; const m = matchTrack({ title: t.title, artist: t.artist, durationMs: t.durationMs || null, isrc: t.isrc ?? null }, x); return m.status === 'sure' && x.version === t.version; });
    const w = (x: Track): number => (x.playability === 'full' ? 0 : x.playability === 'embed' ? 1 : x.playability === 'preview' ? 2 : 3);
    return { trackId: t.id, list: same.sort((a, b) => w(a) - w(b)).slice(0, 14), preferred, searching: false };
  }

  history(): string[] { return this.db.all<{ query: string }>('SELECT query FROM search_history ORDER BY at DESC LIMIT 12').map((r) => r.query); }
  remember(q: string): void { if (this.settings().privateSession || q.trim().length < 2) return; this.db.run('INSERT OR REPLACE INTO search_history(query,at) VALUES(?,?)', q.trim().slice(0, 200), Date.now()); this.db.run('DELETE FROM search_history WHERE query NOT IN (SELECT query FROM search_history ORDER BY at DESC LIMIT 50)'); }
  forget(q?: string): void { if (q) this.db.run('DELETE FROM search_history WHERE query=?', q); else this.db.run('DELETE FROM search_history'); }
}
