import { SCENES, type GfxProfile, type SceneId, type SceneTuning, type Settings } from '@shared/types';
import { glow, mix } from '../lib/color';
import type { Look } from './stage';
import type { ShaderId } from './glsl';

export const SCENE_NAMES: Record<SceneId, [string, string]> = {
  aurora: ['Aurora Flow', 'Une aurore en volume, son reflet, et quelqu’un qui la regarde'], nebula: ['Midnight Nebula', 'Un nuage de gaz profond que les voix déforment'], pulse: ['Pulse Wave', 'Un voile de cordes parcouru par la lumière'], liquid: ['Liquid Glass', 'Des gouttes de verre qui réfractent la pochette'],
  dust: ['Cosmic Dust', 'Une poussière qui se condense en silhouette'], vinyl: ['Vinyl Reactive', 'Les sillons quittent le disque et propagent le spectre'], saiko: ['Saiko Pulse', 'La silhouette de Saiko, son regard et ses échos'], eclipse: ['Eclipse', 'Un disque noir et sa couronne vivante'],
};
export { SCENES };
/** Définition, cadence et finesse par profil. fps 0 : cadence de l'écran (120, 144 Hz…). */
export const PROFILES: Record<GfxProfile, { label: string; hint: string; scale: number; fps: number; octaves: number; ambient: boolean; blur: boolean }> = {
  ultra: { label: 'Ultra', hint: 'Pleine définition, cadence de l’écran', scale: 1, fps: 0, octaves: 6, ambient: true, blur: true },
  high: { label: 'High', hint: 'Très net, 60 images par seconde', scale: 0.62, fps: 60, octaves: 4, ambient: true, blur: true },
  balanced: { label: 'Balanced', hint: 'Économe, 30 images par seconde', scale: 0.5, fps: 30, octaves: 4, ambient: true, blur: true },
  gaming: { label: 'Gaming', hint: 'Laisse la carte graphique au jeu', scale: 0.4, fps: 30, octaves: 3, ambient: false, blur: false },
  eco: { label: 'Eco', hint: 'Le strict nécessaire, 24 images par seconde', scale: 0.34, fps: 24, octaves: 3, ambient: false, blur: false },
};
export const plainTuning: SceneTuning = { on: true, intensity: 1, speed: 1, particles: 1, bass: 1, motion: 1, colors: null };
export const activeTheme = (s: Settings) => s.themes?.find((x) => x.id === s.themeId) ?? s.themes?.[0];
export function lookOf(s: Settings, id: ShaderId, cover: string | null): Look {
  const th = activeTheme(s), t = (s.visual?.tuning as Record<string, SceneTuning> | undefined)?.[id] ?? plainTuning, p = PROFILES[s.gfx ?? 'high'];
  const own: Look['colors'] = [th?.accent ?? '#9900FF', cover && s.accent === 'cover' ? mix(glow(cover), '#E07BFF', 0.3) : mix(th?.accentSoft ?? '#D1A5FF', '#FF51DB', 0.25), th?.highlight ?? '#22F5FF'];
  return { colors: t.colors ?? own, bg: mix(th?.bg ?? '#07050D', '#151020', 0.35), intensity: t.intensity, speed: t.speed, particles: t.particles, bass: t.bass, motion: s.visual?.camera === false ? Math.min(t.motion, 0.35) : t.motion, octaves: p.octaves, scale: p.scale };
}
