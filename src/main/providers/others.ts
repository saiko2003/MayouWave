import type { AlbumRef, ArtistRef, Track } from '@shared/types';
import { detectVersion } from '@shared/text';
import { getJson, NetError, parseHttpUrl } from '../net';
import { remoteArt, seg, type Provider } from './types';

/* ---------- Radio Browser : annuaire communautaire de flux radio ---------- */
interface Station { stationuuid: string; name: string; url: string; url_resolved?: string; homepage?: string; favicon?: string; tags?: string; country?: string; codec?: string; bitrate?: number; hls?: number; lastcheckok?: number }
const RB = 'https://de1.api.radio-browser.info/json';
const toStation = (s: Station): Track => ({
  id: `radio:${s.stationuuid}`, provider: 'radio', providerId: s.stationuuid, title: s.name.trim(), artist: [s.country, s.tags?.split(',').slice(0, 2).join(', ')].filter(Boolean).join(' · ') || 'Radio en direct', artists: [],
  album: null, durationMs: 0, version: 'studio', artwork: s.favicon?.startsWith('https://') ? remoteArt(s.favicon) : null, playability: s.hls ? 'external' : 'full', live: true, externalUrl: s.homepage || null, codec: s.codec?.toLowerCase() ?? null, bitrate: s.bitrate ? s.bitrate * 1000 : null, genre: 'Radio',
});
export const radio: Provider = {
  id: 'radio', name: 'Radio Browser', caps: { seek: false, analysis: true, offlineCache: false, auth: 'none' }, page: 30, single: true,
  async search(query, { limit, offset, signal }) {
    const r = await getJson<Station[]>(`${RB}/stations/search?${new URLSearchParams({ name: query, limit: String(limit), offset: String(offset), hidebroken: 'true', order: 'clickcount', reverse: 'true' })}`, { ...(signal ? { signal } : {}), cacheMs: 600000, timeoutMs: 8000 });
    return { radios: r.map(toStation) };
  },
  async trending() { return (await getJson<Station[]>(`${RB}/stations/search?limit=24&hidebroken=true&order=clickcount&reverse=true&countrycode=FR`, { cacheMs: 3600000 })).map(toStation); },
  async resolve(t) {
    // /json/url signale l'écoute à l'annuaire et renvoie l'adresse actuelle de la station.
    const r = await getJson<{ ok: boolean | string; url: string }>(`${RB}/url/${seg(t.providerId)}`);
    if (!r.url) throw new NetError('http', 'Cette radio n’émet plus.', 404);
    return { url: parseHttpUrl(r.url).toString(), expiresAt: null, codec: t.codec ?? null, bitrate: t.bitrate ?? null, measured: false, live: true };
  },
};

/* ---------- Adresse audio directe ---------- */
export function directTrack(url: string, title?: string): Track {
  const u = parseHttpUrl(url);
  const name = title || decodeURIComponent(u.pathname.split('/').pop() || u.hostname).replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_+]/g, ' ') || u.hostname;
  return { id: `url:${Buffer.from(u.toString()).toString('base64url')}`, provider: 'url', providerId: u.toString(), title: name, artist: u.hostname, artists: [u.hostname], album: null, durationMs: 0, version: detectVersion(name), artwork: null, playability: 'full', externalUrl: null };
}
export const direct: Provider = {
  id: 'url', name: 'Adresse directe', caps: { seek: true, analysis: true, offlineCache: false, auth: 'none' },
  async search() { return {}; },
  async resolve(t) { return { url: parseHttpUrl(t.providerId).toString(), expiresAt: null, codec: null, bitrate: null, measured: false }; },
};

/* ---------- Jamendo : nécessite un client_id gratuit fourni par l'utilisateur ---------- */
interface JTrack { id: string; name: string; duration: number; artist_id: string; artist_name: string; album_name?: string; album_id?: string; releasedate?: string; album_image?: string; image?: string; audio?: string; shareurl?: string }
let jamendoId = '';
export const setJamendoId = (id: string): void => { jamendoId = id.trim(); };
async function jam<T>(path: string, p: Record<string, string>, signal?: AbortSignal): Promise<T[]> {
  if (!jamendoId) throw new NetError('invalid', 'Ajoute ton identifiant Jamendo dans Réglages › Sources.');
  const r = await getJson<{ headers: { status: string; error_message?: string }; results: T[] }>(`https://api.jamendo.com/v3.0${path}?${new URLSearchParams({ client_id: jamendoId, format: 'json', ...p })}`, { ...(signal ? { signal } : {}), cacheMs: 300000 });
  if (r.headers.status !== 'success') throw new NetError('http', `Jamendo : ${r.headers.error_message || 'erreur'}`);
  return r.results;
}
const jTrack = (t: JTrack): Track => ({
  id: `jamendo:${t.id}`, provider: 'jamendo', providerId: t.id, title: t.name, artist: t.artist_name, artists: [t.artist_name], artistId: t.artist_id, album: t.album_name ?? null, albumId: t.album_id ? `jamendo:${t.album_id}` : null,
  year: t.releasedate ? Number(t.releasedate.slice(0, 4)) || null : null, durationMs: Number(t.duration) * 1000, version: detectVersion(t.name), artwork: remoteArt(t.album_image || t.image), playability: 'full', externalUrl: t.shareurl ?? null, codec: 'mp3',
});
export const jamendo: Provider = {
  id: 'jamendo', name: 'Jamendo', caps: { seek: true, analysis: true, offlineCache: false, auth: 'key' },
  async search(query, { limit, offset, signal }) { return { tracks: (await jam<JTrack>('/tracks/', { search: query, limit: String(limit), offset: String(offset), audioformat: 'mp32' }, signal)).map(jTrack) }; },
  async resolve(t) {
    const r = await jam<JTrack>('/tracks/', { id: t.providerId, audioformat: 'mp32' });
    if (!r[0]?.audio) throw new NetError('http', 'Titre indisponible sur Jamendo.', 404);
    return { url: r[0].audio, expiresAt: null, codec: 'mp3', bitrate: null, measured: false };
  },
  async album(id) {
    const r = await jam<{ id: string; name: string; artist_name: string; artist_id: string; image?: string; releasedate?: string; shareurl?: string; tracks: JTrack[] }>('/albums/tracks/', { id });
    const a = r[0];
    if (!a) throw new NetError('http', 'Album introuvable sur Jamendo.', 404);
    const key = `jamendo:${a.id}`;
    const tracks = a.tracks.map((t, i) => ({ ...jTrack({ ...t, artist_name: a.artist_name, artist_id: a.artist_id, album_name: a.name, album_id: a.id, ...(a.image ? { album_image: a.image } : {}) }), trackNo: i + 1 }));
    return { key, provider: 'jamendo', title: a.name, artist: a.artist_name, artwork: remoteArt(a.image), year: Number(a.releasedate?.slice(0, 4)) || null, kind: 'album', trackCount: tracks.length, tracks, externalUrl: a.shareurl ?? null };
  },
};

/* ---------- Deezer : catalogue commercial, extraits de 30 s et lien vers le service ---------- */
interface DTrack { id: number; title: string; duration: number; isrc?: string; link: string; preview?: string; explicit_lyrics?: boolean; rank?: number; artist: { id: number; name: string; picture_medium?: string }; album?: { id: number; title: string; cover_medium?: string }; readable?: boolean }
interface DAlbum { id: number; title: string; cover_medium?: string; link: string; nb_tracks?: number; artist?: { name: string }; release_date?: string; tracks?: { data: DTrack[] } }
const dz = async <T>(path: string, signal?: AbortSignal): Promise<T> => {
  const r = await getJson<T & { error?: { message: string; code: number } }>(`https://api.deezer.com${path}`, { ...(signal ? { signal } : {}), cacheMs: 600000, timeoutMs: 8000 });
  if (r.error) throw new NetError(r.error.code === 4 ? 'rate' : 'http', `Deezer : ${r.error.message}`);
  return r;
};
const dTrack = (t: DTrack, al?: DAlbum): Track => {
  const album = t.album ?? al;
  return { id: `deezer:${t.id}`, provider: 'deezer', providerId: String(t.id), title: t.title, artist: t.artist.name, artists: [t.artist.name], artistId: String(t.artist.id), album: album?.title ?? null, albumId: album ? `deezer:${album.id}` : null, durationMs: t.duration * 1000, isrc: t.isrc ?? null, explicit: !!t.explicit_lyrics, version: detectVersion(t.title), artwork: remoteArt(album?.cover_medium), playability: t.preview ? 'preview' : 'external', externalUrl: t.link, codec: 'mp3', popularity: t.rank ? Math.min(1, t.rank / 1_000_000) : null, verified: true };
};
const dAlbum = (a: DAlbum): AlbumRef => ({ key: `deezer:${a.id}`, provider: 'deezer', title: a.title, artist: a.artist?.name ?? '', artwork: remoteArt(a.cover_medium), trackCount: a.nb_tracks ?? 0, year: Number(a.release_date?.slice(0, 4)) || null, kind: 'album', externalUrl: a.link });
interface DArtist { id: number; name: string; picture_medium?: string; nb_fan?: number; link?: string }
const dArtist = (a: DArtist): ArtistRef => ({ key: `deezer:${a.id}`, provider: 'deezer', name: a.name, artwork: remoteArt(a.picture_medium), followers: a.nb_fan ?? 0, externalUrl: a.link ?? `https://www.deezer.com/artist/${a.id}` });
interface DPlaylist { id: number; title: string; picture_medium?: string; nb_tracks?: number; link?: string; user?: { name: string }; tracks?: { data: DTrack[] } }
const dPlaylist = (p: DPlaylist): AlbumRef => ({ key: `deezer:p${p.id}`, provider: 'deezer', title: p.title, artist: p.user?.name ?? 'Deezer', artwork: remoteArt(p.picture_medium), trackCount: p.nb_tracks ?? 0, kind: 'playlist', externalUrl: p.link ?? `https://www.deezer.com/playlist/${p.id}` });
/** Suggestions instantanées pendant la frappe. */
export async function deezerSuggest(q: string, signal?: AbortSignal): Promise<{ tracks: Track[]; artists: ArtistRef[] }> { const r = await dz<{ tracks?: { data: DTrack[] }; artists?: { data: DArtist[] } }>(`/search/autocomplete?q=${encodeURIComponent(q)}&limit=5`, signal); return { tracks: (r.tracks?.data ?? []).map((x) => dTrack(x)), artists: (r.artists?.data ?? []).map(dArtist) }; }
/** Sorties récentes d'un artiste, pour « Nouveautés ». */
export async function deezerReleases(artistId: string): Promise<AlbumRef[]> { const a = await dz<{ data: DAlbum[] }>(`/artist/${seg(artistId)}/albums?limit=40`); return a.data.sort((x, y) => (y.release_date ?? '').localeCompare(x.release_date ?? '')).map((x) => ({ ...dAlbum(x), releaseDate: x.release_date ?? null })); }
export async function deezerArtist(name: string): Promise<ArtistRef | null> { const r = await dz<{ data: DArtist[] }>(`/search/artist?q=${encodeURIComponent(name)}&limit=3`); const x = r.data[0]; return x ? dArtist(x) : null; }
export async function deezerRelated(artistId: string): Promise<ArtistRef[]> { return (await dz<{ data: DArtist[] }>(`/artist/${seg(artistId)}/related?limit=12`)).data.map(dArtist); }
export async function deezerTop(artistId: string, limit = 10): Promise<Track[]> { return (await dz<{ data: DTrack[] }>(`/artist/${seg(artistId)}/top?limit=${limit}`)).data.map((x) => dTrack(x)); }
/** L'enregistrement exact d'un code ISRC, ou rien. */
export async function deezerIsrc(isrc: string): Promise<Track | null> { try { return dTrack(await dz<DTrack>(`/track/isrc:${seg(isrc.toUpperCase().replace(/[^A-Z0-9]/g, ''))}`)); } catch (e) { if (e instanceof NetError && e.code === 'http') return null; throw e; } }
/** Toutes les pages d'une liste. */
async function everything<T>(path: string, max: number): Promise<{ data: T[] }> { const data: T[] = []; for (;;) { const r = await dz<{ data: T[]; next?: string }>(`${path}?limit=100&index=${data.length}`); data.push(...r.data); if (!r.next || !r.data.length || data.length >= max) return { data }; } }
export const deezer: Provider = {
  id: 'deezer', name: 'Deezer (extraits)', caps: { seek: true, analysis: true, offlineCache: false, auth: 'none' }, ttlMs: 6 * 3600000, page: 50,
  async search(query, { limit, offset, signal }) {
    const e = encodeURIComponent(query), at = `limit=${limit}&index=${offset}`;
    const [t, a, r, p] = await Promise.allSettled([dz<{ data: DTrack[] }>(`/search?q=${e}&${at}`, signal), dz<{ data: DAlbum[] }>(`/search/album?q=${e}&${at}`, signal), dz<{ data: DArtist[] }>(`/search/artist?q=${e}&${at}`, signal), dz<{ data: DPlaylist[] }>(`/search/playlist?q=${e}&${at}`, signal)]);
    if (t.status === 'rejected') throw t.reason;
    return { tracks: t.value.data.map((x) => dTrack(x)), albums: a.status === 'fulfilled' ? a.value.data.map(dAlbum) : [], artists: r.status === 'fulfilled' ? (r.value.data as DArtist[]).map(dArtist) : [], playlists: p.status === 'fulfilled' ? (p.value.data as DPlaylist[]).map(dPlaylist) : [] };
  },
  async resolve(t) {
    // Les liens d'extrait sont signés et expirent : on les redemande à chaque lecture.
    const r = await getJson<DTrack>(`https://api.deezer.com/track/${seg(t.providerId)}`);
    if (!r.preview) throw new NetError('http', 'Aucun extrait disponible pour ce titre.', 404);
    const exp = /exp=(\d+)/.exec(r.preview)?.[1];
    return { url: r.preview, expiresAt: exp ? Number(exp) * 1000 : Date.now() + 600000, codec: 'mp3', bitrate: 128000, measured: false };
  },
  async album(id) {
    if (id.startsWith('p')) { const pid = seg(id.slice(1)), p = await dz<DPlaylist>(`/playlist/${pid}`), rows = p.tracks?.data ?? [];
      // L'API donne la playlist par tranches : on la complète jusqu'au bout.
      while (rows.length < Math.min(2000, p.nb_tracks ?? 0)) { const more = (await dz<{ data: DTrack[] }>(`/playlist/${pid}/tracks?limit=100&index=${rows.length}`)).data; if (!more.length) break; rows.push(...more); }
      const tracks = rows.map((t) => dTrack(t)); return { ...dPlaylist(p), trackCount: tracks.length, tracks }; }
    const a = await dz<DAlbum>(`/album/${seg(id)}`);
    const tracks = (a.tracks?.data ?? []).map((t, i) => ({ ...dTrack({ ...t, album: { id: a.id, title: a.title, ...(a.cover_medium ? { cover_medium: a.cover_medium } : {}) } }), trackNo: i + 1 }));
    return { ...dAlbum(a), trackCount: tracks.length, tracks };
  },
  async artist(id) {
    const [a, t, al, rel] = await Promise.all([dz<DArtist>(`/artist/${seg(id)}`), dz<{ data: DTrack[] }>(`/artist/${seg(id)}/top?limit=50`), everything<DAlbum>(`/artist/${seg(id)}/albums`, 400), dz<{ data: DArtist[] }>(`/artist/${seg(id)}/related?limit=10`)]);
    return { ...dArtist(a), top: t.data.map((x) => dTrack(x)), albums: al.data.map((x) => dAlbum({ ...x, artist: { name: a.name } })), related: rel.data.map(dArtist) };
  },
  async link(url) {
    const m = /(^|\.)deezer\.com$/.test(url.hostname) ? /\/(track|album|artist|playlist)\/(\d+)/.exec(url.pathname) : null;
    if (!m) return null;
    if (m[1] === 'track') return { tracks: [dTrack(await dz<DTrack>(`/track/${m[2]}`))] };
    if (m[1] === 'album') return { album: dAlbum(await dz<DAlbum>(`/album/${m[2]}`)) };
    if (m[1] === 'playlist') return { album: dPlaylist(await dz<DPlaylist>(`/playlist/${m[2]}`)) };
    return { artist: dArtist(await dz<DArtist>(`/artist/${m[2]}`)) };
  },
};
/** Recherche par ISRC, utile pour confirmer une correspondance d'import. */
export async function deezerByIsrc(isrc: string): Promise<Track | null> { try { return dTrack(await dz<DTrack>(`/track/isrc:${seg(isrc)}`)); } catch { return null; } }
