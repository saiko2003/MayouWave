import type { Levels } from '@shared/types';
import { frag, VERT, type ShaderId } from './glsl';

/** Réglages visuels transmis à chaque image. */
export interface Look { colors: [string, string, string]; bg: string; intensity: number; speed: number; particles: number; bass: number; motion: number; octaves: number; scale: number }
type RGB = [number, number, number];
/** Couleur sRVB vers lumière linéaire approchée : les mélanges additifs restent propres. */
const lin = (h: string): RGB => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 1.55) as RGB;
interface Prog { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null>; ready: boolean }
const NAMES = ['R', 'T', 'P', 'B', 'M', 'H', 'V', 'K', 'I', 'D', 'G', 'ANG', 'HASA', 'PR', 'C1', 'C2', 'C3', 'BG', 'PTR', 'OFF', 'F', 'A', 'OCT'];

/** Une toile WebGL2. Elle ne calcule rien tant qu'on n'appelle pas `draw`. */
export class Stage {
  private gl: WebGL2RenderingContext | null = null;
  private progs = new Map<ShaderId, Prog>();
  private spec: WebGLTexture | null = null; private art: WebGLTexture | null = null; private hasArt = 0; private image: ImageBitmap | null = null;
  private bands = new Float32Array(48); private bytes = new Uint8Array(48);
  private s = { b: 0, m: 0, h: 0, v: 0, k: 0, phase: 40 + Math.random() * 30, ang: 0, t: 0, px: 0, py: 0 };
  private c: { cur: RGB[]; key: string; to: RGB[] } = { cur: [], key: '', to: [] };
  /** Décalage du centre de la scène, en hauteurs d'écran. */
  shift: [number, number, number] = [0, 0, 1]; private off: [number, number, number] = [0, 0, 1];
  private slow = 0; private shrink = 1; lost = false;
  constructor(private el: HTMLCanvasElement) {
    el.addEventListener('webglcontextlost', this.onLost); el.addEventListener('webglcontextrestored', this.onBack); this.open();
  }
  private onLost = (e: Event): void => { e.preventDefault(); this.lost = true; this.progs.clear(); };
  private onBack = (): void => { this.lost = false; this.open(); };
  get ok(): boolean { return !!this.gl && !this.lost; }
  private open(): void {
    const gl = this.gl = this.el.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) return;
    gl.getExtension('KHR_parallel_shader_compile');
    const tex = (): WebGLTexture => { const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.spec = tex(); this.art = tex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([90, 20, 160, 255]));
    if (this.image) this.upload(this.image);
  }
  /** Compile sans bloquer la fenêtre : l'effet n'est dessiné qu'une fois prêt. */
  private program(id: ShaderId): Prog | null {
    const gl = this.gl!, hit = this.progs.get(id);
    if (hit) { if (!hit.ready) { if (!gl.getProgramParameter(hit.p, 0x91b1)) return null; if (!gl.getProgramParameter(hit.p, gl.LINK_STATUS)) { const log = gl.getProgramInfoLog(hit.p) ?? '', sh = gl.getAttachedShaders(hit.p)?.map((x) => gl.getShaderInfoLog(x)).join('\n'); console.error(`Effet ${id} : ${log} ${sh}`); this.lost = true; return null; } for (const n of NAMES) hit.u.set(n, gl.getUniformLocation(hit.p, n)); hit.ready = true; } return hit; }
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag(id)]] as const) { const sh = gl.createShader(type)!; gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(p, sh); }
    gl.linkProgram(p); this.progs.set(id, { p, u: new Map(), ready: false });
    return null;
  }
  private upload(b: ImageBitmap): void { const gl = this.gl!; gl.bindTexture(gl.TEXTURE_2D, this.art); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, b); this.hasArt = 1; }
  async cover(url: string | null | undefined): Promise<void> {
    if (!url) { this.hasArt = 0; this.image = null; return; }
    try { const b = await createImageBitmap(await (await fetch(url)).blob(), { resizeWidth: 512, resizeHeight: 512, resizeQuality: 'high' }); this.image = b; if (this.ok) this.upload(b); } catch { this.hasArt = 0; this.image = null; }
  }
  pointer(x: number, y: number): void { this.s.px = x; this.s.py = y; }
  /** Dessine une image. Renvoie faux tant que l'effet n'est pas prêt. */
  draw(id: ShaderId, now: number, l: Levels, k: Look, live: boolean, progress = 0): boolean {
    if (!this.ok) return false;
    const gl = this.gl!, pr = this.program(id), s = this.s, dt = Math.min(0.1, Math.max(0, (now - s.t) / 1000));
    s.t = now;
    if (!pr) return false;
    const near = (a: number, b: number, up: number, down: number): number => a + (b - a) * (1 - Math.exp(-dt * (b > a ? up : down)));
    s.b = near(s.b, live ? Math.min(1, l.bass * k.bass) : 0.12 + 0.05 * Math.sin(now / 2300), 22, 5.5); s.m = near(s.m, live ? l.mid : 0.12, 18, 5); s.h = near(s.h, live ? l.high : 0.06, 26, 7); s.v = near(s.v, live ? l.rms : 0.16, 14, 4); s.k = near(s.k, live ? Math.min(1, l.beat * k.bass) : 0, 34, 6);
    s.phase += dt * k.speed * (0.75 + (s.b * 1.5 + s.v * 0.7) * k.motion); s.ang += dt * k.speed * (live ? 3.49 * 0.55 : 0);
    for (let i = 0; i < 48; i++) { const v = live ? (l.bands[i] ?? 0) : 0.05 + 0.03 * Math.sin(now / 900 + i * 0.5); this.bands[i] = near(this.bands[i]!, v, 24, 7); this.bytes[i] = Math.min(255, this.bands[i]! * 255); }
    const key = [...k.colors, k.bg].join();
    if (key !== this.c.key) { this.c.key = key; this.c.to = [...k.colors, k.bg].map(lin); if (!this.c.cur.length) this.c.cur = this.c.to.map((x) => [...x] as RGB); }
    const ease = 1 - Math.exp(-dt * 3.2); for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) this.c.cur[i]![j]! += (this.c.to[i]![j]! - this.c.cur[i]![j]!) * ease;
    const q = Math.min(2, devicePixelRatio) * k.scale * this.shrink, w = Math.max(2, Math.round(this.el.clientWidth * q)), h = Math.max(2, Math.round(this.el.clientHeight * q));
    if (this.el.width !== w || this.el.height !== h) { this.el.width = w; this.el.height = h; }
    gl.viewport(0, 0, w, h); gl.useProgram(pr.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.spec); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 48, 1, 0, gl.RED, gl.UNSIGNED_BYTE, this.bytes); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.art);
    const f = (n: string, v: number): void => { const u = pr.u.get(n); if (u) gl.uniform1f(u, v); }, v3 = (n: string, v: RGB): void => { const u = pr.u.get(n); if (u) gl.uniform3f(u, ...v); };
    gl.uniform2f(pr.u.get('R') ?? null, w, h); gl.uniform2f(pr.u.get('PTR') ?? null, s.px, s.py); for (let i = 0; i < 3; i++) this.off[i]! += (this.shift[i]! - this.off[i]!) * (1 - Math.exp(-dt * 4)); gl.uniform3f(pr.u.get('OFF') ?? null, this.off[0], this.off[1], this.off[2]); gl.uniform1i(pr.u.get('F') ?? null, 0); gl.uniform1i(pr.u.get('A') ?? null, 1); gl.uniform1i(pr.u.get('OCT') ?? null, k.octaves);
    f('T', (now / 1000) % 1000); f('P', s.phase); f('B', s.b); f('M', s.m); f('H', s.h); f('V', s.v); f('K', s.k); f('I', k.intensity); f('D', k.particles); f('G', k.motion); f('ANG', s.ang % 6.2831853); f('HASA', this.hasArt); f('PR', progress);
    v3('C1', this.c.cur[0]!); v3('C2', this.c.cur[1]!); v3('C3', this.c.cur[2]!); v3('BG', this.c.cur[3]!);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }
  /** Réduit la définition quand les images arrivent durablement en retard. */
  private good = 0; private wait = 600;
  /** Images en retard : la définition baisse d'un cran, jamais sous 64 % du profil, puis remonte quand la carte respire. */
  pace(dt: number, target: number): void {
    if (dt > 250) return; const late = dt > Math.max(target, 16.7) * 1.45; this.slow = late ? this.slow + 1 : Math.max(0, this.slow - 0.5); this.good = late ? 0 : this.good + 1;
    if (this.slow > 45 && this.shrink > 0.64) { this.shrink = Math.max(0.64, this.shrink * 0.85); this.slow = 0; this.wait = Math.min(7200, this.wait * 2); } else if (this.good > this.wait && this.shrink < 1) { this.shrink = Math.min(1, this.shrink / 0.85); this.good = 0; }
  }
  dispose(): void { this.el.removeEventListener('webglcontextlost', this.onLost); this.el.removeEventListener('webglcontextrestored', this.onBack); this.gl?.getExtension('WEBGL_lose_context')?.loseContext(); this.gl = null; }
}
