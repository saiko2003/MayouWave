import { safeStorage } from 'electron';
import type { Db } from '../db';
import { canEncrypt } from '../platform';
/** Jetons chiffrés par le système (DPAPI sous Windows, trousseau sous Linux). Sans chiffrement réel, rien n'est conservé sur le disque. */
export class Secrets {
  private mem = new Map<string, string>();
  constructor(private db: Db) {}
  get(k: string): string | null {
    const m = this.mem.get(k);
    if (m) return m;
    const v = this.db.kvGet<string>(`secret:${k}`);
    if (!v || !canEncrypt()) return null;
    try { const p = safeStorage.decryptString(Buffer.from(v, 'base64')); this.mem.set(k, p); return p; } catch { return null; }
  }
  set(k: string, v: string | null): void {
    if (v === null) { this.mem.delete(k); this.db.run('DELETE FROM kv WHERE key=?', `secret:${k}`); return; }
    this.mem.set(k, v);
    if (canEncrypt()) this.db.kvSet(`secret:${k}`, safeStorage.encryptString(v).toString('base64'));
  }
}
