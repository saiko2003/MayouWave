import type { Settings, WidgetFormat, WidgetStyle } from './types';

/** Géométrie commune au processus principal (taille de la fenêtre) et au widget (forme dessinée). */
export interface Shape { w: number; h: number; r: number }
/** Marge transparente autour de la carte, réservée aux lueurs, aux oreilles et à la queue. */
export const PAD = 40;
export const WIDGET: Record<WidgetStyle, { name: string; hint: string; grow: boolean; capsule: Shape; compact: Shape; expanded: Shape }> = {
  glass: { name: 'Floating Glass', hint: 'Un verre liquide aux couleurs de la pochette', grow: false, capsule: { w: 260, h: 64, r: 32 }, compact: { w: 380, h: 136, r: 30 }, expanded: { w: 420, h: 340, r: 30 } },
  island: { name: 'Dynamic Island', hint: 'Une goutte d’encre bordée d’aurore', grow: true, capsule: { w: 250, h: 40, r: 20 }, compact: { w: 392, h: 104, r: 44 }, expanded: { w: 400, h: 338, r: 44 } },
  vinyl: { name: 'Mini Vinyl', hint: 'Un disque irisé dont le sillon avance', grow: true, capsule: { w: 92, h: 92, r: 46 }, compact: { w: 196, h: 196, r: 98 }, expanded: { w: 420, h: 360, r: 22 } },
  neon: { name: 'Neon Capsule', hint: 'Un tube de plasma parcouru d’éclairs', grow: false, capsule: { w: 292, h: 62, r: 31 }, compact: { w: 396, h: 138, r: 38 }, expanded: { w: 416, h: 350, r: 38 } },
  saiko: { name: 'Saiko Edition', hint: 'Un chat de nuit, son aura et sa queue', grow: true, capsule: { w: 104, h: 118, r: 50 }, compact: { w: 320, h: 222, r: 58 }, expanded: { w: 360, h: 424, r: 58 } },
  gaming: { name: 'Gaming Edition', hint: 'Un bouclier hexagonal, 30 images par seconde', grow: false, capsule: { w: 318, h: 52, r: 13 }, compact: { w: 404, h: 136, r: 18 }, expanded: { w: 430, h: 340, r: 20 } },
  minimal: { name: 'Minimal Edition', hint: 'Le titre, un fil et sa fumée', grow: false, capsule: { w: 252, h: 46, r: 16 }, compact: { w: 336, h: 90, r: 20 }, expanded: { w: 356, h: 310, r: 24 } },
};
export const WIDGET_STYLES = Object.keys(WIDGET) as WidgetStyle[];
/** Hauteur des oreilles comprise dans la carte. */
export const earOf = (big: boolean): number => (big ? 36 : 20);

/**
 * Format « film » : le widget accueille le lecteur officiel (YouTube, SoundCloud, Mixcloud) quand la fenêtre principale est réduite et qu'il n'y a pas de second écran.
 * Le lecteur y garde au moins 200 × 200 points à l'écran, quelle que soit l'échelle, et rien ne passe devant.
 */
export interface Film extends Shape { x: number; y: number; vw: number; vh: number; bar: number }
export function filmShape(style: WidgetStyle, scale: number, mini = false): Film {
  const k = Math.max(1, 1 / scale), vw = Math.ceil((mini ? 200 : 368) * k), vh = Math.ceil((mini ? 200 : 207) * k), x = style === 'saiko' ? 18 : style === 'gaming' || style === 'neon' ? 16 : 12, y = (style === 'saiko' ? earOf(true) : 0) + (style === 'saiko' ? 18 : x), bar = (mini ? 124 : 96) + (style === 'gaming' || style === 'neon' || style === 'saiko' ? 6 : 0);
  return { x, y, vw, vh, bar, w: vw + x * 2, h: y + vh + bar, r: Math.min(style === 'saiko' ? 40 : 28, WIDGET[style]?.expanded.r ?? 28) };
}
type W = Pick<Settings['widget'], 'style' | 'format' | 'scale'> & { miniVideo?: boolean };
export const shapeOf = (style: WidgetStyle, format: WidgetFormat): Shape => (WIDGET[style] ?? WIDGET.glass)[format];
export const cardSize = (s: W, film = false): { w: number; h: number } => { const z = film ? filmShape(s.style, s.scale, s.miniVideo) : shapeOf(s.style, s.format); return { w: Math.round(z.w * s.scale), h: Math.round(z.h * s.scale) }; };
/** Une capsule peut s'agrandir un instant : la fenêtre garde cette place autour d'elle, transparente et traversée par les clics. */
export const reach = (s: W, film = false): { w: number; h: number } => { if (film || s.format !== 'capsule') return { w: 0, h: 0 }; const a = shapeOf(s.style, 'capsule'), b = shapeOf(s.style, 'compact'); return { w: Math.round((b.w - a.w) * s.scale), h: Math.round((b.h - a.h) * s.scale) }; };
/** Côté de l'écran où le widget est ancré, et s'il accueille le lecteur officiel. */
export interface Anchor { /** Vidéo détachée sur l'écran unique : on peut la rattacher. */ attach?: boolean; x: 'left' | 'center' | 'right'; y: 'top' | 'bottom'; film?: boolean }
