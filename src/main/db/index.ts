import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import type { Track } from '@shared/types';
import { fold } from '@shared/text';
import { migrations } from './migrations';

export type Row = Record<string, SQLInputValue>;
export interface LocalInfo { path: string; root: string; size: number; mtime: number; fingerprint: string }

export class Db {
  readonly raw: DatabaseSync;
  private cache = new Map<string, StatementSync>();
  private depth = 0;

  constructor(file: string) {
    this.raw = new DatabaseSync(file);
    this.raw.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-16000; PRAGMA busy_timeout=3000;');
    const v = (this.raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    if (v > migrations.length) throw new Error('Cette base a été créée par une version plus récente de MayouWave.');
    for (let i = v; i < migrations.length; i++) this.tx(() => { this.raw.exec(migrations[i]!); this.raw.exec(`PRAGMA user_version=${i + 1}`); });
  }
  private st(sql: string): StatementSync {
    let s = this.cache.get(sql);
    if (!s) {
      if (this.cache.size > 300) this.cache.clear();
      s = this.raw.prepare(sql);
      this.cache.set(sql, s);
    }
    return s;
  }
  all<T = Row>(sql: string, ...p: SQLInputValue[]): T[] { return this.st(sql).all(...p) as T[]; }
  get<T = Row>(sql: string, ...p: SQLInputValue[]): T | undefined { return this.st(sql).get(...p) as T | undefined; }
  run(sql: string, ...p: SQLInputValue[]): { changes: number; id: number } { const r = this.st(sql).run(...p); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; }
  tx<T>(fn: () => T): T {
    const name = `sp${this.depth++}`;
    this.raw.exec(this.depth === 1 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${name}`);
    try {
      const r = fn();
      this.raw.exec(this.depth === 1 ? 'COMMIT' : `RELEASE ${name}`);
      return r;
    } catch (e) {
      this.raw.exec(this.depth === 1 ? 'ROLLBACK' : `ROLLBACK TO ${name}; RELEASE ${name}`);
      throw e;
    } finally { this.depth--; }
  }
  close(): void { this.cache.clear(); try { this.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* base occupée */ } this.raw.close(); }

  kvGet<T>(key: string): T | null { const r = this.get<{ value: string }>('SELECT value FROM kv WHERE key=?', key); return r ? (JSON.parse(r.value) as T) : null; }
  kvSet(key: string, value: unknown): void { this.run('INSERT INTO kv(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value)); }

  /** Enregistre des métadonnées. Un titre distant reste hors bibliothèque tant qu'il n'est pas ajouté. */
  upsertTrack(t: Track, local?: LocalInfo): void {
    const prev = this.get<{ rowid: number; title: string; artist: string; album: string | null; genre: string | null }>('SELECT rowid, title, artist, album, genre FROM tracks WHERE id=?', t.id);
    const lib = local ? 1 : 0;
    this.run(
      `INSERT INTO tracks(id,provider,provider_id,title,artist,artists,artist_id,album,album_id,album_artist,disc,track_no,year,genre,duration_ms,isrc,explicit,version,artwork,playability,external_url,live,path,root,size,mtime,fingerprint,codec,bitrate,sample_rate,lossless,gain_db,in_library,added_at,meta)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET title=excluded.title,artist=excluded.artist,artists=excluded.artists,artist_id=excluded.artist_id,album=excluded.album,album_id=excluded.album_id,album_artist=excluded.album_artist,
       disc=excluded.disc,track_no=excluded.track_no,year=excluded.year,genre=excluded.genre,duration_ms=CASE WHEN excluded.duration_ms>0 THEN excluded.duration_ms ELSE tracks.duration_ms END,isrc=excluded.isrc,explicit=excluded.explicit,version=excluded.version,
       artwork=excluded.artwork,playability=excluded.playability,external_url=excluded.external_url,live=excluded.live,path=COALESCE(excluded.path,tracks.path),root=COALESCE(excluded.root,tracks.root),size=COALESCE(excluded.size,tracks.size),
       mtime=COALESCE(excluded.mtime,tracks.mtime),fingerprint=COALESCE(excluded.fingerprint,tracks.fingerprint),missing=CASE WHEN excluded.path IS NOT NULL THEN 0 ELSE tracks.missing END,
       codec=excluded.codec,bitrate=excluded.bitrate,sample_rate=excluded.sample_rate,lossless=excluded.lossless,gain_db=excluded.gain_db,meta=COALESCE(excluded.meta,tracks.meta),in_library=MAX(tracks.in_library,excluded.in_library)`,
      t.id, t.provider, t.providerId, t.title, t.artist, JSON.stringify(t.artists), t.artistId ?? null, t.album, t.albumId ?? null, t.albumArtist ?? null, t.disc ?? null, t.trackNo ?? null, t.year ?? null, t.genre ?? null,
      Math.round(t.durationMs || 0), t.isrc ?? null, t.explicit ? 1 : 0, t.version, t.artwork, t.playability, t.externalUrl ?? null, t.live ? 1 : 0,
      local?.path ?? null, local?.root ?? null, local?.size ?? null, local?.mtime ?? null, local?.fingerprint ?? null,
      t.codec ?? null, t.bitrate ?? null, t.sampleRate ?? null, t.lossless ? 1 : 0, t.gainDb ?? null, lib, t.addedAt ?? Date.now(), t.popularity != null || t.form || t.verified ? JSON.stringify({ p: t.popularity ?? null, f: t.form ?? null, v: t.verified ? 1 : 0 }) : null,
    );
    if (prev && prev.title === t.title && prev.artist === t.artist && prev.album === t.album && prev.genre === (t.genre ?? null)) return;
    const rowid = prev?.rowid ?? this.get<{ rowid: number }>('SELECT rowid FROM tracks WHERE id=?', t.id)!.rowid;
    if (prev) this.unindex(rowid);
    this.run('INSERT INTO tracks_fts(rowid,title,artist,album,genre) VALUES(?,?,?,?,?)', rowid, fold(t.title), fold([t.artist, ...t.artists].join(' ')), fold(t.album ?? ''), fold(t.genre ?? ''));
    this.run('INSERT INTO tracks_tri(rowid,txt) VALUES(?,?)', rowid, fold(`${t.title} ${t.artist} ${t.album ?? ''}`));
  }
  private unindex(rowid: number): void { this.run('DELETE FROM tracks_fts WHERE rowid=?', rowid); this.run('DELETE FROM tracks_tri WHERE rowid=?', rowid); }
  deleteTrack(id: string): void {
    const r = this.get<{ rowid: number }>('SELECT rowid FROM tracks WHERE id=?', id);
    if (!r) return;
    this.unindex(r.rowid);
    this.run('DELETE FROM tracks WHERE id=?', id);
  }
  track(id: string): Track | null { const r = this.get(`${TRACK_SELECT} WHERE t.id=?`, id); return r ? rowToTrack(r) : null; }
  tracks(ids: string[]): Track[] {
    const map = new Map<string, Track>();
    for (let i = 0; i < ids.length; i += 500) {
      const part = ids.slice(i, i + 500);
      for (const r of this.raw.prepare(`${TRACK_SELECT} WHERE t.id IN (${part.map(() => '?').join(',')})`).all(...part) as Row[]) { const t = rowToTrack(r); map.set(t.id, t); }
    }
    return ids.flatMap((i) => map.get(i) ?? []);
  }
}

export const TRACK_SELECT = 'SELECT t.*, l.added_at AS liked_at FROM tracks t LEFT JOIN likes l ON l.track_id=t.id';
export function rowToTrack(r: Row): Track {
  const m = r['meta'] ? (JSON.parse(r['meta'] as string) as { p?: number | null; f?: Track['form']; v?: number }) : null;
  return {
    id: r['id'] as string, provider: r['provider'] as Track['provider'], providerId: r['provider_id'] as string,
    title: r['title'] as string, artist: r['artist'] as string, artists: JSON.parse(r['artists'] as string) as string[], artistId: r['artist_id'] as string | null,
    album: r['album'] as string | null, albumId: r['album_id'] as string | null, albumArtist: r['album_artist'] as string | null,
    disc: r['disc'] as number | null, trackNo: r['track_no'] as number | null, year: r['year'] as number | null, genre: r['genre'] as string | null,
    durationMs: r['duration_ms'] as number, isrc: r['isrc'] as string | null, explicit: !!r['explicit'], version: r['version'] as Track['version'],
    artwork: r['artwork'] as string | null, playability: r['playability'] as Track['playability'], externalUrl: r['external_url'] as string | null,
    live: !!r['live'], missing: !!r['missing'], codec: r['codec'] as string | null, bitrate: r['bitrate'] as number | null, sampleRate: r['sample_rate'] as number | null,
    lossless: !!r['lossless'], gainDb: r['gain_db'] as number | null, addedAt: r['added_at'] as number | null, liked: r['liked_at'] != null, ...(m ? { popularity: m.p ?? null, form: m.f ?? null, verified: !!m.v } : {}),
  };
}
