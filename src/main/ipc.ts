import { ytCheckKey } from './providers/catalogs';
import { canEncrypt } from './platform';
import { app, BrowserWindow, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'node:crypto';
import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { schemas, type ApiArg, type ApiName, type TrackRef } from '@shared/api';
import type { AlbumDetail, ArtistDetail, Marker, PlaylistEntry, Scene, SourceId, Track } from '@shared/types';
import { FX_PRESETS } from '@shared/engine';
import { parseAny } from '@shared/lyrics';
import { toCsv, toM3u } from '@shared/playlistFormats';
import type { Db } from './db';
import type { Library } from './library';
import { AUDIO_EXTENSIONS } from './library/formats';
import { readLog } from './log';
import type { Player } from './player';
import type { ArtService } from './protocol';
import type { Provider } from './providers/types';
import { backupSchema, exportBackup, previewBackup, restoreBackup, type Backup } from './services/backup';
import type { Collection } from './services/collection';
import type { Imports } from './services/imports';
import type { LyricsService } from './services/lyrics';
import type { SearchService } from './services/search';
import { builtinScenes, themeSchema, type SettingsStore } from './services/settings';
import { toRoomTrack, type Social } from './services/social';
import type { Official } from './services/official';
import type { Secrets } from './services/secrets';
import type { Spotify } from './services/spotify';
import type { Explorer } from './windows/explore';
import type { Taste } from './services/taste';
import { DEV_URL, ORIGIN, type Windows } from './windows';

export interface Ctx {
  official: Official; explorer: Explorer; secrets: Secrets;
  db: Db; lib: Library; player: Player; art: ArtService; providers: Map<string, Provider>; col: Collection; imports: Imports; lyrics: LyricsService; search: SearchService;
  settings: SettingsStore; social: Social; spotify: Spotify; taste: Taste; win: Windows; quit: () => void; globalShortcuts: () => Record<string, boolean>; toast: (m: string, kind?: 'info' | 'error') => void; subscribe: (id: number, on: boolean) => void; firstRun: boolean;
}
type Handlers = { [K in ApiName]: (a: ApiArg<K>, e: IpcMainInvokeEvent) => unknown };
const FILES = (name: string) => name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').slice(0, 120) || 'MayouWave';

export function createHandlers(c: Ctx) {
  const { db, lib, player, col, settings, taste, lyrics, social, win } = c;
  const resolve = (refs: TrackRef[]): Track[] => {
    const known = new Map(db.tracks(refs.map((r) => (typeof r === 'string' ? r : r.id))).map((t) => [t.id, t]));
    return refs.flatMap((r) => { const id = typeof r === 'string' ? r : r.id; const k = known.get(id); if (typeof r === 'string') return k ?? []; return r.provider === 'local' ? (k ?? []) : ({ ...r, liked: k?.liked ?? false } as Track); });
  };
  const one = (r: TrackRef): Track => { const t = resolve([r])[0]; if (!t) throw new Error('Titre introuvable.'); return t; };
  const current = (): Track => { const t = player.snapshot().item?.track; if (!t) throw new Error('Aucun titre en cours.'); return t; };
  const parent = (e: IpcMainInvokeEvent): BrowserWindow => BrowserWindow.fromWebContents(e.sender) ?? win.main!;
  async function save(e: IpcMainInvokeEvent, name: string, ext: string, data: string | Uint8Array): Promise<boolean> {
    const r = await dialog.showSaveDialog(parent(e), { defaultPath: path.join(app.getPath('documents'), `${FILES(name)}.${ext}`), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (r.canceled || !r.filePath) return false;
    await writeFile(r.filePath, data);
    return true;
  }
  async function open(e: IpcMainInvokeEvent, name: string, extensions: string[], max: number, multi = false): Promise<{ name: string; path: string; data: Buffer }[]> {
    const r = await dialog.showOpenDialog(parent(e), { properties: ['openFile', ...(multi ? ['multiSelections' as const] : [])], filters: [{ name, extensions }] });
    const out: { name: string; path: string; data: Buffer }[] = [];
    for (const p of r.filePaths) { if ((await stat(p)).size > max) throw new Error('Ce fichier est trop volumineux.'); out.push({ name: path.basename(p), path: p, data: await readFile(p) }); }
    return out;
  }
  const sendLyrics = <T>(s: T): T => { win.broadcast('lyrics', s); return s; };
  const pending = new Map<string, Backup>();
  const scenes = (): Scene[] => [...builtinScenes, ...(db.kvGet<Scene[]>('scenes') ?? [])];
  const wave = async (): Promise<void> => {
    const s = await taste.wave(25);
    if (!s.length) throw new Error('Rien à proposer pour l’instant. Ajoute un dossier, choisis des artistes ou vérifie ta connexion.');
    db.kvSet('waveReasons', Object.fromEntries(s.map((x) => [x.track.id, x.reason])));
    player.playTracks(s.map((x) => x.track), 0, { kind: 'wave', id: 'wave', name: 'Ma vague' });
  };
  const missing = () => db.all<{ path: string; reason: string }>('SELECT path, reason FROM scan_failures ORDER BY at DESC LIMIT 100').map((f) => ({ file: path.basename(f.path), reason: f.reason }));

  const h = {
    'app.boot': () => ({ settings: settings.value, snapshot: player.snapshot(), queue: player.queueSnapshot(), devices: player.devices, version: app.getVersion(), scenes: scenes(), social: social.status(), memberId: social.memberId, scan: lib.progress, firstRun: c.firstRun, genres: lib.genres().slice(0, 6).map((g) => (typeof g === 'string' ? g : (g as { name: string }).name)), spotifyConnected: c.spotify.connected, providers: [...c.providers.values()].map((p) => ({ id: p.id, name: p.name, caps: p.caps })), shortcuts: c.globalShortcuts() }),
    'app.window': ({ action }, e) => {
      const w = parent(e);
      if (action === 'minimize') w.minimize(); else if (action === 'maximize') { if (w.isMaximized()) w.unmaximize(); else w.maximize(); } else if (action === 'close') w.close(); else if (action === 'show') win.showMain(); else if (w === win.main) w.setFullScreen(action === 'fullscreen');
    },
    'app.open': ({ url }) => { if (!/^https:\/\//.test(url)) throw new Error('Lien refusé.'); return shell.openExternal(url); },
    'app.quit': () => c.quit(),
    'app.exportLogs': (_a, e) => save(e, 'journal-mayouwave', 'txt', readLog()),
    'settings.set': ({ patch }) => settings.set(patch),
    'settings.theme': async ({ action, id }, e) => {
      if (action === 'export') { const t = settings.value.themes.find((x) => x.id === (id ?? settings.value.themeId)); return t ? save(e, `theme-${t.name}`, 'json', JSON.stringify(t, null, 2)) : false; }
      const f = (await open(e, 'Thème', ['json'], 20000))[0];
      if (!f) return false;
      let raw: unknown;
      try { raw = JSON.parse(f.data.toString('utf8')); } catch { throw new Error('Ce fichier n’est pas un thème valide.'); }
      const r = themeSchema.safeParse(raw);
      if (!r.success) throw new Error('Thème refusé : seules des couleurs au format #RRGGBB sont acceptées.');
      const t = { ...r.data, id: randomUUID() };
      settings.set({ themes: [...settings.value.themes, t], themeId: t.id });
      return true;
    },
    'shortcuts.global': () => c.globalShortcuts(),
    'cache.info': () => ({ art: c.art.size(), limitMb: settings.value.cacheLimitMb }),
    'cache.clear': () => { c.art.trim(true); c.search.clearCache(); return c.art.size(); },

    'player.play': ({ refs, index, context, startMs }) => { const at = refs[index]; const list = resolve(refs); const id = typeof at === 'string' ? at : at?.id; const i = list[index]?.id === id ? index : list.findIndex((t) => t.id === id); player.playTracks(list, Math.max(0, i), context, startMs ?? 0); },
    'player.playLibrary': ({ sort, desc, filter, startId }) => { const ts = lib.list({ sort, desc, ...(filter ? { filter } : {}), offset: 0, limit: 20000 }).tracks.filter((t) => !t.missing); player.playTracks(ts, Math.max(0, startId ? ts.findIndex((t) => t.id === startId) : player.snapshot().shuffle ? Math.floor(Math.random() * ts.length) : 0), { kind: 'library', id: 'library', name: 'Bibliothèque' }); },
    'player.cmd': (m) => {
      switch (m.type) {
        case 'play': case 'retry': player.play(); break; case 'pause': player.pause(); break; case 'toggle': player.toggle(); break; case 'next': player.next(); break; case 'prev': player.prev(); break;
        case 'mute': settings.set({ muted: !settings.value.muted }); break; case 'seek': player.seek(m.ms); break; case 'volume': settings.set({ volume: m.v, muted: false }); break; case 'shuffle': player.setShuffle(m.on); break; case 'repeat': player.setRepeat(m.mode); break;
        case 'rate': player.setRate(m.rate); break; case 'loop': player.setLoop(m.a, m.b); break; case 'sleep': player.setSleep(m.mode, m.minutes ?? 0); break; case 'jump': player.jump(m.uid); break;
        case 'likeCurrent': { const t = current(); col.like([t], !player.snapshot().liked); break; }
      }
    },
    'fx.preset': ({ id }) => { const p = FX_PRESETS[id]; settings.set({ preservePitch: p.preservePitch, fx: p.fx }); player.setRate(p.rate); },
    'queue.get': () => player.queueSnapshot(),
    'queue.add': ({ refs, where, index }) => player.enqueue(resolve(refs), where, index),
    'queue.remove': ({ uids }) => player.remove(uids),
    'queue.move': ({ uid, section, index }) => player.move(uid, section, index),
    'queue.clear': ({ what }) => player.clear(what),
    'queue.restore': () => player.restoreQueue(),
    'queue.save': ({ name }) => { const q = player.q; const id = col.create(name); col.addTracks(id, [...(q.current ? [q.current] : []), ...q.manual, ...q.upcoming].map((i) => i.track)); return id; },

    'search.run': ({ query, seq }) => { if (!query.trim()) { c.search.cancel(); return; } void c.search.run(query, seq, (r) => win.broadcast('search', r)).catch((x: unknown) => console.warn('[recherche]', (x as Error).message)); },
    'search.more': () => c.search.more(),
    'search.suggest': ({ query, online }) => c.search.suggest(query, online),
    'sources.get': ({ ref }) => c.search.sources(one(ref)),
    'sources.prefer': ({ ref, source, play }) => { const t = one(ref), src = source ? one(source) : null; c.search.prefer(t, src); if (play && src) { const s = player.snapshot(), q = player.q; if (s.item && (s.item.track.id === t.id || s.item.track.id === src.id)) player.swapCurrent(src, true); else player.playTracks([src], 0, { kind: 'search', id: src.id, name: src.title }); void q; } },
    'sources.status': () => {
      const s = settings.value, day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date()), used = db.get<{ used: number }>("SELECT used FROM quota WHERE service='youtube' AND day=? AND kind='search'", day)?.used ?? 0;
      return { list: [...c.providers.values()].map((p) => ({ id: p.id, name: p.name, enabled: s.providers[p.id as SourceId] ?? true, ready: p.ready?.() ?? true, caps: p.caps })), youtube: { key: !!c.secrets.get('youtubeKey'), used, limit: 100 }, soundcloud: !!c.secrets.get('soundcloudSecret'), spotify: c.spotify.connected };
    },
    'sources.secret': async ({ id, value }) => { if (id === 'youtube' && value?.trim()) await ytCheckKey(value.trim()); c.secrets.set(id === 'youtube' ? 'youtubeKey' : 'soundcloudSecret', value?.trim() || null); c.search.clearCache(); if (value?.trim() && !canEncrypt()) c.toast('Aucun trousseau de mots de passe trouvé : la clé sera oubliée à la fermeture de MayouWave.', 'error'); },
    'official.event': (e, ev) => { if (ev.sender !== win[c.official.host]?.webContents) return; if (e.e === 'ready') c.official.ready(); else if (e.e === 'list') c.official.listed(e.req, e.ids); else player.onOfficial(e); },
    'explore.open': ({ site, query, lists }) => { if (win.main) c.explorer.open(win.main, site, query, lists); },
    'explore.bounds': (r) => c.explorer.bounds(r),
    'explore.nav': ({ action }) => c.explorer.nav(action),
    'search.probe': ({ refs }) => c.search.probe(resolve(refs)),
    'search.history': () => c.search.history(),
    'search.remember': ({ query }) => c.search.remember(query),
    'search.forget': ({ query }) => c.search.forget(query),

    'library.list': (a) => lib.list({ sort: a.sort, desc: a.desc, offset: a.offset, limit: a.limit, ...(a.filter ? { filter: a.filter } : {}), ...(a.missing ? { missing: true } : {}) }),
    'library.albums': ({ filter }) => lib.albums(filter ?? ''),
    'library.overview': () => ({ folders: lib.folders(), genres: lib.genres(), failures: missing(), missing: db.get<{ c: number }>('SELECT COUNT(*) c FROM tracks WHERE missing=1 AND in_library=1')!.c, total: db.get<{ c: number }>('SELECT COUNT(*) c FROM tracks WHERE in_library=1')!.c, scan: lib.progress }),
    'library.pick': async ({ kind }, e) => {
      const r = await dialog.showOpenDialog(parent(e), kind === 'folder' ? { title: 'Ajouter un dossier de musique', defaultPath: app.getPath('music'), properties: ['openDirectory', 'multiSelections'] } : { title: 'Ajouter des fichiers', defaultPath: app.getPath('music'), properties: ['openFile', 'multiSelections'], filters: [{ name: 'Audio', extensions: AUDIO_EXTENSIONS }] });
      if (r.canceled) return false;
      void lib.add(r.filePaths);
      return true;
    },
    'library.addPaths': async ({ paths, play }) => openPaths(c, paths, !!play),
    'library.removeRoot': ({ path: p }) => lib.removeRoot(p),
    'library.rescan': () => { void lib.rescan(); },
    'library.control': ({ action }) => lib.control(action),
    'library.relocate': async ({ id }, e) => { const f = await dialog.showOpenDialog(parent(e), { title: 'Retrouver le fichier', properties: ['openFile'], filters: [{ name: 'Audio', extensions: AUDIO_EXTENSIONS }] }); if (!f.filePaths[0]) return false; await lib.relocate(id, f.filePaths[0]); const t = db.track(id); if (t) player.updateTrack(t); return true; },
    'library.remove': ({ ids }) => col.removeFromLibrary(ids),
    'library.reveal': ({ id }) => { const p = lib.filePath(id); if (p) shell.showItemInFolder(p); },

    'catalog.album': async ({ key }): Promise<AlbumDetail> => {
      const [p, rest] = split(key);
      if (p === 'local') { const tracks = lib.albumTracks(rest), ref = lib.albums().find((a) => a.key === key); if (!tracks.length || !ref) throw new Error('Cet album n’est plus dans ta bibliothèque.'); return { ...ref, tracks, saved: col.isSaved(key) }; }
      const pr = c.providers.get(p);
      if (!pr?.album) throw new Error('Cette source ne propose pas de page d’album.');
      const a = await pr.album(rest), likes = new Set(col.likes().map((t) => t.id));
      return { ...a, tracks: a.tracks.map((t) => ({ ...t, liked: likes.has(t.id) })), saved: col.isSaved(key) };
    },
    'catalog.artist': async ({ key }): Promise<ArtistDetail> => {
      const [p, rest] = split(key);
      if (p === 'local') { const ts = lib.artistTracks(rest); const names = new Set(ts.map((t) => t.album)); return { key, provider: 'local', name: rest, artwork: ts.find((t) => t.artwork)?.artwork ?? null, trackCount: ts.length, top: ts.slice(0, 50), albums: lib.albums().filter((a) => names.has(a.title) && (a.artist === rest || ts.some((t) => t.album === a.title && (t.albumArtist ?? t.artist) === a.artist))), related: [], followed: col.isFollowed(key) }; }
      const pr = c.providers.get(p);
      if (!pr?.artist) throw new Error('Cette source ne propose pas de page d’artiste.');
      return { ...(await pr.artist(rest)), followed: col.isFollowed(key) };
    },
    'catalog.track': ({ id }) => db.track(id),
    'catalog.link': async ({ url }) => { const u = new URL(url); if (u.protocol !== 'https:') throw new Error('Lien refusé.'); for (const p of c.providers.values()) { const t = (await p.link?.(u))?.tracks?.[0]; if (t) { if (t.provider !== 'local') db.upsertTrack(t); return t; } } return null; },

    'collection.get': () => ({ playlists: col.playlists(), folders: col.folders(), albums: col.albums(), artists: col.artists(), likes: db.get<{ c: number }>('SELECT COUNT(*) c FROM likes')!.c }),
    'collection.likes': () => col.likes(),
    'collection.like': ({ refs, on }) => col.like(resolve(refs), on),
    'collection.saveAlbum': ({ album, on }) => col.saveAlbum(album as AlbumDetail, on),
    'collection.follow': ({ artist, on }) => col.follow(artist as ArtistDetail, on),
    'collection.undo': () => col.undo(),
    'playlist.get': ({ id }): { playlist: ReturnType<Collection['playlist']>; entries: PlaylistEntry[] } => ({ playlist: col.playlist(id), entries: col.entries(id) }),
    'playlist.create': ({ name, folderId, rules, refs, description }) => { const id = col.create(name, { folderId: folderId ?? null, description: description ?? '', ...(rules ? { rules, kind: 'smart' as const } : {}) }); if (refs?.length) col.addTracks(id, resolve(refs)); return id; },
    'playlist.update': ({ id, patch }) => col.update(id, patch as Parameters<Collection['update']>[1]),
    'playlist.cover': async ({ id }, e) => { const f = (await open(e, 'Image', ['jpg', 'jpeg', 'png', 'webp', 'gif'], 25 * 1024 * 1024))[0]; if (!f) return false; col.update(id, { cover: await c.art.store(f.data) }); return true; },
    'playlist.remove': ({ id }) => col.remove(id),
    'playlist.duplicate': ({ id }) => col.duplicate(id),
    'playlist.add': ({ id, refs, index }) => col.addTracks(id, resolve(refs), index),
    'playlist.removeEntries': ({ id, entries }) => col.removeEntries(id, entries),
    'playlist.move': ({ id, entries, index }) => col.moveEntries(id, entries, index),
    'playlist.resolve': ({ entryId, ref }) => col.resolveEntry(entryId, one(ref)),
    'playlist.candidates': async (raw) => (await c.imports.candidates(raw)).list,
    'playlist.export': async ({ id, format }, e) => {
      const p = col.playlist(id);
      if (!p) return false;
      const items = col.entries(id).map((x) => (x.track ? { title: x.track.title, artist: x.track.artist, album: x.track.album, durationMs: x.track.durationMs, isrc: x.track.isrc ?? null, url: x.track.provider === 'local' ? null : (x.track.externalUrl ?? null), path: x.track.provider === 'local' ? lib.filePath(x.track.id) : null } : { ...x.raw!, path: null }));
      const data = format === 'm3u8' ? toM3u(p.name, items) : format === 'csv' ? toCsv([['Title', 'Artist', 'Album', 'Duration (ms)', 'ISRC', 'URL'], ...items.map((t) => [t.title, t.artist, t.album, t.durationMs, t.isrc, t.url])]) : JSON.stringify({ format: 'mayouwave-playlist', version: 1, name: p.name, tracks: items.map(({ path: _p, ...t }) => t) }, null, 2);
      return save(e, p.name, format, data);
    },
    'playlist.preview': ({ rules }) => { const ts = col.smart(rules); return { count: ts.length, sample: ts.slice(0, 6) }; },
    'folder.create': ({ name, parentId }) => col.createFolder(name, parentId),
    'folder.update': ({ id, name, parentId }) => col.updateFolder(id, { ...(name ? { name } : {}), ...(parentId !== undefined ? { parentId } : {}) }),
    'folder.remove': ({ id }) => col.removeFolder(id),

    'import.pick': async (_a, e) => { const fs = await open(e, 'Playlists', ['m3u', 'm3u8', 'pls', 'csv', 'tsv', 'json'], 30 * 1024 * 1024, true); return fs.flatMap((f) => importFile(c, f.path, f.data)); },
    'import.link': ({ url }) => c.imports.fromLink(url, (id) => c.spotify.playlist(id)),
    'import.list': () => c.imports.list(),
    'import.get': ({ id }) => c.imports.get(id),
    'import.control': ({ id, action }) => c.imports[action](id),
    'import.choose': ({ id, index, trackId }) => c.imports.choose(id, index, trackId),
    'import.commit': ({ id }) => c.imports.commit(id),
    'import.report': ({ id }, e) => save(e, `rapport-${c.imports.get(id)?.name ?? 'import'}`, 'csv', c.imports.report(id)),
    'spotify.connect': async () => { await c.spotify.connect(); return true; },
    'spotify.disconnect': () => c.spotify.disconnect(),
    'spotify.playlists': () => c.spotify.playlists(),

    'lyrics.get': async (a) => { const t = player.snapshot().item?.track; return t ? lyrics.get(t, a?.refresh) : null; },
    'lyrics.choose': ({ source }) => sendLyrics(lyrics.choose(current(), source)),
    'lyrics.offset': ({ ms }) => sendLyrics(lyrics.offset(current(), ms)),
    'lyrics.save': (l) => sendLyrics(lyrics.savePersonal(current(), l as Parameters<LyricsService['savePersonal']>[1])),
    'lyrics.parse': ({ text }) => parseAny(text),
    'lyrics.removePersonal': () => sendLyrics(lyrics.removePersonal(current())),
    'lyrics.importFile': async (_a, e) => { const t = current(), f = (await open(e, 'Paroles', ['lrc', 'elrc', 'srt', 'ttml', 'txt'], 2_000_000))[0]; if (!f) return null; const r = parseAny(f.data.toString('utf8'), f.name); if (!r.lines.length) throw new Error('Aucune parole lisible dans ce fichier.'); return sendLyrics(lyrics.savePersonal(t, r)); },
    'lyrics.export': (_a, e) => { const t = current(), s = lyrics.exportLrc(t); if (!s) throw new Error('Aucune parole à exporter.'); return save(e, `${t.artist} - ${t.title}`, 'lrc', s); },
    'art.palette': ({ url }) => c.art.palette(url).catch(() => null),

    'home.get': () => { const s = player.snapshot(); return taste.home(s.item && s.status !== 'playing' && s.positionMs > 5000 && !s.item.track.live ? { track: s.item.track, positionMs: s.positionMs } : null); },
    'home.universe': ({ name }) => taste.universe(name),
    'library.duplicates': () => taste.duplicates(),
    'home.refresh': ({ force }) => taste.refreshHome(force),
    'wave.start': wave,
    'wave.preview': async () => taste.wave(12),
    'radio.start': async ({ ref }) => { const t = one(ref), more = await taste.similar(t, new Set([t.id])); player.playTracks([t, ...more], 0, { kind: 'wave', id: t.id, name: `Radio · ${t.title}` }); },
    'feedback.add': ({ kind, ref }) => { const t = one(ref); taste.feedback(kind, t); if (player.snapshot().item?.track.id === t.id && player.queueSnapshot().total) player.next(); },
    'feedback.list': () => taste.feedbackList(),
    'feedback.remove': ({ kind, value }) => taste.removeFeedback(kind, value),
    'history.get': ({ limit, offset }) => taste.history(limit, offset),
    'history.clear': ({ ids }) => taste.clearHistory(ids),
    'stats.get': ({ range, year, month }) => taste.stats(range, year, month),
    'stats.export': ({ png }, e) => save(e, `MayouWave-recap-${new Date().getFullYear()}`, 'png', Buffer.from(png.slice(png.indexOf(',') + 1), 'base64')),
    'markers.list': ({ trackId }): Marker[] => db.all<{ id: number; position_ms: number; name: string }>('SELECT * FROM markers WHERE track_id=? ORDER BY position_ms', trackId).map((m) => ({ id: m.id, positionMs: m.position_ms, name: m.name })),
    'markers.add': ({ trackId, positionMs, name }) => { db.run('INSERT INTO markers(track_id,position_ms,name) VALUES(?,?,?)', trackId, Math.round(positionMs), name); },
    'markers.remove': ({ id }) => { db.run('DELETE FROM markers WHERE id=?', id); },

    'scenes.list': scenes,
    'scenes.apply': ({ id }) => {
      const s = scenes().find((x) => x.id === id);
      if (!s) throw new Error('Scène introuvable.');
      settings.set({ ...(s.widget ? { widget: s.widget } : {}), ...(s.eq ? { eqEnabled: s.eq.enabled, eqPreamp: s.eq.preamp, eqBands: s.eq.bands, eqPreset: s.eq.name } : {}), ...(s.outputDevice !== undefined ? { outputDevice: s.outputDevice } : {}), ...(s.crossfadeSec !== undefined ? { crossfadeSec: s.crossfadeSec } : {}), ...(s.reduceMotion ? { reduceMotion: s.reduceMotion } : {}), ...(s.gfx ? { gfx: s.gfx } : {}), ...(s.themeId && settings.value.themes.some((x) => x.id === s.themeId) ? { themeId: s.themeId } : {}), ...(s.fx ? { fx: s.fx } : {}), ...(s.preservePitch !== undefined ? { preservePitch: s.preservePitch } : {}), ...(s.fullscreen ? { fullscreen: s.fullscreen } : {}) });
      if (s.widget?.visible !== undefined) win.toggleWidget(s.widget.visible);
      if (s.lyricsWindow !== undefined) win.toggleLyrics(s.lyricsWindow);
      // Le volume glisse sur une seconde au lieu de sauter.
      if (s.volume !== undefined) { const from = settings.value.volume, to = s.volume; for (let i = 1; i <= 20; i++) setTimeout(() => settings.set({ volume: from + ((to - from) * i) / 20 }), i * 50); }
      return s.name;
    },
    'scenes.save': ({ name, id }) => { const v = settings.value, s: Scene = { id: id ?? randomUUID(), name, builtin: false, widget: { format: v.widget.format, visible: v.widget.visible, alwaysOnTop: v.widget.alwaysOnTop, opacity: v.widget.opacity, sober: v.widget.sober, gameMode: v.widget.gameMode, pane: v.widget.pane, style: v.widget.style }, eq: { enabled: v.eqEnabled, preamp: v.eqPreamp, bands: v.eqBands, name: v.eqPreset }, outputDevice: v.outputDevice, volume: v.volume, lyricsWindow: v.lyricsWindow.visible, crossfadeSec: v.crossfadeSec, reduceMotion: v.reduceMotion, gfx: v.gfx, themeId: v.themeId, fx: v.fx, preservePitch: v.preservePitch, fullscreen: v.fullscreen }; db.kvSet('scenes', [...(db.kvGet<Scene[]>('scenes') ?? []).filter((x) => x.id !== s.id), s]); return scenes(); },
    'scenes.remove': ({ id }) => { db.kvSet('scenes', (db.kvGet<Scene[]>('scenes') ?? []).filter((x) => x.id !== id)); return scenes(); },

    'backup.export': ({ history }, e) => save(e, `MayouWave-sauvegarde-${new Date().toISOString().slice(0, 10)}`, 'json', JSON.stringify(exportBackup(db, settings, history))),
    'backup.pick': async (_a, e) => {
      const f = (await open(e, 'Sauvegarde MayouWave', ['json'], 200 * 1024 * 1024))[0];
      if (!f) return null;
      let raw: unknown;
      try { raw = JSON.parse(f.data.toString('utf8')); } catch { throw new Error('Ce fichier n’est pas une sauvegarde MayouWave.'); }
      const r = backupSchema.safeParse(raw);
      if (!r.success) throw new Error('Ce fichier n’est pas une sauvegarde MayouWave valide.');
      const token = randomUUID();
      pending.clear(); pending.set(token, r.data);
      return { token, ...previewBackup(db, r.data) };
    },
    'backup.restore': ({ token, conflicts, settings: s }) => { const b = pending.get(token); if (!b) throw new Error('Sélectionne à nouveau la sauvegarde.'); restoreBackup(db, settings, b, { conflicts, settings: s }); pending.clear(); col.onChange(); },

    'widget.toggle': ({ show }) => win.toggleWidget(show),
    'widget.drag': ({ phase }) => win.drag(phase),
    'widget.pointer': ({ inside }) => win.pointer(inside),
    'widget.navigate': (p) => { win.showMain(); win.main?.webContents.send('mw:navigate', p); },
    'widget.anchor': () => win.anchorFor(),
    'widget.display': () => win.nextDisplay(),
    'stage.toggle': ({ show }) => win.toggleStage(show),
    'lyricsWindow.toggle': ({ show }) => win.toggleLyrics(show),
    'levels.subscribe': ({ on }, e) => c.subscribe(e.sender.id, on),

    'share.link': ({ kind, id }) => social.share(kind, id),
    'social.status': async () => ({ ...(await social.refresh()), memberId: social.memberId }),
    'social.auth': ({ mode, email, password, username }) => social.auth(mode, { email, password, ...(username ? { username } : {}) }),
    'social.oauth': ({ provider }) => shell.openExternal(social.oauthUrl(provider)),
    'social.logout': () => social.logout(),
    'social.deleteAccount': ({ password }) => social.remove(password),
    'social.profile': ({ username }) => social.api<import('@shared/types').Profile>('GET', username ? `/v1/profiles/${encodeURIComponent(username)}` : '/v1/me'),
    'social.updateProfile': ({ patch }) => social.updateProfile(patch),
    'social.uploadImage': async ({ kind }, e) => { const f = (await open(e, 'Image', ['png', 'jpg', 'jpeg', 'gif', 'webp'], 32 * 1024 * 1024))[0]; if (!f) return false; await social.upload(kind, f.data); return true; },
    'social.friends': () => social.api<import('@shared/types').Profile[]>('GET', '/v1/friends'),
    'social.friend': (a) => social.api<import('@shared/types').Profile>('POST', '/v1/friends', a),
    'social.sync': () => social.sync(),
    'room.create': ({ name }) => social.createRoom(name),
    'room.join': async ({ code, guestName }) => { await social.join(code, guestName); return social.memberId; },
    'room.leave': () => social.leave(),
    'room.cmd': (m) => { if (m.type === 'suggest') social.cmd({ type: 'suggest', track: toRoomTrack(one(m.ref)) }); else social.cmd(m); },
  } satisfies Handlers;
  return h;
}
export type ApiHandlers = ReturnType<typeof createHandlers>;
const split = (key: string): [string, string] => { const i = key.indexOf(':'); return [key.slice(0, i), key.slice(i + 1)]; };

function importFile(c: Ctx, file: string, data: Buffer): string[] {
  const text = data[0] === 0xff && data[1] === 0xfe ? data.toString('utf16le') : data.toString('utf8').includes('\uFFFD') ? data.toString('latin1') : data.toString('utf8');
  const ids = c.imports.fromFile(path.basename(file), text), dir = path.dirname(file);
  // Les chemins relatifs d'un M3U partent du dossier de la playlist.
  for (const id of ids) for (const r of c.db.all<{ idx: number; raw: string }>('SELECT idx, raw FROM import_rows WHERE job_id=?', id)) { const raw = JSON.parse(r.raw) as { path?: string }; if (raw.path && !path.isAbsolute(raw.path)) { raw.path = path.resolve(dir, raw.path); c.db.run('UPDATE import_rows SET raw=? WHERE job_id=? AND idx=?', JSON.stringify(raw), id, r.idx); } }
  return ids;
}
/** Fichiers déposés, ouverts avec MayouWave ou transmis par une seconde instance. */
export async function openPaths(c: Ctx, paths: string[], play: boolean): Promise<{ imports: string[]; added: number }> {
  const lists = paths.filter((p) => /\.(m3u8?|pls|csv|tsv|json)$/i.test(p)), media = paths.filter((p) => !lists.includes(p));
  const imports: string[] = [];
  for (const p of lists) { if ((await stat(p)).size < 30 * 1024 * 1024) imports.push(...importFile(c, p, await readFile(p))); }
  if (media.length) {
    await c.lib.add(media);
    if (play) { const ts = media.flatMap((p) => { const r = c.db.get<{ id: string }>('SELECT id FROM tracks WHERE path=?', path.resolve(p)); const t = r && c.db.track(r.id); return t ? [t] : []; }); if (ts.length) c.player.playTracks(ts, 0, { kind: 'files', id: 'files', name: 'Fichiers' }); }
  }
  return { imports, added: media.length };
}

export function registerIpc(c: Ctx): ApiHandlers {
  const h = createHandlers(c);
  const dev = DEV_URL;
  ipcMain.handle('mw', async (e, name: unknown, arg: unknown) => {
    const url = e.senderFrame?.url ?? '';
    if (!c.win.isUi(e.sender) || e.senderFrame !== e.sender.mainFrame || !(url.startsWith(`${ORIGIN}/`) || (dev && url.startsWith(dev)))) throw new Error('Expéditeur refusé.');
    if (typeof name !== 'string' || !Object.hasOwn(schemas, name)) throw new Error('Commande inconnue.');
    const key = name as ApiName, p = schemas[key].safeParse(arg);
    if (!p.success) return { ok: false, error: 'Requête invalide.' };
    try { return { ok: true, value: await (h[key] as (a: unknown, e: IpcMainInvokeEvent) => unknown)(p.data, e) }; } catch (x) { if (!(x instanceof Error)) throw x; console.warn(`[${name}]`, x.message); return { ok: false, error: x.message }; }
  });
  return h;
}
