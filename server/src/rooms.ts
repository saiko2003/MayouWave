import { randomBytes, randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import { z } from 'zod';

const short = z.string().max(300);
export const roomTrack = z.object({ key: short, title: short, artist: short, durationMs: z.number().min(0).max(86400000), isrc: z.string().max(20).nullable(), provider: z.string().max(20), providerId: z.string().max(500).nullable(), version: z.string().max(20), artwork: z.string().regex(/^mayou:\/\/art\/r\//).max(3000).nullable() })
  // Un fichier local ne transmet que ses métadonnées : ni identifiant interne, ni pochette, ni chemin.
  .transform((t) => (t.provider === 'local' || t.provider === 'url' ? { ...t, provider: 'local', providerId: null, artwork: null } : t));
type RoomTrack = z.infer<typeof roomTrack>;
const cmd = z.discriminatedUnion('type', [
  z.object({ type: z.literal('track'), track: roomTrack, positionMs: z.number().min(0).optional() }),
  z.object({ type: z.enum(['play', 'pause']), positionMs: z.number().min(0).optional() }), z.object({ type: z.literal('seek'), positionMs: z.number().min(0) }),
  z.object({ type: z.literal('next') }), z.object({ type: z.literal('ended'), seq: z.number() }),
  z.object({ type: z.literal('suggest'), track: roomTrack }), z.object({ type: z.enum(['vote', 'accept', 'removeItem']), id: short }),
  z.object({ type: z.literal('role'), member: short, role: z.enum(['host', 'cohost', 'guest']) }), z.object({ type: z.literal('kick'), member: short }),
  z.object({ type: z.literal('config'), locked: z.boolean().optional(), reactionsMuted: z.boolean().optional(), guestControl: z.boolean().optional() }),
  z.object({ type: z.literal('reaction'), sticker: z.enum(['patte', 'coeur', 'feu', 'vague', 'etoile', 'oreilles', 'dodo', 'choc']) }), z.object({ type: z.literal('revoke') }),
]);
export const clientMessage = z.discriminatedUnion('t', [
  z.object({ t: z.literal('hello'), code: z.string().min(4).max(64), token: z.string().max(200).optional(), guest: z.string().trim().min(1).max(40).optional(), resume: z.string().max(100).optional() }),
  z.object({ t: z.literal('ping'), t0: z.number() }), z.object({ t: z.literal('avail'), status: z.enum(['ok', 'missing', 'different', 'unknown']) }), z.object({ t: z.literal('cmd'), cmd }), z.object({ t: z.literal('leave') }),
]);
export type RoomCommand = z.infer<typeof cmd>;

interface Member { id: string; userId: string | null; resume: string; name: string; avatar: string | null; color: string; role: 'host' | 'cohost' | 'guest'; ws: WebSocket | null; availability: 'ok' | 'missing' | 'different' | 'unknown'; joined: number; leftAt: number; budget: number; budgetAt: number }
interface Room {
  id: string; name: string; code: string; locked: boolean; reactionsMuted: boolean; guestControl: boolean; members: Map<string, Member>; banned: Set<string>; seq: number;
  track: RoomTrack | null; playing: boolean; positionMs: number; serverTime: number; queue: { id: string; track: RoomTrack; by: string; votes: Set<string>; suggested: boolean }[]; emptySince: number;
}
export const MAX_MEMBERS = 51; // l'hôte et 50 invités
const LEAD = 450; // marge pour que tous les lecteurs démarrent ensemble
const RECONNECT_MS = 45000;
const newCode = (): string => randomBytes(9).toString('base64url');

export class RoomHub {
  private rooms = new Map<string, Room>();
  private byCode = new Map<string, Room>();
  private timer = setInterval(() => this.sweep(), 5000);
  constructor(private now: () => number = Date.now) { this.timer.unref(); }
  close(): void { clearInterval(this.timer); for (const r of this.rooms.values()) for (const m of r.members.values()) m.ws?.close(1001); }
  get stats(): { rooms: number; members: number } { return { rooms: this.rooms.size, members: [...this.rooms.values()].reduce((a, r) => a + r.members.size, 0) }; }

  create(name: string, owner: { id: string }): string {
    if ([...this.rooms.values()].filter((r) => [...r.members.values()].some((m) => m.userId === owner.id && m.role === 'host')).length >= 3) throw new Error('Tu animes déjà trois salons.');
    const r: Room = { id: randomUUID(), name, code: newCode(), locked: false, reactionsMuted: false, guestControl: false, members: new Map(), banned: new Set(), seq: 0, track: null, playing: false, positionMs: 0, serverTime: this.now(), queue: [], emptySince: this.now() };
    (r as Room & { owner?: string }).owner = owner.id;
    this.rooms.set(r.id, r); this.byCode.set(r.code, r);
    return r.code;
  }
  peek(code: string): { name: string; members: number; locked: boolean } | null { const r = this.byCode.get(code); return r ? { name: r.name, members: this.online(r).length, locked: r.locked } : null; }
  private online(r: Room): Member[] { return [...r.members.values()].filter((m) => m.ws); }
  private send(m: Member, msg: unknown): void { if (m.ws && m.ws.readyState === 1 && m.ws.bufferedAmount < 1_000_000) m.ws.send(JSON.stringify(msg)); }

  join(ws: WebSocket, code: string, who: { userId: string | null; name: string; avatar: string | null; color: string }, resume?: string): { room: Room; me: Member } | string {
    const r = this.byCode.get(code);
    if (!r) return 'Ce salon n’existe plus ou son lien a été révoqué.';
    // Reprise après coupure : même place, même rôle.
    let me = [...r.members.values()].find((m) => (resume && m.resume === resume && m.userId === who.userId) || (who.userId && m.userId === who.userId));
    if (me) { const old = me.ws; me.ws = ws; me.leftAt = 0; Object.assign(me, { name: who.name, avatar: who.avatar, color: who.color }); if (old && old !== ws) old.close(4001, 'replaced'); } else {
      if (who.userId && r.banned.has(who.userId)) return 'Tu as été retiré de ce salon.';
      const owner = (r as Room & { owner?: string }).owner === who.userId && who.userId !== null;
      if (r.locked && !owner) return 'Ce salon est verrouillé.';
      if (r.members.size >= MAX_MEMBERS) return 'Ce salon est complet.';
      const hasHost = [...r.members.values()].some((m) => m.role === 'host');
      me = { id: randomUUID(), userId: who.userId, resume: randomBytes(16).toString('hex'), name: who.name, avatar: who.avatar, color: who.color, role: owner && !hasHost ? 'host' : 'guest', ws, availability: 'unknown', joined: this.now(), leftAt: 0, budget: 30, budgetAt: this.now() };
      r.members.set(me.id, me);
    }
    r.emptySince = 0;
    this.send(me, { t: 'welcome', me: me.id, resume: me.resume });
    this.push(r);
    return { room: r, me };
  }
  view(r: Room): unknown {
    return { id: r.id, name: r.name, code: r.code, locked: r.locked, reactionsMuted: r.reactionsMuted, guestControl: r.guestControl, seq: r.seq, members: [...r.members.values()].map((m) => ({ id: m.id, name: m.name, avatar: m.avatar, color: m.color, role: m.role, online: !!m.ws, availability: m.availability })), playback: { track: r.track, playing: r.playing, positionMs: r.positionMs, serverTime: r.serverTime }, queue: r.queue.map((q) => ({ id: q.id, track: q.track, by: q.by, votes: [...q.votes], suggested: q.suggested })) };
  }
  private push(r: Room): void { const v = { t: 'state', room: this.view(r) }; for (const m of r.members.values()) this.send(m, v); }
  drop(r: Room, me: Member, ws: WebSocket, left = false): void {
    if (me.ws !== ws) return;
    me.ws = null; me.leftAt = this.now();
    if (left) this.expel(r, me);
    if (!this.online(r).length) r.emptySince = this.now();
    this.push(r);
  }
  /** Départ définitif : l'hôte est remplacé par un co-hôte, sinon par l'invité le plus ancien. */
  private expel(r: Room, m: Member): void {
    r.members.delete(m.id);
    if (m.role !== 'host') return;
    const next = [...r.members.values()].sort((a, b) => Number(!!b.ws) - Number(!!a.ws) || Number(b.role === 'cohost') - Number(a.role === 'cohost') || a.joined - b.joined)[0];
    if (next) next.role = 'host';
  }
  private sweep(): void {
    const t = this.now();
    for (const r of [...this.rooms.values()]) {
      let changed = false;
      for (const m of [...r.members.values()]) if (!m.ws && t - m.leftAt > RECONNECT_MS) { this.expel(r, m); changed = true; }
      if (changed) this.push(r);
      if (r.emptySince && t - r.emptySince > 10 * 60000) { this.rooms.delete(r.id); this.byCode.delete(r.code); }
    }
  }
  pos(r: Room): number { return Math.max(0, r.playing ? r.positionMs + Math.max(0, this.now() - r.serverTime) : r.positionMs); }
  private set(r: Room, playing: boolean, positionMs: number, lead = playing): void { r.seq++; r.playing = playing; r.positionMs = Math.max(0, r.track?.durationMs ? Math.min(positionMs, r.track.durationMs) : positionMs); r.serverTime = this.now() + (lead ? LEAD : 0); }
  private start(r: Room, t: RoomTrack | null, positionMs = 0): void { r.track = t; for (const m of r.members.values()) m.availability = 'unknown'; this.set(r, !!t, positionMs); }
  private advance(r: Room): void {
    const ready = r.queue.filter((q) => !q.suggested || q.votes.size >= Math.max(2, Math.ceil(this.online(r).length / 2)));
    ready.sort((a, b) => b.votes.size - a.votes.size);
    const n = ready[0];
    if (n) r.queue = r.queue.filter((q) => q !== n);
    this.start(r, n?.track ?? null);
  }
  avail(r: Room, me: Member, s: Member['availability']): void { if (me.availability !== s) { me.availability = s; this.push(r); } }

  command(r: Room, me: Member, c: RoomCommand): string | null {
    const t = this.now();
    me.budget = Math.min(30, me.budget + ((t - me.budgetAt) / 1000) * 8); me.budgetAt = t;
    if (me.budget < 1) return 'Trop de commandes, ralentis un peu.';
    me.budget--;
    const host = me.role === 'host', staff = host || me.role === 'cohost', control = staff || r.guestControl;
    const deny = 'Tu n’as pas la permission de faire cela dans ce salon.';
    switch (c.type) {
      case 'track': if (!control) return deny; this.start(r, c.track, c.positionMs ?? 0); break;
      case 'play': if (!control) return deny; if (r.playing || !r.track) return null; this.set(r, true, c.positionMs ?? this.pos(r)); break;
      case 'pause': if (!control) return deny; if (!r.playing) return null; this.set(r, false, this.pos(r)); break;
      case 'seek': if (!control) return deny; this.set(r, r.playing, c.positionMs); break;
      case 'next': if (!control) return deny; this.advance(r); break;
      // Fin de piste : une seule avance par numéro de séquence, même si plusieurs clients la signalent.
      case 'ended': if (c.seq !== r.seq || !r.track) return null; if (r.track.durationMs && this.pos(r) < r.track.durationMs - 4000) return null; this.advance(r); break;
      case 'suggest': if (r.queue.length >= 200) return 'La file du salon est pleine.'; r.queue.push({ id: randomUUID(), track: c.track, by: me.name, votes: new Set([me.id]), suggested: !control }); if (!r.track && control) this.advance(r); break;
      case 'vote': { const q = r.queue.find((x) => x.id === c.id); if (!q) return null; if (!q.votes.delete(me.id)) q.votes.add(me.id); break; }
      case 'accept': { if (!staff) return deny; const q = r.queue.find((x) => x.id === c.id); if (q) q.suggested = false; if (!r.track) this.advance(r); break; }
      case 'removeItem': { const q = r.queue.find((x) => x.id === c.id); if (!q) return null; if (!staff && !(q.by === me.name && q.votes.has(me.id))) return deny; r.queue = r.queue.filter((x) => x !== q); break; }
      case 'role': { const m = r.members.get(c.member); if (!host || !m || m === me) return deny; if (c.role === 'host') { me.role = 'cohost'; } m.role = c.role; break; }
      case 'kick': { const m = r.members.get(c.member); if (!staff || !m || m === me || m.role === 'host' || (m.role === 'cohost' && !host)) return deny; if (m.userId) r.banned.add(m.userId); this.send(m, { t: 'kicked' }); const w = m.ws; m.ws = null; r.members.delete(m.id); w?.close(4003, 'kicked'); break; }
      case 'config': if (!host) return deny; if (c.locked !== undefined) r.locked = c.locked; if (c.reactionsMuted !== undefined) r.reactionsMuted = c.reactionsMuted; if (c.guestControl !== undefined) r.guestControl = c.guestControl; break;
      case 'revoke': if (!host) return deny; this.byCode.delete(r.code); r.code = newCode(); this.byCode.set(r.code, r); break;
      case 'reaction': if (r.reactionsMuted) return 'Les réactions sont coupées dans ce salon.'; me.budget -= 2; for (const m of r.members.values()) this.send(m, { t: 'reaction', from: me.name, color: me.color, sticker: c.sticker }); return null;
    }
    this.push(r);
    return null;
  }
}
export type { Room, Member };
