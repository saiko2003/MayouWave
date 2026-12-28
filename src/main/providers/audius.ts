import type { AlbumRef, ArtistRef, Track } from '@shared/types';
import { detectVersion } from '@shared/text';
import { getJson, NetError } from '../net';
import { remoteArt, seg, type Provider } from './types';

const BASE = 'https://api.audius.co/v1';
const q = (path: string, p: Record<string, string | number> = {}): string => `${BASE}${path}?${new URLSearchParams({ app_name: 'MayouWave', ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)])) })}`;

interface AUser { id: string; name: string; handle: string; bio?: string | null; follower_count?: number; track_count?: number; profile_picture?: Record<string, string> | null; is_deactivated?: boolean; is_verified?: boolean }
interface ATrack {
  id: string; title: string; duration: number; genre?: string | null; release_date?: string | null; artwork?: Record<string, string> | null; user: AUser; isrc?: string | null; permalink?: string;
  is_streamable?: boolean; is_stream_gated?: boolean; is_delete?: boolean; is_unlisted?: boolean; is_available?: boolean; access?: { stream?: boolean }; parental_warning_type?: string | null; play_count?: number;
  remix_of?: { tracks?: unknown[] | null } | null; album_backlink?: { playlist_id?: number; playlist_name?: string } | null;
}
interface APlaylist { id: string; playlist_name: string; description?: string | null; is_album: boolean; is_private?: boolean; is_delete?: boolean; is_stream_gated?: boolean; artwork?: Record<string, string> | null; user: AUser; track_count?: number; release_date?: string | null; permalink?: string }
const pic = (a?: Record<string, string> | null): string | null => remoteArt(a?.['480x480'] ?? a?.['1000x1000'] ?? a?.['150x150']);

/** Un titre payant, réservé ou retiré n'est jamais présenté comme écoutable. */
const listenable = (t: ATrack): boolean => t.is_streamable !== false && !t.is_stream_gated && t.access?.stream !== false && t.is_available !== false;
function toTrack(t: ATrack): Track {
  const v = detectVersion(t.title);
  return {
    id: `audius:${t.id}`, provider: 'audius', providerId: t.id, title: t.title.trim(), artist: t.user.name.trim(), artists: [t.user.name.trim()], artistId: t.user.id,
    album: t.album_backlink?.playlist_name ?? null, year: t.release_date ? new Date(t.release_date).getFullYear() || null : null, genre: t.genre ?? null,
    durationMs: (t.duration || 0) * 1000, isrc: t.isrc || null, explicit: t.parental_warning_type === 'Explicit', version: v === 'studio' && t.remix_of?.tracks?.length ? 'remix' : v,
    artwork: pic(t.artwork), playability: listenable(t) ? 'full' : 'external', externalUrl: t.permalink ? `https://audius.co${t.permalink}` : null, codec: 'mp3',
    popularity: Math.min(1, Math.log10(1 + (t.play_count ?? 0)) / 6.5), verified: !!t.user.is_verified && !t.title.includes(' - '),
  };
}
const visible = (t: ATrack): boolean => !!t?.user && !t.is_delete && !t.is_unlisted && !t.user.is_deactivated;
const toAlbum = (p: APlaylist): AlbumRef => ({
  key: `audius:${p.id}`, provider: 'audius', title: p.playlist_name, artist: p.user.name, artistId: p.user.id, artwork: pic(p.artwork), trackCount: p.track_count ?? 0,
  year: p.release_date ? new Date(p.release_date).getFullYear() || null : null, kind: p.is_album ? 'album' : 'playlist', externalUrl: p.permalink ? `https://audius.co${p.permalink}` : null,
});
const toArtist = (u: AUser): ArtistRef => ({ key: `audius:${u.id}`, provider: 'audius', name: u.name, artwork: pic(u.profile_picture), followers: u.follower_count ?? 0, trackCount: u.track_count ?? 0, bio: u.bio ?? null, externalUrl: `https://audius.co/${u.handle}` });
const okPl = (p: APlaylist): boolean => !!p?.user && !p.is_private && !p.is_delete && !p.is_stream_gated;
type D<T> = { data: T | null };

export const audius: Provider = {
  id: 'audius', name: 'Audius', caps: { seek: true, analysis: true, offlineCache: false, auth: 'none' }, ttlMs: 3600000, page: 50,
  async search(query, { limit, offset, signal }) {
    const o = { ...(signal ? { signal } : {}), cacheMs: 120000, timeoutMs: 9000 };
    const [t, u, p] = await Promise.allSettled([
      getJson<D<ATrack[]>>(q('/tracks/search', { query, limit, offset }), o),
      getJson<D<AUser[]>>(q('/users/search', { query, limit: 20, offset }), o),
      getJson<D<APlaylist[]>>(q('/playlists/search', { query, limit, offset }), o),
    ]);
    if (t.status === 'rejected') throw t.reason;
    const pls = p.status === 'fulfilled' ? (p.value.data ?? []).filter(okPl).map(toAlbum) : [];
    return {
      tracks: (t.value.data ?? []).filter(visible).map(toTrack),
      artists: u.status === 'fulfilled' ? (u.value.data ?? []).filter((x) => !x.is_deactivated && (x.track_count ?? 0) > 0).map(toArtist) : [],
      albums: pls.filter((x) => x.kind === 'album'), playlists: pls.filter((x) => x.kind === 'playlist'),
    };
  },
  async resolve(t) {
    // Le point d'entrée renvoie une redirection signée neuve à chaque appel : elle n'expire donc pas côté application.
    return { url: q(`/tracks/${seg(t.providerId)}/stream`), expiresAt: null, codec: 'mp3', bitrate: null, measured: false };
  },
  async track(id) {
    const r = await getJson<D<ATrack>>(q(`/tracks/${seg(id)}`), { cacheMs: 60000 });
    if (!r.data || !visible(r.data)) throw new NetError('http', 'Ce titre n’est plus disponible sur Audius.', 404);
    return toTrack(r.data);
  },
  async album(id) {
    const [p, t] = await Promise.all([getJson<D<APlaylist[]>>(q(`/playlists/${seg(id)}`), { cacheMs: 300000 }), getJson<D<ATrack[]>>(q(`/playlists/${seg(id)}/tracks`), { cacheMs: 300000 })]);
    const pl = p.data?.[0];
    if (!pl) throw new NetError('http', 'Album introuvable sur Audius.', 404);
    const ref = toAlbum(pl);
    const tracks = (t.data ?? []).filter(visible).map((x, i) => ({ ...toTrack(x), ...(pl.is_album ? { album: pl.playlist_name, albumId: ref.key, trackNo: i + 1 } : {}) }));
    return { ...ref, trackCount: tracks.length, description: pl.description ?? null, tracks };
  },
  async artist(id) {
    const [u, t, a, r] = await Promise.allSettled([
      getJson<D<AUser>>(q(`/users/${seg(id)}`), { cacheMs: 300000 }), getJson<D<ATrack[]>>(q(`/users/${seg(id)}/tracks`, { sort: 'plays', limit: 30 }), { cacheMs: 300000 }),
      getJson<D<APlaylist[]>>(q(`/users/${seg(id)}/albums`, { limit: 30 }), { cacheMs: 300000 }), getJson<D<AUser[]>>(q(`/users/${seg(id)}/related`, { limit: 10 }), { cacheMs: 300000 }),
    ]);
    if (u.status === 'rejected') throw u.reason;
    if (!u.value.data) throw new NetError('http', 'Artiste introuvable sur Audius.', 404);
    return {
      ...toArtist(u.value.data), top: t.status === 'fulfilled' ? (t.value.data ?? []).filter(visible).map(toTrack) : [],
      albums: a.status === 'fulfilled' ? (a.value.data ?? []).filter(okPl).map(toAlbum) : [], related: r.status === 'fulfilled' ? (r.value.data ?? []).map(toArtist) : [],
    };
  },
  async related(t) {
    const r = await getJson<D<ATrack[]>>(q(`/tracks/${seg(t.providerId)}/related`, { limit: 25 }), { cacheMs: 600000 });
    return (r.data ?? []).filter((x) => visible(x) && listenable(x)).map(toTrack);
  },
  async trending(genre) {
    const r = await getJson<D<ATrack[]>>(q('/tracks/trending', { limit: 60, time: 'week', ...(genre ? { genre } : {}) }), { cacheMs: 900000 });
    return (r.data ?? []).filter((x) => visible(x) && listenable(x)).map(toTrack);
  },
  async featured() {
    const r = await getJson<D<APlaylist[]>>(q('/playlists/trending', { limit: 24, time: 'week' }), { cacheMs: 1800000 });
    return (r.data ?? []).filter(okPl).map(toAlbum);
  },
  async link(url) {
    if (!/(^|\.)audius\.co$/.test(url.hostname)) return null;
    const r = await getJson<D<ATrack | AUser | APlaylist[]>>(q('/resolve', { url: `https://audius.co${url.pathname}` }), { cacheMs: 60000 });
    const d = r.data;
    if (Array.isArray(d)) return d[0] ? { album: toAlbum(d[0]) } : null;
    if (d && 'title' in d) return { tracks: [toTrack(d)] };
    return d && 'handle' in d ? { artist: toArtist(d) } : null;
  },
};
