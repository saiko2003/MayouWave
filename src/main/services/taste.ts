import type { AlbumRef, HistoryEntry, HomeData, Mix, Settings, Stats, Suggestion, Track } from '@shared/types';
import { fold, sameRecording } from '@shared/text';
import { shuffled } from '@shared/queue';
import { rowToTrack, TRACK_SELECT, type Db } from '../db';
import type { Provider } from '../providers/types';
import { deezerArtist, deezerReleases } from '../providers/others';
import type { Collection } from './collection';

/** Historique, statistiques et recommandations. Tout est calculé sur l'ordinateur. */
export class Taste {
  constructor(private db: Db, private col: Collection, private providers: Map<string, Provider>, private settings: () => Settings) {}

  /* ---- Historique ---- */
  record(e: { track: Track; startedAt: number; ms: number; completed: boolean }): boolean {
    const s = this.settings();
    if (s.privateSession || !s.historyEnabled || e.ms < 5000) return false;
    if (!this.db.get('SELECT 1 FROM tracks WHERE id=?', e.track.id)) this.db.upsertTrack(e.track);
    this.db.run('INSERT INTO history(track_id,started_at,listened_ms,completed) VALUES(?,?,?,?)', e.track.id, e.startedAt, e.ms, e.completed ? 1 : 0);
    return true;
  }
  history(limit = 200, offset = 0): HistoryEntry[] {
    return this.db.all(`SELECT h.id hid, h.started_at, h.listened_ms, x.* FROM history h JOIN (${TRACK_SELECT}) x ON x.id=h.track_id ORDER BY h.started_at DESC LIMIT ? OFFSET ?`, limit, offset).map((r) => ({ id: r['hid'] as number, track: rowToTrack(r), startedAt: r['started_at'] as number, listenedMs: r['listened_ms'] as number }));
  }
  clearHistory(ids?: number[]): void { if (ids) for (const i of ids) this.db.run('DELETE FROM history WHERE id=?', i); else this.db.run('DELETE FROM history'); }
  recent(limit = 12): Track[] { return this.db.all(`SELECT x.* FROM (SELECT track_id, MAX(started_at) m FROM history GROUP BY track_id ORDER BY m DESC LIMIT ?) h JOIN (${TRACK_SELECT}) x ON x.id=h.track_id ORDER BY h.m DESC`, limit).map(rowToTrack); }

  stats(range: Stats['range'], year?: number, month?: number): Stats {
    const now = new Date();
    let from = 0, to = Date.now() + 1;
    if (year && month) { from = new Date(year, month - 1, 1).getTime(); to = new Date(year, month, 1).getTime(); } else if (year) { from = new Date(year, 0, 1).getTime(); to = new Date(year + 1, 0, 1).getTime(); } else if (range === 'week') from = Date.now() - 7 * 86400000; else if (range === 'month') from = Date.now() - 30 * 86400000; else if (range === 'year') from = new Date(now.getFullYear(), 0, 1).getTime();
    const rows = this.db.all<{ track_id: string; started_at: number; listened_ms: number; artist: string; artwork: string | null; genre: string | null }>('SELECT h.track_id, h.started_at, h.listened_ms, t.artist, t.artwork, t.genre FROM history h JOIN tracks t ON t.id=h.track_id WHERE h.started_at>=? AND h.started_at<?', from, to);
    const by = new Map<string, { plays: number; ms: number }>(), ar = new Map<string, { plays: number; ms: number; artwork: string | null }>(), ge = new Map<string, number>(), days = new Map<string, number>(), hours = Array<number>(24).fill(0);
    let total = 0, plays = 0;
    for (const r of rows) {
      const play = r.listened_ms >= 30000 ? 1 : 0;
      total += r.listened_ms; plays += play;
      const t = by.get(r.track_id) ?? { plays: 0, ms: 0 }; t.plays += play; t.ms += r.listened_ms; by.set(r.track_id, t);
      const a = ar.get(r.artist) ?? { plays: 0, ms: 0, artwork: r.artwork }; a.plays += play; a.ms += r.listened_ms; a.artwork ??= r.artwork; ar.set(r.artist, a);
      if (r.genre) { const g = r.genre.split(/[,;]/)[0]!.trim(); ge.set(g, (ge.get(g) ?? 0) + r.listened_ms); }
      const d = new Date(r.started_at), key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      days.set(key, (days.get(key) ?? 0) + r.listened_ms);
      hours[d.getHours()]! += r.listened_ms;
    }
    const top = [...by].sort((a, b) => b[1].ms - a[1].ms).slice(0, 20);
    const tracks = new Map(this.db.tracks(top.map((x) => x[0])).map((t) => [t.id, t]));
    return { range, ...(year ? { year } : {}), ...(month ? { month } : {}), since: this.db.get<{ a: number | null }>('SELECT MIN(started_at) a FROM history')?.a ?? null, listenedMs: total, plays, tracks: by.size, artists: ar.size, topTracks: top.flatMap(([id, v]) => { const t = tracks.get(id); return t ? [{ track: t, ...v }] : []; }), topArtists: [...ar].sort((a, b) => b[1].ms - a[1].ms).slice(0, 12).map(([name, v]) => ({ name, ...v })), topGenres: [...ge].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, ms]) => ({ name, ms })), days: [...days].sort((a, b) => a[0].localeCompare(b[0])).map(([day, ms]) => ({ day, ms })), hours };
  }

  /* ---- Recommandations ---- */
  feedback(kind: 'less' | 'exclude-track' | 'exclude-artist', t: Track): void {
    const value = kind === 'exclude-track' ? t.id : fold(t.artist);
    this.db.run('INSERT OR REPLACE INTO feedback(kind,value,at) VALUES(?,?,?)', kind, value, Date.now());
    if (kind === 'less') this.db.run('INSERT OR REPLACE INTO feedback(kind,value,at) VALUES(?,?,?)', 'exclude-track', t.id, Date.now());
  }
  feedbackList(): { kind: string; value: string; label: string }[] { return this.db.all<{ kind: string; value: string; title: string | null }>('SELECT f.kind, f.value, t.title FROM feedback f LEFT JOIN tracks t ON t.id=f.value ORDER BY f.at DESC').map((r) => ({ kind: r.kind, value: r.value, label: r.title ?? r.value })); }
  removeFeedback(kind: string, value: string): void { this.db.run('DELETE FROM feedback WHERE kind=? AND value=?', kind, value); }
  private filters() {
    const f = this.db.all<{ kind: string; value: string }>('SELECT kind, value FROM feedback');
    const tracks = new Set(f.filter((x) => x.kind === 'exclude-track').map((x) => x.value)), artists = new Set(f.filter((x) => x.kind === 'exclude-artist').map((x) => x.value)), less = new Set(f.filter((x) => x.kind === 'less').map((x) => x.value));
    return (t: Track) => !tracks.has(t.id) && !artists.has(fold(t.artist)) && !(less.has(fold(t.artist)) && Math.random() < 0.75) && !t.missing && t.playability === 'full' && !t.live;
  }
  private topGenres(): string[] {
    const g = this.stats('month').topGenres.map((x) => x.name);
    if (g.length) return g;
    return this.db.all<{ genre: string }>('SELECT genre, COUNT(*) c FROM tracks t LEFT JOIN likes l ON l.track_id=t.id WHERE genre IS NOT NULL AND (in_library=1 OR l.track_id IS NOT NULL) GROUP BY genre ORDER BY c DESC LIMIT 5').map((r) => r.genre.split(/[,;]/)[0]!.trim());
  }
  private online(): Provider | null { return this.settings().providers.audius ? (this.providers.get('audius') ?? null) : null; }

  /** « Ma vague » : goûts, redécouvertes et nouveautés, dosés par le curseur familiarité/découverte. */
  async wave(count: number, exclude: Set<string> = new Set(), seed?: Track): Promise<Suggestion[]> {
    const ok = this.filters(), disco = this.settings().waveDiscovery, net = this.online();
    const pool: { t: Track; w: number; reason: string }[] = [];
    const add = (ts: Track[], w: number, reason: (t: Track) => string) => { for (const t of ts) if (ok(t) && !exclude.has(t.id)) pool.push({ t, w, reason: reason(t) }); };
    const fam = 1 - disco;
    const liked = this.col.likes();
    add(shuffled(liked).slice(0, 60), 1.1 * fam + 0.05, () => 'Tu l’as mis en favori');
    const old = Date.now() - 21 * 86400000;
    add(this.db.all(`${TRACK_SELECT} WHERE t.missing=0 AND (t.in_library=1 OR l.track_id IS NOT NULL) AND EXISTS(SELECT 1 FROM history h WHERE h.track_id=t.id) AND NOT EXISTS(SELECT 1 FROM history h WHERE h.track_id=t.id AND h.started_at>?) ORDER BY RANDOM() LIMIT 30`, old).map(rowToTrack), 0.8 * fam + 0.15, () => 'Redécouverte : pas écouté depuis trois semaines');
    const topA = this.stats('month').topArtists.slice(0, 8).map((a) => a.name);
    for (const a of topA) add(this.db.all(`${TRACK_SELECT} WHERE t.artist=? AND t.missing=0 AND (t.in_library=1 OR l.track_id IS NOT NULL) ORDER BY RANDOM() LIMIT 6`, a).map(rowToTrack), 0.8 * fam + 0.1, () => `Tu écoutes souvent ${a}`);
    add(this.db.all(`${TRACK_SELECT} WHERE t.in_library=1 AND t.missing=0 AND NOT EXISTS(SELECT 1 FROM history h WHERE h.track_id=t.id) ORDER BY RANDOM() LIMIT 30`).map(rowToTrack), 0.35 + 0.2 * disco, () => 'Dans ta bibliothèque, jamais écouté');
    if (net && disco > 0.02) {
      const seeds = [...(seed?.provider === 'audius' ? [seed] : []), ...shuffled([...liked, ...this.recent(20)].filter((t) => t.provider === 'audius')).slice(0, 3)];
      const jobs: Promise<void>[] = seeds.map(async (s) => add(await net.related!(s), 0.9 * disco + 0.05, () => `Proche de « ${s.title} »`));
      for (const g of this.topGenres().slice(0, 2)) jobs.push(net.trending!(g).then((ts) => add(shuffled(ts).slice(0, 25), 0.6 * disco + 0.05, () => `Tendance ${g}`)));
      for (const a of this.settings().seedArtists.slice(0, 4)) jobs.push(net.search(a, { limit: 15, offset: 0 }).then((r) => add(r.tracks ?? [], 0.7, () => `Tu as choisi ${a}`)));
      if (!seeds.length && jobs.length < 2) jobs.push(net.trending!().then((ts) => add(shuffled(ts).slice(0, 40), 0.4, () => 'Populaire cette semaine sur Audius')));
      await Promise.allSettled(jobs);
    }
    // Tirage pondéré, sans doublon et en espaçant les artistes.
    const out: Suggestion[] = [], used = new Set<string>(), lastArtists: string[] = seed ? [fold(seed.artist)] : [];
    const perArtist = new Map<string, number>();
    while (out.length < count && pool.length) {
      const w = pool.map((p) => { const a = fold(p.t.artist); return p.w / (1 + 2 * (perArtist.get(a) ?? 0)) * (lastArtists.slice(-3).includes(a) ? 0.05 : 1); });
      let r = Math.random() * w.reduce((a, b) => a + b, 0), i = 0;
      while (i < w.length - 1 && (r -= w[i]!) > 0) i++;
      const p = pool.splice(i, 1)[0]!, a = fold(p.t.artist);
      if (used.has(p.t.id) || out.some((o) => sameRecording(o.track, p.t))) continue;
      used.add(p.t.id); lastArtists.push(a); perArtist.set(a, (perArtist.get(a) ?? 0) + 1);
      out.push({ track: p.t, reason: p.reason });
    }
    return out;
  }
  /** Titres proches, pour la radio d'un titre. */
  async similar(t: Track, exclude: Set<string>): Promise<Track[]> {
    const ok = this.filters(), out: Track[] = [];
    if (t.provider === 'audius') out.push(...(await this.online()?.related?.(t).catch(() => []) ?? []));
    if (t.genre) out.push(...this.db.all(`${TRACK_SELECT} WHERE t.in_library=1 AND t.genre LIKE ? AND t.id<>? ORDER BY RANDOM() LIMIT 20`, `%${t.genre.split(/[,;]/)[0]}%`, t.id).map(rowToTrack));
    out.push(...this.db.all(`${TRACK_SELECT} WHERE t.in_library=1 AND t.artist=? AND t.id<>? ORDER BY RANDOM() LIMIT 8`, t.artist, t.id).map(rowToTrack));
    const list = out.filter((x) => ok(x) && !exclude.has(x.id));
    return list.length ? shuffled(list).slice(0, 25) : (await this.wave(20, exclude, t)).map((s) => s.track);
  }

  /** Mixes du jour : stables pendant 24 h, reconstruits chaque matin. */
  private async mixes(): Promise<Mix[]> {
    const day = new Date().toDateString();
    const c = this.db.kvGet<{ day: string; mixes: Mix[] }>('mixes2');
    if (c?.day === day && c.mixes.length) return c.mixes;
    const CARDS: [string, Mix['sign'] & string][] = [['La Lune', 'moon'], ['La Griffe', 'claw'], ['La Marée', 'tide'], ['L’Œil', 'eye'], ['Les Étoiles', 'stars'], ['Le Disque', 'disc']], turn = new Date().getDate();
    const out: Mix[] = [], net = this.online(), ok = this.filters();
    const genres = this.topGenres(), list = genres.length ? genres : this.settings().seedArtists.length ? [] : ['Electronic', 'Hip-Hop/Rap', 'Lo-Fi', 'Alternative', 'House'];
    const found = await Promise.all(list.slice(0, 5).map((g) => net?.trending?.(g).catch(() => []) ?? []));
    for (const [i, g] of list.slice(0, 5).entries()) {
      const local = this.db.all(`${TRACK_SELECT} WHERE t.missing=0 AND (t.in_library=1 OR l.track_id IS NOT NULL) AND t.genre LIKE ? ORDER BY RANDOM() LIMIT 25`, `%${g}%`).map(rowToTrack);
      const remote = found[i] ?? [];
      const tracks = shuffled([...local, ...shuffled(remote).slice(0, 25)].filter(ok)).slice(0, 40);
      if (tracks.length >= 6) out.push({ id: `mix-${out.length + 1}`, name: CARDS[(out.length + turn) % CARDS.length]![0], sign: CARDS[(out.length + turn) % CARDS.length]![1], subtitle: `${g} · ${[...new Set(tracks.map((t) => t.artist))].slice(0, 3).join(', ')}`, artwork: tracks.find((t) => t.artwork)?.artwork ?? null, tracks });
    }
    if (out.length) this.db.kvSet('mixes2', { day, mixes: out });
    return out;
  }
  private net: { at: number; releases: AlbumRef[]; forYou: Suggestion[]; mixes: Mix[]; trending: Track[]; discover: HomeData['discover']; error: string | null } | null = null;
  private loading: Promise<void> | null = null;
  /** Partie en ligne de l'accueil : chargée à part pour que les données locales s'affichent tout de suite. */
  refreshHome(force = false): Promise<void> {
    if (!force && this.net && !this.net.error && Date.now() - this.net.at < 30 * 60000) return Promise.resolve();
    return (this.loading ??= (async () => {
      const net = this.online();
      let error: string | null = null;
      const safe = async <T>(p: Promise<T> | undefined, d: T): Promise<T> => { try { return (await p) ?? d; } catch (e) { error = (e as Error).message; return d; } };
      const [releases, forYou, mixes, trending, discover] = await Promise.all([safe(this.releases(), []), safe(this.wave(9), []), safe(this.mixes(), []), safe(net?.trending?.(), []), safe(net?.featured?.(), [])]);
      this.net = { at: Date.now(), releases, forYou, mixes, trending, discover, error };
    })().finally(() => { this.loading = null; }));
  }
  /** Sorties des artistes suivis, puis des plus écoutés. Seuls quelques noms d'artistes quittent l'ordinateur. */
  private async releases(): Promise<AlbumRef[]> {
    const s = this.settings(); if (!s.providers.deezer || s.privateSession) return [];
    const day = new Date().toDateString(), c = this.db.kvGet<{ day: string; key: string; list: AlbumRef[] }>('releases'), names = [...new Map([...this.col.artists().map((a) => [fold(a.name), { name: a.name, id: a.provider === 'deezer' ? a.key.slice(7) : null }] as const), ...this.stats('month').topArtists.slice(0, 5).map((a) => [fold(a.name), { name: a.name, id: null }] as const)].reverse()).values()].reverse().slice(0, 10), key = names.map((n) => n.name).join('|');
    if (!names.length) return [];
    if (c?.day === day && c.key === key) return c.list;
    const found = await Promise.allSettled(names.map(async (n) => { const a = n.id ? { key: `deezer:${n.id}`, name: n.name } : await deezerArtist(n.name); return a && fold(a.name) === fold(n.name) ? (await deezerReleases(a.key.slice(7))).slice(0, 3).map((x) => ({ ...x, artist: x.artist || a.name })) : []; }));
    if (found.every((f) => f.status === 'rejected')) throw new Error('Les sorties sont momentanément indisponibles.');
    const limit = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10), list = found.flatMap((f) => (f.status === 'fulfilled' ? f.value : [])).filter((a) => (a.releaseDate ?? '') > limit).sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '')).slice(0, 14);
    this.db.kvSet('releases', { day, key, list });
    return list;
  }
  private universes(): HomeData['universes'] {
    const own = this.stats('year').topGenres.slice(0, 6), top = own[0]?.ms ?? 1, out = own.map((g) => ({ id: g.name, name: g.name, weight: Math.max(0.35, g.ms / top) }));
    for (const [n, w] of [['Phonk', 0.55], ['Lo-Fi', 0.75], ['Drum & Bass', 0.5], ['Ambient', 0.62], ['Synthwave', 0.45], ['House', 0.58], ['Future Bass', 0.4], ['Soundtrack', 0.52]] as const) if (out.length < 8 && !out.some((x) => fold(x.name) === fold(n))) out.push({ id: n, name: n, weight: w });
    return out;
  }
  /** Un univers mélange tes titres du genre et des titres libres du même monde. */
  async universe(name: string): Promise<Mix> {
    const ok = this.filters(), net = this.online(), local = this.db.all(`${TRACK_SELECT} WHERE t.missing=0 AND (t.in_library=1 OR l.track_id IS NOT NULL) AND t.genre LIKE ? ORDER BY RANDOM() LIMIT 25`, `%${name}%`).map(rowToTrack);
    let remote = net ? await net.trending!(name).catch(() => [] as Track[]) : [];
    if (remote.filter(ok).length < 10 && net) remote = [...remote, ...((await net.search(name, { limit: 40, offset: 0 }).catch(() => ({ tracks: [] }))).tracks ?? [])];
    const tracks = shuffled([...local, ...remote.slice(0, 45)].filter(ok).filter((t, i, l) => l.findIndex((x) => x.id === t.id) === i)).slice(0, 50);
    if (!tracks.length) throw new Error(net ? 'Cet univers est vide pour le moment.' : 'Active Audius dans les réglages pour explorer cet univers.');
    return { id: `univers:${name}`, name, subtitle: [...new Set(tracks.map((t) => t.artist))].slice(0, 5).join(', '), artwork: null, tracks };
  }
  /** Même enregistrement présent plusieurs fois dans la bibliothèque : proposé, jamais supprimé d'office. */
  duplicates(): Track[][] {
    const groups = new Map<string, Track[][]>();
    for (const t of this.db.all(`${TRACK_SELECT} WHERE t.in_library=1 ORDER BY t.title`).map(rowToTrack)) { const k = fold(t.title).slice(0, 40), l = groups.get(k) ?? [], g = l.find((x) => sameRecording(x[0]!, t)); if (g) g.push(t); else l.push([t]); groups.set(k, l); }
    return [...groups.values()].flat().filter((g) => g.length > 1).slice(0, 400);
  }
  home(resume: HomeData['resume']): HomeData {
    const { releases, forYou, mixes, trending, discover, error: onlineError } = this.net ?? { releases: [], forYou: [], mixes: [], trending: [], discover: [], error: null };
    const ok = this.filters(), recent = this.recent(12), likes = this.col.likes();
    const shortcuts: HomeData['shortcuts'] = [];
    if (likes.length) shortcuts.push({ kind: 'likes', id: 'likes', name: 'Titres likés', artwork: null });
    for (const p of this.col.playlists().slice(0, 4)) shortcuts.push({ kind: 'playlist', id: p.id, name: p.name, artwork: p.cover ?? p.covers[0] ?? null });
    for (const a of this.col.albums().slice(0, 3)) shortcuts.push({ kind: 'album', id: a.key, name: a.title, artwork: a.artwork, album: a });
    for (const t of recent) if (shortcuts.length < 8) shortcuts.push({ kind: 'track', id: t.id, name: t.title, artwork: t.artwork, track: t });
    const newLocal = this.db.all(`${TRACK_SELECT} WHERE t.in_library=1 AND t.missing=0 AND t.added_at>? ORDER BY t.added_at DESC LIMIT 12`, Date.now() - 14 * 86400000).map(rowToTrack);
    const old = Date.now() - 30 * 86400000, rediscover = this.db.all(`${TRACK_SELECT} JOIN (SELECT track_id, SUM(listened_ms) ms, MAX(started_at) last FROM history GROUP BY track_id HAVING last<?) h ON h.track_id=t.id WHERE t.missing=0 ORDER BY h.ms DESC LIMIT 40`, old).map(rowToTrack).filter(ok);
    return { forYou: forYou.filter((s) => ok(s.track)), rediscover: rediscover.slice(0, 14), universes: this.universes(), releases, shortcuts, resume, recent, mixes, fresh: [...newLocal.slice(0, 6), ...trending.filter(ok)].slice(0, 18), discover: discover.slice(0, 18), hasTaste: recent.length + likes.length > 0 || this.settings().seedArtists.length > 0, onlineError, pending: !this.net };
  }
}
