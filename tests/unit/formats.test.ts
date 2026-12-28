import { describe, expect, it } from 'vitest';
import { parseCsv, parseJson, parseM3u, parsePlaylistFile, parsePls, toCsv, toM3u } from '@shared/playlistFormats';

describe('formats de playlists', () => {
  it('M3U étendu, ordre et doublons conservés', () => { const t = parseM3u('\uFEFF#EXTM3U\r\n#EXTINF:123,Zoé - Été\r\nC:\\Musique\\été.mp3\r\n#EXTINF:123,Zoé - Été\r\nC:\\Musique\\été.mp3\r\nhttps://ex.org/a.mp3'); expect(t).toHaveLength(3); expect(t[0]).toMatchObject({ artist: 'Zoé', title: 'Été', durationMs: 123000, path: 'C:\\Musique\\été.mp3' }); expect(t[2]!.url).toBe('https://ex.org/a.mp3'); });
  it('PLS trié par numéro', () => { const t = parsePls('[playlist]\nFile2=b.mp3\nTitle2=X - B\nFile1=a.mp3\nTitle1=X - A\nLength1=10\n'); expect(t.map((x) => x.title)).toEqual(['A', 'B']); expect(t[0]!.durationMs).toBe(10000); });
  it('CSV Exportify et variantes', () => { const t = parseCsv('"Track Name","Artist Name(s)","Album Name","Track Duration (ms)","ISRC"\n"L\'été, ""encore""","Zoé;Max","Album","200000","FRZ1"'); expect(t[0]).toMatchObject({ title: 'L\'été, "encore"', artist: 'Zoé;Max', durationMs: 200000, isrc: 'FRZ1' }); expect(parseCsv('titre;artiste;durée\nA;B;3:20')[0]!.durationMs).toBe(200000); expect(() => parseCsv('a,b\n1,2')).toThrow(/title/); });
  it('JSON maison et archive Spotify', () => { expect(parseJson('{"name":"N","tracks":[{"title":"A","artist":"B"}]}')[0]).toMatchObject({ name: 'N' }); expect(parseJson('{"playlists":[{"name":"P","items":[{"track":{"trackName":"A","artistName":"B"}},{"track":null}]}]}')[0]!.tracks).toHaveLength(1); expect(() => parseJson('{"x":1}')).toThrow(); });
  it('refuse les extensions inconnues', () => { expect(() => parsePlaylistFile('a.exe', '')).toThrow(); });
  it('neutralise les formules CSV et réexporte en M3U', () => { expect(toCsv([['=CMD()', 'a,b']])).toContain('\'=CMD(),"a,b"'); expect(parseM3u(toM3u('N', [{ title: 'T', artist: 'A', durationMs: 5000, url: 'https://e.org/x.mp3' }]))[0]).toMatchObject({ title: 'T', artist: 'A', durationMs: 5000 }); });
});
