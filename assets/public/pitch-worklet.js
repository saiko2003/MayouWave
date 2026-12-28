/** Décalage de hauteur sans changer le tempo : vocodeur de phase (fenêtre 2048, recouvrement 4), stéréo. */
const N = 2048, HOP = N / 4, HALF = N / 2, TAU = Math.PI * 2;
const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((TAU * i) / N));
const cosT = Float32Array.from({ length: HALF }, (_, i) => Math.cos((TAU * i) / N)), sinT = Float32Array.from({ length: HALF }, (_, i) => Math.sin((TAU * i) / N));
const rev = new Uint16Array(N); for (let i = 0, bits = Math.log2(N); i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
function fft(re, im, inv) {
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= N; len <<= 1) { const h = len >> 1, st = N / len; for (let i = 0; i < N; i += len) for (let k = 0; k < h; k++) { const c = cosT[k * st], s = inv ? sinT[k * st] : -sinT[k * st], a = i + k, b = a + h, xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; } }
}
class Channel {
  constructor() { this.inp = new Float32Array(N); this.out = new Float32Array(N + HOP); this.last = new Float32Array(HALF + 1); this.sum = new Float32Array(HALF + 1); this.re = new Float32Array(N); this.im = new Float32Array(N); this.mag = new Float32Array(HALF + 1); this.frq = new Float32Array(HALF + 1); }
  frame(ratio) {
    const { inp, out, last, sum, re, im, mag, frq } = this, exp = (TAU * HOP) / N;
    for (let i = 0; i < N; i++) { re[i] = inp[i] * win[i]; im[i] = 0; }
    fft(re, im, false); mag.fill(0); frq.fill(0);
    for (let k = 0; k <= HALF; k++) {
      const m = Math.hypot(re[k], im[k]), ph = Math.atan2(im[k], re[k]); let d = ph - last[k] - k * exp; last[k] = ph; d -= TAU * Math.round(d / TAU);
      const j = Math.round(k * ratio); if (j <= HALF) { mag[j] += m; frq[j] = (k * exp + d) * ratio; }
    }
    for (let k = 0; k <= HALF; k++) { sum[k] = (sum[k] + frq[k]) % TAU; re[k] = mag[k] * Math.cos(sum[k]); im[k] = mag[k] * Math.sin(sum[k]); if (k && k < HALF) { re[N - k] = re[k]; im[N - k] = -im[k]; } }
    fft(re, im, true); out.copyWithin(0, HOP); out.fill(0, N);
    for (let i = 0; i < N; i++) out[i] += (re[i] * win[i]) / (N * 1.5);
  }
}
registerProcessor('mayou-pitch', class extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'ratio', defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: 'k-rate' }]; }
  constructor() { super(); this.ch = [new Channel(), new Channel()]; this.fill = 0; }
  process(inputs, outputs, p) {
    const i = inputs[0], o = outputs[0], n = o[0].length;
    for (let c = 0; c < 2; c++) { const ch = this.ch[c], src = i[c] ?? i[0]; if (src) ch.inp.set(src, N - HOP + this.fill); else ch.inp.fill(0, N - HOP + this.fill, N - HOP + this.fill + n); if (o[c]) o[c].set(ch.out.subarray(this.fill, this.fill + n)); }
    this.fill += n;
    if (this.fill >= HOP) { this.fill = 0; for (const ch of this.ch) { ch.frame(p.ratio[0]); ch.inp.copyWithin(0, HOP); } }
    return true;
  }
});
