/** Lecteur YouTube sur un second écran : taille minimale et place par défaut. Aucune dépendance à Electron. */
export interface Area { x: number; y: number; width: number; height: number }
/** YouTube exige 200 × 200 points d'affichage au moins : la barre de titre de la fenêtre s'y ajoute. */
export const VIDEO_MIN = { width: 340, height: 260 };
/** Le plus petit lecteur que YouTube accepte : 200 × 200 points. */
export const VIDEO_MINI = 200;
/** Coin bas-droit de l'écran, en 16:9, à peu près un tiers de sa largeur. */
export function videoDefault(a: Area): Area {
  const width = Math.min(a.width - 48, Math.max(VIDEO_MIN.width, Math.min(960, Math.round(a.width * 0.36))));
  const height = Math.max(VIDEO_MIN.height, Math.round((width * 9) / 16) + 40);
  return { x: a.x + a.width - width - 24, y: a.y + a.height - height - 24, width, height };
}
/** Le second écran : le premier qui n'est pas celui de la fenêtre principale. Aucun si l'ordinateur n'en a qu'un. */
export function pickSecondary<T extends { id: number }>(all: readonly T[], hereId: number): T | null {
  return all.find((d) => d.id !== hereId) ?? null;
}
