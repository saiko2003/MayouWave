import { useEffect, useLayoutEffect, useRef } from 'react';
import type { WidgetStyle } from '@shared/types';
import { earOf, PAD, WIDGET_STYLES, type Film, type Shape } from '@shared/widget';
import { position } from '../renderer/lib/clock';
import { levels } from '../renderer/components/visuals';
import { useStore } from '../renderer/lib/store';
import { FRAG, VERT } from './shader';

/** La peau du widget. Largeur, rayon, oreilles, queue et satellite sont portés par des ressorts ; la carte graphique dessine le reste. */
export interface Look { c1: string; c2: string; hi: string; soft: string; sober: boolean; game: boolean; reduced: boolean; solid: boolean; fps: number }
type Key = 'w' | 'h' | 'r' | 'cut' | 'ear' | 'tail' | 'sat' | 'round' | 'dx' | 'dy' | 'dr' | 'big';
type Vec = Record<Key, number>;
const KEYS: Key[] = ['w', 'h', 'r', 'cut', 'ear', 'tail', 'sat', 'round', 'dx', 'dy', 'dr', 'big'];
const NAMES = ['uBox', 'uPart', 'uDisc', 'uSig', 'uNow', 'uHit', 'uMode', 'uMisc', 'uSlot', 'uFace', 'uMouse', 'uView', 'uK', 'uBand', 'uC1', 'uC2', 'uHi', 'uSoft', 'uHas', 'uReal', 'uOpen', 'uOld', 'uNew', 'uPic'] as const;
interface Props { style: WidgetStyle; z: Shape; big: boolean; open: boolean; film: Film | null; look: Look; art: string | null; id: string; card: React.RefObject<HTMLDivElement | null>; hover: boolean }

function target({ style, z, big, open, film }: Props): Vec {
  const cat = style === 'saiko', v: Vec = { w: z.w, h: z.h, r: z.r, cut: style === 'gaming' ? 1 : 0, ear: cat ? earOf(big) : 0, tail: cat ? 1 : 0, sat: style === 'island' && !big ? 1 : 0, round: 0, dx: z.w / 2, dy: z.h / 2, dr: 20, big: big ? 1 : 0 };
  if (style === 'vinyl') { if (film) { v.dx = film.x + 26; v.dy = film.y + film.vh + 36; v.dr = 26; } else if (open) { v.dx = 152; v.dy = 80; v.dr = 62; } else { v.round = 1; v.dr = Math.min(z.w, z.h) / 2 - 1; } }
  return v;
}
const rgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
const flou = (i: ImageBitmap): HTMLCanvasElement => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!; g.filter = 'blur(5px) saturate(1.3)'; g.drawImage(i, -14, -14, 92, 92); return c; };

/** Programme graphique du widget. Perdu puis rendu par le pilote, il se reconstruit seul. */
class Paint {
  gl: WebGL2RenderingContext | null = null; ok = false; has = [0, 0];
  private u = new Map<string, WebGLUniformLocation | null>(); private tex: WebGLTexture[] = []; private pics: (TexImageSource | null)[] = [null, null, null];
  constructor(private el: HTMLCanvasElement, private back: () => void) { el.addEventListener('webglcontextlost', this.lost); el.addEventListener('webglcontextrestored', this.again); this.open(); }
  private lost = (e: Event): void => { e.preventDefault(); this.ok = false; };
  private again = (): void => { this.open(); this.back(); };
  private open(): void {
    const gl = this.gl = this.el.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' }); if (!gl) return;
    const p = gl.createProgram(); for (const [k, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) { const s = gl.createShader(k); if (!s) return; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(`Widget : ${gl.getShaderInfoLog(s)}`); gl.attachShader(p, s); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return; gl.useProgram(p); for (const n of NAMES) this.u.set(n, gl.getUniformLocation(p, n)); gl.bindVertexArray(gl.createVertexArray());
    this.tex = [0, 1, 2].map((i) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([20, 12, 40, 255])); const w = i === 2 ? gl.CLAMP_TO_EDGE : gl.MIRRORED_REPEAT; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); return t; });
    gl.uniform1i(this.u.get('uOld')!, 0); gl.uniform1i(this.u.get('uNew')!, 1); gl.uniform1i(this.u.get('uPic')!, 2); this.ok = true; this.pics.forEach((x, i) => this.put(i, x));
  }
  private put(i: number, x: TexImageSource | null): void { this.pics[i] = x; const gl = this.gl; if (!gl || !this.ok || !x) return; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.tex[i]!); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, x); }
  picture(b: ImageBitmap | null): void { this.put(0, this.pics[1] ?? null); this.has[0] = this.has[1]!; this.put(1, b && flou(b)); this.put(2, b); this.has[1] = b ? 1 : 0; }
  f(n: (typeof NAMES)[number], ...v: number[]): void { const gl = this.gl!, l = this.u.get(n)!; if (v.length === 1) gl.uniform1f(l, v[0]!); else if (v.length === 2) gl.uniform2f(l, v[0]!, v[1]!); else if (v.length === 3) gl.uniform3f(l, v[0]!, v[1]!, v[2]!); else gl.uniform4f(l, v[0]!, v[1]!, v[2]!, v[3]!); }
  list(n: (typeof NAMES)[number], v: Float32Array): void { this.gl!.uniform1fv(this.u.get(n)!, v); }
  draw(w: number, h: number): void { const gl = this.gl!; if (this.el.width !== w || this.el.height !== h) { this.el.width = w; this.el.height = h; } gl.viewport(0, 0, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  dispose(): void { this.el.removeEventListener('webglcontextlost', this.lost); this.el.removeEventListener('webglcontextrestored', this.again); this.gl?.getExtension('WEBGL_lose_context')?.loseContext(); this.gl = null; this.ok = false; }
}

export function Skin(props: Props) {
  const { look, art, id, card } = props, cv = useRef<HTMLCanvasElement>(null), paint = useRef<Paint | null>(null), p = useStore((s) => s.player), live = p.status === 'playing' || p.status === 'buffering';
  const S = useRef({ cur: null as Vec | null, vel: Object.fromEntries(KEYS.map((k) => [k, 0])) as Vec, wt: Float32Array.from(WIDGET_STYLES, () => 0), bands: new Float32Array(48), b: 0, m: 0, h: 0, v: 0, t: 0, ph: 0, ang: 0, spin: 0, play: 0, arm: 0, gap: 0, gv: 0, kick: 0, hits: [1, 1, 1, 1], ear: [0, 0], ev: [0, 0], sway: 0, sv: 0, mix: 1, born: 0, hov: 0, mx: 0, my: 0, twitch: 0, raf: 0, last: 0, css: '' });
  const args = useRef({ ...props, live, analysis: p.analysis, dur: p.durationMs }); args.current = { ...props, live, analysis: p.analysis, dur: p.durationMs };

  const frame = (now: number): boolean => {
    const el = card.current, s = S.current, a = args.current, g = paint.current; if (!el) return false;
    const k = a.look, dt = Math.min(0.05, Math.max(0.001, (now - s.t) / 1000)); s.t = now; const calm = k.reduced, quiet = calm || k.sober, to = target(a); let moving = false;
    if (!s.cur || calm) { s.cur = { ...to }; for (const x of KEYS) s.vel[x] = 0; } else for (const x of KEYS) { let v = s.vel[x], q = s.cur[x]; for (let left = dt; left > 0; left -= 0.008) { const h = Math.min(left, 0.008); v += (-(q - to[x]) * 250 - v * (x === 'w' || x === 'h' ? 25 : 32)) * h; q += v * h; } s.vel[x] = v; s.cur[x] = q; if (Math.abs(v) > 0.4 || Math.abs(q - to[x]) > 0.05) moving = true; }
    WIDGET_STYLES.forEach((x, i) => { const w = x === a.style ? 1 : 0, o = s.wt[i]!; let n = calm ? w : o + (w - o) * (1 - Math.exp(-dt * 11)); if (Math.abs(n - w) > 0.01) moving = true; else n = w; s.wt[i] = n; });
    // Signal réel seulement. Sans accès au signal (lecteur officiel), les effets vivent à leur propre rythme, jamais avec un faux spectre.
    const on = a.live && a.analysis, l = levels.v, near = (x: number, y: number, up: number, down: number): number => x + (y - x) * (1 - Math.exp(-dt * (y > x ? up : down))), breath = a.live && !a.analysis ? 0.2 + 0.1 * Math.sin(now / 1300) : 0;
    s.b = near(s.b, on ? Math.min(1, l.bass) : breath, 24, 5.5); s.m = near(s.m, on ? l.mid : breath * 0.5, 18, 5); s.h = near(s.h, on ? l.high : 0, 26, 7); s.v = near(s.v, on ? l.rms : 0, 14, 4); for (let i = 0; i < 48; i++) s.bands[i] = near(s.bands[i]!, on ? l.bands[i] ?? 0 : 0, 26, 7);
    if (on && !quiet && l.beat > 0.5 && now - s.kick > 230) { s.kick = now; s.gv += 46; s.ev[0]! += 3.6; s.ev[1]! += 3.6; s.sv += (Math.random() < 0.5 ? -1 : 1) * 60; s.hits = [0, ...s.hits.slice(0, 3)]; }
    s.gv += (-s.gap * 190 - s.gv * 11) * dt; s.gap = Math.max(-6, Math.min(5, s.gap + s.gv * dt)); for (const i of [0, 1]) { s.ev[i]! += (-s.ear[i]! * 210 - s.ev[i]! * 13) * dt; s.ear[i]! += s.ev[i]! * dt; } s.sv += (-s.sway * 42 - s.sv * 5) * dt; s.sway += s.sv * dt;
    if (!quiet && a.live && now > s.twitch) { if (s.twitch) s.ev[Math.random() < 0.5 ? 0 : 1]! -= 60; s.twitch = now + 3500 + Math.random() * 5000; }
    s.play = calm ? Number(a.live) : near(s.play, Number(a.live), 4, 3); s.ph = (s.ph + dt * (a.live ? 1 + s.m * 0.8 : 0.15 + s.play)) % 7200; s.spin = near(s.spin, Number(a.live), 2.2, 1.6); s.ang = (s.ang + dt * 2.1 * s.spin * (calm ? 0 : 1)) % 6.2832; s.arm = calm ? Number(a.live) : near(s.arm, Number(a.live), 5, 4);
    s.mix = calm ? 1 : Math.min(1, s.mix + dt / 1.15); s.born = calm ? 1 : Math.min(1, s.born + dt / 0.55); s.hov = calm ? Number(a.hover) : near(s.hov, Number(a.hover), 12, 7); s.hits = s.hits.map((x) => Math.min(1, x + dt * 1.35));
    const q = s.cur, w0 = q.w, h0 = q.h, f = a.dur ? Math.min(1, position() / a.dur) : 0, c = cv.current!;
    // La page n'est touchée que si la géométrie change : sinon chaque image relancerait styles et mise en page pour rien.
    const css = `${w0.toFixed(1)}px|${h0.toFixed(1)}px|${(q.round > 0.5 ? Math.min(w0, h0) / 2 : Math.min(q.r, w0 / 2, h0 / 2)).toFixed(1)}px`; if (css !== s.css) { const [w, h, r] = css.split('|') as [string, string, string], o = s.css.split('|'); s.css = css; if (o[0] !== w) el.style.width = w; if (o[1] !== h) el.style.height = h; if (o[2] !== r) el.style.borderRadius = r; }
    const d = Math.min(2.5, devicePixelRatio), cw = Math.ceil((w0 + PAD * 2) * d), ch = Math.ceil((h0 + PAD * 2) * d), sz = `${(cw / d).toFixed(2)}px`, sh = `${(ch / d).toFixed(2)}px`; if (c.style.width !== sz) c.style.width = sz; if (c.style.height !== sh) c.style.height = sh;
    if (!g?.ok) { el.classList.add('no-gl'); return moving; }
    const fm = a.film, face = a.style === 'saiko' && !fm ? (a.big ? [w0 / 2, q.ear + 58, 43] : [w0 / 2, q.ear + (h0 - q.ear) / 2, 35]) : [0, 0, 0], ease = 1 - (1 - s.born) ** 3;
    g.f('uBox', w0, h0, q.r, Math.max(0, Math.min(1, q.cut))); g.f('uPart', q.ear, Math.max(0, q.tail), Math.max(0, Math.min(1, q.sat)), Math.max(0, Math.min(1, q.round))); g.f('uDisc', q.dx, q.dy, Math.max(4, q.dr), s.ang); g.f('uSig', s.b, s.m, s.h, s.v); g.f('uNow', s.ph, f, s.mix, ease); g.f('uHit', s.hits[0]!, s.hits[1]!, s.hits[2]!, s.hits[3]!);
    g.f('uMode', quiet || k.game ? 1 : 0, k.solid ? 1 : 0, s.hov, s.play); g.f('uMisc', s.gap, s.sway, s.arm, Math.max(0, Math.min(1, q.big))); g.f('uSlot', fm?.x ?? 0, fm?.y ?? 0, fm?.vw ?? 0, fm?.vh ?? 0); g.f('uFace', face[0]!, face[1]!, face[2]!, fm ? -999 : a.big && a.open ? 84 : h0 - 9); g.f('uMouse', s.mx, s.my, s.ear[0]!, s.ear[1]!); g.f('uView', d, PAD); g.f('uReal', on ? 1 : 0); g.f('uOpen', a.open ? 1 : 0); g.f('uHas', g.has[0]!, g.has[1]!);
    g.f('uC1', ...rgb(k.c1)); g.f('uC2', ...rgb(k.c2)); g.f('uHi', ...rgb(k.hi)); g.f('uSoft', ...rgb(k.soft)); g.list('uK', s.wt); g.list('uBand', s.bands); g.draw(cw, ch);
    return moving || a.live || s.play > 0.01 || s.v > 0.01 || s.b > 0.01 || s.mix < 1 || s.born < 1 || s.hits.some((x) => x < 1) || Math.abs(s.hov - Number(a.hover)) > 0.02;
  };
  const run = (): void => {
    const s = S.current; if (s.raf) return; s.t = performance.now();
    const loop = (now: number): void => { const k = args.current, cap = Math.min(k.look.fps || 60, k.look.game || k.style === 'gaming' ? 30 : 60); if (now - s.last < 1000 / cap - 3) { s.raf = requestAnimationFrame(loop); return; } s.last = now; s.raf = frame(now) && !k.look.reduced ? requestAnimationFrame(loop) : 0; };
    s.raf = requestAnimationFrame(loop);
  };
  useLayoutEffect(() => { const g = paint.current = new Paint(cv.current!, () => run()); return () => { cancelAnimationFrame(S.current.raf); S.current.raf = 0; g.dispose(); paint.current = null; }; }, []);
  useLayoutEffect(() => { const el = card.current; if (el && !el.style.width) S.current.css = ''; frame(performance.now()); run(); });
  useEffect(() => { const s = S.current; if (s.t) { s.ev[0]! -= 60; s.ev[1]! += 60; s.gv += 70; s.vel.h += 40; run(); } }, [id]);
  // La nouvelle pochette n'est montrée qu'une fois chargée : elle brûle alors l'ancienne.
  useEffect(() => { let ok = true; const show = (b: ImageBitmap | null): void => { if (!ok || !paint.current) return; paint.current.picture(b); S.current.mix = 0; run(); }; if (!art) { show(null); return () => { ok = false; }; } void fetch(`${art}?s=m`).then((r) => r.blob()).then((b) => createImageBitmap(b, { resizeWidth: 256, resizeHeight: 256, resizeQuality: 'high' })).then(show, () => show(null)); return () => { ok = false; }; }, [art]);
  useEffect(() => { const seen = (): void => { if (document.visibilityState === 'visible') { S.current.born = 0; run(); } }, move = (e: PointerEvent): void => { const r = card.current?.getBoundingClientRect(), z = r && r.width ? S.current.cur!.w / r.width : 1; if (r) { S.current.mx = (e.clientX - r.left) * z; S.current.my = (e.clientY - r.top) * z; if (!S.current.raf && args.current.hover) run(); } }; document.addEventListener('visibilitychange', seen); window.addEventListener('pointermove', move, { passive: true }); return () => { document.removeEventListener('visibilitychange', seen); window.removeEventListener('pointermove', move); }; }, []);
  useEffect(() => { if (!look.reduced || !live) return; const t = setInterval(() => frame(performance.now()), 1000); return () => clearInterval(t); }, [look.reduced, live]);
  return <canvas ref={cv} className="skin" style={{ left: -PAD, top: -PAD }} aria-hidden />;
}
