import net from 'node:net';
import { randomUUID } from 'node:crypto';
import type { PlayerSnapshot, Settings } from '@shared/types';
import { discordPipe } from '../platform';

/** Discord Rich Presence par le canal local officiel. Désactivé par défaut, muet en écoute privée. */
export class DiscordPresence {
  private sock: net.Socket | null = null;
  private ready = false;
  private last = '';
  private retryAt = 0;
  update(p: PlayerSnapshot, s: Settings): void {
    if (!s.discordPresence || !/^\d{15,22}$/.test(s.discordClientId) || s.privateSession) { this.close(); return; }
    if (!this.sock) { this.connect(s.discordClientId, () => { this.last = ''; this.update(p, s); }); return; }
    const t = p.item?.track, on = t && p.status === 'playing';
    const w = s.discordShow, key = on ? `${t.id}|${Math.round((Date.now() - p.positionMs) / 5000)}|${JSON.stringify(w)}` : 'off';
    if (!this.ready || key === this.last) return;
    this.last = key;
    const start = Date.now() - p.positionMs;
    const cut = (x: string) => x.slice(0, 120).padEnd(2, ' ');
    this.send(1, { cmd: 'SET_ACTIVITY', nonce: randomUUID(), args: { pid: process.pid, activity: on ? { type: 2, details: cut(t.title), state: cut(w.state.trim() || [w.artist ? t.artist : '', w.album && t.album ? t.album : ''].filter(Boolean).join(' · ') || 'MayouWave'), ...(w.time && !t.live ? { timestamps: { start: Math.round(start), ...(p.durationMs ? { end: Math.round(start + p.durationMs) } : {}) } } : {}) } : null } });
  }
  private connect(id: string, then: () => void): void {
    if (Date.now() < this.retryAt) return;
    this.retryAt = Date.now() + 20000;
    const s = net.connect(discordPipe());
    this.sock = s;
    s.on('connect', () => this.send(0, { v: 1, client_id: id }));
    s.on('data', () => { if (!this.ready) { this.ready = true; then(); } });
    const end = () => { if (this.sock === s) { this.sock = null; this.ready = false; } };
    s.on('error', end); s.on('close', end);
  }
  private send(op: number, d: unknown): void { const b = Buffer.from(JSON.stringify(d)), h = Buffer.alloc(8); h.writeInt32LE(op, 0); h.writeInt32LE(b.length, 4); this.sock?.write(Buffer.concat([h, b])); }
  close(): void { this.sock?.destroy(); this.sock = null; this.ready = false; this.last = ''; }
}
