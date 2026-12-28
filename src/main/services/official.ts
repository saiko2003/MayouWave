import { randomUUID } from 'node:crypto';
import type { OfficialCommand } from '@shared/types';

export type OfficialHost = 'main' | 'widget' | 'video';
/** Liaison avec le lecteur officiel. Une seule fenêtre l'affiche à la fois : la principale ; quand elle est réduite, la vidéo sur un second écran, ou le widget s'il n'y en a pas. */
export class Official {
  private last: OfficialCommand | null = null;
  private waiting = new Map<string, (ids: string[]) => void>();
  host: OfficialHost = 'main';
  constructor(private to: (h: OfficialHost, c: OfficialCommand) => void, private at: () => number = () => 0) {}
  private post(c: OfficialCommand): void { this.to(this.host, c); }
  /** Change de fenêtre : l'ancienne se tait aussitôt, la lecture n'est jamais doublée. */
  move(h: OfficialHost): void { if (h === this.host) return; this.post({ c: 'stop' }); this.last = null; this.host = h; }
  send(c: OfficialCommand): void { if (c.c === 'load') this.last = c; else if (c.c === 'stop') this.last = null; this.post(c); }
  /** La page du lecteur vient de (re)naître : elle reprend la dernière demande. */
  ready(): void { if (this.last?.c === 'load') this.post({ ...this.last, startMs: Math.round(this.at()) }); }
  /** Vidéos d'une playlist publique, données par le lecteur officiel lui-même. */
  list(id: string): Promise<string[]> {
    const req = randomUUID();
    return new Promise((ok, ko) => {
      const t = setTimeout(() => { this.waiting.delete(req); ko(new Error('Le lecteur YouTube n’a pas pu ouvrir cette playlist.')); }, 15000);
      this.waiting.set(req, (ids) => { clearTimeout(t); this.waiting.delete(req); if (ids.length) ok(ids); else ko(new Error('Playlist vide, privée ou introuvable.')); });
      this.post({ c: 'list', req, id });
    });
  }
  listed(req: string, ids: string[]): void { this.waiting.get(req)?.(ids); }
}
