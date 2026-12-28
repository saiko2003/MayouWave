/** Migrations numérotées, appliquées dans une transaction. Ne jamais modifier une migration publiée. */
export const migrations: string[] = [
  /* 1 — schéma initial */
  `
  CREATE TABLE tracks (
    id TEXT PRIMARY KEY, provider TEXT NOT NULL, provider_id TEXT NOT NULL,
    title TEXT NOT NULL, artist TEXT NOT NULL, artists TEXT NOT NULL DEFAULT '[]', artist_id TEXT,
    album TEXT, album_id TEXT, album_artist TEXT, disc INTEGER, track_no INTEGER, year INTEGER, genre TEXT,
    duration_ms INTEGER NOT NULL DEFAULT 0, isrc TEXT, explicit INTEGER NOT NULL DEFAULT 0, version TEXT NOT NULL DEFAULT 'studio',
    artwork TEXT, playability TEXT NOT NULL DEFAULT 'full', external_url TEXT, live INTEGER NOT NULL DEFAULT 0,
    path TEXT UNIQUE, root TEXT, size INTEGER, mtime INTEGER, fingerprint TEXT, missing INTEGER NOT NULL DEFAULT 0,
    codec TEXT, bitrate INTEGER, sample_rate INTEGER, lossless INTEGER NOT NULL DEFAULT 0, gain_db REAL,
    in_library INTEGER NOT NULL DEFAULT 0, added_at INTEGER, meta TEXT
  ) STRICT;
  CREATE INDEX tracks_album ON tracks(album, album_artist);
  CREATE INDEX tracks_artist ON tracks(artist);
  CREATE INDEX tracks_root ON tracks(root);
  CREATE INDEX tracks_fp ON tracks(fingerprint);
  CREATE INDEX tracks_added ON tracks(in_library, added_at DESC);
  CREATE VIRTUAL TABLE tracks_fts USING fts5(title, artist, album, genre, content='', contentless_delete=1, tokenize="unicode61 remove_diacritics 2", prefix='1 2 3');
  CREATE VIRTUAL TABLE tracks_tri USING fts5(txt, content='', contentless_delete=1, tokenize='trigram');

  CREATE TABLE roots (path TEXT PRIMARY KEY, added_at INTEGER NOT NULL) STRICT;
  CREATE TABLE scan_failures (path TEXT PRIMARY KEY, reason TEXT NOT NULL, mtime INTEGER, at INTEGER NOT NULL) STRICT;

  CREATE TABLE playlist_folders (id TEXT PRIMARY KEY, name TEXT NOT NULL, parent_id TEXT REFERENCES playlist_folders(id) ON DELETE SET NULL, position REAL NOT NULL DEFAULT 0) STRICT;
  CREATE TABLE playlists (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', cover TEXT, folder_id TEXT REFERENCES playlist_folders(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'manual', rules TEXT, pinned INTEGER NOT NULL DEFAULT 0, is_public INTEGER NOT NULL DEFAULT 0,
    position REAL NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE playlist_items (
    id TEXT PRIMARY KEY, playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE, position REAL NOT NULL,
    track_id TEXT REFERENCES tracks(id) ON DELETE SET NULL, raw TEXT, match TEXT NOT NULL DEFAULT 'sure', added_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX playlist_items_pl ON playlist_items(playlist_id, position);
  CREATE INDEX playlist_items_tr ON playlist_items(track_id);

  CREATE TABLE likes (track_id TEXT PRIMARY KEY REFERENCES tracks(id) ON DELETE CASCADE, added_at INTEGER NOT NULL) STRICT;
  CREATE TABLE saved_albums (key TEXT PRIMARY KEY, data TEXT NOT NULL, added_at INTEGER NOT NULL) STRICT;
  CREATE TABLE followed_artists (key TEXT PRIMARY KEY, data TEXT NOT NULL, added_at INTEGER NOT NULL) STRICT;
  CREATE TABLE feedback (kind TEXT NOT NULL, value TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(kind, value)) STRICT;

  CREATE TABLE history (id INTEGER PRIMARY KEY, track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE, started_at INTEGER NOT NULL, listened_ms INTEGER NOT NULL, completed INTEGER NOT NULL DEFAULT 0) STRICT;
  CREATE INDEX history_time ON history(started_at);
  CREATE INDEX history_track ON history(track_id, started_at);
  CREATE TABLE search_history (query TEXT PRIMARY KEY, at INTEGER NOT NULL) STRICT;

  CREATE TABLE lyrics_cache (track_id TEXT NOT NULL, source_id TEXT NOT NULL, source TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', fetched_at INTEGER NOT NULL, PRIMARY KEY(track_id, source_id)) STRICT;
  CREATE TABLE lyrics_prefs (track_id TEXT PRIMARY KEY, source_id TEXT, offset_ms INTEGER NOT NULL DEFAULT 0) STRICT;
  CREATE TABLE markers (id INTEGER PRIMARY KEY, track_id TEXT NOT NULL, position_ms INTEGER NOT NULL, name TEXT NOT NULL) STRICT;
  CREATE INDEX markers_track ON markers(track_id);

  CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  CREATE TABLE import_jobs (id TEXT PRIMARY KEY, data TEXT NOT NULL, state TEXT NOT NULL, playlist_id TEXT, created_at INTEGER NOT NULL) STRICT;
  CREATE TABLE import_rows (job_id TEXT NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE, idx INTEGER NOT NULL, raw TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', chosen TEXT, candidates TEXT NOT NULL DEFAULT '[]', PRIMARY KEY(job_id, idx)) STRICT;
  CREATE TABLE deletions (kind TEXT NOT NULL, id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(kind, id)) STRICT;
  `,
  /* 2 — cache de recherche, source préférée par enregistrement, compteurs de quota */
  `
  CREATE TABLE search_cache (provider TEXT NOT NULL, query TEXT NOT NULL, at INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(provider, query)) STRICT;
  CREATE INDEX search_cache_at ON search_cache(at);
  CREATE TABLE preferred_sources (key TEXT PRIMARY KEY, track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE, at INTEGER NOT NULL) STRICT;
  CREATE TABLE recordings (key TEXT NOT NULL, track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE, PRIMARY KEY(key, track_id)) STRICT;
  CREATE TABLE quota (service TEXT NOT NULL, day TEXT NOT NULL, kind TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(service, day, kind)) STRICT;
  `,
];
