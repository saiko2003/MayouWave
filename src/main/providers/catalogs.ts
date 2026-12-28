import type { AlbumRef, ArtistRef, Track } from '@shared/types';
import { detectForm, detectVersion } from '@shared/text';
import { getJson, NetError, parseHttpUrl, throttle, type FetchOpts } from '../net';
import { remoteArt, seg, type Provider } from './types';

/* ---------- iTunes Search : catalogue mondial très large. Métadonnées et lien Apple Music, aucun son dans MayouWave ---------- */
interface IRow { wrapperType: string; kind?: string; artistId: number; collectionId?: number; trackId?: number; artistName: string; collectionName?: string; trackName?: string; trackViewUrl?: string; collectionViewUrl?: string; artistViewUrl?: string; artworkUrl100?: string; releaseDate?: string; trackTimeMillis?: number; trackNumber?: number; discNumber?: number; trackCount?: number; primaryGenreName?: string; trackExplicitness?: string; collectionType?: string }
let country = 'FR';
export const setCatalogCountry = (c: string): void => { if (/^[A-Z]{2}$/.test(c)) country = c; };
const gate = throttle(18, 60000);
const it = async (path: string, p: Record<string, string>, o: FetchOpts & { cacheMs?: number } = {}): Promise<IRow[]> => { await gate(o.signal); return (await getJson<{ results: IRow[] }>(`https://itunes.apple.com/${path}?${new URLSearchParams({ country, ...p })}`, { cacheMs: 3600000, timeoutMs: 9000, ...o })).results; };
const iArt = (u?: string): string | null => remoteArt(u?.replace(/100x100bb/, '600x600bb'));
const iTrack = (r: IRow): Track => ({ id: `itunes:${r.trackId}`, provider: 'itunes', providerId: String(r.trackId), title: r.trackName ?? '', artist: r.artistName, artists: [r.artistName], artistId: String(r.artistId), album: r.collectionName ?? null, albumId: r.collectionId ? `itunes:${r.collectionId}` : null, disc: r.discNumber ?? null, trackNo: r.trackNumber ?? null, year: Number(r.releaseDate?.slice(0, 4)) || null, genre: r.primaryGenreName ?? null, durationMs: r.trackTimeMillis ?? 0, explicit: r.trackExplicitness === 'explicit', version: detectVersion(`${r.trackName} ${/slowed|sped up|nightcore|live/i.test(r.collectionName ?? '') ? r.collectionName : ''}`), artwork: iArt(r.artworkUrl100), playability: 'external', externalUrl: r.trackViewUrl ?? null, verified: true });
const iAlbum = (r: IRow): AlbumRef => ({ key: `itunes:${r.collectionId}`, provider: 'itunes', title: r.collectionName ?? '', artist: r.artistName, artistId: `itunes:${r.artistId}`, year: Number(r.releaseDate?.slice(0, 4)) || null, artwork: iArt(r.artworkUrl100), trackCount: r.trackCount ?? 0, kind: 'album', externalUrl: r.collectionViewUrl ?? null });
export const itunes: Provider = {
  id: 'itunes', name: 'Apple Music (catalogue)', caps: { seek: false, analysis: false, offlineCache: false, auth: 'none' }, ttlMs: 24 * 3600000, page: 100, single: true, slow: true,
  async search(q, { limit, offset, signal }) {
    const ask = (entity: string, n: number) => it('search', { term: q, media: 'music', entity, limit: String(n), ...(offset ? { offset: String(offset) } : {}) }, signal ? { signal } : {});
    const [s, a] = await Promise.allSettled([ask('song', limit), ask('album', limit)]); if (s.status === 'rejected') throw s.reason;
    return { tracks: s.value.filter((x) => x.trackId).map(iTrack), albums: a.status === 'fulfilled' ? a.value.filter((x) => x.collectionId).map(iAlbum) : [] };
  },
  async album(id) { const r = await it('lookup', { id, entity: 'song' }), a = r.find((x) => x.wrapperType === 'collection'); if (!a) throw new NetError('http', 'Album introuvable.', 404); const tracks = r.filter((x) => x.kind === 'song').map(iTrack); return { ...iAlbum(a), trackCount: tracks.length, tracks }; },
  async artist(id) {
    const [songs, albums] = await Promise.all([it('lookup', { id, entity: 'song', limit: '20' }), it('lookup', { id, entity: 'album', limit: '30' })]);
    const a = songs.find((x) => x.wrapperType === 'artist') ?? albums.find((x) => x.wrapperType === 'artist'); if (!a) throw new NetError('http', 'Artiste introuvable.', 404);
    const al = albums.filter((x) => x.wrapperType === 'collection').sort((x, y) => (y.releaseDate ?? '').localeCompare(x.releaseDate ?? '')).map(iAlbum);
    return { key: `itunes:${id}`, provider: 'itunes', name: a.artistName, artwork: al[0]?.artwork ?? null, top: songs.filter((x) => x.kind === 'song').map(iTrack), albums: al, related: [], externalUrl: a.artistViewUrl ?? null };
  },
  async link(url) {
    if (url.hostname !== 'music.apple.com' && url.hostname !== 'itunes.apple.com') return null;
    const song = url.searchParams.get('i') ?? /\/song\/[^/]+\/(\d+)/.exec(url.pathname)?.[1], album = /\/album\/(?:[^/]+\/)?(\d+)/.exec(url.pathname)?.[1];
    const r = await it('lookup', { id: song ?? album ?? '' });
    return r[0] ? (r[0].trackId ? { tracks: [iTrack(r[0])] } : { album: iAlbum(r[0]) }) : null;
  },
};

/* ---------- Openverse : moteur des contenus libres (Jamendo, Wikimedia Commons), lecture complète ---------- */
interface ORow { id: string; title: string; creator?: string | null; url: string; foreign_landing_url: string; license: string; license_version?: string; license_url?: string; source: string; duration?: number | null; thumbnail?: string | null; genres?: string[] | null; audio_set?: { title: string } | null; filetype?: string | null; mature?: boolean; bit_rate?: number | null }
const FROM: Record<string, string> = { jamendo: 'Jamendo', wikimedia_audio: 'Wikimedia Commons', ccmixter: 'ccMixter', freesound: 'Freesound' };
const oTrack = (r: ORow): Track => ({ id: `openverse:${r.id}`, provider: 'openverse', providerId: r.id, title: r.title.trim(), artist: r.creator?.trim() || (FROM[r.source] ?? r.source), artists: r.creator ? [r.creator.trim()] : [], album: r.audio_set?.title ?? null, genre: r.genres?.[0] ?? null, durationMs: r.duration ?? 0, version: detectVersion(r.title), artwork: r.source === 'jamendo' ? remoteArt(r.thumbnail) : null, playability: 'full', externalUrl: r.foreign_landing_url, codec: /ogg/.test(r.filetype ?? '') ? 'vorbis' : r.filetype === 'flac' ? 'flac' : 'mp3', bitrate: r.bit_rate ?? null, popularity: 0.1 });
export const openverse: Provider = {
  id: 'openverse', name: 'Openverse (musique libre)', caps: { seek: true, analysis: true, offlineCache: true, auth: 'none' }, ttlMs: 14 * 24 * 3600000, page: 20, slow: true, single: true,
  async search(q, { offset, signal }) {
    const r = await getJson<{ results: ORow[] }>(`https://api.openverse.org/v1/audio/?${new URLSearchParams({ q, page_size: '20', page: String(1 + Math.floor(offset / 20)), source: 'jamendo,wikimedia_audio', mature: 'false' })}`, { ...(signal ? { signal } : {}), cacheMs: 3600000, timeoutMs: 8000 });
    // Commons contient aussi des prononciations et des discours : seuls les vrais morceaux restent.
    return { tracks: r.results.filter((x) => !x.mature && (x.duration ?? 0) > 45000 && !/pronunciation|speech|audiobook/i.test(`${x.title} ${(x.genres ?? []).join(' ')}`)).map(oTrack) };
  },
  async resolve(t) { const r = await getJson<ORow>(`https://api.openverse.org/v1/audio/${seg(t.providerId)}/`, { cacheMs: 3600000 }); return { url: parseHttpUrl(r.url).toString(), expiresAt: null, codec: t.codec ?? null, bitrate: t.bitrate ?? null, measured: false }; },
};

/* ---------- YouTube : API officielle avec la clé de l'utilisateur, oEmbed pour les liens, lecture dans le lecteur intégré officiel ---------- */
interface YThumb { url: string; width?: number }
interface YSnip { title: string; channelTitle: string; channelId: string; publishedAt?: string; thumbnails?: Record<string, YThumb>; description?: string; resourceId?: { videoId?: string }; videoOwnerChannelTitle?: string; videoOwnerChannelId?: string; liveBroadcastContent?: string; categoryId?: string }
interface YVideo { id: string; snippet: YSnip; contentDetails?: { duration?: string }; statistics?: { viewCount?: string }; status?: { embeddable?: boolean; privacyStatus?: string } }
const YT = 'https://www.googleapis.com/youtube/v3';
export const ytId = (u: URL): string | null => { const h = u.hostname.replace(/^(www|m|music)\./, ''); const id = h === 'youtu.be' ? u.pathname.slice(1).split('/')[0] : /(^|\.)youtube(-nocookie)?\.com$/.test(h) ? (u.searchParams.get('v') ?? /^\/(?:shorts|embed|live|v)\/([\w-]{11})/.exec(u.pathname)?.[1]) : null; return id && /^[\w-]{11}$/.test(id) ? id : null; };
const isYt = (u: URL): boolean => /(^|\.)(youtube(-nocookie)?\.com|youtu\.be)$/.test(u.hostname);
export const isoMs = (d?: string): number => { const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d ?? ''); return m ? ((Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0)) * 1000 : 0; };
const unesc = (s: string): string => s.replace(/&(amp|lt|gt|quot|#39);/g, (_m, k: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[k] ?? '');
const thumb = (id: string): string | null => remoteArt(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
export function ytTrack(id: string, title: string, channel: string, x: Partial<Track> = {}): Track {
  const t = unesc(title), c = unesc(channel);
  return { id: `youtube:${id}`, provider: 'youtube', providerId: id, title: t, artist: c, artists: [c.replace(/\s-\s(Topic|Thème)$/i, '')], album: null, durationMs: 0, version: detectVersion(t), form: detectForm(t, c), artwork: thumb(id), playability: 'embed', externalUrl: `https://www.youtube.com/watch?v=${id}`, verified: /(VEVO|\s-\s(Topic|Thème))$/i.test(c), ...x };
}
const yVideo = (v: YVideo): Track => ytTrack(v.id, v.snippet.title, v.snippet.channelTitle, { artistId: v.snippet.channelId, ...(v.snippet.categoryId ? { music: v.snippet.categoryId === '10' } : {}), year: Number(v.snippet.publishedAt?.slice(0, 4)) || null, durationMs: isoMs(v.contentDetails?.duration), popularity: Math.min(1, Math.log10(1 + Number(v.statistics?.viewCount ?? 0)) / 9), live: v.snippet.liveBroadcastContent === 'live', playability: v.status?.embeddable === false ? 'external' : 'embed' });
export interface YtDeps { key: () => string | null; spend: (kind: 'search' | 'units') => void; list: (id: string) => Promise<string[]> }
let yt: YtDeps = { key: () => null, spend: () => {}, list: () => Promise.reject(new Error('Lecteur indisponible.')) };
export const setYoutube = (d: YtDeps): void => { yt = d; };
const REASON: Record<string, string> = { quotaExceeded: 'Quota YouTube du jour épuisé. Il se recharge à minuit, heure du Pacifique.', rateLimitExceeded: 'YouTube limite les requêtes. Réessaie dans un instant.', keyInvalid: 'Clé YouTube refusée. Vérifie-la dans Réglages › Sources.', accessNotConfigured: 'Active « YouTube Data API v3 » dans le projet Google de ta clé.', badRequest: 'Clé YouTube refusée. Vérifie-la dans Réglages › Sources.' };
const whyNot = (b: unknown): string | null => { const r = (b as { error?: { errors?: { reason?: string }[]; message?: string } })?.error; if (/has not been used|is disabled|are blocked/i.test(r?.message ?? '')) return REASON['accessNotConfigured']!; return /API key/i.test(r?.message ?? '') ? REASON['keyInvalid']! : (REASON[r?.errors?.[0]?.reason ?? ''] ?? null); };
async function y<T>(path: string, p: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const key = yt.key();
  if (!key) throw new NetError('invalid', 'Ajoute ta clé YouTube dans Réglages › Sources pour chercher ici.');
  yt.spend(path === '/search' ? 'search' : 'units');
  // La clé voyage dans un en-tête : elle n'apparaît dans aucune adresse ni aucun journal.
  return await getJson<T>(`${YT}${path}?${new URLSearchParams(p)}`, { headers: { 'x-goog-api-key': key }, cacheMs: 3600000, timeoutMs: 9000, ...(signal ? { signal } : {}), explain: whyNot }).catch((e: unknown) => { throw e instanceof NetError && e.message === REASON['quotaExceeded'] ? new NetError('rate', e.message, e.status, 3600) : e; });
}
/** Vérifie une clé avant de la garder (une unité de quota). Le message dit quoi corriger. */
export async function ytCheckKey(key: string): Promise<void> {
  await getJson(`${YT}/videos?part=id&id=9bZkp7q19f0`, { headers: { 'x-goog-api-key': key }, timeoutMs: 9000, explain: whyNot });
}
async function videos(ids: string[], signal?: AbortSignal): Promise<Track[]> {
  const parts: string[][] = []; for (let i = 0; i < ids.length; i += 50) parts.push(ids.slice(i, i + 50));
  const got = (await Promise.all(parts.map((p) => y<{ items: YVideo[] }>('/videos', { part: 'snippet,contentDetails,statistics,status', id: p.join(','), maxResults: '50' }, signal)))).flatMap((r) => r.items);
  const by = new Map(got.filter((v) => v.status?.privacyStatus !== 'private').map((v) => [v.id, yVideo(v)]));
  return ids.flatMap((i) => by.get(i) ?? []);
}
export const ytVideos = (ids: string[]): Promise<Track[]> => videos(ids);
/** Recherche limitée aux vidéos musicales lisibles dans l'application. */
export async function ytSongSearch(q: string): Promise<Track[]> {
  const r = await y<{ items: { id: { videoId?: string } }[] }>('/search', { part: 'snippet', q: q.slice(0, 200), type: 'video', videoCategoryId: '10', videoEmbeddable: 'true', maxResults: '25' });
  return videos(r.items.flatMap((i) => i.id.videoId ?? []));
}
/** Les mises en ligne d'une chaîne, quatre pages au plus. */
export async function ytUploads(channel: string): Promise<[string, string][]> {
  const up = (await y<{ items?: { contentDetails?: { relatedPlaylists?: { uploads?: string } } }[] }>('/channels', { part: 'contentDetails', id: channel })).items?.[0]?.contentDetails?.relatedPlaylists?.uploads; if (!up) return [];
  const l: [string, string][] = []; let page = '';
  for (let i = 0; i < 4; i++) { const r = await y<{ items: { snippet: YSnip }[]; nextPageToken?: string }>('/playlistItems', { part: 'snippet', playlistId: up, maxResults: '50', ...(page ? { pageToken: page } : {}) }); for (const x of r.items) if (x.snippet.resourceId?.videoId) l.push([x.snippet.resourceId.videoId, unesc(x.snippet.title)]); page = r.nextPageToken ?? ''; if (!page) break; }
  return l;
}
interface OEmbed { title?: string; author_name?: string; author_url?: string; thumbnail_url?: string }
/** Description publique d'une vidéo par le service officiel oEmbed, sans clé. */
export async function ytDescribe(id: string): Promise<Track> {
  try { const r = await getJson<OEmbed>(`https://www.youtube.com/oembed?${new URLSearchParams({ format: 'json', url: `https://www.youtube.com/watch?v=${id}` })}`, { cacheMs: 86400000 }); return ytTrack(id, r.title ?? 'Vidéo YouTube', r.author_name ?? 'YouTube'); }
  catch (e) { if (e instanceof NetError && [400, 401, 403, 404].includes(e.status)) throw new NetError('http', e.status === 401 || e.status === 403 ? 'Cette vidéo refuse la lecture en dehors de YouTube.' : 'Vidéo introuvable ou privée.', e.status); throw e; }
}
const pTracks = new Map<string, string>();
export const youtube: Provider = {
  id: 'youtube', name: 'YouTube', caps: { seek: true, analysis: false, offlineCache: false, auth: 'key' }, ttlMs: 7 * 24 * 3600000, slow: true, single: true, page: 50,
  ready: () => !!yt.key(),
  async search(q, { offset, signal }) {
    const page = offset ? pTracks.get(q) : ''; if (offset && !page) return {};
    const r = await y<{ items: { id: { kind: string; videoId?: string; playlistId?: string; channelId?: string }; snippet: YSnip }[]; nextPageToken?: string }>('/search', { part: 'snippet', q, maxResults: '50', type: 'video,playlist,channel', ...(page ? { pageToken: page } : {}) }, signal);
    if (r.nextPageToken) pTracks.set(q, r.nextPageToken); else pTracks.delete(q);
    const ids = r.items.flatMap((i) => i.id.videoId ?? []), of = (k: string) => r.items.filter((i) => i.id.kind === `youtube#${k}`), pic = (s: YSnip) => remoteArt(s.thumbnails?.['high']?.url ?? s.thumbnails?.['default']?.url);
    return {
      tracks: ids.length ? await videos(ids, signal) : [],
      playlists: of('playlist').map((i): AlbumRef => ({ key: `youtube:${i.id.playlistId}`, provider: 'youtube', title: unesc(i.snippet.title), artist: unesc(i.snippet.channelTitle), artwork: pic(i.snippet), kind: 'playlist', externalUrl: `https://www.youtube.com/playlist?list=${i.id.playlistId}` })),
      artists: of('channel').map((i): ArtistRef => ({ key: `youtube:${i.id.channelId}`, provider: 'youtube', name: unesc(i.snippet.title), artwork: pic(i.snippet), externalUrl: `https://www.youtube.com/channel/${i.id.channelId}` })),
    };
  },
  async track(id) { return yt.key() ? ((await videos([id]))[0] ?? ytDescribe(id)) : ytDescribe(id); },
  async album(id) {
    const url = `https://www.youtube.com/playlist?list=${id}`;
    if (yt.key()) {
      const info = (await y<{ items: { snippet: YSnip }[] }>('/playlists', { part: 'snippet', id })).items[0]; if (!info) throw new NetError('http', 'Playlist introuvable ou privée.', 404);
      const ids: string[] = []; let page = '';
      do { const r = await y<{ items: { snippet: YSnip }[]; nextPageToken?: string }>('/playlistItems', { part: 'snippet', playlistId: id, maxResults: '50', ...(page ? { pageToken: page } : {}) }); ids.push(...r.items.flatMap((i) => i.snippet.resourceId?.videoId ?? [])); page = r.nextPageToken ?? ''; } while (page && ids.length < 500);
      const tracks = await videos(ids); return { key: `youtube:${id}`, provider: 'youtube', title: unesc(info.snippet.title), artist: unesc(info.snippet.channelTitle), artwork: tracks[0]?.artwork ?? null, kind: 'playlist', externalUrl: url, trackCount: tracks.length, tracks };
    }
    // Sans clé, le lecteur officiel donne lui-même la liste des vidéos de la playlist.
    const [meta, ids] = await Promise.all([getJson<OEmbed>(`https://www.youtube.com/oembed?${new URLSearchParams({ format: 'json', url })}`, { cacheMs: 3600000 }), yt.list(id)]);
    const tracks: Track[] = [], todo = ids.slice(0, 200).map((v, i) => ({ v, i })), out: (Track | undefined)[] = [];
    await Promise.all(Array.from({ length: 6 }, async () => { for (let j = todo.shift(); j; j = todo.shift()) out[j.i] = await ytDescribe(j.v).catch(() => undefined); }));
    for (const t of out) if (t) tracks.push(t);
    return { key: `youtube:${id}`, provider: 'youtube', title: meta.title ?? 'Playlist YouTube', artist: meta.author_name ?? 'YouTube', artwork: tracks[0]?.artwork ?? null, kind: 'playlist', externalUrl: url, trackCount: tracks.length, tracks };
  },
  async artist(id) {
    const c = (await y<{ items: { snippet: YSnip & { title: string }; statistics?: { subscriberCount?: string }; contentDetails?: { relatedPlaylists?: { uploads?: string } } }[] }>('/channels', { part: 'snippet,statistics,contentDetails', id })).items[0]; if (!c) throw new NetError('http', 'Chaîne introuvable.', 404);
    const up = c.contentDetails?.relatedPlaylists?.uploads, r = up ? await y<{ items: { snippet: YSnip }[] }>('/playlistItems', { part: 'snippet', playlistId: up, maxResults: '50' }) : { items: [] }, pl = await y<{ items: { id: string; snippet: YSnip }[] }>('/playlists', { part: 'snippet', channelId: id, maxResults: '25' }).catch(() => ({ items: [] }));
    const top = (await videos(r.items.flatMap((i) => i.snippet.resourceId?.videoId ?? []))).sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
    return { key: `youtube:${id}`, provider: 'youtube', name: unesc(c.snippet.title), artwork: remoteArt(c.snippet.thumbnails?.['high']?.url), followers: Number(c.statistics?.subscriberCount ?? 0), bio: c.snippet.description?.slice(0, 500) || null, top, related: [], externalUrl: `https://www.youtube.com/channel/${id}`, albums: pl.items.map((p) => ({ key: `youtube:${p.id}`, provider: 'youtube' as const, title: unesc(p.snippet.title), artist: unesc(c.snippet.title), artwork: remoteArt(p.snippet.thumbnails?.['high']?.url), kind: 'playlist' as const })) };
  },
  async link(url) {
    if (!isYt(url)) return null;
    const id = ytId(url), list = url.searchParams.get('list');
    // Un lien « vidéo dans une playlist » donne les deux. Les mix automatiques (RD…) n'existent que pour un compte.
    if (id && (!list || !/^[\w-]{10,60}$/.test(list) || /^RD/.test(list))) return { tracks: [await youtube.track!(id)] };
    if (list && /^[\w-]{10,60}$/.test(list)) { const one = id ? await youtube.track!(id).catch(() => null) : null; try { const r = await getJson<OEmbed>(`https://www.youtube.com/oembed?${new URLSearchParams({ format: 'json', url: `https://www.youtube.com/playlist?list=${list}` })}`, { cacheMs: 3600000 }); return { ...(one ? { tracks: [one] } : {}), album: { key: `youtube:${list}`, provider: 'youtube', title: r.title ?? 'Playlist YouTube', artist: r.author_name ?? 'YouTube', artwork: remoteArt(r.thumbnail_url), kind: 'playlist', externalUrl: `https://www.youtube.com/playlist?list=${list}` } }; } catch (e) { if (one) return { tracks: [one] }; throw e; } }
    const ch = /^\/channel\/(UC[\w-]{22})/.exec(url.pathname)?.[1];
    if (ch && yt.key()) { const { top: _t, albums: _a, related: _r, ...artist } = await youtube.artist!(ch); return { artist }; }
    throw new NetError('invalid', 'Ce lien YouTube ne désigne ni une vidéo ni une playlist.');
  },
};

/* ---------- SoundCloud : recherche avec les identifiants de l'utilisateur, lecture dans le widget officiel ---------- */
interface SRow { id: number; urn?: string; title: string; duration?: number; permalink_url: string; artwork_url?: string | null; genre?: string | null; playback_count?: number; access?: string; user?: { username: string; permalink_url?: string; avatar_url?: string }; isrc?: string | null; release_year?: number | null }
let sc: { id: () => string; secret: () => string | null } = { id: () => '', secret: () => null };
export const setSoundcloud = (d: typeof sc): void => { sc = d; };
let scTok: { v: string; exp: number } | null = null;
async function scToken(): Promise<string> {
  if (scTok && scTok.exp > Date.now() + 60000) return scTok.v;
  const r = await getJson<{ access_token: string; expires_in: number }>('https://secure.soundcloud.com/oauth/token', { method: 'POST', headers: { authorization: `Basic ${Buffer.from(`${sc.id()}:${sc.secret()}`).toString('base64')}`, 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials' });
  scTok = { v: r.access_token, exp: Date.now() + r.expires_in * 1000 };
  return scTok.v;
}
/** L'identifiant durable est l'adresse publique : c'est elle que le widget officiel sait lire. */
const scTrack = (url: string, title: string, artist: string, x: Partial<Track> = {}): Track => ({ id: `soundcloud:${new URL(url).pathname}`, provider: 'soundcloud', providerId: url, title, artist, artists: [artist], album: null, durationMs: 0, version: detectVersion(title), artwork: null, playability: 'embed', externalUrl: url, ...x });
export const soundcloud: Provider = {
  id: 'soundcloud', name: 'SoundCloud', caps: { seek: true, analysis: false, offlineCache: false, auth: 'key' }, ttlMs: 12 * 3600000, page: 50,
  ready: () => !!(sc.id() && sc.secret()),
  async search(q, { offset, limit, signal }) {
    const r = await getJson<SRow[] | { collection: SRow[] }>(`https://api.soundcloud.com/tracks?${new URLSearchParams({ q, limit: String(Math.min(50, limit)), offset: String(offset), access: 'playable,preview' })}`, { headers: { authorization: `OAuth ${await scToken()}` }, ...(signal ? { signal } : {}), cacheMs: 600000 });
    return { tracks: (Array.isArray(r) ? r : r.collection).map((t) => scTrack(t.permalink_url.split('?')[0]!, t.title, t.user?.username ?? 'SoundCloud', { durationMs: t.duration ?? 0, genre: t.genre || null, isrc: t.isrc ?? null, year: t.release_year ?? null, artwork: remoteArt((t.artwork_url ?? t.user?.avatar_url)?.replace('-large', '-t500x500')), popularity: Math.min(1, Math.log10(1 + (t.playback_count ?? 0)) / 8), playability: t.access === 'preview' ? 'external' : 'embed' })) };
  },
  async link(url) {
    if (!/(^|\.)soundcloud\.com$/.test(url.hostname) || url.pathname.length < 2) return null;
    const clean = `https://soundcloud.com${url.pathname.replace(/\/$/, '')}`;
    const r = await getJson<{ title?: string; author_name?: string; thumbnail_url?: string }>(`https://soundcloud.com/oembed?${new URLSearchParams({ format: 'json', url: url.hostname === 'on.soundcloud.com' ? url.toString() : clean })}`, { cacheMs: 600000 });
    const by = r.author_name ?? 'SoundCloud', title = (r.title ?? 'SoundCloud').replace(` by ${by}`, '');
    return { tracks: [scTrack(clean, title, by, { artwork: remoteArt(r.thumbnail_url) })] };
  },
};

/* ---------- Bandcamp : reconnaissance des liens par leurs balises publiques de partage. Écoute sur Bandcamp ---------- */
export const bandcamp: Provider = {
  id: 'bandcamp', name: 'Bandcamp', caps: { seek: false, analysis: false, offlineCache: false, auth: 'none' },
  async search() { return {}; },
  async link(url) {
    if (!/\.bandcamp\.com$/.test(url.hostname) || !/^\/(track|album)\//.test(url.pathname)) return null;
    const m = await openGraph(`${url.origin}${url.pathname}`), full = m['og:title'] ?? 'Bandcamp', i = full.lastIndexOf(', by '), title = i > 0 ? full.slice(0, i) : full, artist = i > 0 ? full.slice(i + 5) : (m['og:site_name'] ?? 'Bandcamp');
    return { tracks: [{ id: `bandcamp:${url.hostname}${url.pathname}`, provider: 'bandcamp', providerId: `${url.hostname}${url.pathname}`, title, artist, artists: [artist], album: url.pathname.startsWith('/album/') ? title : null, durationMs: 0, version: detectVersion(title), artwork: remoteArt(m['og:image']), playability: 'external', externalUrl: `${url.origin}${url.pathname}`, verified: true }] };
  },
};
/** Balises OpenGraph destinées aux aperçus de liens. */
export async function openGraph(url: string): Promise<Record<string, string>> {
  const { request, readBody } = await import('../net'), r = await request(url, { headers: { accept: 'text/html' }, timeoutMs: 9000 });
  if (r.status !== 200) { r.stream.resume(); throw new NetError('http', 'Page introuvable.', r.status); }
  const html = (await readBody(r, 3_000_000)).toString('utf8'), out: Record<string, string> = {};
  for (const m of html.matchAll(/<meta\s+(?:property|name)="((?:og|music):[\w:]+)"\s+content="([^"]*)"/g)) out[m[1]!] ??= unesc(m[2]!);
  return out;
}

/* ---------- Spotify : catalogue avec le compte de l'utilisateur. Métadonnées et lien, jamais de son ---------- */
interface PTrack { id: string; name: string; duration_ms: number; explicit?: boolean; popularity?: number; artists: { id: string; name: string }[]; album?: { id: string; name: string; release_date?: string; images?: { url: string }[] }; external_ids?: { isrc?: string }; external_urls?: { spotify?: string } }
let sp: { on: () => boolean; api: <T>(path: string) => Promise<T> } = { on: () => false, api: () => Promise.reject(new Error('Spotify n’est pas connecté.')) };
export const setSpotify = (d: typeof sp): void => { sp = d; };
const spTrack = (t: PTrack): Track => ({ id: `spotify:${t.id}`, provider: 'spotify', providerId: t.id, title: t.name, artist: t.artists.map((a) => a.name).join(', '), artists: t.artists.map((a) => a.name), album: t.album?.name ?? null, year: Number(t.album?.release_date?.slice(0, 4)) || null, durationMs: t.duration_ms, isrc: t.external_ids?.isrc ?? null, explicit: !!t.explicit, version: detectVersion(t.name), artwork: remoteArt(t.album?.images?.[0]?.url), playability: 'external', externalUrl: t.external_urls?.spotify ?? `https://open.spotify.com/track/${t.id}`, popularity: t.popularity != null ? t.popularity / 100 : null, verified: true });
export const spotifyCatalog: Provider = {
  id: 'spotify', name: 'Spotify (catalogue)', caps: { seek: false, analysis: false, offlineCache: false, auth: 'oauth' }, ttlMs: 24 * 3600000, single: true, page: 10,
  ready: () => sp.on(),
  async search(q, { offset }) {
    interface Row { id: string; name: string; images?: { url: string }[] | null; artists?: { name: string }[]; owner?: { display_name?: string }; release_date?: string; total_tracks?: number; tracks?: { total?: number }; followers?: { total?: number } }
    const r = await sp.api<{ tracks?: { items: (PTrack | null)[] }; albums?: { items: (Row | null)[] }; artists?: { items: (Row | null)[] }; playlists?: { items: (Row | null)[] } }>(`/search?${new URLSearchParams({ q, type: 'track,album,artist,playlist', limit: '10', offset: String(offset) })}`);
    const rows = (l?: { items: (Row | null)[] }): Row[] => (l?.items ?? []).filter((x): x is Row => !!x?.id), ref = (x: Row, kind: 'album' | 'playlist'): AlbumRef => ({ key: `spotify:${kind}:${x.id}`, provider: 'spotify', title: x.name, artist: x.artists?.map((a) => a.name).join(', ') ?? x.owner?.display_name ?? 'Spotify', artwork: remoteArt(x.images?.[0]?.url), year: Number(x.release_date?.slice(0, 4)) || null, trackCount: x.total_tracks ?? x.tracks?.total ?? 0, kind, externalUrl: `https://open.spotify.com/${kind}/${x.id}` });
    return { tracks: (r.tracks?.items ?? []).filter((t): t is PTrack => !!t?.id).map(spTrack), albums: rows(r.albums).map((x) => ref(x, 'album')), playlists: rows(r.playlists).map((x) => ref(x, 'playlist')), artists: rows(r.artists).map((x): ArtistRef => ({ key: `spotify:${x.id}`, provider: 'spotify', name: x.name, artwork: remoteArt(x.images?.[0]?.url), followers: x.followers?.total ?? 0, externalUrl: `https://open.spotify.com/artist/${x.id}` })) };
  },
  async link(url) {
    const m = url.hostname === 'open.spotify.com' ? /\/(track|album|playlist|artist)\/(\w+)/.exec(url.pathname) : null; if (!m) return null;
    if (m[1] === 'track' && sp.on()) { try { return { tracks: [spTrack(await sp.api<PTrack>(`/tracks/${m[2]}`))] }; } catch { /* description publique à la place */ } }
    const page = `https://open.spotify.com/${m[1]}/${m[2]}`, og = await openGraph(page), title = og['og:title'] ?? 'Lien Spotify', bits = (og['og:description'] ?? '').split(' · ');
    if (m[1] !== 'track') return { album: { key: `spotify:${m[1]}:${m[2]}`, provider: 'spotify', title, artist: bits[0] ?? 'Spotify', artwork: remoteArt(og['og:image']), kind: m[1] === 'album' ? 'album' : 'playlist', externalUrl: page } };
    return { tracks: [{ id: `spotify:${m[2]}`, provider: 'spotify', providerId: m[2]!, title, artist: bits[0] ?? 'Spotify', artists: (bits[0] ?? '').split(', ').filter(Boolean), album: bits[1] ?? null, year: Number(bits.at(-1)) || null, durationMs: Number(og['music:duration'] ?? 0) * 1000, version: detectVersion(title), artwork: remoteArt(og['og:image']), playability: 'external', externalUrl: page, verified: true }] };
  },
};
