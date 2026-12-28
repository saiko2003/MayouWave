import type { AlbumRef, ArtistRef, Track } from '@shared/types';
import { detectVersion } from '@shared/text';
import { getJson, NetError, parseHttpUrl } from '../net';
import { remoteArt, seg, type Provider } from './types';

const pop = (n: number | string | undefined, top: number): number => Math.min(1, Math.log10(1 + Number(n ?? 0)) / top);

/* ---------- Mixcloud : DJ sets, émissions et mix. API publique, écoute dans le lecteur officiel visible ---------- */
interface MPics { extra_large?: string; '640wx640h'?: string; large?: string }
interface MUser { key: string; url: string; name: string; username: string; pictures?: MPics }
interface MCast { key: string; url: string; name: string; audio_length?: number; play_count?: number; created_time?: string; user?: MUser; pictures?: MPics; tags?: { name: string }[] }
const MC = 'https://api.mixcloud.com';
const mPic = (p?: MPics): string | null => remoteArt(p?.['640wx640h'] ?? p?.extra_large ?? p?.large);
const mTrack = (x: MCast): Track => ({ id: `mixcloud:${x.key}`, provider: 'mixcloud', providerId: x.key, title: x.name, artist: x.user?.name ?? 'Mixcloud', artists: [x.user?.name ?? 'Mixcloud'], artistId: x.user?.username ?? null, album: null, year: Number(x.created_time?.slice(0, 4)) || null, genre: x.tags?.[0]?.name ?? null, durationMs: (x.audio_length ?? 0) * 1000, version: detectVersion(x.name), artwork: mPic(x.pictures), playability: 'embed', externalUrl: x.url, popularity: pop(x.play_count, 7) });
const mArtist = (u: MUser): ArtistRef => ({ key: `mixcloud:${u.username}`, provider: 'mixcloud', name: u.name, artwork: mPic(u.pictures), externalUrl: u.url });
export const mixcloud: Provider = {
  id: 'mixcloud', name: 'Mixcloud', caps: { seek: true, analysis: false, offlineCache: false, auth: 'none' }, ttlMs: 12 * 3600000, page: 40, single: true,
  async search(q, { limit, offset, signal }) {
    if (q.length < 3) return {};
    const ask = <T,>(type: string, n: number) => getJson<{ data: T[] }>(`${MC}/search/?${new URLSearchParams({ q, type, limit: String(n), offset: String(offset) })}`, { ...(signal ? { signal } : {}), cacheMs: 600000, timeoutMs: 9000 });
    const [c, u] = await Promise.allSettled([ask<MCast>('cloudcast', limit), offset ? Promise.resolve({ data: [] }) : ask<MUser>('user', 6)]);
    if (c.status === 'rejected') throw c.reason;
    return { tracks: c.value.data.map(mTrack), artists: u.status === 'fulfilled' ? u.value.data.map(mArtist) : [] };
  },
  async track(id) { return mTrack(await getJson<MCast>(`${MC}${id}`, { cacheMs: 3600000 })); },
  async artist(id) {
    const [u, c] = await Promise.all([getJson<MUser & { follower_count?: number; biog?: string }>(`${MC}/${seg(id)}/`, { cacheMs: 600000 }), getJson<{ data: MCast[] }>(`${MC}/${seg(id)}/cloudcasts/?limit=50`, { cacheMs: 600000 })]);
    return { ...mArtist(u), followers: u.follower_count ?? 0, bio: u.biog || null, top: c.data.map(mTrack), albums: [], related: [] };
  },
  async link(url) {
    const m = /(^|\.)mixcloud\.com$/.test(url.hostname) ? /^\/([^/]+)\/([^/]+)\/?$/.exec(url.pathname) : null;
    return m ? { tracks: [await mixcloud.track!(`/${m[1]}/${m[2]}/`)] } : null;
  },
};

/* ---------- hearthis.at : remixes, DJ sets, éditions et musique indépendante. API publique documentée, écoute entière ---------- */
interface HUser { id: string; permalink: string; username: string; permalink_url: string; avatar_url?: string }
interface HTrack { id: string; permalink: string; title: string; duration?: string; release_date?: string; genre?: string; permalink_url: string; artwork_url?: string; stream_url?: string; user: HUser; playback_count?: string; private?: string; version?: string }
interface HSet { id: string; permalink: string; title: string; description?: string; permalink_url: string; artwork_url?: string; track_count?: number; user?: HUser }
const HT = 'https://api-v2.hearthis.at';
const hTrack = (x: HTrack): Track => ({ id: `hearthis:${x.user.permalink}/${x.permalink}`, provider: 'hearthis', providerId: `${x.user.permalink}/${x.permalink}`, title: x.title.trim(), artist: x.user.username, artists: [x.user.username], artistId: x.user.permalink, album: null, year: Number(x.release_date?.slice(0, 4)) || null, genre: x.genre || null, durationMs: Number(x.duration ?? 0) * 1000, version: detectVersion(`${x.title} ${x.version ?? ''}`), artwork: remoteArt(x.artwork_url), playability: x.stream_url ? 'full' : 'external', externalUrl: x.permalink_url, codec: 'mp3', popularity: pop(x.playback_count, 7) });
const hSet = (s: HSet): AlbumRef => ({ key: `hearthis:set/${s.permalink}`, provider: 'hearthis', title: s.title.trim(), artist: s.user?.username ?? 'hearthis.at', artwork: remoteArt(s.artwork_url), trackCount: Number(s.track_count ?? 0), kind: 'playlist', externalUrl: s.permalink_url });
const list = <T,>(r: unknown): T[] => (Array.isArray(r) ? (r as T[]) : []);
export const hearthis: Provider = {
  id: 'hearthis', name: 'hearthis.at', caps: { seek: true, analysis: true, offlineCache: false, auth: 'none' }, ttlMs: 12 * 3600000, page: 20, single: true,
  async search(q, { limit, offset, signal }) {
    const ask = (type: string) => getJson<unknown>(`${HT}/search?${new URLSearchParams({ t: q, type, page: String(1 + Math.floor(offset / limit)), count: String(limit) })}`, { ...(signal ? { signal } : {}), cacheMs: 600000, timeoutMs: 9000 });
    const [t, p] = await Promise.allSettled([ask('tracks'), ask('playlists')]);
    if (t.status === 'rejected') throw t.reason;
    return { tracks: list<HTrack>(t.value).filter((x) => x.user && x.private !== '1').map(hTrack), playlists: p.status === 'fulfilled' ? list<HSet>(p.value).filter((s) => Number(s.track_count) > 0).map(hSet) : [] };
  },
  async resolve(t) {
    // L'adresse du flux est signée et propre à chaque écoute : on la redemande.
    const x = await getJson<HTrack>(`${HT}/${t.providerId.split('/').map(seg).join('/')}/`);
    if (!x.stream_url) throw new NetError('http', 'Ce titre n’est plus disponible sur hearthis.at.', 404);
    return { url: parseHttpUrl(x.stream_url).toString(), expiresAt: null, codec: 'mp3', bitrate: null, measured: false };
  },
  async track(id) { return hTrack(await getJson<HTrack>(`${HT}/${id.split('/').map(seg).join('/')}/`, { cacheMs: 600000 })); },
  async album(id) {
    const set = id.replace(/^set\//, ''), rows = list<HTrack>(await getJson<unknown>(`${HT}/set/${seg(set)}/`, { cacheMs: 600000 })), tracks = rows.filter((x) => x.user).map(hTrack);
    if (!tracks.length) throw new NetError('http', 'Playlist vide ou introuvable sur hearthis.at.', 404);
    return { key: `hearthis:set/${set}`, provider: 'hearthis', title: 'Playlist hearthis.at', artist: tracks[0]!.artist, artwork: tracks[0]!.artwork, kind: 'playlist', externalUrl: `https://hearthis.at/set/${set}/`, trackCount: tracks.length, tracks };
  },
  async artist(id) {
    const [u, t] = await Promise.all([getJson<HUser & { description?: string; followers_count?: string }>(`${HT}/${seg(id)}/`, { cacheMs: 600000 }), getJson<unknown>(`${HT}/${seg(id)}/?type=tracks&page=1&count=20`, { cacheMs: 600000 })]);
    return { key: `hearthis:${id}`, provider: 'hearthis', name: u.username, artwork: remoteArt(u.avatar_url), followers: Number(u.followers_count ?? 0), bio: u.description?.slice(0, 500) || null, top: list<HTrack>(t).filter((x) => x.user).map(hTrack), albums: [], related: [], externalUrl: u.permalink_url };
  },
  async link(url) {
    if (!/(^|\.)hearthis\.at$/.test(url.hostname)) return null;
    const set = /^\/set\/([^/]+)/.exec(url.pathname)?.[1], m = /^\/([^/]+)\/([^/]+)\/?$/.exec(url.pathname);
    if (set) { const { tracks: _t, ...album } = await hearthis.album!(`set/${set}`); return { album }; }
    return m ? { tracks: [await hearthis.track!(`${m[1]}/${m[2]}`)] } : null;
  },
};

/* ---------- ccMixter : remixes et créations sous licence Creative Commons. Le site réserve l’écoute à ses pages (403 ailleurs) : fiches seulement ---------- */
interface CRow { upload_id: number; upload_name: string; user_name: string; user_real_name?: string; upload_num_scores?: number; file_page_url: string; upload_extra?: { bpm?: number; nsfw?: boolean; usertags?: string }; files: { download_url: string; file_format_info?: { 'media-type'?: string; 'default-ext'?: string; ps?: string } }[] }
const CC = 'https://ccmixter.org/api/query';
const clock = (s?: string): number => (s ? s.split(':').reduce((a, b) => a * 60 + Number(b), 0) * 1000 : 0);
const sound = (r: CRow) => r.files.find((f) => f.file_format_info?.['media-type'] === 'audio' && /^(mp3|ogg|flac)$/.test(f.file_format_info['default-ext'] ?? ''));
const cTrack = (r: CRow): Track => { const f = sound(r)!, by = r.user_real_name || r.user_name; return { id: `ccmixter:${r.upload_id}`, provider: 'ccmixter', providerId: String(r.upload_id), title: r.upload_name.trim(), artist: by, artists: [by], album: null, genre: r.upload_extra?.usertags?.split(',')[0] || null, durationMs: clock(f.file_format_info?.ps), version: detectVersion(r.upload_name), artwork: null, playability: 'external', externalUrl: r.file_page_url, codec: f.file_format_info?.['default-ext'] ?? 'mp3', popularity: pop(r.upload_num_scores, 4) }; };
export const ccmixter: Provider = {
  id: 'ccmixter', name: 'ccMixter', caps: { seek: false, analysis: false, offlineCache: false, auth: 'none' }, ttlMs: 3 * 24 * 3600000, page: 12, single: true,
  async search(q, { limit, offset, signal }) {
    // Le site échoue sur les longues réponses : la page est demandée par petites tranches.
    const at = Array.from({ length: Math.ceil(limit / 6) }, (_, i) => offset + i * 6), got = await Promise.allSettled(at.map((o) => getJson<unknown>(`${CC}?${new URLSearchParams({ f: 'json', search: q, search_type: 'all', sort: 'rank', limit: '6', offset: String(o) })}`, { ...(signal ? { signal } : {}), cacheMs: 3600000, timeoutMs: 9000 }))), ok = got.flatMap((r) => (r.status === 'fulfilled' ? list<CRow>(r.value) : []));
    if (got.every((r) => r.status === 'rejected')) throw (got[0] as PromiseRejectedResult).reason;
    return { tracks: ok.filter((x) => sound(x)).map(cTrack) };
  },
};

/* ---------- MusicBrainz, par la recherche publique de ListenBrainz : la plus grande base ouverte. Fiches seulement ---------- */
interface BRow { recording_name: string; recording_mbid: string; release_name?: string; release_mbid?: string; artist_credit_name: string }
export const musicbrainz: Provider = {
  id: 'musicbrainz', name: 'MusicBrainz', caps: { seek: false, analysis: false, offlineCache: false, auth: 'none' }, ttlMs: 7 * 24 * 3600000, page: 50, single: true, slow: true,
  async search(q, { offset, signal }) {
    if (offset) return {};
    const r = list<BRow>(await getJson<unknown>(`https://labs.api.listenbrainz.org/recording-search/json?${new URLSearchParams({ query: q })}`, { ...(signal ? { signal } : {}), cacheMs: 3600000, timeoutMs: 12000 }));
    return { tracks: r.map((x): Track => ({ id: `musicbrainz:${x.recording_mbid}`, provider: 'musicbrainz', providerId: x.recording_mbid, title: x.recording_name, artist: x.artist_credit_name, artists: [x.artist_credit_name], album: x.release_name ?? null, durationMs: 0, version: detectVersion(x.recording_name), artwork: x.release_mbid ? remoteArt(`https://coverartarchive.org/release/${x.release_mbid}/front-250`) : null, playability: 'external', externalUrl: `https://musicbrainz.org/recording/${x.recording_mbid}`, verified: true })) };
  },
};
