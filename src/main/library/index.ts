import { Worker } from 'node:worker_threads';
import { existsSync, mkdirSync, readdirSync, statSync, utimesSync, unlinkSync, watch, type FSWatcher } from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import type { AlbumRef, LibraryFolder, ScanProgress, Track } from '@shared/types';
import { fold, queryScore } from '@shared/text';
import { rowToTrack, TRACK_SELECT, type Db, type Row } from '../db';
import type { FromWorker, ToWorker } from './worker';

export type SortKey = 'title' | 'artist' | 'album' | 'added' | 'duration' | 'plays';
const SORTS: Record<SortKey, string> = {
  title: 't.title COLLATE NOCASE', artist: 't.artist COLLATE NOCASE, t.album COLLATE NOCASE, t.disc, t.track_no', album: 't.album COLLATE NOCASE, t.disc, t.track_no',
  added: 't.added_at', duration: 't.duration_ms', plays: '(SELECT COUNT(*) FROM history h WHERE h.track_id=t.id)',
};

export class Library extends EventEmitter<{ progress: [ScanProgress]; changed: [] }> {
  progress: ScanProgress = { state: 'idle', root: null, found: 0, processed: 0, added: 0, updated: 0, failed: 0, failures: [] };
  private scanner: Worker | null = null;
  private decoder: Worker | null = null;
  private watchers = new Map<string, FSWatcher>();
  private pendingFiles = new Map<string, string>();
  private watchTimer: NodeJS.Timeout | null = null;
  private job = 0;
  private waiters = new Map<number, () => void>();
  private alacJobs = new Map<number, { ok: () => void; ko: (e: Error) => void }>();
  private alacByOutput = new Map<string, Promise<string>>();

  constructor(private db: Db, private dbFile: string, readonly artDir: string, readonly pcmDir: string) {
    super();
    mkdirSync(artDir, { recursive: true });
    mkdirSync(pcmDir, { recursive: true });
  }
  private spawn(): Worker {
    const w = new Worker(path.join(__dirname, 'worker.cjs'), { workerData: { dbFile: this.dbFile, artDir: this.artDir } });
    w.on('message', (m: FromWorker) => this.onMessage(w, m));
    w.on('error', (e) => { console.error('[indexeur]', e); if (w === this.scanner) { this.scanner = null; this.setProgress({ state: 'cancelled' }); } else this.decoder = null; });
    w.unref();
    return w;
  }
  private post(m: ToWorker): void { (this.scanner ??= this.spawn()).postMessage(m); }
  private setProgress(p: Partial<ScanProgress>): void { this.progress = { ...this.progress, ...p }; this.emit('progress', this.progress); }

  private onMessage(w: Worker, m: FromWorker): void {
    if (m.ev === 'alac') {
      const j = this.alacJobs.get(m.id);
      this.alacJobs.delete(m.id);
      if (m.ok) j?.ok(); else j?.ko(new Error(m.error ?? 'Décodage ALAC impossible'));
      return;
    }
    if (m.ev === 'batch') {
      let added = 0, updated = 0;
      this.db.tx(() => {
        for (const { track, local } of m.items) {
          if (this.db.get('SELECT 1 FROM tracks WHERE id=?', track.id)) updated++; else added++;
          this.db.upsertTrack(track, local);
          this.db.run('DELETE FROM scan_failures WHERE path=?', local.path);
        }
        for (const f of m.failures) this.db.run('INSERT OR REPLACE INTO scan_failures(path,reason,mtime,at) VALUES(?,?,?,?)', f.file, f.reason, f.mtime, Date.now());
      });
      w.postMessage({ cmd: 'ack' } satisfies ToWorker);
      const p = this.progress;
      this.setProgress({ found: m.found, processed: m.processed, added: p.added + added, updated: p.updated + updated, failed: p.failed + m.failures.length, failures: [...p.failures, ...m.failures.map((f) => ({ file: path.basename(f.file), reason: f.reason }))].slice(-100) });
      if (m.items.length) this.emit('changed');
      return;
    }
    if (m.missing.length) this.db.tx(() => { for (const id of m.missing) this.db.run('UPDATE tracks SET missing=1 WHERE id=?', id); });
    this.setProgress({ state: m.cancelled ? 'cancelled' : 'done', found: m.found, processed: m.processed });
    this.emit('changed');
    this.waiters.get(m.job)?.();
    this.waiters.delete(m.job);
  }

  /* ---- Dossiers ---- */
  folders(): LibraryFolder[] {
    return this.db.all<{ path: string; n: number }>('SELECT r.path, (SELECT COUNT(*) FROM tracks t WHERE t.root=r.path) n FROM roots r ORDER BY r.path').map((r) => ({ path: r.path, available: existsSync(r.path), tracks: r.n }));
  }
  /** Ajoute des fichiers et dossiers. Résout une fois l'indexation terminée. */
  async add(paths: string[]): Promise<void> {
    const roots: { path: string; root: string }[] = [];
    for (const raw of paths) {
      const p = path.resolve(raw);
      let s;
      try { s = statSync(p); } catch { continue; }
      if (s.isDirectory()) {
        // Windows ne distingue pas les majuscules dans les chemins, Linux si.
        const same = (x: string): string => (process.platform === 'win32' ? x.toLowerCase() : x);
        const parent = this.folders().find((f) => same(p).startsWith(same(f.path.endsWith(path.sep) ? f.path : f.path + path.sep)));
        if (!parent) this.db.run('INSERT OR IGNORE INTO roots(path,added_at) VALUES(?,?)', p, Date.now());
        roots.push({ path: p, root: parent?.path ?? p });
        this.watchRoot(parent?.path ?? p);
      } else roots.push({ path: p, root: path.dirname(p) });
    }
    if (roots.length) await this.scan(roots, true);
  }
  removeRoot(p: string): void {
    this.watchers.get(p)?.close();
    this.watchers.delete(p);
    this.db.tx(() => {
      this.db.run('DELETE FROM roots WHERE path=?', p);
      // Les titres cités dans une playlist, les favoris ou l'historique restent connus mais quittent la bibliothèque.
      this.db.run('UPDATE tracks SET in_library=0 WHERE root=?', p);
    });
    this.emit('changed');
  }
  rescan(): Promise<void> { return this.scan(this.db.all<{ path: string }>('SELECT path FROM roots').map((r) => ({ path: r.path, root: r.path })), true); }
  private scan(roots: { path: string; root: string }[], prune: boolean): Promise<void> {
    if (!roots.length) return Promise.resolve();
    const job = ++this.job;
    this.setProgress({ state: 'scanning', root: roots.length === 1 ? roots[0]!.path : null, found: 0, processed: 0, added: 0, updated: 0, failed: 0, failures: [] });
    return new Promise((r) => { this.waiters.set(job, r); this.post({ cmd: 'scan', job, roots, prune }); });
  }
  control(a: 'cancel' | 'pause' | 'resume'): void {
    this.scanner?.postMessage({ cmd: a } satisfies ToWorker);
    if (a !== 'cancel' && (this.progress.state === 'scanning' || this.progress.state === 'paused')) this.setProgress({ state: a === 'pause' ? 'paused' : 'scanning' });
  }
  /** Au démarrage : surveillance, puis passe incrémentale discrète. */
  start(): void { for (const f of this.folders()) if (f.available) this.watchRoot(f.path); if (this.folders().length) void this.rescan(); }
  private watchRoot(root: string): void {
    if (this.watchers.has(root)) return;
    try {
      const w = watch(root, { recursive: true }, (_e, name) => {
        if (!name) return;
        this.pendingFiles.set(path.join(root, name.toString()), root);
        if (this.watchTimer) clearTimeout(this.watchTimer);
        this.watchTimer = setTimeout(() => this.flushWatch(), 1500);
      });
      w.on('error', () => { w.close(); this.watchers.delete(root); });
      this.watchers.set(root, w);
    } catch { /* disque débranché : la passe suivante réessaiera */ }
  }
  private flushWatch(): void {
    const entries = [...this.pendingFiles];
    this.pendingFiles.clear();
    const live = entries.filter(([p]) => existsSync(p));
    const gone = entries.filter(([p]) => !existsSync(p)).map(([p]) => p);
    if (gone.length) {
      this.db.tx(() => { for (const p of gone) this.db.run(`UPDATE tracks SET missing=1 WHERE path=? OR substr(path,1,?)=?`, p, p.length + 1, `${p}\\`); });
      this.emit('changed');
    }
    const audio = live.filter(([p]) => /\.(mp3|flac|wav|og[ga]|opus|m4[ab]|aac|mp4)$/i.test(p) || !path.extname(p));
    if (audio.length) void this.scan(audio.map(([p, root]) => ({ path: p, root })), false);
  }
  relocate(id: string, file: string): Promise<void> {
    const s = statSync(file);
    this.db.tx(() => {
      const other = this.db.get<{ id: string }>('SELECT id FROM tracks WHERE path=? AND id<>?', file, id);
      if (other) { this.db.run('UPDATE playlist_items SET track_id=? WHERE track_id=?', id, other.id); this.db.deleteTrack(other.id); }
      this.db.run('UPDATE tracks SET path=?, size=?, mtime=0, missing=0 WHERE id=?', file, s.size, id);
    });
    return this.scan([{ path: file, root: path.dirname(file) }], false);
  }
  filePath(id: string): string | null { return this.db.get<{ path: string | null }>('SELECT path FROM tracks WHERE id=?', id)?.path ?? null; }
  markMissing(id: string): void { this.db.run('UPDATE tracks SET missing=1 WHERE id=?', id); this.emit('changed'); }

  /** Fichier lisible par le moteur : l'original, ou sa version décodée pour l'ALAC. */
  async playable(id: string): Promise<string> {
    const r = this.db.get<{ path: string; codec: string; fingerprint: string }>('SELECT path, codec, fingerprint FROM tracks WHERE id=?', id);
    if (!r?.path || !existsSync(r.path)) { if (r) this.markMissing(id); throw new Error('missing'); }
    if (r.codec !== 'alac') return r.path;
    const out = path.join(this.pcmDir, `${r.fingerprint}.wav`);
    if (existsSync(out)) { const now = new Date(); utimesSync(out, now, now); return out; }
    const running = this.alacByOutput.get(out);
    if (running) return running;
    const p = new Promise<string>((ok, ko) => {
      const jid = ++this.job;
      this.alacJobs.set(jid, { ok: () => ok(out), ko });
      (this.decoder ??= this.spawn()).postMessage({ cmd: 'alac', id: jid, input: r.path, output: out } satisfies ToWorker);
    }).finally(() => { this.alacByOutput.delete(out); this.trimPcm(); });
    this.alacByOutput.set(out, p);
    return p;
  }
  private trimPcm(max = 1024 ** 3): void {
    const files = readdirSync(this.pcmDir).map((f) => { const p = path.join(this.pcmDir, f); const s = statSync(p); return { p, size: s.size, t: s.mtimeMs }; }).sort((a, b) => b.t - a.t);
    let sum = 0;
    files.forEach((f, i) => { sum += f.size; if (sum > max && i > 1) { try { unlinkSync(f.p); } catch { /* en cours de lecture */ } } });
  }

  /* ---- Consultation ---- */
  list(o: { sort: SortKey; desc: boolean; filter?: string; offset: number; limit: number; genre?: string; missing?: boolean }): { total: number; tracks: Track[] } {
    const where = [o.missing ? 't.missing=1' : '1=1', 't.in_library=1'];
    const args: (string | number)[] = [];
    const words = fold(o.filter ?? '').split(' ').filter(Boolean);
    if (words.length) { where.push('t.rowid IN (SELECT rowid FROM tracks_fts WHERE tracks_fts MATCH ?)'); args.push(words.map((w) => `"${w}"*`).join(' AND ')); }
    if (o.genre) { where.push('t.genre LIKE ?'); args.push(`%${o.genre}%`); }
    const w = where.join(' AND ');
    const total = this.db.get<{ c: number }>(`SELECT COUNT(*) c FROM tracks t WHERE ${w}`, ...args)!.c;
    const order = SORTS[o.sort].split(', ').map((c) => `${c} ${o.desc ? 'DESC' : 'ASC'}`).join(', ');
    return { total, tracks: this.db.all(`${TRACK_SELECT} WHERE ${w} ORDER BY ${order}, t.id LIMIT ? OFFSET ?`, ...args, o.limit, o.offset).map(rowToTrack) };
  }
  ids(o: { sort: SortKey; desc: boolean; filter?: string }): string[] { return this.list({ ...o, offset: 0, limit: 20000 }).tracks.map((t) => t.id); }
  /** Sous-requête FTS limitée à certaines colonnes : évite de parcourir toute la bibliothèque à chaque frappe. */
  private matchRows(filter: string, cols: string): string[] {
    const w = fold(filter).split(' ').filter(Boolean).slice(0, 10);
    if (!w.length) return [];
    const grams = [...new Set(w.flatMap((x) => (x.length < 3 ? [] : Array.from({ length: x.length - 2 }, (_, i) => x.slice(i, i + 3)))))].slice(0, 40);
    const exact = this.db.all<{ rowid: number }>('SELECT rowid FROM tracks_fts WHERE tracks_fts MATCH ? ORDER BY rank LIMIT 600', `{${cols}} : (${w.map((x) => `"${x}"*`).join(' AND ')})`);
    return (exact.length || !grams.length ? exact : this.db.all<{ rowid: number }>('SELECT rowid FROM tracks_tri WHERE tracks_tri MATCH ? ORDER BY rank LIMIT 200', grams.map((g) => `"${g}"`).join(' OR '))).map((r) => String(r.rowid));
  }
  artists(filter: string): { who: string; art: string | null; n: number }[] {
    const ids = this.matchRows(filter, 'artist');
    return ids.length ? this.db.all(`SELECT artist who, MAX(artwork) art, COUNT(*) n FROM tracks WHERE in_library=1 AND artist IN (SELECT artist FROM tracks WHERE rowid IN (${ids.join(',')})) GROUP BY artist`) : [];
  }
  albums(filter = ''): AlbumRef[] {
    const f = fold(filter), ids = f ? this.matchRows(filter, 'album artist') : [];
    if (f && !ids.length) return [];
    return this.db.all<Row>(`SELECT album, COALESCE(album_artist, artist) AS who, MAX(year) AS year, MAX(artwork) AS art, COUNT(*) AS n FROM tracks WHERE in_library=1 AND album IS NOT NULL ${f ? `AND album IN (SELECT album FROM tracks WHERE rowid IN (${ids.join(',')}))` : ''} GROUP BY album, COALESCE(album_artist, artist) ORDER BY who COLLATE NOCASE, year`)
      .map((r) => ({ key: `local:${Buffer.from(JSON.stringify([r['album'], r['who']])).toString('base64url')}`, provider: 'local' as const, title: r['album'] as string, artist: r['who'] as string, year: r['year'] as number | null, artwork: r['art'] as string | null, trackCount: r['n'] as number, kind: 'album' as const }))
      .filter((a) => !f || queryScore(filter, a.title, a.artist) > 0.7);
  }
  albumTracks(key: string): Track[] {
    const [album, who] = JSON.parse(Buffer.from(key, 'base64url').toString('utf8')) as [string, string];
    return this.db.all(`${TRACK_SELECT} WHERE t.in_library=1 AND t.album=? AND COALESCE(t.album_artist,t.artist)=? ORDER BY t.disc, t.track_no, t.title`, album, who).map(rowToTrack);
  }
  artistTracks(name: string): Track[] { return this.db.all(`${TRACK_SELECT} WHERE t.in_library=1 AND (t.artist=?1 OR t.album_artist=?1 OR EXISTS(SELECT 1 FROM json_each(t.artists) j WHERE j.value=?1)) ORDER BY (SELECT COUNT(*) FROM history h WHERE h.track_id=t.id) DESC, t.album, t.track_no`, name).map(rowToTrack); }
  genres(): string[] {
    const s = new Map<string, number>();
    for (const r of this.db.all<{ genre: string }>("SELECT genre FROM tracks WHERE in_library=1 AND genre IS NOT NULL")) for (const g of r.genre.split(/[,;/]/)) if (g.trim()) s.set(g.trim(), (s.get(g.trim()) ?? 0) + 1);
    return [...s].sort((a, b) => b[1] - a[1]).map(([g]) => g).slice(0, 60);
  }

  /** Recherche locale : préfixes d'abord, puis trigrammes pour tolérer les fautes simples. */
  search(query: string, limit = 40): Track[] {
    const words = fold(query).split(' ').filter(Boolean).slice(0, 10);
    if (!words.length) return [];
    const base = `${TRACK_SELECT} WHERE (t.in_library=1 OR l.track_id IS NOT NULL) AND t.rowid IN`;
    const rows = this.db.all(`${base} (SELECT rowid FROM tracks_fts WHERE tracks_fts MATCH ? ORDER BY rank LIMIT 300)`, words.map((w) => `"${w}"*`).join(' AND '));
    const found = new Map(rows.map((r) => [r['id'] as string, rowToTrack(r)]));
    if (found.size < 5) {
      const grams = [...new Set(words.flatMap((w) => (w.length < 3 ? [] : Array.from({ length: w.length - 2 }, (_, i) => w.slice(i, i + 3)))))].slice(0, 40);
      if (grams.length) for (const r of this.db.all(`${base} (SELECT rowid FROM tracks_tri WHERE tracks_tri MATCH ? ORDER BY rank LIMIT 150)`, grams.map((g) => `"${g}"`).join(' OR '))) found.set(r['id'] as string, rowToTrack(r));
    }
    return [...found.values()].map((t) => ({ t, s: queryScore(query, t.title, t.artist, ...t.artists, t.album) })).filter((x) => x.s >= 0.6).sort((a, b) => b.s - a.s).slice(0, limit).map((x) => x.t);
  }
  async close(): Promise<void> { for (const w of this.watchers.values()) w.close(); await Promise.all([this.scanner?.terminate(), this.decoder?.terminate()]); }
}
