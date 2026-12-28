import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import type { Store } from './db';
import { clientMessage, RoomHub, type Member, type Room } from './rooms';

const kdf = promisify(scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
const sha = (s: string): string => createHash('sha256').update(s).digest('hex');
export async function hashPassword(p: string): Promise<string> { const s = randomBytes(16); return `${s.toString('hex')}:${(await kdf(p, s, 64)).toString('hex')}`; }
export async function checkPassword(p: string, h: string): Promise<boolean> { const [s, k] = h.split(':'); if (!s || !k) return false; const a = await kdf(p, Buffer.from(s, 'hex'), 64), b = Buffer.from(k, 'hex'); return a.length === b.length && timingSafeEqual(a, b); }

export interface OAuthConfig { id: string; secret: string }
export interface Config { publicUrl: string; google?: OAuthConfig | undefined; discord?: OAuthConfig | undefined; trustProxy?: boolean }
class Http extends Error { constructor(readonly status: number, message: string) { super(message); } }
interface User { id: string; email: string | null; password: string | null; username: string; display_name: string; bio: string; color: string; frame: string; avatar: string | null; banner: string | null; is_private: boolean; modules: Module[]; now_playing: { title: string; artist: string } | null; now_at: number | null }
const vis = z.enum(['public', 'friends', 'private']);
const moduleS = z.object({ id: z.string().max(60), type: z.enum(['pinned', 'artists', 'playlists', 'stats', 'now', 'text']), visibility: vis, data: z.unknown() });
type Module = z.infer<typeof moduleS>;
const username = z.string().regex(/^[a-z0-9_.]{3,24}$/, 'Pseudo : 3 à 24 caractères parmi a-z, 0-9, point et tiret bas.');
const noPath = (v: unknown): boolean => !/([A-Za-z]:\\\\?|file:\/\/|\/Users\/|\/home\/)/.test(JSON.stringify(v) ?? '');
const shareS = z.object({ kind: z.enum(['track', 'album', 'playlist', 'profile', 'room']), data: z.object({ title: z.string().min(1).max(300), subtitle: z.string().max(300), url: z.string().url().startsWith('https://').max(2000).nullable(), image: z.string().url().startsWith('https://').max(2000).nullable(), ref: z.string().max(600).nullable(), tracks: z.array(z.object({ title: z.string().max(300), artist: z.string().max(300), durationMs: z.number(), isrc: z.string().max(20).nullable(), url: z.string().max(2000).nullable() })).max(1000).default([]) }) });
const syncS = z.object({ since: z.number().int().min(0), changes: z.array(z.object({ kind: z.enum(['playlist', 'like', 'album', 'artist']), id: z.string().max(600), updatedAt: z.number(), deleted: z.boolean(), data: z.unknown() })).max(5000) });
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function createApp(db: Store, cfg: Config) {
  const hub = new RoomHub();
  const hits = new Map<string, { n: number; at: number }>();
  const limit = (key: string, max: number, ms: number): void => { const t = Date.now(), h = hits.get(key); if (!h || t - h.at > ms) { if (hits.size > 20000) hits.clear(); hits.set(key, { n: 1, at: t }); return; } if (++h.n > max) throw new Http(429, 'Trop de tentatives. Réessaie dans quelques minutes.'); };
  const ip = (r: IncomingMessage): string => (cfg.trustProxy ? String(r.headers['x-forwarded-for'] ?? '').split(',').pop()!.trim() : '') || (r.socket.remoteAddress ?? '?');

  async function raw(req: IncomingMessage, max: number): Promise<Buffer> { const c: Buffer[] = []; let n = 0; for await (const b of req) { n += (b as Buffer).length; if (n > max) throw new Http(413, 'Contenu trop volumineux.'); c.push(b as Buffer); } return Buffer.concat(c); }
  async function body<T>(req: IncomingMessage, s: z.ZodType<T>, max = 256 * 1024): Promise<T> {
    let j: unknown;
    try { j = JSON.parse((await raw(req, max)).toString('utf8') || '{}'); } catch (e) { throw e instanceof Http ? e : new Http(400, 'JSON invalide.'); }
    const r = s.safeParse(j);
    if (!r.success) throw new Http(400, r.error.issues[0]?.message ?? 'Requête invalide.');
    return r.data;
  }
  async function userByToken(token: string | undefined): Promise<User | null> { if (!token) return null; return (await db.query<User>('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>$2', [sha(token), Date.now()]))[0] ?? null; }
  const bearer = (req: IncomingMessage): string | undefined => /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
  async function need(req: IncomingMessage): Promise<User> { const u = await userByToken(bearer(req)); if (!u) throw new Http(401, 'Connexion requise.'); return u; }
  async function session(userId: string): Promise<string> { const t = randomBytes(32).toString('base64url'); await db.query('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES($1,$2,$3,$4)', [sha(t), userId, Date.now(), Date.now() + 90 * 86400000]); return t; }

  async function relation(me: User | null, u: User): Promise<string> {
    if (!me) return 'none';
    if (me.id === u.id) return 'self';
    if ((await db.query('SELECT 1 FROM blocks WHERE a=$1 AND b=$2', [me.id, u.id])).length) return 'blocked';
    const f = (await db.query<{ a: string; status: string }>('SELECT a, status FROM friendships WHERE (a=$1 AND b=$2) OR (a=$2 AND b=$1)', [me.id, u.id]))[0];
    return !f ? 'none' : f.status === 'accepted' ? 'friend' : f.a === me.id ? 'pending_out' : 'pending_in';
  }
  /** La visibilité est appliquée ici, jamais côté client. */
  async function profile(me: User | null, u: User) {
    const rel = await relation(me, u);
    const sees = (v: string) => rel === 'self' || v === 'public' || (v === 'friends' && rel === 'friend');
    const closed = u.is_private && rel !== 'self' && rel !== 'friend';
    const modules = closed ? [] : u.modules.filter((m) => sees(m.visibility));
    const nowOk = !closed && u.now_playing && u.now_at && Date.now() - Number(u.now_at) < 10 * 60000 && u.modules.some((m) => m.type === 'now' && sees(m.visibility));
    return { id: u.id, username: u.username, displayName: u.display_name, bio: closed ? '' : u.bio, color: u.color, frame: u.frame, avatar: u.avatar, banner: closed ? null : u.banner, isPrivate: u.is_private, modules, relation: rel, now: nowOk ? u.now_playing : null };
  }
  async function find(name: string, me: User | null): Promise<User> {
    const u = (await db.query<User>('SELECT * FROM users WHERE username=$1', [name.toLowerCase()]))[0];
    if (!u || (me && (await db.query('SELECT 1 FROM blocks WHERE a=$1 AND b=$2', [u.id, me.id])).length)) throw new Http(404, 'Profil introuvable.');
    return u;
  }
  async function freeName(base: string): Promise<string> { const b = base.toLowerCase().normalize('NFKD').replace(/[^a-z0-9_.]/g, '').slice(0, 18).padEnd(3, '0'); for (let i = 0; ; i++) { const n = i ? `${b}${randomBytes(2).toString('hex')}` : b; if (!(await db.query('SELECT 1 FROM users WHERE username=$1', [n])).length) return n; } }

  /* ---- OAuth avec PKCE entre l'application et ce service ---- */
  const flows = new Map<string, { provider: 'google' | 'discord'; challenge: string; at: number }>();
  const codes = new Map<string, { userId: string; challenge: string; at: number }>();
  const OAUTH = {
    google: { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', me: 'https://openidconnect.googleapis.com/v1/userinfo', scope: 'openid profile email' },
    discord: { auth: 'https://discord.com/oauth2/authorize', token: 'https://discord.com/api/oauth2/token', me: 'https://discord.com/api/users/@me', scope: 'identify email' },
  };
  async function oauthDone(p: 'google' | 'discord', code: string): Promise<string> {
    const c = cfg[p]!, o = OAUTH[p];
    const tok = (await (await fetch(o.token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: c.id, client_secret: c.secret, redirect_uri: `${cfg.publicUrl}/v1/auth/${p}/callback` }) })).json()) as { access_token?: string };
    if (!tok.access_token) throw new Http(502, 'Le service de connexion a refusé la demande.');
    const u = (await (await fetch(o.me, { headers: { authorization: `Bearer ${tok.access_token}` } })).json()) as { sub?: string; id?: string; name?: string; global_name?: string; username?: string };
    const subject = u.sub ?? u.id;
    if (!subject) throw new Http(502, 'Identité illisible.');
    const known = (await db.query<{ user_id: string }>('SELECT user_id FROM identities WHERE provider=$1 AND subject=$2', [p, subject]))[0];
    if (known) return known.user_id;
    // Pas de rattachement automatique par e-mail : cela permettrait de prendre un compte existant.
    const id = randomUUID(), name = (u.global_name ?? u.name ?? u.username ?? 'mayou').slice(0, 40);
    await db.query('INSERT INTO users(id,username,display_name,created_at) VALUES($1,$2,$3,$4)', [id, await freeName(name), name, Date.now()]);
    await db.query('INSERT INTO identities(provider,subject,user_id) VALUES($1,$2,$3)', [p, subject, id]);
    return id;
  }

  type Handler = (c: { req: IncomingMessage; res: ServerResponse; p: string[]; url: URL }) => Promise<unknown>;
  const routes: [string, RegExp, Handler][] = [];
  const on = (method: string, path: string, h: Handler): void => { routes.push([method, new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`), h]); };

  on('GET', '/health', async () => { await db.query('SELECT 1'); return { ok: true, ...hub.stats }; });
  on('GET', '/v1/config', async () => ({ name: 'MayouWave', oauth: { google: !!cfg.google, discord: !!cfg.discord } }));
  on('POST', '/v1/auth/register', async ({ req }) => {
    limit(`reg:${ip(req)}`, 10, 3600000);
    const b = await body(req, z.object({ email: z.string().email().max(200), password: z.string().min(10, 'Mot de passe : 10 caractères minimum.').max(200), username }));
    const email = b.email.toLowerCase();
    if ((await db.query('SELECT 1 FROM users WHERE username=$1', [b.username])).length) throw new Http(409, 'Ce pseudo est déjà pris.');
    if ((await db.query('SELECT 1 FROM users WHERE email=$1', [email])).length) throw new Http(409, 'Un compte existe déjà avec cette adresse.');
    const id = randomUUID();
    await db.query('INSERT INTO users(id,email,password,username,display_name,modules,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)', [id, email, await hashPassword(b.password), b.username, b.username, JSON.stringify([{ id: 'now', type: 'now', visibility: 'friends', data: null }]), Date.now()]);
    const u = await find(b.username, null);
    return { token: await session(id), profile: await profile(u, u) };
  });
  on('POST', '/v1/auth/login', async ({ req }) => {
    const b = await body(req, z.object({ email: z.string().max(200), password: z.string().max(200) }));
    limit(`login:${ip(req)}`, 30, 600000); limit(`login:${b.email.toLowerCase()}`, 10, 600000);
    const u = (await db.query<User>('SELECT * FROM users WHERE email=$1', [b.email.toLowerCase()]))[0];
    const ok = await checkPassword(b.password, u?.password ?? `${'00'.repeat(16)}:${'00'.repeat(64)}`);
    if (!u?.password || !ok) throw new Http(401, 'Adresse ou mot de passe incorrect.');
    return { token: await session(u.id), profile: await profile(u, u) };
  });
  on('GET', '/v1/auth/:p/start', async ({ p, url, res }) => {
    const pr = p[0] as 'google' | 'discord', c = cfg[pr], ch = url.searchParams.get('challenge') ?? '';
    if (!(pr in OAUTH) || !c) throw new Http(404, 'Cette connexion n’est pas configurée sur le serveur.');
    if (!/^[\w-]{43}$/.test(ch)) throw new Http(400, 'Demande invalide.');
    for (const [k, f] of flows) if (Date.now() - f.at > 600000) flows.delete(k);
    const state = randomBytes(24).toString('base64url');
    flows.set(state, { provider: pr, challenge: ch, at: Date.now() });
    res.writeHead(302, { location: `${OAUTH[pr].auth}?${new URLSearchParams({ client_id: c.id, response_type: 'code', scope: OAUTH[pr].scope, redirect_uri: `${cfg.publicUrl}/v1/auth/${pr}/callback`, state })}` }).end();
    return undefined;
  });
  on('GET', '/v1/auth/:p/callback', async ({ url, res }) => {
    const state = url.searchParams.get('state') ?? '', f = flows.get(state), code = url.searchParams.get('code');
    flows.delete(state);
    if (!f || !code || Date.now() - f.at > 600000) throw new Http(400, 'Connexion expirée. Recommence depuis MayouWave.');
    const once = randomBytes(24).toString('base64url');
    codes.set(once, { userId: await oauthDone(f.provider, code), challenge: f.challenge, at: Date.now() });
    page(res, 'Connexion réussie', '<p>Tu peux revenir dans MayouWave.</p>', `mayouwave://auth?code=${once}`);
    return undefined;
  });
  on('POST', '/v1/auth/exchange', async ({ req }) => {
    const b = await body(req, z.object({ code: z.string().max(100), verifier: z.string().min(43).max(128) }));
    const c = codes.get(b.code);
    codes.delete(b.code);
    if (!c || Date.now() - c.at > 300000 || createHash('sha256').update(b.verifier).digest('base64url') !== c.challenge) throw new Http(400, 'Code de connexion invalide.');
    const u = (await db.query<User>('SELECT * FROM users WHERE id=$1', [c.userId]))[0]!;
    return { token: await session(u.id), profile: await profile(u, u) };
  });
  on('POST', '/v1/auth/logout', async ({ req }) => { const t = bearer(req); if (t) await db.query('DELETE FROM sessions WHERE token_hash=$1', [sha(t)]); return { ok: true }; });

  on('GET', '/v1/me', async ({ req }) => { const u = await need(req); return profile(u, u); });
  on('PATCH', '/v1/me', async ({ req }) => {
    const u = await need(req);
    const b = await body(req, z.object({ displayName: z.string().trim().min(1).max(40), bio: z.string().max(400), color: z.string().regex(/^#[0-9a-f]{6}$/i), frame: z.enum(['none', 'oreilles', 'neon', 'vinyle', 'etoiles']), isPrivate: z.boolean(), modules: z.array(moduleS).max(16).refine(noPath, 'Un module contient un chemin local.') }).partial());
    const col = { displayName: 'display_name', bio: 'bio', color: 'color', frame: 'frame', isPrivate: 'is_private', modules: 'modules' } as const;
    for (const [k, v] of Object.entries(b)) await db.query(`UPDATE users SET ${col[k as keyof typeof col]}=$1 WHERE id=$2`, [k === 'modules' ? JSON.stringify(v) : v, u.id]);
    const n = (await db.query<User>('SELECT * FROM users WHERE id=$1', [u.id]))[0]!;
    return profile(n, n);
  });
  on('PUT', '/v1/me/now', async ({ req }) => { const u = await need(req); const b = await body(req, z.object({ title: z.string().max(300), artist: z.string().max(300) }).nullable()); await db.query('UPDATE users SET now_playing=$1, now_at=$2 WHERE id=$3', [b ? JSON.stringify(b) : null, Date.now(), u.id]); return { ok: true }; });
  on('PUT', '/v1/me/image/:kind', async ({ req, p }) => {
    const u = await need(req), kind = p[0];
    if (kind !== 'avatar' && kind !== 'banner') throw new Http(404, 'Inconnu.');
    limit(`img:${u.id}`, 60, 3600000);
    const d = await raw(req, kind === 'avatar' ? 16 * 1024 * 1024 : 32 * 1024 * 1024);
    const mime = d.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'image/png' : d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff ? 'image/jpeg' : /^GIF8[79]a/.test(d.toString('latin1', 0, 6)) ? 'image/gif' : d.toString('latin1', 0, 4) === 'RIFF' && d.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : null;
    if (!mime) throw new Http(415, 'Image PNG, JPEG, GIF ou WebP attendue.');
    const id = randomUUID();
    await db.query('DELETE FROM images WHERE user_id=$1 AND kind=$2', [u.id, kind]);
    await db.query('INSERT INTO images(id,user_id,kind,mime,data,created_at) VALUES($1,$2,$3,$4,$5,$6)', [id, u.id, kind, mime, d, Date.now()]);
    await db.query(`UPDATE users SET ${kind}=$1 WHERE id=$2`, [id, u.id]);
    return { id };
  });
  on('GET', '/v1/images/:id', async ({ p, res }) => {
    if (!z.string().uuid().safeParse(p[0]).success) throw new Http(404, 'Image introuvable.');
    const i = (await db.query<{ mime: string; data: Uint8Array }>('SELECT mime, data FROM images WHERE id=$1', [p[0]]))[0];
    if (!i) throw new Http(404, 'Image introuvable.');
    res.writeHead(200, { 'content-type': i.mime, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" }).end(Buffer.from(i.data));
    return undefined;
  });
  on('DELETE', '/v1/me', async ({ req }) => {
    const u = await need(req), b = await body(req, z.object({ password: z.string().max(200).default('') }));
    if (u.password && !(await checkPassword(b.password, u.password))) throw new Http(403, 'Mot de passe incorrect.');
    await db.query('DELETE FROM users WHERE id=$1', [u.id]);
    return { ok: true };
  });
  on('GET', '/v1/profiles/:u', async ({ req, p }) => { const me = await userByToken(bearer(req)); return profile(me, await find(p[0]!, me)); });
  on('GET', '/v1/friends', async ({ req }) => {
    const me = await need(req);
    const rows = await db.query<User>('SELECT u.* FROM friendships f JOIN users u ON u.id = CASE WHEN f.a=$1 THEN f.b ELSE f.a END WHERE f.a=$1 OR f.b=$1 ORDER BY u.display_name', [me.id]);
    return Promise.all(rows.map((u) => profile(me, u)));
  });
  on('POST', '/v1/friends', async ({ req }) => {
    const me = await need(req);
    limit(`friend:${me.id}`, 60, 3600000);
    const b = await body(req, z.object({ username: z.string().max(30), action: z.enum(['request', 'accept', 'remove', 'block', 'unblock']) }));
    const u = b.action === 'unblock' ? (await db.query<User>('SELECT * FROM users WHERE username=$1', [b.username.toLowerCase()]))[0] : await find(b.username, me);
    if (!u) throw new Http(404, 'Profil introuvable.');
    if (u.id === me.id) throw new Http(400, 'C’est ton propre profil.');
    const both = [me.id, u.id];
    if (b.action === 'request') {
      if ((await relation(me, u)) === 'pending_in') await db.query("UPDATE friendships SET status='accepted' WHERE a=$2 AND b=$1", both);
      else if ((await relation(me, u)) === 'none') await db.query("INSERT INTO friendships(a,b,status,created_at) VALUES($1,$2,'pending',$3) ON CONFLICT DO NOTHING", [...both, Date.now()]);
    } else if (b.action === 'accept') await db.query("UPDATE friendships SET status='accepted' WHERE a=$2 AND b=$1 AND status='pending'", both);
    else if (b.action === 'remove' || b.action === 'block') { await db.query('DELETE FROM friendships WHERE (a=$1 AND b=$2) OR (a=$2 AND b=$1)', both); if (b.action === 'block') await db.query('INSERT INTO blocks(a,b) VALUES($1,$2) ON CONFLICT DO NOTHING', both); } else await db.query('DELETE FROM blocks WHERE a=$1 AND b=$2', both);
    return profile(me, u);
  });

  on('POST', '/v1/shares', async ({ req }) => {
    const me = await userByToken(bearer(req));
    limit(`share:${ip(req)}`, 60, 3600000);
    const b = await body(req, shareS.refine(noPath, 'Un lien partagé ne peut pas contenir de chemin local.'), 2 * 1024 * 1024);
    const id = randomBytes(8).toString('base64url');
    await db.query('INSERT INTO shares(id,user_id,kind,data,created_at) VALUES($1,$2,$3,$4,$5)', [id, me?.id ?? null, b.kind, JSON.stringify(b.data), Date.now()]);
    return { id, url: `${cfg.publicUrl}/s/${id}` };
  });
  const share = async (id: string) => { const s = (await db.query<{ kind: string; data: z.infer<typeof shareS>['data'] }>('SELECT kind, data FROM shares WHERE id=$1', [id]))[0]; if (!s) throw new Http(404, 'Ce lien n’existe plus.'); return s; };
  on('GET', '/v1/shares/:id', async ({ p }) => share(p[0]!));
  on('GET', '/s/:id', async ({ p, res }) => {
    const s = await share(p[0]!), d = s.data;
    page(res, d.title, `<p>${esc(d.subtitle)}</p>${d.tracks.length ? `<ol>${d.tracks.slice(0, 100).map((t) => `<li>${esc(t.title)} <span>${esc(t.artist)}</span></li>`).join('')}</ol>` : ''}${d.url ? `<p><a href="${esc(d.url)}" rel="noopener noreferrer">Voir la source d’origine</a></p>` : ''}`, `mayouwave://share/${p[0]!}`, d.image);
    return undefined;
  });
  on('GET', '/r/:code', async ({ p, res }) => { const r = hub.peek(p[0]!); if (!r) throw new Http(404, 'Ce salon n’existe plus ou son lien a été révoqué.'); page(res, r.name, `<p>Salon d’écoute · ${r.members} en ligne</p>`, `mayouwave://room/${encodeURIComponent(p[0]!)}`); return undefined; });
  on('GET', '/u/:u', async ({ p, res }) => { const u = await profile(null, await find(p[0]!, null)); page(res, u.displayName, `<p>@${esc(u.username)}</p><p>${esc(u.bio)}</p>`, `mayouwave://profile/${encodeURIComponent(u.username)}`); return undefined; });
  on('POST', '/v1/rooms', async ({ req }) => { const me = await need(req); const b = await body(req, z.object({ name: z.string().trim().min(1).max(60) })); try { const code = hub.create(b.name, me); return { code, url: `${cfg.publicUrl}/r/${code}` }; } catch (e) { throw new Http(429, (e as Error).message); } });

  /* Dernière écriture gagnante ; la version écrasée est renvoyée pour être conservée en copie. */
  on('POST', '/v1/sync', async ({ req }) => {
    const me = await need(req), b = await body(req, syncS.refine((x) => noPath(x.changes), 'La synchronisation ne transmet aucun chemin local.'), 16 * 1024 * 1024);
    const conflicts: unknown[] = [], mine = new Set<string>();
    for (const c of b.changes) {
      const cur = (await db.query<{ updated_at: number; rev: number; deleted: boolean; data: unknown }>('SELECT updated_at, rev, deleted, data FROM sync_docs WHERE user_id=$1 AND kind=$2 AND id=$3', [me.id, c.kind, c.id]))[0];
      if (cur && Number(cur.rev) > b.since && c.kind === 'playlist' && !cur.deleted && !c.deleted && JSON.stringify(cur.data) !== JSON.stringify(c.data)) conflicts.push({ kind: c.kind, id: c.id, data: Number(cur.updated_at) > c.updatedAt ? c.data : cur.data, kept: Number(cur.updated_at) > c.updatedAt ? 'server' : 'client' });
      if (cur && Number(cur.updated_at) > c.updatedAt) continue;
      await db.query(`INSERT INTO sync_docs(user_id,kind,id,updated_at,deleted,data,rev) VALUES($1,$2,$3,$4,$5,$6,nextval('sync_rev')) ON CONFLICT(user_id,kind,id) DO UPDATE SET updated_at=EXCLUDED.updated_at, deleted=EXCLUDED.deleted, data=EXCLUDED.data, rev=EXCLUDED.rev`, [me.id, c.kind, c.id, Math.round(c.updatedAt), c.deleted, JSON.stringify(c.data ?? null)]);
      mine.add(`${c.kind}:${c.id}`);
    }
    const rows = await db.query<{ kind: string; id: string; updated_at: number; deleted: boolean; data: unknown; rev: number }>('SELECT kind,id,updated_at,deleted,data,rev FROM sync_docs WHERE user_id=$1 AND rev>$2 ORDER BY rev LIMIT 20000', [me.id, b.since]);
    return { rev: rows.reduce((a, r) => Math.max(a, Number(r.rev)), b.since), changes: rows.filter((r) => !mine.has(`${r.kind}:${r.id}`)).map((r) => ({ kind: r.kind, id: r.id, updatedAt: Number(r.updated_at), deleted: r.deleted, data: r.data })), conflicts };
  });

  /** Page web de repli : sans script, seul un lien « Ouvrir dans MayouWave ». */
  function page(res: ServerResponse, title: string, html: string, deep: string, image?: string | null): void {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
    res.end(`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} — MayouWave</title><meta property="og:title" content="${esc(title)}"><style>body{margin:0;background:#0b0514;color:#f6f1fc;font:16px/1.55 system-ui,sans-serif;display:grid;place-items:center;min-height:100vh}main{width:min(560px,88vw);padding:40px 0}img{width:160px;border-radius:12px}h1{font-size:32px;line-height:1.15;margin:20px 0 4px}p,span{color:#b9adc9}ol{padding-left:22px;max-height:50vh;overflow:auto}li{margin:6px 0}span{margin-left:8px}a{color:#cb9cff}.o{display:inline-block;margin-top:20px;background:#9900ff;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:600}</style><main>${image ? `<img src="${esc(image)}" alt="">` : ''}<h1>${esc(title)}</h1>${html}<a class="o" href="${esc(deep)}">Ouvrir dans MayouWave</a></main></html>`);
  }

  const server = http.createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://x');
      try {
        limit(`all:${ip(req)}`, 1200, 60000);
        for (const [m, re, h] of routes) {
          const p = m === req.method ? re.exec(url.pathname) : null;
          if (!p) continue;
          const out = await h({ req, res, url, p: p.slice(1).map(decodeURIComponent) });
          if (out !== undefined) res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(JSON.stringify(out));
          return;
        }
        throw new Http(404, 'Adresse inconnue.');
      } catch (e) {
        const x = e instanceof Http ? e : new Http(500, 'Erreur du serveur.');
        if (!(e instanceof Http)) console.error(e);
        if (!res.headersSent) res.writeHead(x.status, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: x.message }));
      }
    })();
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on('upgrade', (req, sock, head) => { if (new URL(req.url ?? '/', 'http://x').pathname !== '/v1/ws') { sock.destroy(); return; } wss.handleUpgrade(req, sock, head, (ws) => attach(ws, ip(req))); });
  function attach(ws: WebSocket, from: string): void {
    let at: { room: Room; me: Member } | null = null, alive = true, busy = false;
    const beat = setInterval(() => { if (!alive) { ws.terminate(); return; } alive = false; ws.ping(); }, 15000);
    const greet = setTimeout(() => { if (!at) ws.close(4000, 'timeout'); }, 10000);
    ws.on('pong', () => { alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => { clearInterval(beat); clearTimeout(greet); if (at) hub.drop(at.room, at.me, ws); });
    ws.on('message', (data) => {
      const recv = Date.now();
      void (async () => {
        let j: unknown;
        try { j = JSON.parse(String(data)); } catch { ws.close(1003); return; }
        const r = clientMessage.safeParse(j);
        if (!r.success) { ws.send(JSON.stringify({ t: 'error', message: 'Message invalide.' })); return; }
        const m = r.data;
        if (m.t === 'ping') { ws.send(JSON.stringify({ t: 'pong', t0: m.t0, ts: recv })); return; }
        if (m.t === 'hello') {
          if (at || busy) return;
          busy = true;
          try { limit(`ws:${from}`, 240, 60000); } catch (e) { ws.send(JSON.stringify({ t: 'refused', message: (e as Error).message })); ws.close(4029); return; }
          const u = await userByToken(m.token);
          if (!u && !m.guest) { ws.send(JSON.stringify({ t: 'refused', message: 'Indique un nom pour rejoindre le salon.' })); ws.close(4001); return; }
          const res = hub.join(ws, m.code, u ? { userId: u.id, name: u.display_name, avatar: u.avatar, color: u.color } : { userId: null, name: m.guest!, avatar: null, color: '#CB9CFF' }, m.resume);
          if (typeof res === 'string') { ws.send(JSON.stringify({ t: 'refused', message: res })); ws.close(4004); return; }
          at = res;
          return;
        }
        if (!at || at.me.ws !== ws) return;
        if (m.t === 'avail') hub.avail(at.room, at.me, m.status);
        else if (m.t === 'leave') { hub.drop(at.room, at.me, ws, true); at = null; ws.close(1000); } else if (m.t === 'cmd') { const err = hub.command(at.room, at.me, m.cmd); if (err) ws.send(JSON.stringify({ t: 'error', message: err })); }
      })().catch((e: unknown) => { console.error(e); ws.close(1011); });
    });
  }
  return { server, hub, close: () => new Promise<void>((r) => { hub.close(); for (const c of wss.clients) c.terminate(); server.close(() => r()); server.closeAllConnections(); }) };
}
