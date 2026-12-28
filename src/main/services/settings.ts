import { EventEmitter } from 'node:events';
import { z } from 'zod';
import { PROVIDER_IDS, SCENES, type Scene, type SceneId, type SceneTuning, type Settings, type Theme } from '@shared/types';
import { EQ_PRESETS } from '@shared/engine';
import { WIDGET_STYLES } from '@shared/widget';
import type { Db } from '../db';

export const BUILTIN_THEMES: Theme[] = [
  { id: 'mayou', name: 'Midnight Glass', bg: '#07050D', surface: '#151020', surface2: '#21162F', accent: '#9900FF', accentSoft: '#D1A5FF', highlight: '#22F5FF', text: '#F5F1FF' },
  { id: 'rose', name: 'Néon de minuit', bg: '#0B0410', surface: '#1C0D1F', surface2: '#2E1530', accent: '#E02BB8', accentSoft: '#FFB0EC', highlight: '#8AF3FF', text: '#FFF2FB' },
  { id: 'abysse', name: 'Abysse', bg: '#03070E', surface: '#0B1622', surface2: '#122535', accent: '#0E8FC7', accentSoft: '#9BE4FF', highlight: '#C08BFF', text: '#EFF8FF' },
  { id: 'braise', name: 'Braise', bg: '#0C0507', surface: '#1E0F12', surface2: '#30181B', accent: '#D8364A', accentSoft: '#FFB8A6', highlight: '#FFD36E', text: '#FFF4EF' },
  { id: 'encre', name: 'Encre', bg: '#08080A', surface: '#141418', surface2: '#212127', accent: '#6E6A86', accentSoft: '#DDD8EE', highlight: '#F5F1FF', text: '#F6F5FA' },
];
const tune = (o: Partial<SceneTuning> = {}): SceneTuning => ({ on: true, intensity: 1, speed: 1, particles: 1, bass: 1, motion: 1, colors: null, ...o });
export const defaults: Settings = {
  language: 'fr', closeToTray: true, closeExplained: false, startMinimized: false, openAtLogin: false,
  sidebarWidth: 280, sidebarCollapsed: false, rightPanel: 'now', rightWidth: 340,
  volume: 0.6, muted: false, crossfadeSec: 0, gapless: true, normalize: true, limiter: true,
  eqEnabled: false, eqPreamp: 0, eqBands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], eqPreset: 'Plat', eqCustom: [], balance: 0, outputDevice: '', pauseOnDisconnect: true, preservePitch: true, quality: 'auto',
  widget: { format: 'compact', pane: 'lyrics', visible: false, x: null, y: null, displayId: null, alwaysOnTop: true, locked: false, opacity: 1, scale: 1, clickThrough: false, miniVideo: false, videoDetached: false, sober: false, gameMode: false, snap: true, solid: false, keyboard: false, style: 'glass', announce: true, auto: true },
  lyricsWindow: { visible: false, x: null, y: null, width: 820, height: 190, font: 'Geologica Variable', size: 40, stroke: 3, strokeColor: '#07050D', color: '#FFFFFF', bg: 0.35, alwaysOnTop: true, locked: false },
  videoWindow: { x: null, y: null, width: 640, height: 360 },
  lyricsView: { size: 34, align: 'left', transition: 420, contrast: 0.35, karaoke: true, online: true },
  fullscreen: { scene: 'aurora', layout: 'split' },
  gfx: 'high', gfxAuto: true,
  visual: { wave: 'sea', ambient: 'mist', camera: true, tuning: Object.fromEntries(SCENES.map((k) => [k, tune()])) as Record<SceneId, SceneTuning> },
  fx: { bass: 0, pitch: 0, reverb: 0, room: 0.6, spatial: 'off', preset: 'none' }, streamer: false, discordShow: { artist: true, album: false, time: true, state: '' }, homeHidden: [],
  accent: 'cover', themeId: 'mayou', themes: BUILTIN_THEMES, reduceMotion: 'system', highContrast: false, textScale: 1,
  shortcuts: { search: 'Ctrl+F', palette: 'Ctrl+K', playPause: 'Space', next: 'Ctrl+Right', prev: 'Ctrl+Left', volumeUp: 'Ctrl+Up', volumeDown: 'Ctrl+Down', mute: 'Ctrl+M', shuffle: 'Ctrl+S', repeat: 'Ctrl+R', like: 'Alt+Shift+B', lyrics: 'Ctrl+L', queue: 'Ctrl+Q', fullscreen: 'F11', widget: 'Ctrl+Shift+W', undo: 'Ctrl+Z', settings: 'Ctrl+,' },
  globalShortcuts: { toggleWidget: 'Ctrl+Alt+W', clickThrough: 'Ctrl+Alt+T', playPause: '', next: '', prev: '', like: '', volumeUp: '', volumeDown: '' },
  providers: { audius: true, archive: true, openverse: true, radio: true, jamendo: false, deezer: true, itunes: true, youtube: true, soundcloud: true, spotify: true, mixcloud: true, hearthis: true, ccmixter: true, musicbrainz: true },
  sourceOrder: ['local', 'audius', 'archive', 'openverse', 'jamendo', 'hearthis', 'youtube', 'soundcloud', 'mixcloud', 'deezer', 'spotify', 'itunes', 'ccmixter', 'musicbrainz'], fullFirst: true, musicOnly: true, previews: false,
  jamendoClientId: '', spotifyClientId: '', soundcloudClientId: '', discordClientId: '', discordPresence: false,
  waveDiscovery: 0.45, seedArtists: [], privateSession: false, historyEnabled: true, cacheLimitMb: 512, serverUrl: '', sleepFadeSec: 20,
};
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
/** Un thème importé n'est qu'un jeu de couleurs : rien d'exécutable, aucune autre propriété acceptée. */
export const themeSchema = z.strictObject({ id: z.string().max(60), name: z.string().min(1).max(60), bg: color, surface: color, surface2: color, accent: color, accentSoft: color, highlight: color, text: color });

type Shape = Record<string, unknown>;
/** Fusion tolérante : une clé inconnue ou d'un mauvais type est ignorée, jamais écrite. */
function merge<T>(base: T, patch: unknown, free = false): T {
  if (base === null || typeof base !== 'object' || Array.isArray(base)) {
    if (base === null || patch === null) return (patch === undefined ? base : typeof patch === 'number' || patch === null || Array.isArray(patch) ? patch : base) as T;
    if (Array.isArray(base)) return (Array.isArray(patch) ? patch : base) as T;
    if (typeof patch !== typeof base) return base;
    return (typeof patch === 'number' && !Number.isFinite(patch) ? base : patch) as T;
  }
  if (!patch || typeof patch !== 'object') return base;
  const out: Shape = { ...(base as Shape) };
  for (const [k, v] of Object.entries(patch)) if (k in out) out[k] = merge(out[k], v, free);
  return out as T;
}
const NULLABLE = new Set(['x', 'y', 'displayId']);
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const saneTuning = (t: SceneTuning): SceneTuning => ({ on: !!t.on, intensity: clamp(t.intensity, 0, 2), speed: clamp(t.speed, 0, 2), particles: clamp(t.particles, 0, 2), bass: clamp(t.bass, 0, 2), motion: clamp(t.motion, 0, 2), colors: Array.isArray(t.colors) && t.colors.length === 3 && t.colors.every((c) => /^#[0-9a-f]{6}$/i.test(c)) ? t.colors : null });

export class SettingsStore extends EventEmitter<{ change: [Settings, Settings] }> {
  value: Settings;
  constructor(private db: Db) {
    super(); this.value = this.sane(this.apply(defaults, db.kvGet<Partial<Settings>>('settings') ?? {}));
    // Réglages de la 0.1 : Ctrl+K ouvre désormais la palette universelle, sauf si l'utilisateur avait changé ces touches.
    if (!db.kvGet<number>('settings.rev')) { const k = this.value.shortcuts; if (k.search === 'Ctrl+K' && k.palette === 'Ctrl+P') this.value = { ...this.value, shortcuts: { ...k, search: 'Ctrl+F', palette: 'Ctrl+K' } }; db.kvSet('settings.rev', 2); db.kvSet('settings', this.value); }
  }
  private apply(base: Settings, patch: object): Settings {
    const out = merge(base, patch);
    // Les positions de fenêtre acceptent null ou un nombre.
    for (const w of ['widget', 'lyricsWindow'] as const) { const p = (patch as Shape)[w] as Shape | undefined; if (p) for (const k of NULLABLE) if (k in p && (p[k] === null || Number.isFinite(p[k]))) (out[w] as unknown as Shape)[k] = p[k]; }
    return out;
  }
  private sane(s: Settings): Settings {
    return { ...s, volume: clamp(s.volume, 0, 1), crossfadeSec: clamp(s.crossfadeSec, 0, 12), balance: clamp(s.balance, -1, 1), eqPreamp: clamp(s.eqPreamp, -15, 6), eqBands: Array.from({ length: 10 }, (_, i) => clamp(Number(s.eqBands[i]) || 0, -12, 12)), sidebarWidth: clamp(s.sidebarWidth, 220, 340), rightWidth: clamp(s.rightWidth, 320, 460), waveDiscovery: clamp(s.waveDiscovery, 0, 1), textScale: clamp(s.textScale, 0.9, 1.4), cacheLimitMb: clamp(s.cacheLimitMb, 50, 20000), themes: [...BUILTIN_THEMES, ...s.themes.filter((t) => !BUILTIN_THEMES.some((b) => b.id === t.id) && themeSchema.safeParse(t).success)],
      sourceOrder: [...new Set([...s.sourceOrder, ...defaults.sourceOrder])].filter((x) => PROVIDER_IDS.includes(x)), homeHidden: s.homeHidden.filter((x) => typeof x === 'string').slice(0, 20),
      fullscreen: { ...s.fullscreen, scene: SCENES.includes(s.fullscreen.scene) ? s.fullscreen.scene : 'pulse' }, gfx: ['ultra', 'high', 'balanced', 'gaming', 'eco'].includes(s.gfx) ? s.gfx : 'high',
      visual: { ...s.visual, wave: s.visual.wave === 'sea' || SCENES.includes(s.visual.wave) ? s.visual.wave : 'sea', ambient: s.visual.ambient === 'none' || s.visual.ambient === 'mist' || SCENES.includes(s.visual.ambient) ? s.visual.ambient : 'mist', tuning: Object.fromEntries(SCENES.map((k) => [k, saneTuning(s.visual.tuning[k])])) as Record<SceneId, SceneTuning> },
      fx: { ...s.fx, bass: clamp(s.fx.bass, 0, 12), pitch: clamp(s.fx.pitch, -12, 12), reverb: clamp(s.fx.reverb, 0, 1), room: clamp(s.fx.room, 0, 1), spatial: ['off', 'wide', 'orbit'].includes(s.fx.spatial) ? s.fx.spatial : 'off' }, discordShow: { ...s.discordShow, state: s.discordShow.state.slice(0, 60) }, lyricsWindow: { ...s.lyricsWindow, font: s.lyricsWindow.font === 'Inter Variable' ? 'Geologica Variable' : s.lyricsWindow.font }, widget: { ...s.widget, opacity: clamp(s.widget.opacity, 0.3, 1), scale: clamp(s.widget.scale, 0.7, 2), style: WIDGET_STYLES.includes(s.widget.style) ? s.widget.style : 'glass' } };
  }
  set(patch: object): Settings {
    const prev = this.value;
    this.value = this.sane(this.apply(prev, patch));
    this.db.kvSet('settings', this.value);
    this.emit('change', this.value, prev);
    return this.value;
  }
}

export const builtinScenes: Scene[] = [
  { id: 'game', name: 'Jeu', builtin: true, gfx: 'gaming', widget: { visible: true, format: 'capsule', gameMode: true, sober: true, alwaysOnTop: true, opacity: 0.85 }, eq: { enabled: true, name: 'Jeu — pas et voix', ...EQ_PRESETS['Jeu — pas et voix']! }, reduceMotion: 'on' },
  { id: 'night', name: 'Nuit', builtin: true, widget: { visible: true, format: 'capsule', gameMode: false, sober: true, opacity: 0.7 }, eq: { enabled: true, name: 'Nuit', ...EQ_PRESETS['Nuit']! }, volume: 0.35, crossfadeSec: 5 },
  { id: 'karaoke', name: 'Karaoké', builtin: true, widget: { visible: true, format: 'expanded', pane: 'lyrics', gameMode: false, sober: false, opacity: 1 }, eq: { enabled: true, name: 'Voix', ...EQ_PRESETS['Voix']! }, lyricsWindow: true, crossfadeSec: 0 },
  { id: 'desk', name: 'Bureau', builtin: true, gfx: 'high', widget: { visible: true, format: 'compact', gameMode: false, sober: false, opacity: 1 }, eq: { enabled: false, name: 'Plat', ...EQ_PRESETS['Plat']! }, lyricsWindow: false, reduceMotion: 'system' },
];
