import { protocol } from 'electron';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync, unlinkSync, utimesSync } from 'node:fs';
import { readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { Track } from '@shared/types';
import type { Library } from './library';
import { NetError, readBody, request, toWeb } from './net';
import type { Provider, Resolved } from './providers/types';
import type { PlayFailure } from './player';

export const SCHEME = 'mayou';
protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json', '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.m4a': 'audio/mp4', '.m4b': 'audio/mp4', '.mp4': 'audio/mp4', '.aac': 'audio/aac' };
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' mayou: data: blob:; font-src 'self'; media-src mayou:; connect-src mayou:; frame-src mayou://official; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
/** Le lecteur officiel vit sur une autre origine : son code tiers n'atteint ni la page principale ni la passerelle. */
const CSP_OFFICIAL = "default-src 'none'; script-src 'self' https://www.youtube.com https://w.soundcloud.com https://widget.mixcloud.com; frame-src https://www.youtube.com https://w.soundcloud.com https://player-widget.mixcloud.com; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors mayou://app";
const ACAO = { 'access-control-allow-origin': '*' };

export function parseRange(h: string | null, size: number): { start: number; end: number } | 'bad' | null {
  const m = h ? /^bytes=(\d*)-(\d*)$/.exec(h.trim()) : null;
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start >= size || start > end ? 'bad' : { start, end };
}
function serveFile(file: string, req: Request): Response {
  const size = statSync(file).size;
  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const r = parseRange(req.headers.get('range'), size);
  if (r === 'bad') return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}`, ...ACAO } });
  const { start, end } = r ?? { start: 0, end: size - 1 };
  const body = toWeb(createReadStream(file, { start, end, highWaterMark: 256 * 1024 }));
  return new Response(body, { status: r ? 206 : 200, headers: { 'content-type': type, 'content-length': String(end - start + 1), 'accept-ranges': 'bytes', ...(r ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}), ...ACAO } });
}

/** Sert l'audio au moteur. Les URL temporaires et les chemins ne quittent jamais le processus principal. */
export class AudioGateway {
  private resolved = new Map<number, Resolved>();
  private failures = new Map<number, PlayFailure>();
  trackFor: (playId: number) => Track | null = () => null;
  constructor(private lib: Library, private providers: Map<string, Provider>, private quality: () => 'auto' | 'high' | 'low') {}
  failure(id: number): PlayFailure | null { return this.failures.get(id) ?? null; }
  forget(id: number): void { this.resolved.delete(id); this.failures.delete(id); }
  private fail(id: number, f: PlayFailure, status = 502): Response { this.failures.set(id, f); return new Response(f.message, { status, headers: ACAO }); }

  async serve(id: number, req: Request): Promise<Response> {
    const t = this.trackFor(id);
    if (!t) return new Response(null, { status: 404 });
    this.failures.delete(id);
    if (t.provider === 'local') {
      try { return serveFile(await this.lib.playable(t.id), req); } catch (e) {
        const m = (e as Error).message;
        return this.fail(id, m === 'missing' ? { code: 'missing', message: 'Fichier introuvable. Il a peut-être été déplacé ou son disque est débranché.', retry: false } : { code: 'decode', message: `Décodage impossible : ${m}`, retry: false }, 404);
      }
    }
    const p = this.providers.get(t.provider);
    if (!p?.resolve) return this.fail(id, { code: 'unavailable', message: 'Cette source ne permet pas la lecture ici.', retry: false });
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        let r = this.resolved.get(id);
        if (!r || attempt > 0 || (r.expiresAt && r.expiresAt < Date.now() + 5000)) { r = await p.resolve(t, { quality: this.quality(), fresh: attempt > 0 }); this.resolved.set(id, r); }
        const range = req.headers.get('range');
        const res = await request(r.url, { headers: { ...(range && !t.live ? { range } : {}), 'accept-encoding': 'identity' }, timeoutMs: 15000, signal: req.signal });
        // URL signée expirée : on en demande une nouvelle, une seule fois.
        if ([401, 403, 404, 410].includes(res.status) && attempt === 0) { res.stream.resume(); continue; }
        if (res.status === 429) { res.stream.resume(); return this.fail(id, { code: 'rate', message: 'La source limite les écoutes. Nouvel essai dans un instant.', retry: true }); }
        if (res.status === 416) { res.stream.resume(); return new Response(null, { status: 416, headers: ACAO }); }
        if (res.status >= 400) { res.stream.resume(); return this.fail(id, { code: 'http', message: res.status >= 500 ? 'La source est momentanément en panne.' : 'La source refuse la lecture de ce titre.', retry: res.status >= 500 }); }
        const type = String(res.headers['content-type'] ?? '');
        if (/^(text\/|application\/(json|xml|vnd\.apple|x-mpegurl))|mpegurl/i.test(type)) { res.stream.destroy(); return this.fail(id, { code: 'format', message: 'Cette adresse ne renvoie pas un flux audio lisible.', retry: false }); }
        const h: Record<string, string> = { 'content-type': type || 'audio/mpeg', ...ACAO };
        for (const k of ['content-length', 'content-range', 'accept-ranges'] as const) { const v = res.headers[k]; if (v) h[k] = String(v); }
        res.stream.on('error', () => { this.failures.set(id, { code: 'network', message: 'La connexion a été interrompue.', retry: true }); });
        res.stream.on('aborted', () => { this.failures.set(id, { code: 'network', message: 'La connexion a été interrompue.', retry: true }); });
        return new Response(toWeb(res.stream), { status: res.status, headers: h });
      }
      return this.fail(id, { code: 'unavailable', message: 'La source ne propose plus ce titre.', retry: false });
    } catch (e) {
      if (e instanceof NetError) return e.code === 'aborted' ? new Response(null, { status: 499 }) : this.fail(id, { code: e.code, message: e.message, retry: ['offline', 'timeout', 'rate'].includes(e.code) || e.status >= 500 });
      return this.fail(id, { code: 'unknown', message: 'Lecture impossible.', retry: false });
    }
  }
}

export class ArtService {
  private remoteDir: string;
  private jobs = new Map<string, Promise<string | null>>();
  private palettes = new Map<string, [string, string]>();
  constructor(private localDir: string, cacheDir: string, private limitMb: () => number) { this.remoteDir = path.join(cacheDir, 'art'); mkdirSync(this.remoteDir, { recursive: true }); }

  async file(url: string, small: boolean): Promise<string | null> {
    const u = new URL(url);
    const [kind, key] = u.pathname.slice(1).split('/');
    if (!key) return null;
    if (kind === 'l') { if (!/^[a-f0-9]{24}$/.test(key)) return null; const f = path.join(this.localDir, `${key}${small ? '-s' : ''}.webp`); return existsSync(f) ? f : null; }
    if (kind !== 'r') return null;
    const src = Buffer.from(key, 'base64url').toString('utf8');
    if (!src.startsWith('https://')) return null;
    const hash = createHash('sha1').update(src).digest('hex').slice(0, 24);
    const f = path.join(this.remoteDir, `${hash}${small ? '-s' : ''}.webp`);
    if (existsSync(f)) return f;
    let j = this.jobs.get(hash);
    if (!j) { j = this.fetch(src, path.join(this.remoteDir, hash)).finally(() => this.jobs.delete(hash)); this.jobs.set(hash, j); }
    await j;
    return existsSync(f) ? f : null;
  }
  private async fetch(src: string, base: string): Promise<string | null> {
    try {
      const r = await request(src, { timeoutMs: 12000 });
      if (r.status !== 200) { r.stream.resume(); return null; }
      const img = sharp(await readBody(r, 15 * 1024 * 1024), { limitInputPixels: 60_000_000, failOn: 'none' });
      const tmp = `${base}.tmp`;
      await img.clone().resize(800, 800, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 84 }).toFile(tmp);
      await img.clone().resize(160, 160, { fit: 'cover' }).webp({ quality: 80 }).toFile(`${base}-s.webp`);
      await rename(tmp, `${base}.webp`);
      return base;
    } catch { await rm(`${base}.tmp`, { force: true }).catch(() => {}); return null; }
  }
  /** Image choisie par l'utilisateur (couverture, avatar), validée et réencodée. */
  async store(data: Uint8Array): Promise<string> {
    const hash = createHash('sha1').update(data).digest('hex').slice(0, 24);
    const img = sharp(data, { limitInputPixels: 60_000_000 }).rotate();
    await img.clone().resize(800, 800, { fit: 'cover' }).webp({ quality: 86 }).toFile(path.join(this.localDir, `${hash}.webp`));
    await img.clone().resize(160, 160, { fit: 'cover' }).webp({ quality: 80 }).toFile(path.join(this.localDir, `${hash}-s.webp`));
    return `mayou://art/l/${hash}`;
  }
  /** Deux teintes tirées de la pochette, calculées une fois par illustration. */
  async palette(url: string): Promise<[string, string] | null> {
    const hit = this.palettes.get(url);
    if (hit) return hit;
    const f = await this.file(url, true);
    if (!f) return null;
    const { data } = await sharp(await readFile(f)).resize(40, 40, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const buckets = new Map<number, { n: number; r: number; g: number; b: number; w: number }>();
    for (let i = 0; i < data.length; i += 3) {
      const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!, max = Math.max(r, g, b), min = Math.min(r, g, b);
      const sat = max ? (max - min) / max : 0, lum = max / 255;
      const k = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      const e = buckets.get(k) ?? { n: 0, r: 0, g: 0, b: 0, w: 0 };
      e.n++; e.r += r; e.g += g; e.b += b; e.w += 0.15 + sat * (lum > 0.12 ? 1 : 0.2);
      buckets.set(k, e);
    }
    const list = [...buckets.values()].sort((a, b) => b.w - a.w).map((e) => [e.r / e.n, e.g / e.n, e.b / e.n] as const);
    const a = list[0] ?? ([90, 40, 160] as const);
    const c = list.find((x) => Math.hypot(x[0] - a[0], x[1] - a[1], x[2] - a[2]) > 70) ?? a;
    const hex = (x: readonly [number, number, number]) => `#${x.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
    const p: [string, string] = [hex(a), hex(c)];
    if (this.palettes.size > 500) this.palettes.clear();
    this.palettes.set(url, p);
    return p;
  }
  private entries(): { p: string; size: number; t: number }[] { return readdirSync(this.remoteDir).map((n) => { const p = path.join(this.remoteDir, n); const s = statSync(p); return { p, size: s.size, t: s.mtimeMs }; }); }
  size(): number { return this.entries().reduce((a, e) => a + e.size, 0); }
  trim(all = false): void {
    let sum = 0;
    const max = all ? 0 : this.limitMb() * 1024 * 1024;
    for (const e of this.entries().sort((a, b) => b.t - a.t)) { sum += e.size; if (sum > max) try { unlinkSync(e.p); } catch { /* utilisé */ } }
  }
}

export function registerProtocol(rendererDir: string, audio: AudioGateway, art: ArtService, socialImage: (id: string) => Promise<{ data: Uint8Array; type: string } | null>): void {
  const root = path.resolve(rendererDir);
  protocol.handle(SCHEME, async (req) => {
    const u = new URL(req.url);
    try {
      if (u.host === 'audio') return await audio.serve(Number(u.pathname.slice(1)), req);
      if (u.host === 'art' && u.pathname.startsWith('/s/')) { const i = await socialImage(u.pathname.slice(3)); return i ? new Response(new Uint8Array(i.data), { headers: { 'content-type': i.type, 'cache-control': 'max-age=604800', ...ACAO } }) : new Response(null, { status: 404, headers: ACAO }); }
      if (u.host === 'art') {
        const f = await art.file(req.url, u.searchParams.get('s') === 's');
        if (!f) return new Response(null, { status: 404, headers: ACAO });
        const now = new Date();
        try { utimesSync(f, now, now); } catch { /* lecture seule */ }
        return new Response(new Uint8Array(await readFile(f)), { headers: { 'content-type': 'image/webp', 'cache-control': 'max-age=604800', ...ACAO } });
      }
      if (u.host === 'app' || u.host === 'official') {
        const official = u.host === 'official';
        if (official && u.pathname !== '/official.html' && !u.pathname.startsWith('/assets/')) return new Response(null, { status: 404 });
        const file = path.resolve(root, `.${decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)}`);
        if (!file.startsWith(root + path.sep) || !existsSync(file)) return new Response(null, { status: 404 });
        return new Response(new Uint8Array(await readFile(file)), { headers: { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'content-security-policy': official ? CSP_OFFICIAL : CSP, 'x-content-type-options': 'nosniff' } });
      }
    } catch (e) { console.error('[protocole]', (e as Error).message); return new Response(null, { status: 500 }); }
    return new Response(null, { status: 404 });
  });
}
