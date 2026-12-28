import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createApp } from '../../server/src/app';
import { openStore } from '../../server/src/db';

let app: ReturnType<typeof createApp>, store: Awaited<ReturnType<typeof openStore>>, base = '';
beforeAll(async () => { store = await openStore({ dataDir: 'memory://', migrations: path.resolve('server/migrations') } as never); app = createApp(store, { publicUrl: 'http://localhost' } as never); await new Promise<void>((r) => app.server.listen(0, '127.0.0.1', () => r())); base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`; }, 40000);
afterAll(async () => { await app.close(); await store.close(); });
const call = async (method: string, p: string, body?: unknown, token?: string) => { const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: (await r.json().catch(() => null)) as any }; };
const user = async (n: string) => (await call('POST', '/v1/auth/register', { email: `${n}@test.invalid`, password: 'motdepasse-de-test', username: n })).body.token as string;
class Client {
  state: any = null; me = ''; resume = ''; errors: string[] = []; reactions = 0; closed = 0; ws: WebSocket;
  constructor(hello: object) { this.ws = new WebSocket(`${base.replace('http', 'ws')}/v1/ws`); this.ws.on('open', () => this.ws.send(JSON.stringify({ t: 'hello', ...hello }))); this.ws.on('close', (c) => { this.closed = c; }); this.ws.on('message', (d) => { const m = JSON.parse(String(d)); if (m.t === 'welcome') { this.me = m.me; this.resume = m.resume; } else if (m.t === 'state') this.state = m.room; else if (m.t === 'reaction') this.reactions++; else if (m.t === 'error' || m.message) this.errors.push(m.message); }); }
  cmd(cmd: object) { this.ws.send(JSON.stringify({ t: 'cmd', cmd })); }
}
const until = async (f: () => unknown, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await new Promise((r) => setTimeout(r, 15)); } return false; };
const T = { key: 'audius:1', title: 'T', artist: 'A', durationMs: 200000, isrc: null, provider: 'audius', providerId: '1', version: 'studio', artwork: null };

describe('service social', () => {
  it('compte, connexion et secrets', async () => {
    const t = await user('alice'); expect(t).toBeTruthy(); expect((await call('GET', '/v1/me')).status).toBe(401); expect((await call('GET', '/v1/me', undefined, 'faux')).status).toBe(401);
    expect((await call('POST', '/v1/auth/login', { email: 'alice@test.invalid', password: 'mauvais-mot' })).status).toBe(401); const u = (await store.query<any>('SELECT password FROM users'))[0]; expect(u.password).not.toContain('motdepasse');
    expect((await store.query<any>('SELECT * FROM sessions')).some((s) => JSON.stringify(s).includes(t))).toBe(false);
  });
  it('visibilité des profils, amis et blocage vérifiés côté serveur', async () => {
    const [a, b] = [(await call('POST', '/v1/auth/login', { email: 'alice@test.invalid', password: 'motdepasse-de-test' })).body.token, await user('bruno')];
    await call('PATCH', '/v1/me', { bio: 'ma bio', isPrivate: true, modules: [{ id: 'm1', type: 'text', visibility: 'friends', data: 'pour amis' }, { id: 'm2', type: 'text', visibility: 'private', data: 'secret' }] }, a);
    let p = (await call('GET', '/v1/profiles/alice', undefined, b)).body; expect(JSON.stringify(p)).not.toContain('pour amis'); expect(JSON.stringify(p)).not.toContain('secret'); expect(JSON.stringify(p)).not.toContain('test.invalid');
    await call('POST', '/v1/friends', { username: 'alice', action: 'request' }, b); await call('POST', '/v1/friends', { username: 'bruno', action: 'accept' }, a); p = (await call('GET', '/v1/profiles/alice', undefined, b)).body; expect(p.relation).toBe('friend'); expect(JSON.stringify(p)).toContain('pour amis'); expect(JSON.stringify(p)).not.toContain('secret');
    await call('POST', '/v1/friends', { username: 'bruno', action: 'block' }, a); expect((await call('GET', '/v1/profiles/alice', undefined, b)).status).toBe(404);
  });
  it('ne laisse passer ni chemin local ni image déguisée', async () => {
    const t = await user('carla'); expect((await call('POST', '/v1/shares', { kind: 'track', data: { title: 'x', subtitle: 'C:\\Users\\moi\\a.mp3', url: null, image: null, ref: null, tracks: [] } }, t)).status).toBeGreaterThanOrEqual(400);
    const r = await fetch(`${base}/v1/me/image/avatar`, { method: 'PUT', headers: { authorization: `Bearer ${t}` }, body: '<svg onload=alert(1)>' }); expect(r.status).toBe(415);
    const ok = await call('POST', '/v1/shares', { kind: 'track', data: { title: '<script>x</script>', subtitle: 'A', url: null, image: null, ref: null, tracks: [] } }, t); expect(ok.status).toBe(200); const html = await (await fetch(`${base}/s/${ok.body.id}`)).text(); expect(html).not.toContain('<script>');
  });
  it('synchronisation : dernière écriture gagnante et conflit renvoyé', async () => {
    const t = (await call('POST', '/v1/auth/login', { email: 'carla@test.invalid', password: 'motdepasse-de-test' })).body.token, doc = (n: string, at: number) => ({ since: 0, changes: [{ kind: 'playlist', id: 'p1', updatedAt: at, deleted: false, data: { name: n } }] });
    await call('POST', '/v1/sync', doc('A', 1000), t); const r = (await call('POST', '/v1/sync', doc('B', 500), t)).body; expect(r.conflicts).toHaveLength(1); expect(r.changes[0].data.name).toBe('A');
  });
  it('salon : permissions, votes, transfert et reprise', async () => {
    const t = await user('hugo'), code = (await call('POST', '/v1/rooms', { name: 'Test' }, t)).body.code; const h = new Client({ code, token: t }); expect(await until(() => h.state)).toBe(true); const g = new Client({ code, guest: 'Invité' }); expect(await until(() => g.state?.members.length === 2)).toBe(true);
    h.cmd({ type: 'track', track: T }); expect(await until(() => g.state.playback.playing)).toBe(true); const s0 = g.state.seq; g.cmd({ type: 'pause' }); g.cmd({ type: 'track', track: { ...T, key: 'x' } }); g.cmd({ type: 'role', member: g.me, role: 'host' }); expect(await until(() => g.errors.length >= 3)).toBe(true); expect(g.state.seq).toBe(s0); expect(g.state.playback.playing).toBe(true);
    g.cmd({ type: 'suggest', track: { ...T, key: 'audius:2', providerId: '2' } }); expect(await until(() => h.state.queue.length === 1)).toBe(true); expect(h.state.queue[0].suggested).toBe(true);
    const old = g.me; g.ws.terminate(); expect(await until(() => h.state.members.find((m: any) => m.id === old)?.online === false)).toBe(true); const g2 = new Client({ code, guest: 'Invité', resume: g.resume }); expect(await until(() => g2.me === old)).toBe(true);
    h.ws.send(JSON.stringify({ t: 'leave' })); expect(await until(() => g2.state.members.length === 1 && g2.state.members[0].role === 'host')).toBe(true); g2.ws.close();
  });
  it('charge simulée : 50 invités, une commande de l’hôte atteint tout le monde', async () => {
    const t = (await call('POST', '/v1/auth/login', { email: 'hugo@test.invalid', password: 'motdepasse-de-test' })).body.token, code = (await call('POST', '/v1/rooms', { name: 'Charge' }, t)).body.code, h = new Client({ code, token: t }); await until(() => h.state);
    const gs: Client[] = []; for (let i = 0; i < 50; i++) { gs.push(new Client({ code, guest: `G${i}` })); if (i % 10 === 9) await new Promise((r) => setTimeout(r, 30)); }
    expect(await until(() => gs.every((g) => g.state?.members.length === 51), 9000)).toBe(true); const extra = new Client({ code, guest: 'trop' }); expect(await until(() => extra.closed || extra.errors.length)).toBe(true);
    const t0 = performance.now(); h.cmd({ type: 'track', track: T }); expect(await until(() => gs.every((g) => g.state.playback.track))).toBe(true); const ms = performance.now() - t0; console.log(`[mesure] 50 invités simulés servis en ${ms.toFixed(0)} ms`); expect(ms).toBeLessThan(600);
    for (const g of [h, ...gs]) g.ws.close();
  });
});
