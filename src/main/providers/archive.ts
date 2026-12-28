import type { AlbumRef, Track } from '@shared/types';
import { detectVersion, fold } from '@shared/text';
import { getJson, NetError } from '../net';
import { remoteArt, seg, type Provider } from './types';

/** Internet Archive, limité aux enregistrements publiés sous licence Creative Commons ou domaine public. */
interface Doc { identifier: string; title?: string; creator?: string | string[]; year?: string | number; licenseurl?: string }
interface AFile { name: string; format?: string; title?: string; track?: string; length?: string; creator?: string; artist?: string; bitrate?: string; album?: string }
const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v.join(', ') : (v ?? ''));
const art = (id: string): string | null => remoteArt(`https://archive.org/services/img/${seg(id)}`);
const licensed = (l?: string): boolean => /creativecommons\.org\/(licenses|publicdomain)/i.test(l ?? '');
const toAlbum = (d: Doc): AlbumRef => ({ key: `archive:${d.identifier}`, provider: 'archive', title: one(d.title) || d.identifier, artist: one(d.creator) || 'Artiste inconnu', year: Number(d.year) || null, artwork: art(d.identifier), kind: 'album', externalUrl: `https://archive.org/details/${seg(d.identifier)}`, license: d.licenseurl ?? null });
const seconds = (s?: string): number => (!s ? 0 : s.includes(':') ? s.split(':').reduce((a, b) => a * 60 + Number(b), 0) : Number(s) || 0);
const RANK: [RegExp, number, string][] = [[/VBR MP3/i, 5, 'mp3'], [/320Kbps MP3/i, 6, 'mp3'], [/256Kbps MP3/i, 5, 'mp3'], [/MP3/i, 3, 'mp3'], [/Ogg Vorbis/i, 2, 'vorbis'], [/Flac/i, 1, 'flac']];

const fileUrl = (item: string, file: string): string => `https://archive.org/download/${seg(item)}/${file.split('/').map(seg).join('/')}`;

const closeness = (words: string[], title: string): number => { const f = fold(title); return words.filter((w) => f.includes(w)).length - f.length / 400; };
export const archive: Provider = {
  id: 'archive', name: 'Internet Archive', caps: { seek: true, analysis: true, offlineCache: true, auth: 'none' }, ttlMs: 24 * 3600000, page: 24,
  async search(query, { limit, offset, signal }) {
    const words = fold(query).split(' ').filter(Boolean).slice(0, 8);
    if (!words.length) return {};
    const lucene = `(${words.map((w) => `(title:${w} OR creator:${w})`).join(' AND ')}) AND mediatype:audio AND licenseurl:(*creativecommons*) AND NOT collection:(podcasts OR librivoxaudio)`;
    const u = `https://archive.org/advancedsearch.php?${new URLSearchParams([['q', lucene], ...['identifier', 'title', 'creator', 'year', 'licenseurl'].map((f) => ['fl[]', f] as [string, string]), ['sort[]', 'downloads desc'], ['rows', String(limit)], ['page', String(1 + Math.floor(offset / limit))], ['output', 'json']])}`;
    const r = await getJson<{ response?: { docs: Doc[] } }>(u, { ...(signal ? { signal } : {}), cacheMs: 600000, timeoutMs: 9000 });
    const docs = (r.response?.docs ?? []).filter((d) => licensed(d.licenseurl)), albums = docs.map(toAlbum);
    // Beaucoup d'éléments contiennent un seul morceau : on ouvre les plus proches pour proposer de vrais titres.
    const near = [...docs].sort((a, b) => closeness(words, one(b.title)) - closeness(words, one(a.title))).slice(0, 4);
    const opened = await Promise.allSettled(near.map((d) => archive.album!(d.identifier)));
    const tracks = opened.flatMap((x) => (x.status === 'fulfilled' ? x.value.tracks.filter((t) => t.durationMs === 0 || t.durationMs > 40000).map((t) => ({ ...t, ...(x.value.tracks.length === 1 ? { title: x.value.title, version: detectVersion(x.value.title) } : {}) })).sort((a, b) => closeness(words, b.title) - closeness(words, a.title)).slice(0, 5) : []));
    return { albums, tracks };
  },
  async album(id) {
    const m = await getJson<{ metadata?: Doc & { description?: string | string[] }; files?: AFile[] }>(`https://archive.org/metadata/${seg(id)}`, { cacheMs: 3600000 });
    if (!m.metadata) throw new NetError('http', 'Élément introuvable sur Internet Archive.', 404);
    if (!licensed(m.metadata.licenseurl)) throw new NetError('blocked', 'La licence de cet élément ne permet pas une lecture dans MayouWave.');
    const ref = toAlbum({ ...m.metadata, identifier: id });
    const best = new Map<string, { f: AFile; rank: number; codec: string }>();
    for (const f of m.files ?? []) {
      const r = RANK.find(([re]) => re.test(f.format ?? ''));
      if (!r) continue;
      const stem = f.name.replace(/(_vbr|_64kb|_128kb)?\.[^.]+$/i, '');
      const cur = best.get(stem);
      if (!cur || r[1] > cur.rank) best.set(stem, { f: { ...cur?.f, ...f }, rank: r[1], codec: r[2] });
    }
    const tracks = [...best.values()]
      .sort((a, b) => (parseInt(a.f.track ?? '') || 999) - (parseInt(b.f.track ?? '') || 999) || a.f.name.localeCompare(b.f.name, undefined, { numeric: true }))
      .map(({ f, codec }, i): Track => {
        const title = f.title || f.name.replace(/^.*\//, '').replace(/\.[^.]+$/, '').replace(/_/g, ' ');
        const artist = f.artist || f.creator || ref.artist;
        return { id: `archive:${id}/${f.name}`, provider: 'archive', providerId: `${id}/${f.name}`, title, artist, artists: [artist], album: ref.title, albumId: ref.key, trackNo: i + 1, year: ref.year ?? null, durationMs: Math.round(seconds(f.length) * 1000), version: detectVersion(title), artwork: ref.artwork, playability: 'full', externalUrl: ref.externalUrl ?? null, codec };
      });
    const desc = one(m.metadata.description).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
    return { ...ref, trackCount: tracks.length, tracks, description: desc || null };
  },
  async resolve(t) {
    const i = t.providerId.indexOf('/');
    return { url: fileUrl(t.providerId.slice(0, i), t.providerId.slice(i + 1)), expiresAt: null, codec: t.codec ?? null, bitrate: null, measured: false };
  },
  async link(url) {
    const m = /(^|\.)archive\.org$/.test(url.hostname) ? /^\/(?:details|download)\/([^/]+)/.exec(url.pathname) : null;
    if (!m) return null;
    const { tracks: _t, description: _d, ...album } = await archive.album!(decodeURIComponent(m[1]!));
    return { album };
  },
};
