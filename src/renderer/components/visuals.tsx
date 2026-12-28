import { useEffect, useRef } from 'react';
import type { Levels } from '@shared/types';
import { api, on } from '../lib/api';
import { getState, useStore } from '../lib/store';
import { position, useFrame } from '../lib/clock';
import { usePalette } from '../lib/color';
import { Stage } from '../gfx/stage';
import type { ShaderId } from '../gfx/glsl';
import { lookOf, PROFILES } from '../gfx/looks';

/** Niveaux issus du signal décodé, partagés entre tous les visuels d'une fenêtre. */
const flat = (): Levels => ({ bass: 0, mid: 0, high: 0, rms: 0, beat: 0, bands: Array<number>(48).fill(0) });
export const levels: { v: Levels; at: number } = { v: flat(), at: 0 };
let users = 0, off: (() => void) | null = null;
export function useLevels(active = true): void {
  useEffect(() => {
    if (!active) return;
    if (users++ === 0) { off = on<Levels>('levels', (v) => { levels.v = v; levels.at = performance.now(); }); void api('levels.subscribe', { on: true }); }
    return () => { if (--users === 0) { off?.(); off = null; levels.v = flat(); void api('levels.subscribe', { on: false }); } };
  }, [active]);
}
export function useReduced(): boolean { const s = useStore((x) => x.settings.reduceMotion); return s === 'on' || (s !== 'off' && matchMedia('(prefers-reduced-motion: reduce)').matches); }
/** Vrai quand le son en cours est réellement analysé : jamais pour un lecteur officiel ou en pause. */
export const useAnalysed = (): boolean => useStore((s) => s.player.status === 'playing' && s.player.analysis);
export function fit(c: HTMLCanvasElement): CanvasRenderingContext2D { const d = Math.min(2, devicePixelRatio), w = Math.round(c.clientWidth * d), h = Math.round(c.clientHeight * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const g = c.getContext('2d')!; g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, c.clientWidth, c.clientHeight); return g; }

/** Vrai pour ce qui se trouve sous le plein écran : inutile de le dessiner. */
const covered = (el: Element | null): boolean => getState().fullscreen && !el?.closest('.fs');
/** Effet du moteur visuel. Suspendu dès qu'il n'est plus à l'écran. */
export function Visual({ id, className = '', scale = 1, fps, pointer, frozen, shift }: { shift?: [number, number, number]; id: ShaderId; className?: string; scale?: number; fps?: number; pointer?: boolean; frozen?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), stage = useRef<Stage | null>(null), seen = useRef(true), last = useRef(0), drawn = useRef(false), red = useReduced(), live = useAnalysed(), s = useStore((x) => x.settings), art = useStore((x) => x.player.item?.track.artwork), dur = useStore((x) => x.player.durationMs), [c] = usePalette(art), prof = PROFILES[s.gfx ?? 'high'], cap = fps ? (prof.fps ? Math.min(fps, prof.fps) : fps) : prof.fps;
  const look = { ...lookOf(s, id, art ? c : null) }; look.scale *= scale;
  useLevels(live && !red);
  useEffect(() => {
    const el = ref.current!, st = stage.current = new Stage(el), io = new IntersectionObserver(([e]) => { seen.current = e!.isIntersecting; }); io.observe(el);
    if (!st.ok) el.classList.add('no-gl');
    const move = (e: PointerEvent): void => st.pointer(e.clientX / innerWidth - 0.5, 0.5 - e.clientY / innerHeight); if (pointer) addEventListener('pointermove', move, { passive: true });
    return () => { io.disconnect(); removeEventListener('pointermove', move); st.dispose(); stage.current = null; };
  }, [pointer]);
  useEffect(() => { if (stage.current) stage.current.shift = shift ?? [0, 0, 1]; }, [shift?.[0], shift?.[1], shift?.[2], pointer]);
  useEffect(() => { drawn.current = false; ref.current?.classList.remove('on'); }, [id]);
  useEffect(() => { void stage.current?.cover(id === 'vinyl' || id === 'liquid' ? art : null); }, [art, id]);
  const draw = (now: number): void => {
    const st = stage.current; if (!st || !seen.current || covered(ref.current)) return;
    if (!st.draw(id, now, levels.v, look, live && !red, dur ? position() / dur : 0)) return;
    if (!drawn.current) { drawn.current = true; ref.current?.classList.add('on'); }
    if (s.gfxAuto && last.current) st.pace(now - last.current, cap ? 1000 / cap : 8); last.current = now;
  };
  useFrame(draw, !red && !frozen, cap);
  useEffect(() => { if (!red && !frozen) return; const t = setInterval(() => { draw(performance.now()); if (drawn.current) clearInterval(t); }, 60); return () => clearInterval(t); });
  return <canvas ref={ref} className={`visual ${className}`} aria-hidden />;
}
/** Barre de progression pilotée par l'horloge, sans rendu React. */
export function useProgress(ref: React.RefObject<HTMLElement | null>, dur: number, hold: boolean): void {
  const last = useRef(-1);
  useFrame(() => { if (!ref.current || hold || covered(ref.current)) return; const v = dur ? Math.min(1, position() / dur) : 0; if (Math.abs(v - last.current) < 0.001 && !(v === 0 && last.current)) return; last.current = v; ref.current.style.setProperty('--p', v.toFixed(4)); }, true, 15);
}
/** Le fil de lecture : ondule avec le son là où le titre a été joué, se tend quand on le saisit. */
export function Thread({ progress, drag }: { progress: () => number; drag: React.RefObject<number> }) {
  const ref = useRef<HTMLCanvasElement>(null), a = useRef({ amp: 0, ph: 0, t: 0, v: 0, p: -1, w: 0, th: undefined as unknown }), red = useReduced(), playing = useStore((s) => s.player.status === 'playing'), live = useAnalysed(), th = useStore((s) => s.settings), theme = th.themes?.find((x) => x.id === th.themeId) ?? th.themes?.[0];
  useLevels(live && !red);
  const draw = (now: number): void => {
    const c = ref.current; if (!c || covered(c) || !c.clientWidth) return; const p0 = progress(); if (!playing && a.current.amp < 0.02 && Math.abs(drag.current ?? 0) < 0.01 && a.current.p === p0 && a.current.w === c.clientWidth && a.current.th === theme) return; Object.assign(a.current, { p: p0, w: c.clientWidth, th: theme }); // En pause, le fil se tend puis se fige.
    const q = a.current, dt = Math.min(0.05, (now - q.t) / 1000 || 0), g = fit(c), W = c.clientWidth, H = c.clientHeight, m = H / 2, p = p0, x1 = p * W, l = levels.v;
    q.t = now; q.v += (Math.min(1, Math.abs(drag.current ?? 0)) - q.v) * Math.min(1, dt * 12); if (drag.current) drag.current *= Math.exp(-dt * 9);
    const want = red ? 0 : (playing ? (live ? 1.1 + l.bass * 5.2 + l.beat * 2 : 1.8) : 0) + q.v * 6; q.amp += (want - q.amp) * Math.min(1, dt * (want > q.amp ? 14 : 5)); q.ph += dt * (playing ? 3.2 + l.mid * 5 : 0.6);
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.strokeStyle = 'rgba(245,241,255,.2)'; g.lineWidth = 2; g.beginPath(); g.moveTo(Math.min(W - 1, x1 + 7), m); g.lineTo(W - 1, m); g.stroke();
    if (x1 > 1) {
      const gr = g.createLinearGradient(Math.max(0, x1 - 420), 0, x1 + 1, 0); gr.addColorStop(0, theme?.accent ?? '#9900FF'); gr.addColorStop(0.72, theme?.accentSoft ?? '#D1A5FF'); gr.addColorStop(1, theme?.highlight ?? '#22F5FF');
      const path = (o: number, k: number): void => { g.beginPath(); for (let x = 0; x <= x1; x += 3) { const e = Math.min(1, x / 40) * Math.min(1, (x1 - x) / 26 + 0.05), y = m + Math.sin(x * 0.052 - q.ph * 2 + o) * q.amp * e * k + Math.sin(x * 0.021 + q.ph + o) * q.amp * 0.6 * e * k; if (x) g.lineTo(x, y); else g.moveTo(x, y); } g.lineTo(x1, m); g.stroke(); };
      g.strokeStyle = gr; g.globalAlpha = 0.32; g.lineWidth = 1.2; path(2.2, 1.5); g.globalAlpha = 1; g.lineWidth = 2.4; path(0, 1);
    }
  };
  useFrame(draw, !red, 60);
  useEffect(() => { if (!red) return; const t = setInterval(() => draw(performance.now()), 250); return () => clearInterval(t); });
  return <canvas ref={ref} className="thread" aria-hidden />;
}
/** Transmet les basses à un élément précis (jamais à tout le document). */
export function useBeat(ref: React.RefObject<HTMLElement | null>, active = true): void {
  const live = useAnalysed(), red = useReduced(), on_ = live && !red && active, v = useRef(0), last = useRef(-1);
  useLevels(on_);
  useFrame(() => { if (covered(ref.current)) return; const b = Math.max(levels.v.beat, levels.v.bass * 0.5); v.current += (b - v.current) * (b > v.current ? 0.6 : 0.16); const n = Math.round(v.current * 24) / 24; if (n === last.current) return; last.current = n; ref.current?.style.setProperty('--b', n.toFixed(3)); }, on_, 40); // Par paliers invisibles : chaque écriture coûte un calcul de style.
  useEffect(() => { if (!on_) { last.current = -1; ref.current?.style.setProperty('--b', '0'); } }, [on_]);
}
