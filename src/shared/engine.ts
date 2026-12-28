import type { AudioFx, Levels } from './types';

export interface EngineConfig {
  volume: number; muted: boolean; rate: number; preservePitch: boolean; crossfadeSec: number; gapless: boolean; limiter: boolean;
  eqEnabled: boolean; eqPreamp: number; eqBands: number[]; balance: number; normalize: boolean; outputDevice: string; pauseOnDisconnect: boolean; levelsFps: number; fx: AudioFx;
}
export interface EngineMeta { title: string; artist: string; album: string; artwork: string | null }
export interface EngineLoad { playId: number; url: string; startMs: number; autoplay: boolean; gainDb: number | null; live: boolean; meta: EngineMeta }
export type EngineCommand =
  | { c: 'load'; p: EngineLoad } | { c: 'preload'; p: EngineLoad } | { c: 'cancelPreload' } | { c: 'skipToPreloaded'; playId: number }
  | { c: 'play' } | { c: 'pause' } | { c: 'stop' } | { c: 'seek'; ms: number } | { c: 'config'; cfg: EngineConfig } | { c: 'loop'; a: number | null; b: number | null }
  | { c: 'levels'; on: boolean } | { c: 'sleepFade'; sec: number } | { c: 'cancelFade' } | { c: 'nudge'; rate: number; ms: number };
export type EngineEvent =
  | { e: 'ready' } | { e: 'status'; playId: number; status: 'loading' | 'playing' | 'paused' | 'buffering'; positionMs: number; durationMs: number }
  | { e: 'position'; playId: number; positionMs: number; durationMs: number } | { e: 'advanced'; playId: number; gapMs: number } | { e: 'ended'; playId: number }
  | { e: 'error'; playId: number; code: number; positionMs: number; message: string } | { e: 'levels'; levels: Levels } | { e: 'devices'; list: { id: string; label: string }[] }
  | { e: 'deviceLost' } | { e: 'action'; action: 'play' | 'pause' | 'next' | 'prev' | 'stop'; } | { e: 'actionSeek'; ms: number } | { e: 'faded' } | { e: 'notice'; message: string };

export const EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_PRESETS: Record<string, { preamp: number; bands: number[] }> = {
  'Plat': { preamp: 0, bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  'Basses +': { preamp: -5, bands: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0] },
  'Voix': { preamp: -3, bands: [-3, -2, -1, 1, 3, 3, 3, 2, 0, -1] },
  'Électro': { preamp: -5, bands: [5, 4, 2, 0, -2, 1, 0, 2, 4, 5] },
  'Rock': { preamp: -4, bands: [4, 3, 2, 0, -1, -1, 1, 3, 4, 4] },
  'Classique': { preamp: -3, bands: [3, 2, 1, 1, 0, 0, 0, 1, 2, 3] },
  'Jeu — pas et voix': { preamp: -5, bands: [-4, -3, -2, 0, 1, 3, 5, 5, 3, 1] },
  'Nuit': { preamp: 0, bands: [-6, -5, -3, -1, 0, 0, 0, -1, -2, -3] },
};

/** Vitesse et couleur des versions fabriquées à l'écoute. L'original n'est jamais modifié. */
export const FX_PRESETS: Record<'none' | 'slowed' | 'nightcore', { rate: number; preservePitch: boolean; fx: Partial<AudioFx> }> = {
  none: { rate: 1, preservePitch: true, fx: { preset: 'none', reverb: 0, pitch: 0, bass: 0, spatial: 'off' } },
  slowed: { rate: 0.85, preservePitch: false, fx: { preset: 'slowed', reverb: 0.38, room: 0.7, pitch: 0, bass: 3 } },
  nightcore: { rate: 1.25, preservePitch: false, fx: { preset: 'nightcore', reverb: 0, pitch: 0, bass: 2 } },
};
