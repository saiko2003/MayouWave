/** Fenêtre du lecteur YouTube (second écran, ou vidéo détachée du widget) : taille et place. Aucune dépendance à Electron. */
export interface Area { x: number; y: number; width: number; height: number }
/** YouTube exige 200 × 200 points d'affichage au moins : la barre de titre de la fenêtre s'y ajoute. */
export const VIDEO_MIN = { width: 340, height: 260 };
/** Le plus petit lecteur que YouTube accepte : 200 × 200 points. */
export const VIDEO_MINI = 200;
/** Hauteur du bouton « Rattacher », sous le lecteur quand la vidéo est détachée. */
export const VIDEO_BAR = 34;
/** Coin bas-droit de l'écran, en 16:9 : un tiers de la largeur sur un second écran, petite quand elle est détachée sur l'écran unique. */
export function videoDefault(a: Area, detached = false): Area {
  const bar = detached ? VIDEO_BAR : 0, want = detached ? 420 : Math.round(a.width * 0.36);
  const width = Math.min(a.width - 48, Math.max(VIDEO_MIN.width, Math.min(960, want)));
  const height = Math.max(VIDEO_MIN.height + bar, Math.round((width * 9) / 16) + 40 + bar);
  return { x: a.x + a.width - width - 24, y: a.y + a.height - height - 24, width, height };
}
const shared = (a: Area, b: Area): number => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
/** La zone utile qui porte la plus grande partie de la fenêtre. */
export function areaFor(w: Area, areas: readonly Area[]): Area { return areas.reduce((best, a) => (shared(w, a) > shared(w, best) ? a : best), areas[0]!); }
/** La fenêtre entière dans la zone utile : un lecteur sorti de l'écran serait un lecteur caché. */
export function keepInside(w: Area, a: Area): Area { return { ...w, x: Math.max(a.x, Math.min(w.x, a.x + a.width - w.width)), y: Math.max(a.y, Math.min(w.y, a.y + a.height - w.height)) }; }
/** Écarte la vidéo du widget : au-dessus, à gauche, à droite ou dessous, à la place libre la plus proche. */
export function dodge(video: Area, other: Area, a: Area, gap = 8): Area {
  if (!shared(video, other)) return video;
  const far = (p: Area): number => Math.abs(p.x - video.x) + Math.abs(p.y - video.y);
  const free = [{ ...video, y: other.y - video.height - gap }, { ...video, x: other.x - video.width - gap }, { ...video, x: other.x + other.width + gap }, { ...video, y: other.y + other.height + gap }]
    .map((p) => keepInside(p, a)).filter((p) => !shared(p, other)).sort((p, q) => far(p) - far(q));
  return free[0] ?? video;
}
/** Le second écran : le premier qui n'est pas celui de la fenêtre principale. Aucun si l'ordinateur n'en a qu'un. */
export function pickSecondary<T extends { id: number }>(all: readonly T[], hereId: number): T | null {
  return all.find((d) => d.id !== hereId) ?? null;
}
