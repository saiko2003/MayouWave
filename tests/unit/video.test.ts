import { describe, expect, it } from 'vitest';
import { areaFor, dodge, keepInside, pickSecondary, VIDEO_BAR, VIDEO_MIN, VIDEO_MINI, videoDefault } from '@shared/video';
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

describe('vidéo détachée : jamais hors de l’écran ni sous le widget', () => {
  const screen = { x: 0, y: 0, width: 1920, height: 1040 }, card = { x: 1516, y: 880, width: 380, height: 136 };
  const inside = (r: { x: number; y: number; width: number; height: number }) => r.x >= 0 && r.y >= 0 && r.x + r.width <= 1920 && r.y + r.height <= 1040;
  const apart = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  it('par défaut : petite, avec la place du lecteur et du bouton', () => {
    const v = videoDefault(screen, true);
    expect(v.width).toBe(420);
    expect(v.height - 40 - VIDEO_BAR).toBeGreaterThanOrEqual(200);
    expect(inside(v)).toBe(true);
  });
  it('poussée hors de l’écran : elle revient entière', () => {
    expect(inside(keepInside({ x: 1850, y: -90, width: 420, height: 310 }, screen))).toBe(true);
  });
  it('sur le widget : elle s’écarte, où qu’il soit', () => {
    for (const at of [card, { ...card, x: 0, y: 0 }, { ...card, x: 0, y: 880 }, { ...card, x: 760, y: 450 }]) {
      const v = dodge({ x: at.x - 20, y: at.y - 40, width: 420, height: 310 }, at, screen);
      expect(apart(v, at)).toBe(true);
      expect(inside(v)).toBe(true);
    }
  });
  it('loin du widget : elle ne bouge pas', () => {
    const v = { x: 100, y: 100, width: 420, height: 310 };
    expect(dodge(v, card, screen)).toBe(v);
  });
  it('l’écran retenu est celui qui porte le plus de la fenêtre', () => {
    const right = { x: 1920, y: 0, width: 1920, height: 1040 };
    expect(areaFor({ x: 1800, y: 100, width: 420, height: 310 }, [screen, right])).toBe(right);
  });
});
