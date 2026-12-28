import { randomUUID } from 'node:crypto';
import type { AlbumRef, ArtistRef, ImportedTrack, MatchStatus, Playlist, PlaylistEntry, PlaylistFolder, SmartRules, Track } from '@shared/types';
import { rowToTrack, TRACK_SELECT, type Db, type Row } from '../db';

/** Playlists, dossiers, favoris, albums et artistes suivis. */
export class Collection {
  onChange: () => void = () => {};
  private undoStack: { label: string; run: () => void }[] = [];
  constructor(private db: Db) {}
  private undoable(label: string, run: () => void): void { this.undoStack.push({ label, run }); if (this.undoStack.length > 30) this.undoStack.shift(); }
  undo(): string | null { const u = this.undoStack.pop(); if (!u) return null; this.db.tx(u.run); this.onChange(); return u.label; }

  /* ---- Playlists ---- */
  private toPlaylist(r: Row): Playlist {
    const id = r['id'] as string, kind = r['kind'] as Playlist['kind'], rules = r['rules'] ? (JSON.parse(r['rules'] as string) as SmartRules) : null;
    let agg: { n: number; ms: number }, covers: string[];
    if (kind === 'smart' && rules) { const ts = this.smart(rules); agg = { n: ts.length, ms: ts.reduce((a, t) => a + t.durationMs, 0) }; covers = [...new Set(ts.map((t) => t.artwork).filter((x): x is string => !!x))].slice(0, 4); } else {
      agg = this.db.get<{ n: number; ms: number }>('SELECT COUNT(*) n, COALESCE(SUM(t.duration_ms),0) ms FROM playlist_items i LEFT JOIN tracks t ON t.id=i.track_id WHERE i.playlist_id=?', id)!;
      covers = this.db.all<{ a: string }>('SELECT t.artwork a FROM playlist_items i JOIN tracks t ON t.id=i.track_id WHERE i.playlist_id=? AND t.artwork IS NOT NULL GROUP BY t.artwork ORDER BY MIN(i.position) LIMIT 4', id).map((x) => x.a);
    }
    return { id, name: r['name'] as string, description: r['description'] as string, cover: r['cover'] as string | null, folderId: r['folder_id'] as string | null, kind, rules, pinned: !!r['pinned'], isPublic: !!r['is_public'], position: r['position'] as number, createdAt: r['created_at'] as number, updatedAt: r['updated_at'] as number, count: agg.n, durationMs: agg.ms, covers };
  }
  playlists(): Playlist[] { return this.db.all('SELECT * FROM playlists ORDER BY pinned DESC, position, created_at').map((r) => this.toPlaylist(r)); }
  playlist(id: string): Playlist | null { const r = this.db.get('SELECT * FROM playlists WHERE id=?', id); return r ? this.toPlaylist(r) : null; }
  folders(): PlaylistFolder[] { return this.db.all<{ id: string; name: string; parent_id: string | null; position: number }>('SELECT * FROM playlist_folders ORDER BY position, name').map((r) => ({ id: r.id, name: r.name, parentId: r.parent_id, position: r.position })); }
  entries(id: string): PlaylistEntry[] {
    const p = this.db.get<{ kind: string; rules: string | null }>('SELECT kind, rules FROM playlists WHERE id=?', id);
    if (!p) return [];
    if (p.kind === 'smart' && p.rules) return this.smart(JSON.parse(p.rules) as SmartRules).map((t, i) => ({ entryId: `s${i}`, position: i, addedAt: t.addedAt ?? 0, track: t, raw: null, match: 'sure' }));
    return this.db.all(`SELECT i.id AS entry_id, i.position AS pos, i.added_at AS entry_added, i.raw, i.match, t.*, l.added_at AS liked_at FROM playlist_items i LEFT JOIN tracks t ON t.id=i.track_id LEFT JOIN likes l ON l.track_id=t.id WHERE i.playlist_id=? ORDER BY i.position`, id)
      .map((r) => ({ entryId: r['entry_id'] as string, position: r['pos'] as number, addedAt: r['entry_added'] as number, track: r['id'] ? rowToTrack(r) : null, raw: r['raw'] ? (JSON.parse(r['raw'] as string) as ImportedTrack) : null, match: r['match'] as MatchStatus }));
  }
  create(name: string, o: Partial<Pick<Playlist, 'description' | 'cover' | 'folderId' | 'kind' | 'rules' | 'isPublic'>> = {}): string {
    const id = randomUUID(), now = Date.now();
    this.db.run('INSERT INTO playlists(id,name,description,cover,folder_id,kind,rules,is_public,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', id, name, o.description ?? '', o.cover ?? null, o.folderId ?? null, o.kind ?? 'manual', o.rules ? JSON.stringify(o.rules) : null, o.isPublic ? 1 : 0, now, now, now);
    this.undoable('Création de playlist', () => { this.db.run('DELETE FROM playlists WHERE id=?', id); });
    this.onChange();
    return id;
  }
  update(id: string, p: Partial<Pick<Playlist, 'name' | 'description' | 'cover' | 'folderId' | 'rules' | 'pinned' | 'isPublic' | 'position'>>): void {
    const col: Record<string, [string, unknown]> = { name: ['name', p.name], description: ['description', p.description], cover: ['cover', p.cover], folderId: ['folder_id', p.folderId], rules: ['rules', p.rules ? JSON.stringify(p.rules) : p.rules], pinned: ['pinned', p.pinned ? 1 : 0], isPublic: ['is_public', p.isPublic ? 1 : 0], position: ['position', p.position] };
    this.db.tx(() => { for (const k of Object.keys(p)) { const c = col[k]; if (c && c[1] !== undefined) this.db.run(`UPDATE playlists SET ${c[0]}=?, updated_at=? WHERE id=?`, c[1] as string, Date.now(), id); } });
    this.onChange();
  }
  remove(id: string): void {
    const p = this.db.get('SELECT * FROM playlists WHERE id=?', id);
    if (!p) return;
    const items = this.db.all('SELECT * FROM playlist_items WHERE playlist_id=?', id);
    this.db.tx(() => { this.db.run('DELETE FROM playlists WHERE id=?', id); this.db.run('INSERT OR REPLACE INTO deletions(kind,id,at) VALUES(?,?,?)', 'playlist', id, Date.now()); });
    this.undoable('Suppression de playlist', () => {
      this.db.run('DELETE FROM deletions WHERE kind=? AND id=?', 'playlist', id);
      this.db.run('INSERT INTO playlists(id,name,description,cover,folder_id,kind,rules,pinned,is_public,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', ...(['id', 'name', 'description', 'cover', 'folder_id', 'kind', 'rules', 'pinned', 'is_public', 'position', 'created_at', 'updated_at'].map((k) => p[k]!)));
      for (const i of items) this.db.run('INSERT INTO playlist_items(id,playlist_id,position,track_id,raw,match,added_at) VALUES(?,?,?,?,?,?,?)', i['id']!, id, i['position']!, i['track_id']!, i['raw']!, i['match']!, i['added_at']!);
    });
    this.onChange();
  }
  duplicate(id: string): string | null {
    const p = this.playlist(id);
    if (!p) return null;
    const n = this.create(`${p.name} (copie)`, { description: p.description, cover: p.cover, folderId: p.folderId, kind: p.kind, rules: p.rules });
    this.db.run("INSERT INTO playlist_items(id,playlist_id,position,track_id,raw,match,added_at) SELECT lower(hex(randomblob(16))), ?, position, track_id, raw, match, added_at FROM playlist_items WHERE playlist_id=?", n, id);
    this.onChange();
    return n;
  }
  addTracks(id: string, tracks: Track[], index?: number): number {
    const pos = this.db.all<{ id: string; position: number }>('SELECT id, position FROM playlist_items WHERE playlist_id=? ORDER BY position', id);
    const at = index == null ? pos.length : Math.max(0, Math.min(index, pos.length));
    const lo = pos[at - 1]?.position ?? (pos[at]?.position ?? 0) - 1000, hi = pos[at]?.position ?? lo + 1000 * (tracks.length + 1), step = (hi - lo) / (tracks.length + 1);
    const ids: string[] = [];
    this.db.tx(() => {
      tracks.forEach((t, i) => {
        if (t.provider !== 'local') this.db.upsertTrack(t);
        const eid = randomUUID();
        ids.push(eid);
        this.db.run('INSERT INTO playlist_items(id,playlist_id,position,track_id,match,added_at) VALUES(?,?,?,?,?,?)', eid, id, lo + step * (i + 1), t.id, 'sure', Date.now());
      });
      this.db.run('UPDATE playlists SET updated_at=? WHERE id=?', Date.now(), id);
    });
    this.undoable('Ajout à la playlist', () => { for (const e of ids) this.db.run('DELETE FROM playlist_items WHERE id=?', e); });
    this.onChange();
    return ids.length;
  }
  addRaw(id: string, raw: ImportedTrack, track: Track | null, match: MatchStatus, position: number): void {
    if (track && track.provider !== 'local') this.db.upsertTrack(track);
    this.db.run('INSERT INTO playlist_items(id,playlist_id,position,track_id,raw,match,added_at) VALUES(?,?,?,?,?,?,?)', randomUUID(), id, position, track?.id ?? null, JSON.stringify(raw), match, Date.now());
  }
  resolveEntry(entryId: string, track: Track): void {
    const old = this.db.get<{ track_id: string | null; match: string }>('SELECT track_id, match FROM playlist_items WHERE id=?', entryId);
    if (track.provider !== 'local') this.db.upsertTrack(track);
    if (old) this.undoable('Correction', () => { this.db.run('UPDATE playlist_items SET track_id=?, match=? WHERE id=?', old.track_id, old.match, entryId); });
    this.db.run("UPDATE playlist_items SET track_id=?, match='sure' WHERE id=?", track.id, entryId); this.onChange(); }
  removeEntries(id: string, entries: string[]): void {
    const rows = entries.map((e) => this.db.get('SELECT * FROM playlist_items WHERE id=? AND playlist_id=?', e, id)).filter((r): r is Row => !!r);
    this.db.tx(() => { for (const e of entries) this.db.run('DELETE FROM playlist_items WHERE id=? AND playlist_id=?', e, id); this.db.run('UPDATE playlists SET updated_at=? WHERE id=?', Date.now(), id); });
    this.undoable('Retrait de la playlist', () => { for (const i of rows) this.db.run('INSERT INTO playlist_items(id,playlist_id,position,track_id,raw,match,added_at) VALUES(?,?,?,?,?,?,?)', i['id']!, id, i['position']!, i['track_id']!, i['raw']!, i['match']!, i['added_at']!); });
    this.onChange();
  }
  moveEntries(id: string, entries: string[], index: number): void {
    const all = this.db.all<{ id: string; position: number }>('SELECT id, position FROM playlist_items WHERE playlist_id=? ORDER BY position', id);
    const set = new Set(entries), before = all.slice(0, index).filter((x) => !set.has(x.id)), moved = all.filter((x) => set.has(x.id)), after = all.slice(index).filter((x) => !set.has(x.id));
    this.db.tx(() => [...before, ...moved, ...after].forEach((x, i) => this.db.run('UPDATE playlist_items SET position=? WHERE id=?', (i + 1) * 1000, x.id)));
    this.undoable('Déplacement', () => { for (const x of all) this.db.run('UPDATE playlist_items SET position=? WHERE id=?', x.position, x.id); });
    this.onChange();
  }
  createFolder(name: string, parentId: string | null): string { const id = randomUUID(); this.db.run('INSERT INTO playlist_folders(id,name,parent_id,position) VALUES(?,?,?,?)', id, name, parentId, Date.now()); this.onChange(); return id; }
  updateFolder(id: string, p: { name?: string; parentId?: string | null }): void {
    if (p.name) this.db.run('UPDATE playlist_folders SET name=? WHERE id=?', p.name, id);
    if (p.parentId !== undefined) {
      // Un dossier ne peut pas devenir son propre descendant.
      for (let x: string | null = p.parentId; x; x = this.db.get<{ parent_id: string | null }>('SELECT parent_id FROM playlist_folders WHERE id=?', x)?.parent_id ?? null) if (x === id) return;
      this.db.run('UPDATE playlist_folders SET parent_id=? WHERE id=?', p.parentId, id);
    }
    this.onChange();
  }
  removeFolder(id: string): void { this.db.run('DELETE FROM playlist_folders WHERE id=?', id); this.onChange(); }

  /* ---- Playlists intelligentes ---- */
  smart(r: SmartRules): Track[] {
    const args: (string | number)[] = [];
    const conds = r.rules.map(({ field, op, value }) => {
      const cmp = op === 'gt' ? '>' : op === 'lt' ? '<' : '=', num = Number(value) || 0;
      switch (field) {
        case 'genre': case 'artist': args.push(op === 'contains' ? `%${value}%` : value); return `t.${field} ${op === 'contains' ? 'LIKE' : '='} ? COLLATE NOCASE`;
        case 'source': args.push(value); return 't.provider = ?';
        case 'year': args.push(num); return `t.year ${cmp} ?`;
        case 'durationSec': args.push(num * 1000); return `t.duration_ms ${cmp} ?`;
        case 'liked': return value === 'false' ? 'l.track_id IS NULL' : 'l.track_id IS NOT NULL';
        case 'addedDays': args.push(Date.now() - num * 86400000); return `t.added_at ${op === 'gt' ? '<' : '>'} ?`;
        case 'plays': args.push(num); return `(SELECT COUNT(*) FROM history h WHERE h.track_id=t.id) ${cmp} ?`;
        case 'notPlayedDays': args.push(Date.now() - num * 86400000); return 'NOT EXISTS(SELECT 1 FROM history h WHERE h.track_id=t.id AND h.started_at > ?)';
      }
    });
    const sort = { added: 't.added_at DESC', plays: '(SELECT COUNT(*) FROM history h WHERE h.track_id=t.id) DESC', title: 't.title COLLATE NOCASE', random: 'RANDOM()', lastPlayed: '(SELECT MAX(started_at) FROM history h WHERE h.track_id=t.id) DESC' }[r.sort];
    return this.db.all(`${TRACK_SELECT} WHERE t.missing=0 AND (t.in_library=1 OR l.track_id IS NOT NULL) ${conds.length ? `AND (${conds.join(r.match === 'any' ? ' OR ' : ' AND ')})` : ''} ORDER BY ${sort} LIMIT ?`, ...args, Math.min(r.limit || 100, 5000)).map(rowToTrack);
  }

  /* ---- Favoris, albums, artistes ---- */
  like(tracks: Track[], on: boolean): void {
    this.db.tx(() => { for (const t of tracks) { if (on) { if (t.provider !== 'local') this.db.upsertTrack(t); this.db.run('INSERT OR IGNORE INTO likes(track_id,added_at) VALUES(?,?)', t.id, Date.now()); } else this.db.run('DELETE FROM likes WHERE track_id=?', t.id); } });
    this.undoable(on ? 'Ajout aux favoris' : 'Retrait des favoris', () => { for (const t of tracks) if (on) this.db.run('DELETE FROM likes WHERE track_id=?', t.id); else this.db.run('INSERT OR IGNORE INTO likes(track_id,added_at) VALUES(?,?)', t.id, Date.now()); });
    this.onChange();
  }
  likes(): Track[] { return this.db.all(`${TRACK_SELECT} WHERE l.track_id IS NOT NULL ORDER BY l.added_at DESC`).map(rowToTrack); }
  /** Retire de la bibliothèque sans jamais toucher au fichier. */
  removeFromLibrary(ids: string[]): void {
    this.db.tx(() => { for (const id of ids) this.db.run('UPDATE tracks SET in_library=0 WHERE id=?', id); });
    this.undoable('Retrait de la bibliothèque', () => { for (const id of ids) this.db.run('UPDATE tracks SET in_library=1 WHERE id=?', id); });
    this.onChange();
  }
  private list<T>(table: 'saved_albums' | 'followed_artists'): T[] { return this.db.all<{ data: string }>(`SELECT data FROM ${table} ORDER BY added_at DESC`).map((r) => JSON.parse(r.data) as T); }
  private toggle(table: 'saved_albums' | 'followed_artists', key: string, data: unknown, on: boolean): void { if (on) this.db.run(`INSERT OR REPLACE INTO ${table}(key,data,added_at) VALUES(?,?,?)`, key, JSON.stringify(data), Date.now()); else this.db.run(`DELETE FROM ${table} WHERE key=?`, key); this.onChange(); }
  albums(): AlbumRef[] { return this.list('saved_albums'); }
  artists(): ArtistRef[] { return this.list('followed_artists'); }
  saveAlbum(a: AlbumRef, on: boolean): void { this.toggle('saved_albums', a.key, a, on); }
  follow(a: ArtistRef, on: boolean): void { this.toggle('followed_artists', a.key, a, on); }
  isSaved(key: string): boolean { return !!this.db.get('SELECT 1 FROM saved_albums WHERE key=?', key); }
  isFollowed(key: string): boolean { return !!this.db.get('SELECT 1 FROM followed_artists WHERE key=?', key); }
}
