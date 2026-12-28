import { z } from 'zod';
import { PROVIDER_IDS, type Track } from '@shared/types';
import type { Db, Row } from '../db';
import type { SettingsStore } from './settings';

const text = z.string().max(4000);
const trackS = z.looseObject({ id: text, provider: z.enum(PROVIDER_IDS), providerId: text, title: text, artist: text, artists: z.array(text).max(50), album: text.nullable(), durationMs: z.number(), version: text, artwork: z.string().regex(/^mayou:\/\/art\//).nullable(), playability: text });
const itemS = z.object({ track: text.nullable(), raw: z.looseObject({ title: text, artist: text }).nullable(), match: z.enum(['sure', 'review', 'missing']), addedAt: z.number() });
export const backupSchema = z.object({
  format: z.literal('mayouwave-backup'), version: z.literal(1), createdAt: z.number(), settings: z.record(z.string(), z.unknown()),
  tracks: z.array(trackS).max(200000), likes: z.array(z.object({ id: text, at: z.number() })), folders: z.array(z.object({ id: text, name: text, parentId: text.nullable() })),
  playlists: z.array(z.object({ id: text, name: text, description: text, cover: text.nullable(), folderId: text.nullable(), kind: z.enum(['manual', 'smart']), rules: z.unknown(), pinned: z.boolean(), updatedAt: z.number(), createdAt: z.number(), items: z.array(itemS) })),
  albums: z.array(z.unknown()), artists: z.array(z.unknown()), history: z.array(z.object({ track: text, at: z.number(), ms: z.number() })),
});
export type Backup = z.infer<typeof backupSchema>;
export interface BackupPreview { createdAt: number; playlists: { id: string; name: string; count: number; state: 'new' | 'same' | 'conflict' }[]; likes: number; newLikes: number; history: number }

/** Ne contient ni jeton, ni clé, ni chemin de fichier. */
export function exportBackup(db: Db, settings: SettingsStore, withHistory: boolean): Backup {
  const { jamendoClientId: _a, spotifyClientId: _b, discordClientId: _c, outputDevice: _d, serverUrl: _e, ...safe } = settings.value;
  const ids = new Set<string>();
  const likes = db.all<{ track_id: string; added_at: number }>('SELECT * FROM likes').map((r) => { ids.add(r.track_id); return { id: r.track_id, at: r.added_at }; });
  const playlists = db.all<Row>('SELECT * FROM playlists').map((p) => ({
    id: p['id'] as string, name: p['name'] as string, description: p['description'] as string, cover: p['cover'] as string | null, folderId: p['folder_id'] as string | null, kind: p['kind'] as 'manual', rules: p['rules'] ? (JSON.parse(p['rules'] as string) as unknown) : null, pinned: !!p['pinned'], updatedAt: p['updated_at'] as number, createdAt: p['created_at'] as number,
    items: db.all<Row>('SELECT * FROM playlist_items WHERE playlist_id=? ORDER BY position', p['id']!).map((i) => { if (i['track_id']) ids.add(i['track_id'] as string); const raw = i['raw'] ? (JSON.parse(i['raw'] as string) as { title: string; artist: string; path?: string }) : null; if (raw) delete raw.path; return { track: i['track_id'] as string | null, raw, match: i['match'] as 'sure', addedAt: i['added_at'] as number }; }),
  }));
  const history = withHistory ? db.all<{ track_id: string; started_at: number; listened_ms: number }>('SELECT * FROM history').map((h) => { ids.add(h.track_id); return { track: h.track_id, at: h.started_at, ms: h.listened_ms }; }) : [];
  const parse = (t: string) => db.all<{ data: string }>(`SELECT data FROM ${t}`).map((r) => JSON.parse(r.data) as unknown);
  return { format: 'mayouwave-backup', version: 1, createdAt: Date.now(), settings: safe, tracks: db.tracks([...ids]) as unknown as Backup['tracks'], likes, folders: db.all<{ id: string; name: string; parent_id: string | null }>('SELECT * FROM playlist_folders').map((f) => ({ id: f.id, name: f.name, parentId: f.parent_id })), playlists, albums: parse('saved_albums'), artists: parse('followed_artists'), history };
}
const sig = (items: Backup['playlists'][0]['items']): string => items.map((i) => i.track ?? `${i.raw?.title}|${i.raw?.artist}`).join('\n');
const current = (db: Db, id: string): string => sig(db.all<Row>('SELECT track_id, raw FROM playlist_items WHERE playlist_id=? ORDER BY position', id).map((i) => ({ track: i['track_id'] as string | null, raw: i['raw'] ? (JSON.parse(i['raw'] as string) as { title: string; artist: string }) : null, match: 'sure' as const, addedAt: 0 })));
export function previewBackup(db: Db, b: Backup): BackupPreview {
  return { createdAt: b.createdAt, likes: b.likes.length, newLikes: b.likes.filter((l) => !db.get('SELECT 1 FROM likes WHERE track_id=?', l.id)).length, history: b.history.length, playlists: b.playlists.map((p) => ({ id: p.id, name: p.name, count: p.items.length, state: !db.get('SELECT 1 FROM playlists WHERE id=?', p.id) ? 'new' as const : current(db, p.id) === sig(p.items) ? 'same' as const : 'conflict' as const })) };
}
export function restoreBackup(db: Db, settings: SettingsStore, b: Backup, o: { conflicts: Record<string, 'keep' | 'replace' | 'both'>; settings: boolean }): void {
  db.tx(() => {
    for (const t of b.tracks) if (!db.get('SELECT 1 FROM tracks WHERE id=?', t.id)) { db.upsertTrack(t as unknown as Track); if (t.provider === 'local') db.run('UPDATE tracks SET missing=1 WHERE id=? AND path IS NULL', t.id); }
    for (const f of b.folders) db.run('INSERT OR IGNORE INTO playlist_folders(id,name,position) VALUES(?,?,?)', f.id, f.name, 0);
    for (const f of b.folders) if (f.parentId && f.parentId !== f.id) db.run('UPDATE playlist_folders SET parent_id=? WHERE id=? AND parent_id IS NULL AND EXISTS(SELECT 1 FROM playlist_folders WHERE id=?)', f.parentId, f.id, f.parentId);
    for (const l of b.likes) db.run('INSERT OR IGNORE INTO likes(track_id,added_at) SELECT id, ? FROM tracks WHERE id=?', l.at, l.id);
    for (const p of b.playlists) {
      const exists = !!db.get('SELECT 1 FROM playlists WHERE id=?', p.id);
      const how = exists ? (o.conflicts[p.id] ?? 'keep') : 'replace';
      if (exists && (how === 'keep' || current(db, p.id) === sig(p.items))) continue;
      const id = how === 'both' ? `${p.id.slice(0, 40)}-${Date.now().toString(36)}` : p.id;
      if (exists && how === 'replace') db.run('DELETE FROM playlists WHERE id=?', p.id);
      const folder = p.folderId && db.get('SELECT 1 FROM playlist_folders WHERE id=?', p.folderId) ? p.folderId : null;
      db.run('INSERT INTO playlists(id,name,description,cover,folder_id,kind,rules,pinned,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', id, how === 'both' ? `${p.name} (sauvegarde)` : p.name, p.description, p.cover, folder, p.kind, p.rules ? JSON.stringify(p.rules) : null, p.pinned ? 1 : 0, p.createdAt, p.createdAt, p.updatedAt);
      p.items.forEach((i, n) => db.run('INSERT INTO playlist_items(id,playlist_id,position,track_id,raw,match,added_at) VALUES(lower(hex(randomblob(16))),?,?,?,?,?,?)', id, (n + 1) * 1000, i.track && db.get('SELECT 1 FROM tracks WHERE id=?', i.track) ? i.track : null, i.raw ? JSON.stringify(i.raw) : null, i.match, i.addedAt));
    }
    for (const [table, list] of [['saved_albums', b.albums], ['followed_artists', b.artists]] as const) for (const a of list) { const k = (a as { key?: unknown }).key; if (typeof k === 'string') db.run(`INSERT OR IGNORE INTO ${table}(key,data,added_at) VALUES(?,?,?)`, k, JSON.stringify(a), Date.now()); }
    for (const h of b.history) if (!db.get('SELECT 1 FROM history WHERE track_id=? AND started_at=?', h.track, h.at) && db.get('SELECT 1 FROM tracks WHERE id=?', h.track)) db.run('INSERT INTO history(track_id,started_at,listened_ms) VALUES(?,?,?)', h.track, h.at, Math.round(h.ms));
  });
  if (o.settings) settings.set(b.settings);
}
