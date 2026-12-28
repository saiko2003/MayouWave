/** Mouvements : ressorts interruptibles, éclats de particules et vol des pochettes. */
export const calm = (): boolean => { const r = document.documentElement; return r.classList.contains('reduced') || (!r.classList.contains('full-motion') && matchMedia('(prefers-reduced-motion: reduce)').matches); };

/** Ressort amorti. `to` peut changer en cours de route : la vitesse est conservée. */
export class Spring {
  x: number; v = 0; to: number; private id = 0; private last = 0;
  constructor(x: number, private cb: (x: number, v: number) => void, private k = 260, private c = 22) { this.x = this.to = x; }
  set(to: number): void { this.to = to; if (calm()) { this.x = to; this.v = 0; this.cb(to, 0); return; } if (!this.id) { this.last = performance.now(); this.id = requestAnimationFrame(this.step); } }
  kick(v: number): void { this.v += v; this.set(this.to); }
  private step = (t: number): void => {
    let dt = Math.min(0.05, (t - this.last) / 1000); this.last = t;
    while (dt > 0) { const h = Math.min(dt, 0.008); this.v += (-(this.x - this.to) * this.k - this.v * this.c) * h; this.x += this.v * h; dt -= h; }
    if (Math.abs(this.v) < 0.02 && Math.abs(this.x - this.to) < 0.002) { this.x = this.to; this.v = 0; this.id = 0; this.cb(this.x, 0); return; }
    this.cb(this.x, this.v); this.id = requestAnimationFrame(this.step);
  };
  stop(): void { cancelAnimationFrame(this.id); this.id = 0; }
}

interface Bit { x: number; y: number; vx: number; vy: number; r: number; a: number; w: number; c: string; life: number; cat: boolean }
let layer: HTMLCanvasElement | null = null, bits: Bit[] = [], running = 0;
function paint(): void {
  const c = layer!, g = c.getContext('2d')!; g.clearRect(0, 0, c.width, c.height);
  bits = bits.filter((b) => (b.life -= 0.022) > 0);
  for (const b of bits) { b.x += b.vx; b.y += b.vy; b.vx *= 0.955; b.vy = b.vy * 0.955 + 0.045; b.a += b.w; const s = b.r * Math.min(1, b.life * 1.8); g.save(); g.translate(b.x * devicePixelRatio, b.y * devicePixelRatio); g.scale(devicePixelRatio, devicePixelRatio); g.rotate(b.a); g.globalAlpha = Math.min(1, b.life * 1.6); g.fillStyle = b.c;
    if (b.cat) { g.beginPath(); g.moveTo(-s, s * 0.2); g.lineTo(-s * 0.92, -s * 1.15); g.lineTo(-s * 0.32, -s * 0.72); g.quadraticCurveTo(0, -s * 0.84, s * 0.32, -s * 0.72); g.lineTo(s * 0.92, -s * 1.15); g.lineTo(s, s * 0.2); g.arc(0, s * 0.1, s, 0, Math.PI); g.fill(); } else { g.beginPath(); g.moveTo(0, -s * 1.7); g.quadraticCurveTo(s * 0.2, -s * 0.2, s * 1.7, 0); g.quadraticCurveTo(s * 0.2, s * 0.2, 0, s * 1.7); g.quadraticCurveTo(-s * 0.2, s * 0.2, -s * 1.7, 0); g.quadraticCurveTo(-s * 0.2, -s * 0.2, 0, -s * 1.7); g.fill(); } g.restore(); }
  if (bits.length) running = requestAnimationFrame(paint); else { running = 0; layer?.remove(); layer = null; }
}
/** Gerbe d'éclats à quatre branches et de minuscules silhouettes. */
export function burst(at: Element | { x: number; y: number }, colors = ['#FF51DB', '#D1A5FF', '#B52BFF', '#22F5FF'], n = 18): void {
  if (calm()) return;
  const r = at instanceof Element ? at.getBoundingClientRect() : null, x = r ? r.left + r.width / 2 : (at as { x: number }).x, y = r ? r.top + r.height / 2 : (at as { y: number }).y;
  if (!layer) { layer = document.createElement('canvas'); layer.className = 'fx-layer'; layer.width = innerWidth * devicePixelRatio; layer.height = innerHeight * devicePixelRatio; document.body.append(layer); }
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + Math.random() * 0.4, v = 1.4 + Math.random() * 3.2; bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.7, r: 1.6 + Math.random() * 2.6, a: Math.random() * 0.8 - 0.4, w: (Math.random() - 0.5) * 0.12, c: colors[i % colors.length]!, life: 0.75 + Math.random() * 0.35, cat: i % 5 === 0 }); }
  if (!running) running = requestAnimationFrame(paint);
}
/** Dernier endroit pressé : point de départ des menus et des pochettes qui s'envolent. */
export const touch = { x: innerWidth / 2, y: innerHeight / 2 };
addEventListener('pointerdown', (e) => { touch.x = e.clientX; touch.y = e.clientY; }, { capture: true, passive: true });
/** Une pochette rejoint sa playlist (ou la file) en suivant un arc. */
export function flyTo(art: string | null, target: string): void {
  const to = document.querySelector(target); if (calm() || !to) return;
  const r = to.getBoundingClientRect(); if (!r.width) return;
  const el = document.createElement('div'); el.className = 'flyer'; if (art) el.style.backgroundImage = `url("${CSS.escape(art).replace(/\\/g, '')}?s=s")`; document.body.append(el);
  const x0 = touch.x - 28, y0 = touch.y - 28, x1 = r.left + r.width / 2 - 28, y1 = r.top + r.height / 2 - 28, top = Math.min(y0, y1) - 90;
  const f = Array.from({ length: 21 }, (_, i) => { const t = i / 20, u = 1 - t; return { transform: `translate(${u * u * x0 + 2 * u * t * ((x0 + x1) / 2) + t * t * x1}px, ${u * u * y0 + 2 * u * t * top + t * t * y1}px) scale(${1.05 - 0.75 * t}) rotate(${t * -14}deg)`, opacity: t > 0.85 ? (1 - t) / 0.15 : 1 }; });
  el.animate(f, { duration: 620, easing: 'cubic-bezier(.45,.05,.35,1)' }).onfinish = () => { el.remove(); to.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.09)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' }); burst(to, undefined, 9); };
}
