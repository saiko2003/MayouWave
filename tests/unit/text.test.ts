import { describe, expect, it } from 'vitest';
import { respell, coreTitle, detectVersion, editDistance, fold, formatTime, matchTrack, queryScore, sameRecording, splitArtists } from '@shared/text';
import type { Track } from '@shared/types';

export const track = (o: Partial<Track> = {}): Track => ({ id: 'audius:1', provider: 'audius', providerId: '1', title: 'Titre', artist: 'Artiste', artists: ['Artiste'], album: null, durationMs: 200000, version: 'studio', artwork: null, playability: 'full', ...o });
describe('texte et correspondances', () => {
  it('ignore accents, casse et ponctuation', () => { expect(fold('  Éclats d’Été !')).toBe(fold('eclats d ete')); expect(fold('Beyoncé')).toBe('beyonce'); });
  it('reconnaît les versions sans les confondre', () => {
    for (const [t, v] of [['Song (Live at Wembley)', 'live'], ['Song (Skrillex Remix)', 'remix'], ['Song (Sped Up)', 'spedup'], ['Song - Slowed + Reverb', 'slowed'], ['Song (Acoustic)', 'acoustic'], ['Song (Instrumental)', 'instrumental'], ['Song', 'studio']] as const) expect(detectVersion(t), t).toBe(v);
    expect(detectVersion('Alive')).toBe('studio'); expect(detectVersion('Olive Tree')).toBe('studio');
    expect(coreTitle('Song (feat. X)')).toBe(coreTitle('Song'));
  });
  it('tolère fautes simples et ordre des mots', () => {
    expect(editDistance('abcd', 'abdc')).toBe(1);
    expect(queryScore('drive night', 'Night Drive', 'Keha')).toBeGreaterThan(0.95);
    expect(queryScore('nigth drive', 'Night Drive')).toBeGreaterThan(0.8);
    expect(queryScore('daft punk one more', 'One More Time', 'Daft Punk')).toBeGreaterThan(0.9);
    expect(queryScore('metallica', 'Night Drive', 'Keha')).toBeLessThan(0.45);
  });
  it('corrige une faute grâce aux résultats', () => { expect(respell('nigth drive', ['Night Drive', 'Night Drive (Remix)', 'Keha'])).toBe('night drive'); expect(respell('night drive', ['Night Drive', 'Night'])).toBeNull(); expect(respell('zzzz', ['Night', 'Night'])).toBeNull(); });
  it('sépare les artistes multiples', () => { expect(splitArtists('A feat. B & C')).toEqual(['A', 'B', 'C']); });
  it('ne remplace jamais un original par un remix', () => {
    const want = { title: 'Éclats', artist: 'Zoé', durationMs: 200000 };
    expect(matchTrack(want, track({ title: 'Eclats', artist: 'Zoé', artists: ['Zoé'] })).status).toBe('sure');
    expect(matchTrack(want, track({ title: 'Éclats (Remix)', artist: 'Zoé', artists: ['Zoé'], version: 'remix' })).status).toBe('review');
    expect(matchTrack({ ...want, title: 'Éclats (Remix)' }, track({ title: 'Éclats', artist: 'Zoé', artists: ['Zoé'] })).status).not.toBe('sure');
    expect(matchTrack(want, track({ title: 'Autre chose', artist: 'Quelqu’un', artists: ['Quelqu’un'] })).status).toBe('missing');
    expect(matchTrack({ ...want, isrc: 'FR-Z03-21-00001' }, track({ title: 'X', isrc: 'FRZ032100001' })).status).toBe('sure');
    expect(matchTrack(want, track({ title: 'Éclats', artist: 'Zoé', artists: ['Zoé'], durationMs: 320000 })).status).toBe('review');
  });
  it('déduplique seulement un même enregistrement', () => {
    const a = track(); expect(sameRecording(a, track({ provider: 'deezer', durationMs: 201500 }))).toBe(true);
    for (const o of [{ version: 'live' as const }, { durationMs: 230000 }, { explicit: true }, { artist: 'Autre', artists: ['Autre'] }]) expect(sameRecording(a, track(o))).toBe(false);
  });
  it('formate les durées', () => { expect(formatTime(3725000)).toBe('1:02:05'); expect(formatTime(65999)).toBe('1:05'); expect(formatTime(NaN)).toBe('0:00'); });
});
