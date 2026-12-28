import { describe, expect, it } from 'vitest';
import { pickSecondary, VIDEO_MIN, VIDEO_MINI, videoDefault } from '@shared/video';
import { filmShape, WIDGET_STYLES } from '@shared/widget';

describe('vidéo sur un second écran', () => {
  it('se place au coin bas-droit, en 16:9, sans sortir de l’écran', () => {
    const a = { x: 1920, y: 0, width: 1920, height: 1040 }, v = videoDefault(a);
    expect(v.x).toBeGreaterThanOrEqual(a.x);
    expect(v.y).toBeGreaterThanOrEqual(a.y);
    expect(v.x + v.width).toBeLessThanOrEqual(a.x + a.width - 24);
    expect(v.y + v.height).toBeLessThanOrEqual(a.y + a.height - 24);
    expect(Math.abs((v.width * 9) / 16 - (v.height - 40))).toBeLessThan(2);
  });
  it('ne descend jamais sous la taille minimale de YouTube', () => {
    const v = videoDefault({ x: 0, y: 0, width: 800, height: 450 });
    expect(v.width).toBeGreaterThanOrEqual(VIDEO_MIN.width);
    expect(v.height).toBeGreaterThanOrEqual(VIDEO_MIN.height);
  });
  it('choisit l’écran qui n’est pas celui de la fenêtre principale', () => {
    expect(pickSecondary([{ id: 1 }, { id: 2 }], 1)?.id).toBe(2);
    expect(pickSecondary([{ id: 1 }], 1)).toBeNull();
  });
});

describe('vidéo mini', () => {
  it('garde au moins 200 × 200 points à l’écran à toutes les échelles, et prend moins de place', () => {
    for (const style of WIDGET_STYLES) for (const scale of [0.7, 1, 1.35, 2]) {
      const m = filmShape(style, scale, true), g = filmShape(style, scale);
      expect(Math.min(m.vw, m.vh) * scale).toBeGreaterThanOrEqual(VIDEO_MINI);
      expect(m.w * m.h).toBeLessThan(g.w * g.h);
    }
  });
});
