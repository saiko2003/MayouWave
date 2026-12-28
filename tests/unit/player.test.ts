import { describe, expect, it } from 'vitest';
import { Player } from '../../src/main/player';
import type { EngineCommand } from '../../src/shared/engine';
import type { Track } from '../../src/shared/types';

const preview = { id: 'deezer:1', provider: 'deezer', providerId: '1', title: 'Titre', artist: 'Artiste', durationMs: 200000, playability: 'preview' } as Track;
const entier = { ...preview, id: 'audius:1', provider: 'audius', playability: 'full' } as Track;

/** Un lecteur sans moteur ni base : la recherche de version entière ne répond que lorsqu'on le décide. */
function bench() {
  const kv = new Map<string, unknown>(), loads: string[] = [], sent: EngineCommand[] = [];
  let found: (t: Track | null) => void = () => {};
  const search = new Promise<Track | null>((ok) => { found = ok; });
  const player = new Player({
    db: { kvGet: (k: string) => kv.get(k) ?? null, kvSet: (k: string, v: unknown) => { kv.set(k, v); }, get: () => undefined, run: () => {}, upsertTrack: () => {}, tx: (f: () => void) => f() },
    settings: () => ({ volume: 0.5, muted: false, previews: false, fullFirst: true, crossfadeSec: 0, gapless: true, gfx: 'high', widget: { gameMode: false } }),
    send: (c: EngineCommand) => { sent.push(c); if (c.c === 'load') loads.push(player.q.current!.track.id); },
    preferred: () => null, knownFull: () => undefined, findFull: () => search,
    official: () => {}, officialVisible: () => true, forgetFull: () => {}, failure: () => null, forget: () => {}, suggest: async () => [],
  } as unknown as ConstructorParameters<typeof Player>[0]);
  player.playTracks([preview], 0, { kind: 'search', id: 'x', name: 'x' });
  return { player, loads, answer: async (t: Track | null) => { found(t); await search; await Promise.resolve(); } };
}

describe('version entière recherchée : aucun extrait ne passe à côté', () => {
  it('le moteur audio finit de démarrer pendant la recherche', async () => {
    const b = bench();
    b.player.engineReady();
    await b.answer(entier);
    expect(b.loads).toEqual(['audius:1']);
  });
  it('pause puis lecture pendant la recherche', async () => {
    const b = bench();
    b.player.pause(); b.player.play();
    await b.answer(entier);
    expect(b.loads).toEqual(['audius:1']);
  });
  it('lecture relancée après « aucune version entière »', async () => {
    const b = bench();
    await b.answer(null);
    b.player.play();
    await Promise.resolve(); await Promise.resolve();
    expect(b.loads).toEqual([]);
    expect(b.player.snapshot().status).toBe('error');
  });
});
