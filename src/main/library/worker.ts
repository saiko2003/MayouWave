import { parentPort, workerData } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { open, readdir, readFile, realpath, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseFile, type IAudioMetadata } from 'music-metadata';
import sharp from 'sharp';
import type { Track } from '@shared/types';
import { detectVersion, splitArtists } from '@shared/text';
import type { LocalInfo } from '../db';
import { decodeAlacToWav } from './alac';

/** Windows ne distingue pas les majuscules dans les chemins, Linux si. */
const pathKey = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p);

/** Indexation hors du fil d'interface : lecture des tags, vignettes et décodage ALAC. */
export type ToWorker =
  | { cmd: 'scan'; job: number; roots: { path: string; root: string }[]; prune: boolean }
  | { cmd: 'ack' } | { cmd: 'cancel' } | { cmd: 'pause' } | { cmd: 'resume' }
  | { cmd: 'alac'; id: number; input: string; output: string };
export type FromWorker =
  | { ev: 'batch'; job: number; items: { track: Track; local: LocalInfo }[]; failures: { file: string; reason: string; mtime: number }[]; found: number; processed: number }
  | { ev: 'done'; job: number; cancelled: boolean; found: number; processed: number; missing: string[]; unavailable: string[] }
  | { ev: 'alac'; id: number; ok: boolean; error?: string };

export const AUDIO_EXT = new Set(['.mp3', '.flac', '.wav', '.ogg', '.oga', '.opus', '.m4a', '.m4b', '.aac', '.mp4']);
const COVER = /^(cover|folder|front|album|artwork|albumart.*)\.(jpe?g|png|webp)$/i;
const { dbFile, artDir } = workerData as { dbFile: string; artDir: string };
const port = parentPort!;
const send = (m: FromWorker): void => port.postMessage(m);
const db = new DatabaseSync(dbFile, { readOnly: true });
const known = db.prepare('SELECT id, size, mtime, missing, artwork FROM tracks WHERE path=?');
const failed = db.prepare('SELECT mtime FROM scan_failures WHERE path=?');
const byFp = db.prepare('SELECT id, path FROM tracks WHERE fingerprint=?');

let cancelled = false, paused = false;
let release: (() => void) | null = null;
const waitAck = () => new Promise<void>((r) => { release = r; });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function* walk(dir: string, seen: Set<string>): AsyncGenerator<string> {
  if (cancelled) return;
  let real: string;
  try { real = await realpath(dir); } catch { return; }
  if (seen.has(pathKey(real))) return; // lien cyclique ou dossier déjà parcouru
  seen.add(pathKey(real));
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (cancelled) return;
    const p = path.join(dir, e.name);
    let isDir = e.isDirectory(), isFile = e.isFile();
    if (e.isSymbolicLink()) { try { const s = await stat(p); isDir = s.isDirectory(); isFile = s.isFile(); } catch { continue; } }
    if (isDir) { if (!/^(\$RECYCLE\.BIN|System Volume Information)$/i.test(e.name)) yield* walk(p, seen); }
    else if (isFile && AUDIO_EXT.has(path.extname(e.name).toLowerCase())) yield p;
  }
}

async function fingerprint(file: string, size: number): Promise<string> {
  const h = createHash('sha1').update(String(size));
  const f = await open(file, 'r');
  try {
    // Milieu du fichier : stable même si les tags sont modifiés ailleurs.
    const b = Buffer.alloc(65536);
    const { bytesRead } = await f.read(b, 0, b.length, Math.max(0, Math.floor(size / 2) - 32768));
    h.update(b.subarray(0, bytesRead));
  } finally { await f.close(); }
  return h.digest('hex').slice(0, 24);
}

const dirCovers = new Map<string, Promise<string | null>>();
/** Plusieurs titres analysés en même temps partagent souvent la même image : une seule écriture par empreinte. */
const writing = new Map<string, Promise<string | null>>();
export function storeArt(data: Uint8Array): Promise<string | null> {
  const hash = createHash('sha1').update(data).digest('hex').slice(0, 24);
  let job = writing.get(hash);
  if (!job) { job = writeArt(data, hash).finally(() => writing.delete(hash)); writing.set(hash, job); }
  return job;
}
async function writeArt(data: Uint8Array, hash: string): Promise<string | null> {
  const big = path.join(artDir, `${hash}.webp`), small = path.join(artDir, `${hash}-s.webp`);
  if (!existsSync(small)) {
    try {
      const img = sharp(data, { failOn: 'none', limitInputPixels: 100_000_000 }).rotate();
      const tmp = `${big}.${process.pid}.tmp`;
      await img.clone().resize(800, 800, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 }).toFile(tmp);
      await rename(tmp, big);
      await img.clone().resize(160, 160, { fit: 'cover' }).webp({ quality: 80 }).toFile(small);
    } catch { await rm(`${big}.${process.pid}.tmp`, { force: true }); return null; }
  }
  return `mayou://art/l/${hash}`;
}
function folderCover(dir: string): Promise<string | null> {
  let c = dirCovers.get(dir);
  if (!c) {
    if (dirCovers.size > 2000) dirCovers.clear();
    c = readFolderCover(dir);
    dirCovers.set(dir, c);
  }
  return c;
}
async function readFolderCover(dir: string): Promise<string | null> {
  try {
    const f = (await readdir(dir)).find((n) => COVER.test(n));
    return f && (await stat(path.join(dir, f))).size < 40 * 1024 * 1024 ? await storeArt(await readFile(path.join(dir, f))) : null;
  } catch { return null; }
}

const codecName = (m: IAudioMetadata, ext: string): string => {
  const c = (m.format.codec ?? '').toLowerCase();
  if (c.includes('alac')) return 'alac';
  if (c.includes('aac') || c.includes('mp4a')) return 'aac';
  if (c.includes('layer 3')) return 'mp3';
  if (c.includes('opus')) return 'opus';
  if (c.includes('vorbis')) return 'vorbis';
  if (c.includes('flac')) return 'flac';
  if (c.includes('pcm') || ext === '.wav') return 'wav';
  return c || ext.slice(1);
};

async function read(file: string, root: string, size: number, mtime: number): Promise<{ track: Track; local: LocalInfo }> {
  const ext = path.extname(file).toLowerCase();
  if (size === 0) throw new Error('Fichier vide');
  let m = await parseFile(file, { duration: false });
  if (!m.format.duration) m = await parseFile(file, { duration: true });
  const dur = m.format.duration ?? 0;
  if (!m.format.codec && !m.format.container) throw new Error('Format audio non reconnu');
  if (!(dur > 0.05) || !m.format.sampleRate) throw new Error('Fichier corrompu ou sans flux audio');
  const c = m.common;
  const base = path.basename(file, path.extname(file));
  // Sans tags : « 03 - Artiste - Titre » ou « Artiste - Titre » dans le nom du fichier.
  const named = /^(?:(\d{1,3})[\s._-]+)?(?:(.+?)\s+-\s+)?(.+)$/.exec(base.replace(/_/g, ' '));
  const title = c.title?.trim() || named?.[3]?.trim() || base;
  const artist = c.artist?.trim() || (!c.title && named?.[2]?.trim()) || c.albumArtist?.trim() || 'Artiste inconnu';
  const picture = c.picture?.find((p) => /front/i.test(p.type ?? '')) ?? c.picture?.[0];
  const artwork = (picture ? await storeArt(picture.data) : null) ?? (await folderCover(path.dirname(file)));
  const fp = await fingerprint(file, size);
  const existing = known.get(file) as { id: string } | undefined;
  let id = existing?.id;
  if (!id) {
    // Fichier déplacé : on retrouve l'ancien identifiant pour garder favoris et playlists.
    const twin = (byFp.all(fp) as { id: string; path: string }[]).find((t) => t.path && !existsSync(t.path));
    id = twin?.id ?? `local:${createHash('sha1').update(pathKey(file)).digest('hex').slice(0, 20)}`;
  }
  const codec = codecName(m, ext);
  const rg = c.replayGainTrackGain?.dB;
  const artists = c.artists?.length ? (c.artists.length === 1 ? splitArtists(c.artists[0]!) : c.artists) : splitArtists(artist);
  return {
    track: {
      id, provider: 'local', providerId: id.slice(6), title, artist, artists, album: c.album?.trim() || null, albumArtist: c.albumArtist?.trim() || null,
      disc: c.discNumber ?? null, trackNo: c.trackNumber ?? (named?.[1] ? Number(named[1]) : null), year: c.year ?? null, genre: c.genres?.join(', ') || null,
      durationMs: Math.round(dur * 1000), isrc: c.isrcs?.[0] ?? null, version: detectVersion(title), artwork, playability: 'full',
      codec, bitrate: m.format.bitrate ? Math.round(m.format.bitrate) : null, sampleRate: m.format.sampleRate ?? null,
      lossless: m.format.lossless ?? ['flac', 'alac', 'wav'].includes(codec), gainDb: typeof rg === 'number' && Number.isFinite(rg) ? rg : null, addedAt: Date.now(),
    },
    local: { path: file, root, size, mtime, fingerprint: fp },
  };
}

async function scan(job: number, roots: { path: string; root: string }[], prune: boolean): Promise<void> {
  cancelled = false; paused = false;
  let found = 0, processed = 0;
  const seenDirs = new Set<string>(), seenFiles = new Set<string>(), unavailable: string[] = [], missing: string[] = [];
  let items: { track: Track; local: LocalInfo }[] = [], failures: { file: string; reason: string; mtime: number }[] = [];
  let last = Date.now();
  const flush = async (force = false) => {
    if (!force && items.length < 40 && Date.now() - last < 400) return;
    last = Date.now();
    const ack = waitAck();
    send({ ev: 'batch', job, items, failures, found, processed });
    items = []; failures = [];
    await ack;
  };
  const handle = async (file: string, root: string) => {
    try {
      const s = await stat(file);
      const mtime = Math.round(s.mtimeMs);
      const k = known.get(file) as { size: number; mtime: number; missing: number } | undefined;
      if (k && k.size === s.size && k.mtime === mtime && !k.missing) return;
      if (!k && (failed.get(file) as { mtime: number } | undefined)?.mtime === mtime) return;
      // Lire d'abord : `items` peut être remplacé par un nouveau lot pendant l'attente.
      try { const r = await read(file, root, s.size, mtime); items.push(r); } catch (e) { failures.push({ file, reason: e instanceof Error && e.message ? e.message.slice(0, 160) : 'Lecture impossible', mtime }); }
    } catch { /* fichier disparu entre-temps */ }
  };
  for (const r of roots) {
    let st;
    try { st = await stat(r.path); } catch { unavailable.push(r.path); continue; }
    if (st.isFile()) { found++; await handle(r.path, r.root); processed++; continue; }
    const pool = new Set<Promise<void>>();
    for await (const f of walk(r.path, seenDirs)) {
      while (paused && !cancelled) await sleep(120);
      if (cancelled) break;
      found++;
      seenFiles.add(f);
      const p: Promise<void> = handle(f, r.root).then(() => { processed++; pool.delete(p); });
      pool.add(p);
      if (pool.size >= 4) await Promise.race(pool);
      await flush();
    }
    await Promise.all(pool);
    if (prune && !cancelled) {
      for (const t of db.prepare('SELECT id, path FROM tracks WHERE root=? AND missing=0 AND path IS NOT NULL').all(r.root) as { id: string; path: string }[])
        if (!seenFiles.has(t.path) && !existsSync(t.path)) missing.push(t.id);
    }
  }
  await flush(true);
  send({ ev: 'done', job, cancelled, found, processed, missing, unavailable });
}

let chain: Promise<void> = Promise.resolve();
port.on('message', (m: ToWorker) => {
  if (m.cmd === 'ack') { release?.(); release = null; }
  else if (m.cmd === 'cancel') cancelled = true;
  else if (m.cmd === 'pause') paused = true;
  else if (m.cmd === 'resume') paused = false;
  else if (m.cmd === 'scan') chain = chain.then(() => scan(m.job, m.roots, m.prune)).catch((e: unknown) => { console.error('[indexeur]', e); send({ ev: 'done', job: m.job, cancelled: true, found: 0, processed: 0, missing: [], unavailable: [] }); });
  else if (m.cmd === 'alac') {
    const tmp = `${m.output}.tmp`;
    try { decodeAlacToWav(m.input, tmp); rename(tmp, m.output).then(() => send({ ev: 'alac', id: m.id, ok: true }), (e: Error) => send({ ev: 'alac', id: m.id, ok: false, error: e.message })); }
    catch (e) { rm(tmp, { force: true }).catch(() => {}); send({ ev: 'alac', id: m.id, ok: false, error: (e as Error).message }); }
  }
});
