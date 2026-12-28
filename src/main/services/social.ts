import { EventEmitter } from 'node:events';
import { createHash, randomBytes } from 'node:crypto';
import WebSocket from 'ws';
import type { ImportedTrack, Playlist, PlaylistEntry, Profile, RoomState, RoomTrack, SocialStatus, Track } from '@shared/types';
import { matchTrack } from '@shared/text';
import type { Db } from '../db';
import type { Library } from '../library';
import type { GatedCommand, Player } from '../player';
import type { Provider } from '../providers/types';
import type { Collection } from './collection';
import type { Secrets } from './secrets';

type Events = { status: [SocialStatus]; reaction: [{ from: string; color: string; sticker: string }]; notice: [string] };
const shareArt = (a: string | null): string | null => (a?.startsWith('mayou://art/r/') ? a : null);
const publicArt = (a: string | null): string | null => { const k = shareArt(a)?.slice('mayou://art/r/'.length); return k ? Buffer.from(k, 'base64url').toString('utf8') : null; };
export const toRoomTrack = (t: Track): RoomTrack => { const local = t.provider === 'local' || t.provider === 'url'; return { key: local ? `m:${createHash('sha1').update(`${t.title}|${t.artist}|${Math.round(t.durationMs / 2000)}`).digest('hex').slice(0, 16)}` : t.id, title: t.title, artist: t.artist, durationMs: t.durationMs, isrc: t.isrc ?? null, provider: local ? 'local' : t.provider, providerId: local ? null : t.providerId, version: t.version, artwork: local ? null : shareArt(t.artwork) }; };

export class Social extends EventEmitter<Events> {
  private me: Profile | null = null;
  private reachable = false;
  private error: string | null = null;
  private room: RoomState | null = null;
  private meId: string | null = null;
  private resume: string | null = null;
  private code: string | null = null;
  private guest: string | undefined;
  private ws: WebSocket | null = null;
  private timers: NodeJS.Timeout[] = [];
  private samples: { rtt: number; off: number }[] = [];
  private drift: number | null = null;
  /** Jusqu'à cet instant, un démarrage tardif est rattrapé d'un coup plutôt qu'en douceur. */
  private settle = 0;
  private appliedSeq = -1;
  private loadedKey: string | null = null;
  private reconnects = 0;
  private verifier: string | null = null;
  private corrected = 0;

  constructor(private db: Db, private lib: Library, private player: Player, private col: Collection, private providers: Map<string, Provider>, private secrets: Secrets, private server: () => string) { super(); }

  status(): SocialStatus { return { configured: !!this.server(), reachable: this.reachable, me: this.me, room: this.room, rttMs: this.best()?.rtt ?? null, driftMs: this.drift, error: this.error }; }
  get memberId(): string | null { return this.meId; }
  private emitStatus(): void { this.emit('status', this.status()); }
  private base(): string {
    const s = this.server().trim().replace(/\/+$/, '');
    if (!s) throw new Error('Aucun serveur MayouWave n’est configuré. Ajoute son adresse dans Réglages › Social.');
    const u = new URL(s);
    if (u.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) throw new Error('Le serveur doit être en HTTPS, sauf sur cet ordinateur.');
    return s;
  }
  async api<T>(method: string, path: string, body?: unknown, type = 'application/json'): Promise<T> {
    const url = this.base() + path, tok = this.secrets.get('social');
    let r: Response;
    try { r = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(15000), headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(body !== undefined ? { 'content-type': type } : {}) }, ...(body !== undefined ? { body: type === 'application/json' ? JSON.stringify(body) : (body as Uint8Array<ArrayBuffer>) } : {}) }); } catch { this.reachable = false; throw new Error('Le serveur MayouWave est injoignable. Le lecteur continue de fonctionner sans lui.'); }
    this.reachable = true;
    const j = (await r.json().catch(() => ({}))) as T & { error?: string };
    if (!r.ok) { if (r.status === 401 && tok) { this.secrets.set('social', null); this.me = null; this.emitStatus(); } throw new Error(j.error ?? `Erreur ${r.status}`); }
    return j;
  }
  async refresh(): Promise<SocialStatus> {
    if (this.server()) { this.error = null; try { if (this.secrets.get('social')) this.me = await this.api<Profile>('GET', '/v1/me'); else await this.api('GET', '/v1/config'); } catch (e) { this.error = (e as Error).message; } }
    this.emitStatus();
    return this.status();
  }
  async auth(mode: 'login' | 'register', p: { email: string; password: string; username?: string | undefined }): Promise<void> { const r = await this.api<{ token: string; profile: Profile }>('POST', `/v1/auth/${mode}`, p); this.secrets.set('social', r.token); this.me = r.profile; this.error = null; this.emitStatus(); }
  oauthUrl(p: 'google' | 'discord'): string { this.verifier = randomBytes(48).toString('base64url'); return `${this.base()}/v1/auth/${p}/start?challenge=${createHash('sha256').update(this.verifier).digest('base64url')}`; }
  async oauthFinish(code: string): Promise<void> { if (!this.verifier) return; const v = this.verifier; this.verifier = null; const r = await this.api<{ token: string; profile: Profile }>('POST', '/v1/auth/exchange', { code, verifier: v }); this.secrets.set('social', r.token); this.me = r.profile; this.emitStatus(); }
  async logout(): Promise<void> { await this.api('POST', '/v1/auth/logout').catch(() => {}); this.leave(); this.secrets.set('social', null); this.db.run('DELETE FROM kv WHERE key=?', 'syncState'); this.me = null; this.emitStatus(); }
  async remove(password: string): Promise<void> { await this.api('DELETE', '/v1/me', { password }); this.leave(); this.secrets.set('social', null); this.me = null; this.emitStatus(); }
  async updateProfile(p: unknown): Promise<Profile> { this.me = await this.api<Profile>('PATCH', '/v1/me', p); this.emitStatus(); return this.me; }
  async upload(kind: 'avatar' | 'banner', data: Uint8Array): Promise<void> { await this.api('PUT', `/v1/me/image/${kind}`, data, 'application/octet-stream'); await this.refresh(); }
  async image(id: string): Promise<{ data: Uint8Array; type: string } | null> {
    if (!/^[0-9a-f-]{36}$/.test(id)) return null;
    try { const r = await fetch(`${this.base()}/v1/images/${id}`, { redirect: 'error', signal: AbortSignal.timeout(15000) }); const type = r.headers.get('content-type') ?? ''; return r.ok && /^image\/(png|jpeg|gif|webp)$/.test(type) ? { data: new Uint8Array(await r.arrayBuffer()), type } : null; } catch { return null; }
  }
  nowPlaying(t: Track | null): void { if (this.me) void this.api('PUT', '/v1/me/now', t ? { title: t.title, artist: t.artist } : null).catch(() => {}); }

  /* ---------- Partage ---------- */
  async share(kind: 'track' | 'album' | 'playlist' | 'profile' | 'room', id: string): Promise<string> {
    if (kind === 'room') { if (!this.room) throw new Error('Tu n’es dans aucun salon.'); return `${this.base()}/r/${this.room.code}`; }
    if (kind === 'profile') return `${this.base()}/u/${encodeURIComponent(id)}`;
    const tracks = (l: Track[]) => l.map((t) => ({ title: t.title, artist: t.artist, durationMs: t.durationMs, isrc: t.isrc ?? null, url: t.provider === 'local' || t.provider === 'url' ? null : (t.externalUrl ?? null) }));
    let data: unknown;
    if (kind === 'track') {
      const t = this.db.track(id);
      if (!t) throw new Error('Titre introuvable.');
      const own = t.provider === 'local' || t.provider === 'url';
      if (!this.server()) { if (!own && t.externalUrl) return t.externalUrl; throw new Error('Un fichier local n’a pas de lien public. Configure un serveur MayouWave pour partager sa fiche.'); }
      data = { title: t.title, subtitle: t.artist, url: own ? null : (t.externalUrl ?? null), image: publicArt(t.artwork), ref: own ? null : t.id, tracks: tracks([t]) };
    } else if (kind === 'playlist') {
      const p = this.col.playlist(id);
      if (!p) throw new Error('Playlist introuvable.');
      const e = this.col.entries(id);
      data = { title: p.name, subtitle: `Playlist · ${p.count} titres`, url: null, image: publicArt(p.covers[0] ?? null), ref: null, tracks: e.slice(0, 1000).map((x) => (x.track ? tracks([x.track])[0] : { title: x.raw!.title, artist: x.raw!.artist, durationMs: x.raw!.durationMs ?? 0, isrc: x.raw!.isrc ?? null, url: null })) };
    } else {
      const [pr, ...rest] = id.split(':');
      const a = pr === 'local' ? null : await this.providers.get(pr!)?.album?.(rest.join(':'));
      if (!a) throw new Error('Les albums locaux se partagent sous forme de playlist.');
      if (!this.server() && a.externalUrl) return a.externalUrl;
      data = { title: a.title, subtitle: a.artist, url: a.externalUrl ?? null, image: publicArt(a.artwork), ref: a.key, tracks: tracks(a.tracks.slice(0, 1000)) };
    }
    return (await this.api<{ url: string }>('POST', '/v1/shares', { kind, data })).url;
  }
  getShare(id: string): Promise<{ kind: string; data: { title: string; ref: string | null; tracks: ImportedTrack[] } }> { return this.api('GET', `/v1/shares/${encodeURIComponent(id)}`); }

  /* ---------- Synchronisation facultative ---------- */
  async sync(): Promise<{ sent: number; received: number; conflicts: number }> {
    if (!this.me) throw new Error('Connecte-toi pour synchroniser ta bibliothèque.');
    const st = this.db.kvGet<{ rev: number; at: number; user: string }>('syncState');
    const from = st?.user === this.me.id ? st : { rev: 0, at: 0 }, began = Date.now();
    const slim = (t: Track) => { const { liked: _l, addedAt: _a, missing: _m, ...x } = t; return { ...x, ...(t.provider === 'local' ? { artwork: null } : {}) }; };
    const changes: { kind: string; id: string; updatedAt: number; deleted: boolean; data: unknown }[] = [];
    for (const p of this.col.playlists()) if (p.updatedAt > from.at) changes.push({ kind: 'playlist', id: p.id, updatedAt: p.updatedAt, deleted: false, data: { name: p.name, description: p.description, kind: p.kind, rules: p.rules, pinned: p.pinned, items: p.kind === 'smart' ? [] : this.col.entries(p.id).map((e: PlaylistEntry) => ({ track: e.track && slim(e.track), raw: e.raw && { ...e.raw, path: null }, match: e.match, addedAt: e.addedAt })) } });
    for (const l of this.db.all<{ track_id: string; added_at: number }>('SELECT * FROM likes WHERE added_at>?', from.at)) { const t = this.db.track(l.track_id); if (t) changes.push({ kind: 'like', id: t.id, updatedAt: l.added_at, deleted: false, data: slim(t) }); }
    for (const d of this.db.all<{ kind: string; id: string; at: number }>('SELECT * FROM deletions WHERE at>?', from.at)) changes.push({ kind: d.kind, id: d.id, updatedAt: d.at, deleted: true, data: null });
    const r = await this.api<{ rev: number; changes: { kind: string; id: string; updatedAt: number; deleted: boolean; data: unknown }[]; conflicts: { kind: string; id: string; data: unknown }[] }>('POST', '/v1/sync', { since: from.rev, changes });
    this.db.tx(() => {
      for (const c of r.changes) this.applyRemote(c.kind, c.id, c.updatedAt, c.deleted, c.data);
      for (const c of r.conflicts) this.applyRemote(c.kind, `${c.id.slice(0, 36)}-${Date.now().toString(36)}`, Date.now(), false, { ...(c.data as object), name: `${(c.data as Playlist).name} (autre version)` });
      this.db.kvSet('syncState', { rev: r.rev, at: began, user: this.me!.id });
    });
    this.col.onChange();
    return { sent: changes.length, received: r.changes.length, conflicts: r.conflicts.length };
  }
  private applyRemote(kind: string, id: string, at: number, deleted: boolean, data: unknown): void {
    const keep = (t: Track) => { if (!this.db.get('SELECT 1 FROM tracks WHERE id=?', t.id)) { this.db.upsertTrack({ ...t, addedAt: at }); if (t.provider === 'local') this.db.run('UPDATE tracks SET missing=1 WHERE id=?', t.id); } };
    if (kind === 'like') { if (deleted) this.db.run('DELETE FROM likes WHERE track_id=?', id); else { keep(data as Track); this.db.run('INSERT OR IGNORE INTO likes(track_id,added_at) VALUES(?,?)', id, at); } return; }
    if (kind !== 'playlist') return;
    if (deleted) { this.db.run('DELETE FROM playlists WHERE id=?', id); return; }
    const d = data as { name: string; description: string; kind: string; rules: unknown; pinned: boolean; items: { track: Track | null; raw: ImportedTrack | null; match: string; addedAt: number }[] };
    this.db.run('INSERT INTO playlists(id,name,description,kind,rules,pinned,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,rules=excluded.rules,pinned=excluded.pinned,updated_at=excluded.updated_at', id, String(d.name), String(d.description ?? ''), d.kind === 'smart' ? 'smart' : 'manual', d.rules ? JSON.stringify(d.rules) : null, d.pinned ? 1 : 0, at, at, at);
    this.db.run('DELETE FROM playlist_items WHERE playlist_id=?', id);
    d.items.forEach((i, n) => { if (i.track) keep(i.track); this.db.run('INSERT INTO playlist_items(id,playlist_id,position,track_id,raw,match,added_at) VALUES(lower(hex(randomblob(16))),?,?,?,?,?,?)', id, (n + 1) * 1000, i.track?.id ?? null, i.raw ? JSON.stringify(i.raw) : null, i.match, i.addedAt); });
  }

  /* ---------- Salons ---------- */
  async createRoom(name: string): Promise<string> { const r = await this.api<{ code: string }>('POST', '/v1/rooms', { name }); await this.join(r.code); const t = this.player.snapshot().item?.track; if (t && !t.live) this.cmd({ type: 'track', track: toRoomTrack(t), positionMs: this.player.position() }); return r.code; }
  join(input: string, guest?: string): Promise<void> {
    const code = /(?:\/r\/|room\/)?([\w-]{8,64})\/?$/.exec(input.trim())?.[1];
    if (!code) return Promise.reject(new Error('Code de salon invalide.'));
    this.leave();
    this.code = code; this.guest = guest; this.reconnects = 0;
    return this.connect();
  }
  private connect(): Promise<void> {
    return new Promise((ok, ko) => {
      const ws = new WebSocket(`${this.base().replace(/^http/, 'ws')}/v1/ws`, { handshakeTimeout: 10000, maxPayload: 4 * 1024 * 1024 });
      this.ws = ws;
      let joined = false;
      ws.on('open', () => { ws.send(JSON.stringify({ t: 'hello', code: this.code, token: this.secrets.get('social') ?? undefined, guest: this.me ? undefined : (this.guest ?? 'Invité'), resume: this.resume ?? undefined })); this.samples = []; for (let i = 0; i < 6; i++) setTimeout(() => this.ping(ws), i * 120); });
      ws.on('message', (d) => {
        const m = JSON.parse(String(d)) as { t: string } & Record<string, unknown>;
        if (m.t === 'welcome') { joined = true; this.reconnects = 0; this.meId = m['me'] as string; this.resume = m['resume'] as string; this.timers.push(setInterval(() => this.ping(ws), 4000), setInterval(() => this.follow(), 500)); this.player.gate = (c) => this.gate(c); this.player.setRoom(this.code); ok(); } else if (m.t === 'state') { this.room = m['room'] as RoomState; if (this.code) this.code = this.room.code; void this.apply(); this.emitStatus(); } else if (m.t === 'pong') { const now = Date.now(), rtt = now - (m['t0'] as number); this.samples.push({ rtt, off: (m['ts'] as number) - ((m['t0'] as number) + rtt / 2) }); if (this.samples.length > 12) this.samples.shift(); } else if (m.t === 'reaction') this.emit('reaction', m as unknown as { from: string; color: string; sticker: string }); else if (m.t === 'error') this.emit('notice', m['message'] as string); else if (m.t === 'refused') { this.code = null; ko(new Error(m['message'] as string)); if (joined || this.room) { this.emit('notice', m['message'] as string); this.leave(); } } else if (m.t === 'kicked') { this.emit('notice', 'Tu as été retiré du salon.'); this.leave(); }
      });
      ws.on('error', () => { if (!joined) ko(new Error('Connexion au salon impossible.')); });
      ws.on('close', () => { if (this.ws !== ws) return; this.stopTimers(); this.ws = null; if (!this.code || (!joined && !this.reconnects)) return; if (this.reconnects++ < 12) setTimeout(() => { if (this.code && !this.ws) this.connect().catch(() => {}); }, Math.min(8000, 400 * 2 ** this.reconnects) * (0.7 + Math.random() * 0.6)); else { this.emit('notice', 'Connexion au salon perdue.'); this.leave(); } });
    });
  }
  private stopTimers(): void { for (const t of this.timers) clearInterval(t); this.timers = []; }
  private ping(ws: WebSocket): void { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'ping', t0: Date.now() })); }
  private best(): { rtt: number; off: number } | null { return this.samples.length ? this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)) : null; }
  private send(m: unknown): void { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  cmd(c: unknown): void { if (!this.room && (c as { type: string }).type !== 'track') return; this.send({ t: 'cmd', cmd: c }); }
  leave(): void { this.send({ t: 'leave' }); this.stopTimers(); const w = this.ws; this.ws = null; if (w) setTimeout(() => w.close(), 50); const was = !!this.room; this.code = null; this.resume = null; this.room = null; this.meId = null; this.appliedSeq = -1; this.loadedKey = null; this.drift = null; this.player.gate = null; if (was) this.player.setRoom(null); this.emitStatus(); }

  private canControl(): boolean { const m = this.room?.members.find((x) => x.id === this.meId); return !!m && (m.role !== 'guest' || this.room!.guestControl); }
  /** Dans un salon, les commandes passent par le serveur, qui vérifie les permissions. */
  private gate(c: GatedCommand): boolean {
    if (!this.room) return false;
    if (c.type === 'next' && this.room.playback.track && this.player.position() > this.player.snapshot().durationMs - 1500) { this.cmd({ type: 'ended', seq: this.room.seq }); return true; }
    if (!this.canControl()) { this.emit('notice', c.type === 'track' ? 'Seul l’hôte choisit la musique. Utilise « Suggérer au salon ».' : 'Seul l’hôte pilote la lecture de ce salon.'); return true; }
    if (c.type === 'track') this.cmd({ type: 'track', track: toRoomTrack(c.track) }); else if (c.type === 'seek') this.cmd({ type: 'seek', positionMs: c.ms }); else if (c.type === 'prev') this.cmd({ type: 'seek', positionMs: 0 }); else if (c.type === 'next') this.cmd({ type: 'next' }); else this.cmd({ type: c.type, positionMs: this.player.position() });
    return true;
  }
  private expected(): number { const p = this.room!.playback, now = Date.now() + (this.best()?.off ?? 0); return p.playing ? p.positionMs + (now - p.serverTime) : p.positionMs; }
  /** Trouve la source accessible à ce participant, sans jamais substituer une autre version en silence. */
  private async source(t: RoomTrack): Promise<{ track: Track; status: 'ok' | 'different' } | null> {
    if (t.provider !== 'local' && t.providerId) {
      const known = this.db.track(`${t.provider}:${t.providerId}`);
      const track = known ?? (await this.providers.get(t.provider)?.track?.(t.providerId).catch(() => null)) ?? { id: `${t.provider}:${t.providerId}`, provider: t.provider, providerId: t.providerId, title: t.title, artist: t.artist, artists: [t.artist], album: null, durationMs: t.durationMs, isrc: t.isrc, version: t.version, artwork: t.artwork, playability: 'full' as const };
      if (this.providers.get(t.provider)?.resolve && track.playability === 'full') return { track, status: 'ok' };
    }
    const c = this.lib.search(`${t.title} ${t.artist}`, 10).map((x) => ({ x, m: matchTrack(t, x) })).sort((a, b) => b.m.score - a.m.score)[0];
    if (!c || c.m.status === 'missing') return null;
    return c.m.status === 'sure' ? { track: c.x, status: 'ok' } : c.x.version === t.version ? { track: c.x, status: 'different' } : null;
  }
  private async apply(): Promise<void> {
    const r = this.room;
    if (!r || r.seq === this.appliedSeq) return;
    this.appliedSeq = r.seq; this.settle = Date.now() + 5000; this.corrected = 0;
    const { track, playing } = r.playback;
    if (!track) { this.loadedKey = null; this.player.pause(true); return; }
    if (this.loadedKey !== track.key || this.player.snapshot().status === 'idle') {
      this.loadedKey = track.key;
      const s = await this.source(track);
      if (this.room?.playback.track?.key !== track.key) return;
      this.send({ t: 'avail', status: s?.status ?? 'missing' });
      if (!s) { this.player.pause(true); this.emit('notice', `« ${track.title} » n’est pas disponible chez toi.`); this.loadedKey = `absent:${track.key}`; return; }
      this.player.playRemote(s.track, Math.max(0, this.expected()), this.room.playback.playing);
      return;
    }
    if (playing) { const e = this.expected(); if (Math.abs(this.player.position() - Math.max(0, e)) > 400) this.player.seek(Math.max(0, e), true); if (e < 0) setTimeout(() => { if (this.room?.seq === r.seq) this.player.play(true); }, -e); else this.player.play(true); } else { this.player.pause(true); this.player.seek(r.playback.positionMs, true); }
  }
  /** Petites dérives : vitesse ajustée en douceur. Grosses dérives : recalage. */
  private follow(): void {
    const r = this.room;
    if (!r?.playback.playing || !r.playback.track || this.player.snapshot().status !== 'playing') { this.drift = null; return; }
    const d = this.player.position() - this.expected();
    this.drift = Math.round(d);
    if (Date.now() - this.corrected < 1500) return;
    if (Math.abs(d) > 80 && Date.now() < this.settle) { this.settle = 0; this.player.seek(this.expected() + 40, true); this.corrected = Date.now(); } else if (Math.abs(d) > 900) { this.player.seek(this.expected() + 60, true); this.corrected = Date.now(); } else if (Math.abs(d) > 45) { const ms = Math.min(4000, Math.abs(d) / 0.04); this.player.nudge(d > 0 ? 0.96 : 1.04, ms); this.corrected = Date.now() + ms - 900; }
    this.emitStatus();
  }
}
