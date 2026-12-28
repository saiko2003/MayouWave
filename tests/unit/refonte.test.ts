import { describe, expect, it, vi } from 'vitest';
import { noPrefs, parseQuery, queryVariants, scoreName, scoreTrack } from '@shared/search';
import { cardSize, reach, WIDGET, WIDGET_STYLES } from '@shared/widget';
import { SettingsStore, defaults } from '../../src/main/services/settings';
import type { SearchResults } from '@shared/types';
import type { Db } from '../../src/main/db';
import type { Library } from '../../src/main/library';
import type { Collection } from '../../src/main/services/collection';
import { SearchService } from '../../src/main/services/search';
import { isoMs, ytId, ytTrack } from '../../src/main/providers/catalogs';
import type { Provider } from '../../src/main/providers/types';
import { NetError } from '../../src/main/net';
import { track } from './text.test';
import { isOriginal, pickAudioDb, pickWikidata, titleForms } from '../../src/main/providers/clips';
import { detectVersion } from '@shared/text';
import { pickSong } from '../../src/main/providers/songs';

// Les tests unitaires n'interrogent aucune base en ligne.
vi.mock('../../src/main/providers/clips', async (load) => ({ ...(await load<typeof import('../../src/main/providers/clips')>()), officialVideo: async () => ({ track: null, sure: true }) }));
const best = (q: string, list: Parameters<typeof track>[0][]) => { const p = parseQuery(q); return list.map((x) => track(x)).sort((a, b) => scoreTrack(p, b, noPrefs, 0).total - scoreTrack(p, a, noPrefs, 0).total)[0]!; };
describe('compréhension des requêtes', () => {
  it('distingue la version, le contexte et le cœur', () => {
    const q = parseQuery('Snowfall slowed + reverb'); expect(q.wants).toContain('slowed'); expect(q.core).toEqual(['snowfall']);
    const f = parseQuery('fnf blammed'); expect(f.core).toEqual(['blammed']); expect(f.context).toContain('funkin');
    expect(parseQuery('undertale').core).toEqual(['undertale']); expect(queryVariants(parseQuery('undertale'))).toHaveLength(1);
  });
  it('une requête Slowed ne place pas l’original devant', () => { expect(best('snowfall slowed', [{ id: 'o', title: 'Snowfall', artist: 'Øneheart', popularity: 1 }, { id: 's', title: 'Snowfall (Slowed + Reverb)', artist: 'x', version: 'slowed', popularity: 0.1 }]).id).toBe('s'); });
  it('une correspondance exacte passe devant un titre populaire', () => { expect(best('nightcall', [{ id: 'p', title: 'Night Changes', artist: 'One Direction', popularity: 1 }, { id: 'e', title: 'Nightcall', artist: 'Kavinsky', popularity: 0.2 }]).id).toBe('e'); });
  it('accepte fautes, accents et japonais', () => {
    expect(best('beliver imagine dragon', [{ id: 'x', title: 'Radio', artist: 'Imagine' }, { id: 'b', title: 'Believer', artist: 'Imagine Dragons' }]).id).toBe('b');
    expect(best('夜に駆ける', [{ id: 'x', title: '夜の歌', artist: 'A' }, { id: 'y', title: '夜に駆ける', artist: 'YOASOBI' }]).id).toBe('y');
    expect(scoreName(parseQuery('beyonce'), 'Beyoncé')).toBeGreaterThan(1);
  });
});
describe('YouTube', () => {
  it('lit les adresses, y compris YouTube Music', () => { for (const u of ['https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=x', 'https://youtu.be/dQw4w9WgXcQ?t=4', 'https://www.youtube.com/shorts/dQw4w9WgXcQ']) expect(ytId(new URL(u))).toBe('dQw4w9WgXcQ'); expect(ytId(new URL('https://evil.example/watch?v=dQw4w9WgXcQ'))).toBeNull(); });
  it('ne se lit que dans le lecteur officiel et reconnaît la version', () => { const t = ytTrack('dQw4w9WgXcQ', 'Song (Sped Up)', 'Chan'); expect(t.playability).toBe('embed'); expect(t.version).toBe('spedup'); expect(isoMs('PT1H2M3S')).toBe(3723000); });
});
describe('widget', () => {
  it('garde des formes cohérentes dans les sept styles', () => { expect(WIDGET_STYLES).toHaveLength(7); for (const s of WIDGET_STYLES) { const w = WIDGET[s]; for (const z of [w.capsule, w.compact, w.expanded]) expect(z.r).toBeLessThanOrEqual(Math.min(z.w, z.h) / 2 + 0.5); expect(reach({ style: s, format: 'capsule', scale: 1 }).w).toBeGreaterThan(0); } expect(cardSize({ style: 'glass', format: 'compact', scale: 1.5 })).toEqual({ w: 570, h: 204 }); });
});
const kv = (init: Record<string, unknown>) => { const m = new Map(Object.entries(init)); return { m, db: { kvGet: (k: string) => m.get(k) ?? null, kvSet: (k: string, v: unknown) => { m.set(k, v); } } as unknown as Db }; };
describe('réglages de la 0.1', () => {
  it('passent en 0.2 sans rien perdre', () => {
    const { m, db } = kv({ settings: { volume: 0.33, shortcuts: { search: 'Ctrl+K', palette: 'Ctrl+P', next: 'Ctrl+Right' }, providers: { audius: false }, sourceOrder: ['deezer', 'local'], fullscreen: { scene: 'aurora', layout: 'tv' } } }), s = new SettingsStore(db).value;
    expect(s.volume).toBe(0.33); expect(s.shortcuts['search']).toBe('Ctrl+F'); expect(s.shortcuts['palette']).toBe('Ctrl+K'); expect(s.providers.audius).toBe(false); expect(s.providers.mixcloud).toBe(true); expect(s.sourceOrder.slice(0, 2)).toEqual(['deezer', 'local']); expect(s.sourceOrder).toContain('hearthis'); expect(s.fullscreen.layout).toBe('tv'); expect(m.get('settings.rev')).toBe(2);
  });
  it('respectent un raccourci choisi par l’utilisateur', () => { const { db } = kv({ settings: { shortcuts: { search: 'Ctrl+J', palette: 'Ctrl+P' } } }); expect(new SettingsStore(db).value.shortcuts['search']).toBe('Ctrl+J'); });
});
/** Recherche avec de fausses sources, sans réseau. */
const service = (list: Partial<Provider>[]) => {
  const db = { get: () => undefined, all: () => [], run: () => {}, track: () => null, kvGet: () => null, kvSet: () => {}, upsertTrack: () => {} } as unknown as Db;
  const lib = { search: () => [], albums: () => [], artists: () => [] } as unknown as Library, col = { playlists: () => [], artists: () => [] } as unknown as Collection;
  return new SearchService(db, lib, new Map(list.map((p) => [p.id!, { name: p.id, caps: {}, ...p } as Provider])), () => ({ ...defaults, privateSession: true }), col);
};
describe('titre entier à la place d’un extrait', () => {
  const want = track({ id: 'deezer:1', provider: 'deezer', title: 'Strobe', artist: 'deadmau5', artists: ['deadmau5'], durationMs: 633000, playability: 'preview' });
  const find = (x: Parameters<typeof track>[0]) => service([{ id: 'audius', search: async () => ({ tracks: [track({ id: 'audius:1', provider: 'audius', playability: 'full', durationMs: 633000, artists: [x!.artist!], ...x })] }) }]).findFull(want, 500);
  it('accepte le même enregistrement, même publié sous « Artiste - Titre »', async () => { expect((await find({ title: 'Strobe', artist: 'deadmau5' }))?.id).toBe('audius:1'); expect((await find({ title: 'deadmau5 - Strobe', artist: 'uploader' }))?.id).toBe('audius:1'); });
  it('refuse remix, reprise et durée différente', async () => { expect(await find({ title: 'Strobe (Remix)', artist: 'deadmau5', version: 'remix' })).toBeNull(); expect(await find({ title: 'Strobe', artist: 'Quelqu’un d’autre' })).toBeNull(); expect(await find({ title: 'Strobe', artist: 'deadmau5', durationMs: 215000 })).toBeNull(); });
});
describe('pagination et quotas', () => {
  it('charge les pages de chaque catégorie jusqu’à la dernière', async () => {
    const page = 10, search = vi.fn(async (_q: string, o: { offset: number }) => (o.offset < 30 ? { playlists: Array.from({ length: page }, (_, i) => ({ key: `deezer:p${o.offset + i}`, provider: 'deezer' as const, title: `Phonk ${o.offset + i}`, artist: 'x', artwork: null, kind: 'playlist' as const })), tracks: [] } : {}));
    const s = service([{ id: 'deezer', page, single: true, search }]); let r!: SearchResults; await s.run('phonk', 1, (x) => { r = x; }); expect(r.playlists).toHaveLength(10); expect(r.more).toBe(true);
    for (let i = 0; i < 4 && r.more; i++) await s.more(); expect(r.playlists).toHaveLength(30); expect(r.more).toBe(false);
  });
  it('met en pause une source à court de quota sans gêner les autres', async () => {
    const poor = vi.fn(async () => { throw new NetError('rate', 'quota', 429, 80000); }), s = service([{ id: 'audius', single: true, search: poor }, { id: 'hearthis', single: true, search: async () => ({ tracks: [track({ id: 'hearthis:a', provider: 'hearthis', title: 'Phonk' })] }) }]);
    const r = await s.run('phonk', 1, () => {}); expect(r.tracks).toHaveLength(1); expect(r.providers['audius']?.state).toBe('disabled'); await s.run('phonk', 2, () => {}); expect(poor).toHaveBeenCalledTimes(1);
  });
});
describe('version entière officielle', () => {
  const psy = { title: 'Gangnam Style (강남스타일)', artist: 'Psy' };
  it('compare chaque écriture du titre', () => { expect(titleForms(psy.title)).toEqual(['gangnam style', titleForms('강남스타일')[0]]); expect(titleForms('Song (Part 2)')).toHaveLength(1); });
  it('ne garde que le bon titre du bon artiste', () => {
    const row = { strTrack: 'Gangnam Style', strArtist: 'PSY', strMusicVid: 'https://www.youtube.com/watch?v=9bZkp7q19f0' };
    expect(pickAudioDb([row], psy)).toEqual(['9bZkp7q19f0']); expect(pickAudioDb([{ ...row, strArtist: 'Autre' }], psy)).toEqual([]); expect(pickAudioDb([{ ...row, strMusicVid: null }], psy)).toEqual([]); expect(pickAudioDb([{ ...row, strMusicVid: 'https://exemple.org/watch?v=9bZkp7q19f0' }], psy)).toEqual([]);
    expect(pickWikidata([{ titles: ['Bella'], artists: ['Maître Gims', 'GIMS'], video: 'rMltoD1jCGI' }, { titles: ['Bella'], artists: ['Autre'], video: 'aaaaaaaaaaa' }, { titles: ['Bella'], artists: ['GIMS'], video: '"><script>' }], { title: 'Bella', artist: 'GIMS' })).toEqual(['rMltoD1jCGI']);
  });
  it('n’échange jamais l’original contre une autre version', () => { const w = { title: 'アイドル', artist: 'YOASOBI' }; expect(isOriginal({ title: 'YOASOBI / Idol (「アイドル」English Ver. )', version: 'studio' }, w)).toBe(false); expect(isOriginal({ title: 'YOASOBI「アイドル」 Official Music Video', version: 'studio' }, w)).toBe(true); expect(isOriginal({ title: 'Idol', version: 'live' }, w)).toBe(false); expect(detectVersion('Pigstep (Stereo Mix)')).toBe('studio'); });
  it('laisse les extraits de côté par défaut, même avec d’anciens réglages', () => { expect(defaults.previews).toBe(false); });
});
describe('recherche YouTube intégrée', () => {
  const jefe = track({ id: 'deezer:9', provider: 'deezer', title: 'Jefe', artist: 'Ninho', artists: ['Ninho'], durationMs: 175000, playability: 'preview' });
  const vid = (id: string, title: string, channel: string, s: number, x = {}) => ytTrack(id, title, channel, { durationMs: s * 1000, artistId: `UC${channel}`, ...x });
  it('choisit la chaîne de l’artiste et la bonne durée', () => {
    expect(pickSong([vid('a', 'Ninho - Jefe (Paroles)', 'Lyrics FR', 175), vid('b', 'Ninho - Jefe (Clip officiel)', 'Ninho', 178), vid('c', 'Jefe', 'Ninho - Topic', 175)], jefe)?.providerId).toBe('c');
    expect(pickSong([vid('d', 'bad guy', 'BillieEilishVEVO', 205)], track({ title: 'bad guy', artist: 'Billie Eilish', artists: ['Billie Eilish'], durationMs: 194000 }))?.providerId).toBe('d');
  });
  it('refuse remix, live, réaction, direct, homonyme et vidéo non intégrable', () => {
    for (const v of [vid('a', 'Ninho - Jefe (Remix)', 'Ninho', 175), vid('b', 'Ninho - Jefe (Live)', 'Ninho', 175), vid('c', 'Ninho - Jefe reaction', 'Bob', 175), vid('d', 'Jefe', 'Quelqu’un', 175), vid('e', 'Ninho - Jefe', 'Ninho', 175, { playability: 'external' }), vid('f', 'Ninho - Jefe', 'Bob', 400), vid('g', 'Ninho - Jefe', 'Ninho', 175, { live: true }), vid('h', 'Ninho - Autre titre', 'Ninho', 175)]) expect(pickSong([v], jefe), v.title).toBeNull();
  });
  it('garde un remix pour un remix', () => { const r = track({ title: 'Jefe (Remix)', artist: 'Ninho', artists: ['Ninho'], durationMs: 175000, version: 'remix' }); expect(pickSong([vid('a', 'Ninho - Jefe', 'Ninho', 175)], r)).toBeNull(); expect(pickSong([vid('b', 'Ninho - Jefe (Remix)', 'Ninho', 176)], r)?.providerId).toBe('b'); });
});
