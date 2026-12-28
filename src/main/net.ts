import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import { Readable } from 'node:stream';

/** Adresses internes interdites aux URL fournies par l'utilisateur, un import ou un service distant. */
const blocked = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) blocked.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) blocked.addSubnet(a, p, 'ipv6');
export function isPrivateAddress(ip: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  if (mapped) return blocked.check(mapped, 'ipv4');
  const fam = net.isIP(ip);
  if (!fam) return true;
  return blocked.check(ip, fam === 6 ? 'ipv6' : 'ipv4');
}

export class NetError extends Error {
  constructor(readonly code: 'offline' | 'timeout' | 'http' | 'rate' | 'blocked' | 'aborted' | 'invalid', message: string, readonly status = 0, readonly retryAfter = 0) { super(message); }
}

/** Autorise les adresses locales pendant les tests seulement (serveur factice). */
let allowPrivate = false;
export const setAllowPrivate = (v: boolean): void => { allowPrivate = v; };

/** Résolution DNS vérifiée au moment de la connexion : insensible au « DNS rebinding ». */
const guardedLookup: net.LookupFunction = (host, opts, cb) => {
  dns.lookup(host, { ...opts, all: true }, (err, addrs) => {
    if (err) return cb(err, '', 4);
    const ok = allowPrivate ? addrs : addrs.filter((a) => !isPrivateAddress(a.address));
    if (!ok.length) return cb(Object.assign(new Error('Adresse interne refusée'), { code: 'EBLOCKED' }), '', 4);
    if ((opts as { all?: boolean }).all) (cb as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, ok);
    else cb(null, ok[0]!.address, ok[0]!.family);
  });
};
const agents = { 'http:': new http.Agent({ keepAlive: true, maxSockets: 12 }), 'https:': new https.Agent({ keepAlive: true, maxSockets: 12 }) };

export const USER_AGENT = 'MayouWave/0.3.1 (desktop music player)';
export interface FetchOpts { headers?: Record<string, string>; method?: string; body?: string | Uint8Array; signal?: AbortSignal; timeoutMs?: number; maxRedirects?: number }
export interface NetResponse { status: number; headers: http.IncomingHttpHeaders; stream: http.IncomingMessage; url: string }

export async function request(url: string, o: FetchOpts = {}): Promise<NetResponse> {
  let current = url;
  for (let hop = 0; hop <= (o.maxRedirects ?? 6); hop++) {
    const u = parseHttpUrl(current);
    const res = await once(u, o);
    const loc = res.headers.location;
    if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && loc) { res.resume(); current = new URL(loc, u).toString(); continue; }
    return { status: res.statusCode ?? 0, headers: res.headers, stream: res, url: current };
  }
  throw new NetError('invalid', 'Trop de redirections.');
}
export function parseHttpUrl(s: string): URL {
  let u: URL;
  try { u = new URL(s); } catch { throw new NetError('invalid', 'Adresse invalide.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new NetError('blocked', 'Seules les adresses http et https sont acceptées.');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!allowPrivate && (net.isIP(host) ? isPrivateAddress(host) : host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal'))) throw new NetError('blocked', 'Les adresses du réseau interne sont refusées.');
  if (u.username || u.password) throw new NetError('blocked', 'Les adresses contenant des identifiants sont refusées.');
  return u;
}
function once(u: URL, o: FetchOpts): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    if (o.signal?.aborted) return reject(new NetError('aborted', 'Annulé.'));
    const mod = u.protocol === 'https:' ? https : http;
    const headers: Record<string, string> = { 'user-agent': USER_AGENT, accept: '*/*', ...o.headers };
    if (o.body) headers['content-length'] = String(Buffer.byteLength(o.body as string));
    const req = mod.request(u, { method: o.method ?? 'GET', headers, agent: agents[u.protocol as 'http:'], lookup: guardedLookup, maxHeaderSize: 131072 }); // ccMixter dépasse les 16 Ko d'en-têtes admis par défaut.
    const timer = setTimeout(() => req.destroy(new NetError('timeout', 'Le service met trop de temps à répondre.')), o.timeoutMs ?? 12000);
    const abort = () => req.destroy(new NetError('aborted', 'Annulé.'));
    o.signal?.addEventListener('abort', abort, { once: true });
    req.on('response', (res) => {
      clearTimeout(timer);
      const off = () => o.signal?.removeEventListener('abort', abort);
      res.on('close', off);
      resolve(res);
    });
    req.on('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', abort);
      if (e instanceof NetError) return reject(e);
      if (e.code === 'EBLOCKED') return reject(new NetError('blocked', 'Les adresses du réseau interne sont refusées.'));
      reject(new NetError('offline', e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN' ? 'Connexion Internet indisponible.' : 'La connexion au service a échoué.'));
    });
    req.end(o.body);
  });
}
export async function readBody(r: NetResponse, max = 8 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let n = 0;
  try {
    for await (const c of r.stream) { n += (c as Buffer).length; if (n > max) { r.stream.destroy(); throw new NetError('invalid', 'Réponse trop volumineuse.'); } chunks.push(c as Buffer); }
  } catch (e) { throw e instanceof NetError ? e : new NetError('offline', 'La connexion a été interrompue.'); }
  return Buffer.concat(chunks);
}

const inflight = new Map<string, Promise<unknown>>();
const memo = new Map<string, { at: number; v: unknown }>();
/** GET JSON avec mutualisation des requêtes identiques, cache court et respect de Retry-After. */
export async function getJson<T>(url: string, o: FetchOpts & { cacheMs?: number; explain?: (body: unknown) => string | null } = {}): Promise<T> {
  const cached = memo.get(url);
  if (cached && o.cacheMs && Date.now() - cached.at < o.cacheMs) return cached.v as T;
  // Une requête annulable n'est pas partagée : l'annulation d'un appelant ne doit pas toucher les autres.
  const shared = o.signal ? undefined : inflight.get(url);
  if (shared) return shared as Promise<T>;
  const job = (async () => {
    const r = await request(url, { ...o, headers: { accept: 'application/json', ...o.headers } });
    if (r.status === 429) { r.stream.resume(); throw new NetError('rate', 'Le service limite les requêtes. Réessaie dans un instant.', 429, Number(r.headers['retry-after']) || 5); }
    if (r.status >= 400 && o.explain) { let m: string | null = null; try { m = o.explain(JSON.parse((await readBody(r, 200000)).toString('utf8'))); } catch { /* erreur sans détail */ } throw new NetError('http', m ?? `Le service a répondu avec une erreur ${r.status}.`, r.status); }
    if (r.status >= 400) { r.stream.resume(); throw new NetError('http', r.status === 404 ? 'Contenu introuvable sur le service.' : `Le service a répondu avec une erreur ${r.status}.`, r.status); }
    const body = await readBody(r);
    try { return JSON.parse(body.toString('utf8')) as T; } catch { throw new NetError('invalid', 'Réponse illisible du service.'); }
  })();
  if (!o.signal) { inflight.set(url, job); job.finally(() => inflight.delete(url)).catch(() => {}); }
  const v = await job;
  if (o.cacheMs) { if (memo.size > 300) memo.delete(memo.keys().next().value!); memo.set(url, { at: Date.now(), v }); }
  return v;
}
export const toWeb = (s: Readable): ReadableStream => Readable.toWeb(s) as unknown as ReadableStream;

/** Au plus `count` départs par période. L'attente est annulable. */
export function throttle(count: number, perMs: number): (signal?: AbortSignal) => Promise<void> {
  const starts: number[] = [];
  return async (signal) => {
    for (;;) {
      if (signal?.aborted) throw new NetError('aborted', 'Annulé.');
      const now = Date.now();
      while (starts.length && now - starts[0]! > perMs) starts.shift();
      if (starts.length < count) { starts.push(now); return; }
      const wait = starts[0]! + perMs - now;
      if (wait > 4000) throw new NetError('rate', 'Limite de requêtes atteinte pour cette source. Elle revient dans un instant.', 429, Math.ceil(wait / 1000));
      await new Promise((r) => setTimeout(r, wait + 20));
    }
  };
}
