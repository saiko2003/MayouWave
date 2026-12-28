import { beforeEach, describe, expect, it, vi } from 'vitest';
import { track } from './text.test';

/** Faux serveur YouTube Data API : aucune clé réelle n'est utilisée ici. */
const calls: string[] = [];
const lib: Record<string, [string, number]> = { aaaaaaaaaaa: ['Ninho - Jefe (Clip officiel)', 178], bbbbbbbbbbb: ['Ninho - Lettre à une femme (Clip officiel)', 190], ccccccccccc: ['Ninho - Goutte d’eau (Clip officiel)', 200] };
vi.mock('../../src/main/net', async (load) => ({ ...(await load<object>()), getJson: vi.fn(async (u: string, o: { headers?: Record<string, string> }) => {
  const url = new URL(u), p = url.pathname.split('/').pop()!; calls.push(p); expect(u).not.toContain('CLE'); expect(o.headers?.['x-goog-api-key']).toBe('CLE');
  if (p === 'search') return { items: [{ id: { videoId: 'aaaaaaaaaaa' } }] };
  if (p === 'channels') return { items: [{ contentDetails: { relatedPlaylists: { uploads: 'UUninho' } } }] };
  if (p === 'playlistItems') return { items: Object.entries(lib).map(([id, [title]]) => ({ snippet: { title, channelTitle: 'Ninho', channelId: 'UCninho', resourceId: { videoId: id } } })) };
  return { items: url.searchParams.get('id')!.split(',').map((id) => ({ id, snippet: { title: lib[id]![0], channelTitle: 'Ninho', channelId: 'UCninho' }, contentDetails: { duration: `PT${lib[id]![1]}S` }, status: { embeddable: true } })) };
}) }));
const { isMusic } = await import('../../src/shared/text'), { setYoutube, ytTrack } = await import('../../src/main/providers/catalogs'), { pickSong, youtubeSong } = await import('../../src/main/providers/songs');
describe('YouTube dans l’application', () => {
  const kv = new Map<string, unknown>(), memo = { get: <T,>(k: string) => (kv.get(k) as T) ?? null, set: (k: string, v: unknown) => { kv.set(k, v); } }, want = (title: string, s: number) => track({ id: `deezer:${title}`, provider: 'deezer', title, artist: 'Ninho', artists: ['Ninho'], durationMs: s * 1000, playability: 'preview' });
  beforeEach(() => { calls.length = 0; setYoutube({ key: () => 'CLE', spend: () => {}, list: async () => [] }); });
  it('trouve le titre avec une seule recherche', async () => { expect((await youtubeSong(want('Jefe', 175), memo))?.id).toBe('youtube:aaaaaaaaaaa'); expect(calls.filter((x) => x === 'search')).toHaveLength(1); });
  it('trouve les autres titres du même artiste sans recherche comptée', async () => { expect((await youtubeSong(want('Lettre à une femme', 188), memo))?.id).toBe('youtube:bbbbbbbbbbb'); expect(calls).not.toContain('search'); calls.length = 0; expect((await youtubeSong(want('Goutte d’eau', 200), memo))?.id).toBe('youtube:ccccccccccc'); expect(calls).toEqual(['videos']); });
  it('ne propose rien quand le titre n’existe pas', async () => { expect(await youtubeSong(want('Titre inventé', 200), memo)).toBeNull(); });
});
describe('La musique, pas les clips', () => {
  const yt = (id: string, title: string, channel: string, s: number, music?: boolean) => ytTrack(id, title, channel, { durationMs: s * 1000, ...(music === undefined ? {} : { music }) }), want = track({ id: 'deezer:1', provider: 'deezer', title: 'Jefe', artist: 'Ninho', artists: ['Ninho'], durationMs: 175000, playability: 'preview' });
  const clip = yt('aaaaaaaaaaa', 'Ninho - Jefe (Clip officiel)', 'Ninho', 200, true), topic = yt('ddddddddddd', 'Jefe', 'Ninho - Topic', 175, true);
  it('préfère la version audio au clip', () => { expect(pickSong([clip, topic], want, true)?.id).toBe(topic.id); expect(pickSong([clip], want, true)?.id).toBe(clip.id); });
  it('ne remplace jamais par une autre version', () => { expect(pickSong([yt('eeeeeeeeeee', 'Jefe (Slowed)', 'Ninho - Topic', 175, true)], want, true)).toBeNull(); });
  it('retire ce qui n’est pas de la musique et garde le reste', () => {
    for (const x of [yt('1', 'REACTION Ninho Jefe', 'X', 600, true), yt('2', 'Minecraft Gameplay #4', 'X', 1200, false), yt('3', 'Ma journée à Paris', 'X', 700, false)]) expect(isMusic(x), x.title).toBe(false);
    for (const x of [clip, topic, yt('4', 'C418 - Aria Math | 8D AUDIO', 'Gorhol_8D', 310, false), yt('5', 'Chanson sans catégorie', 'X', 200)]) expect(isMusic(x), x.title).toBe(true);
  });
  it('un clip connu n’empêche pas de chercher l’audio, puis la recherche est épargnée', async () => {
    const kv = new Map<string, unknown>([['ytch:ninho', ['UCninho']]]), memo = { get: <T,>(k: string) => (kv.get(k) as T) ?? null, set: (k: string, v: unknown) => { kv.set(k, v); } }, t = { ...want, durationMs: 178000 };
    for (const n of [1, 1, 0]) { calls.length = 0; expect((await youtubeSong(t, memo, true))?.id).toBe('youtube:aaaaaaaaaaa'); expect(calls.filter((x) => x === 'search')).toHaveLength(n); }
  });
});
