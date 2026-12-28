import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { shell } from 'electron';
import type { ImportedTrack } from '@shared/types';
import { getJson, NetError, readBody, request } from '../net';
import type { Secrets } from './secrets';

/**
 * Import de métadonnées Spotify par OAuth avec PKCE (application de bureau, sans secret).
 * Nécessite un Client ID créé par l'utilisateur sur developer.spotify.com. Ne donne aucun accès au son.
 */
const PORT = 43879;
export const SPOTIFY_REDIRECT = `http://127.0.0.1:${PORT}/callback`;
interface Tok { access: string; refresh: string; exp: number }
export class Spotify {
  constructor(private secrets: Secrets, private clientId: () => string) {}
  get connected(): boolean { return !!this.secrets.get('spotify'); }
  disconnect(): void { this.secrets.set('spotify', null); }
  private async token(p: Record<string, string>): Promise<void> {
    const r = await request('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: this.clientId(), ...p }).toString() });
    const j = JSON.parse((await readBody(r)).toString()) as { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string };
    if (!j.access_token) { if (p['grant_type'] === 'refresh_token') this.disconnect(); throw new Error(`Spotify : ${j.error_description ?? 'connexion refusée'}`); }
    const prev = this.secrets.get('spotify');
    this.secrets.set('spotify', JSON.stringify({ access: j.access_token, refresh: j.refresh_token ?? (prev ? (JSON.parse(prev) as Tok).refresh : ''), exp: Date.now() + (j.expires_in ?? 3600) * 1000 } satisfies Tok));
  }
  async connect(): Promise<void> {
    if (!this.clientId()) throw new Error('Ajoute d’abord ton Client ID Spotify dans Réglages › Sources.');
    const verifier = randomBytes(48).toString('base64url'), state = randomBytes(16).toString('hex');
    const code = await new Promise<string>((ok, ko) => {
      const srv = http.createServer((q, s) => {
        const u = new URL(q.url ?? '/', SPOTIFY_REDIRECT);
        if (u.pathname !== '/callback') { s.writeHead(404).end(); return; }
        const good = u.searchParams.get('state') === state && u.searchParams.get('code');
        s.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<body style="background:#0b0514;color:#fff;font:18px system-ui;display:grid;place-items:center;height:90vh">${good ? 'Spotify est connecté. Tu peux revenir dans MayouWave.' : 'Connexion refusée.'}`);
        done(); if (good) ok(good); else ko(new Error('Connexion Spotify refusée.'));
      });
      const t = setTimeout(() => { done(); ko(new Error('Connexion Spotify expirée.')); }, 180000);
      const done = () => { clearTimeout(t); srv.close(); srv.closeAllConnections(); };
      srv.on('error', () => { clearTimeout(t); ko(new Error(`Le port ${PORT} est déjà utilisé.`)); });
      srv.listen(PORT, '127.0.0.1', () => void shell.openExternal(`https://accounts.spotify.com/authorize?${new URLSearchParams({ client_id: this.clientId(), response_type: 'code', redirect_uri: SPOTIFY_REDIRECT, state, scope: 'playlist-read-private playlist-read-collaborative user-library-read', code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') })}`));
    });
    await this.token({ grant_type: 'authorization_code', code, redirect_uri: SPOTIFY_REDIRECT, code_verifier: verifier });
  }
  async api<T>(path: string): Promise<T> {
    const raw = this.secrets.get('spotify');
    if (!raw) throw new Error('Connecte Spotify dans Réglages › Sources, ou importe un export CSV de la playlist.');
    if ((JSON.parse(raw) as Tok).exp < Date.now() + 30000) await this.token({ grant_type: 'refresh_token', refresh_token: (JSON.parse(raw) as Tok).refresh });
    const t = JSON.parse(this.secrets.get('spotify')!) as Tok;
    return getJson<T>(path.startsWith('https://api.spotify.com/') ? path : `https://api.spotify.com/v1${path}`, { headers: { authorization: `Bearer ${t.access}` } });
  }
  async playlists(): Promise<{ id: string; name: string; count: number }[]> {
    const r = await this.api<{ items: { id: string; name: string; tracks?: { total: number }; items?: { total: number } }[] }>('/me/playlists?limit=50');
    return [{ id: 'liked', name: 'Titres likés', count: 0 }, ...r.items.filter(Boolean).map((p) => ({ id: p.id, name: p.name, count: (p.items ?? p.tracks)?.total ?? 0 }))];
  }
  async playlist(id: string): Promise<{ name: string; tracks: ImportedTrack[] }> {
    interface T { name: string; duration_ms: number; artists: { name: string }[]; album?: { name: string }; external_ids?: { isrc?: string }; external_urls?: { spotify?: string } }
    interface P { items: ({ track?: T | null; item?: T | null } | null)[]; next: string | null }
    const liked = id === 'liked', out: ImportedTrack[] = [];
    const name = liked ? 'Titres likés Spotify' : (await this.api<{ name: string }>(`/playlists/${encodeURIComponent(id)}?fields=name`)).name;
    let next: string | null = liked ? '/me/tracks?limit=50' : `/playlists/${encodeURIComponent(id)}/items?limit=50`;
    while (next && out.length < 20000) {
      let p: P;
      try { p = await this.api<P>(next); } catch (e) { if (!out.length && !liked && e instanceof NetError && e.status === 404 && next.includes('/items')) { next = next.replace('/items', '/tracks'); continue; } throw e; }
      for (const i of p.items) { const t = i?.item ?? i?.track; if (t?.name) out.push({ title: t.name, artist: (t.artists ?? []).map((a) => a.name).join(', '), album: t.album?.name ?? null, durationMs: t.duration_ms, isrc: t.external_ids?.isrc ?? null, url: t.external_urls?.spotify ?? null }); }
      next = p.next;
    }
    return { name, tracks: out };
  }
}
