import { closeSync, fstatSync, openSync, readSync, writeSync } from 'node:fs';

/**
 * Décodeur ALAC (Apple Lossless) écrit d'après la description publique du format.
 * Chromium ne lit pas ce codec : le fichier est converti à la volée en WAV PCM strictement identique.
 */
interface Config { frameLength: number; bitDepth: number; pb: number; mb: number; kb: number; channels: number; sampleRate: number }

class Bits {
  pos = 0;
  constructor(private b: Uint8Array) {}
  peek32(at: number): number {
    const i = at >>> 3, s = at & 7, b = this.b;
    const hi = (((b[i] ?? 0) << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0)) >>> 0;
    return s ? ((hi << s) | ((b[i + 4] ?? 0) >>> (8 - s))) >>> 0 : hi;
  }
  read(n: number): number { if (!n) return 0; const v = this.peek32(this.pos) >>> (32 - n); this.pos += n; return v; }
  sread(n: number): number { const v = this.peek32(this.pos) >> (32 - n); this.pos += n; return v; }
  align(): void { this.pos = (this.pos + 7) & ~7; }
  get end(): boolean { return this.pos >= this.b.length * 8; }
}

const PREFIX_MAX = 9;
function entropy(bits: Bits, out: Int32Array, n: number, size: number, mb0: number, pb: number, kb: number): void {
  const wb = (1 << kb) - 1;
  let mb = mb0, zmode = 0, c = 0;
  while (c < n) {
    const k = Math.min(31 - Math.clz32((mb >>> 9) + 3), kb);
    const m = (1 << k) - 1;
    const pre = Math.clz32(~bits.peek32(bits.pos));
    let v: number;
    if (pre >= PREFIX_MAX) { bits.pos += PREFIX_MAX; v = bits.read(size); } else {
      bits.pos += pre + 1;
      v = pre;
      if (k !== 1) {
        const x = bits.peek32(bits.pos) >>> (32 - k);
        v = pre * m;
        if (x >= 2) { v += x - 1; bits.pos += k; } else bits.pos += k - 1;
      }
    }
    const d = v + zmode;
    out[c++] = d & 1 ? -((d + 1) / 2) : d / 2;
    mb = pb * d + mb - Math.floor((pb * mb) / 512);
    if (v > 0xffff) mb = 0xffff;
    zmode = 0;
    if (mb * 4 < 512 && c < n) {
      zmode = 1;
      const kz = Math.clz32(mb) - 24 + ((mb + 16) >> 6);
      const mz = ((1 << kz) - 1) & wb;
      const p = Math.clz32(~bits.peek32(bits.pos));
      let run: number;
      if (p >= PREFIX_MAX) { bits.pos += PREFIX_MAX; run = bits.read(16); } else {
        bits.pos += p + 1;
        const x = bits.peek32(bits.pos) >>> (32 - kz);
        if (x >= 2) { run = p * mz + x - 1; bits.pos += kz; } else { run = p * mz; bits.pos += kz - 1; }
      }
      if (c + run > n) throw new Error('Trame ALAC corrompue');
      out.fill(0, c, c + run);
      c += run;
      if (run >= 65535) zmode = 0;
      mb = 0;
    }
  }
}

function predict(src: Int32Array, out: Int32Array, n: number, coefs: Int16Array | null, order: number, chanBits: number, den: number): void {
  const sh = 32 - chanBits;
  out[0] = src[0]!;
  if (order === 0) { if (out !== src) out.set(src.subarray(0, n)); return; }
  if (order === 31) { for (let j = 1; j < n; j++) out[j] = ((src[j]! + out[j - 1]!) << sh) >> sh; return; }
  const c = coefs!, half = den ? 1 << (den - 1) : 0;
  for (let j = 1; j <= order && j < n; j++) out[j] = ((src[j]! + out[j - 1]!) << sh) >> sh;
  for (let j = order + 1; j < n; j++) {
    const top = out[j - order - 1]!;
    let sum = 0;
    for (let k = 0; k < order; k++) sum = (sum + Math.imul(c[k]!, out[j - 1 - k]! - top)) | 0;
    const del = src[j]!;
    let rest = del;
    out[j] = ((del + top + ((sum + half) >> den)) << sh) >> sh;
    if (del > 0) {
      for (let k = order - 1; k >= 0; k--) {
        const dd = top - out[j - 1 - k]!, s = Math.sign(dd);
        c[k] = c[k]! - s;
        rest -= (order - k) * ((s * dd) >> den);
        if (rest <= 0) break;
      }
    } else if (del < 0) {
      for (let k = order - 1; k >= 0; k--) {
        const dd = top - out[j - 1 - k]!, s = Math.sign(dd);
        c[k] = c[k]! + s;
        rest -= (order - k) * ((-s * dd) >> den);
        if (rest >= 0) break;
      }
    }
  }
}

function makeDecoder(cfg: Config) {
  const { frameLength: fl, channels: ch, bitDepth } = cfg;
  const tmp = new Int32Array(fl), u = new Int32Array(fl), v = new Int32Array(fl), su = new Int32Array(fl), sv = new Int32Array(fl);
  const outBits = bitDepth === 16 ? 16 : 24;
  return (packet: Uint8Array): Buffer => {
    const bits = new Bits(packet);
    let n = fl;
    while (!bits.end) {
      const tag = bits.read(3);
      if (tag === 7) break;
      if (tag === 4) { bits.read(4); const al = bits.read(1); let cnt = bits.read(8); if (cnt === 255) cnt += bits.read(8); if (al) bits.align(); bits.pos += cnt * 8; continue; }
      if (tag === 6) { let cnt = bits.read(4); if (cnt === 15) cnt += bits.read(8) - 1; bits.pos += cnt * 8; continue; }
      const pair = tag === 1;
      if (!pair && tag !== 0 && tag !== 3) throw new Error('Élément ALAC non pris en charge');
      bits.read(4); bits.read(12);
      const partial = bits.read(1), shifted = bits.read(2), escape = bits.read(1), shift = shifted * 8;
      if (partial) n = bits.read(16) * 65536 + bits.read(16);
      if (n > fl) throw new Error('Trame ALAC corrompue');
      const chans = pair ? [u, v] : [u];
      let mixBits = 0, mixRes = 0;
      if (!escape) {
        const size = bitDepth - shift + (pair ? 1 : 0);
        mixBits = bits.read(8); mixRes = bits.sread(8);
        const ps = chans.map(() => {
          const mode = bits.read(4), den = bits.read(4), pbf = bits.read(3), num = bits.read(5);
          const coefs = new Int16Array(num);
          for (let i = 0; i < num; i++) coefs[i] = bits.sread(16);
          return { mode, den, pbf, num, coefs };
        });
        if (shifted) for (let i = 0; i < n; i++) { su[i] = bits.read(shift); if (pair) sv[i] = bits.read(shift); }
        chans.forEach((buf, i) => {
          const p = ps[i]!;
          entropy(bits, tmp, n, size, cfg.mb, Math.floor((cfg.pb * p.pbf) / 4), cfg.kb);
          if (p.mode) predict(tmp, tmp, n, null, 31, size, 0);
          predict(tmp, buf, n, p.coefs, p.num, size, p.den);
        });
      } else {
        const rd = () => (bitDepth <= 16 ? bits.sread(bitDepth) : (bits.sread(16) << (bitDepth - 16)) | bits.read(bitDepth - 16));
        for (let i = 0; i < n; i++) for (const b of chans) b[i] = rd();
      }
      if (pair && mixRes) for (let i = 0; i < n; i++) { const l = u[i]! + v[i]! - ((mixRes * v[i]!) >> mixBits); v[i] = l - v[i]!; u[i] = l; }
      if (shifted && !escape) for (let i = 0; i < n; i++) { u[i] = (u[i]! << shift) | su[i]!; if (pair) v[i] = (v[i]! << shift) | sv[i]!; }
    }
    const bytes = outBits / 8, up = bitDepth === 20 ? 4 : 0;
    const out = Buffer.allocUnsafe(n * ch * bytes);
    let o = 0;
    for (let i = 0; i < n; i++) for (let k = 0; k < ch; k++) {
      const x = (k ? v[i]! : u[i]!) << up;
      out[o++] = x & 255; out[o++] = (x >> 8) & 255;
      if (bytes === 3) out[o++] = (x >> 16) & 255;
    }
    return out;
  };
}

interface Box { type: string; start: number; end: number }
function boxes(b: Buffer, start: number, end: number): Box[] {
  const out: Box[] = [];
  let p = start;
  while (p + 8 <= end) {
    let size = b.readUInt32BE(p), head = 8;
    if (size === 1) { size = Number(b.readBigUInt64BE(p + 8)); head = 16; } else if (size === 0) size = end - p;
    if (size < head) break;
    out.push({ type: b.toString('latin1', p + 4, p + 8), start: p + head, end: Math.min(end, p + size) });
    p += size;
  }
  return out;
}
const child = (b: Buffer, at: Box, path: string[]): Box | undefined => path.reduce<Box | undefined>((x, t) => (x ? boxes(b, x.start, x.end).find((y) => y.type === t) : undefined), at);

function readMoov(fd: number, size: number): Buffer {
  const h = Buffer.alloc(16);
  let p = 0;
  while (p + 8 <= size) {
    readSync(fd, h, 0, 16, p);
    let s = h.readUInt32BE(0);
    if (s === 1) s = Number(h.readBigUInt64BE(8)); else if (s === 0) s = size - p;
    if (s < 8) break;
    if (h.toString('latin1', 4, 8) === 'moov') {
      if (s > 256 * 1024 * 1024) break;
      const m = Buffer.alloc(s);
      readSync(fd, m, 0, s, p);
      return m;
    }
    p += s;
  }
  throw new Error('Conteneur M4A invalide');
}

/** Convertit un M4A/ALAC en WAV. Retourne la description du flux décodé. */
export function decodeAlacToWav(input: string, output: string): Config {
  const fd = openSync(input, 'r');
  let out = -1;
  try {
    const moov = readMoov(fd, fstatSync(fd).size);
    const root: Box = { type: 'root', start: 0, end: moov.length };
    for (const trak of boxes(moov, 8, moov.length).filter((x) => x.type === 'trak')) {
      const stbl = child(moov, trak, ['mdia', 'minf', 'stbl']);
      const stsd = stbl && child(moov, stbl, ['stsd']);
      if (!stbl || !stsd || moov.toString('latin1', stsd.start + 12, stsd.start + 16) !== 'alac') continue;
      const entry = boxes(moov, stsd.start + 8, stsd.end)[0]!;
      const cookie = boxes(moov, entry.start + 28, entry.end).find((x) => x.type === 'alac');
      if (!cookie) throw new Error('Configuration ALAC absente');
      const c = cookie.start + 4;
      const cfg: Config = { frameLength: moov.readUInt32BE(c), bitDepth: moov[c + 5]!, pb: moov[c + 6]!, mb: moov[c + 7]!, kb: moov[c + 8]!, channels: moov[c + 9]!, sampleRate: moov.readUInt32BE(c + 20) };
      if (cfg.channels < 1 || cfg.channels > 2) throw new Error('ALAC multicanal non pris en charge');
      if (![16, 20, 24].includes(cfg.bitDepth) || cfg.frameLength > 65536) throw new Error(`ALAC ${cfg.bitDepth} bits non pris en charge`);
      const stsz = child(moov, stbl, ['stsz'])!, stsc = child(moov, stbl, ['stsc'])!;
      const co = boxes(moov, stbl.start, stbl.end).find((x) => x.type === 'stco' || x.type === 'co64')!;
      const fixed = moov.readUInt32BE(stsz.start + 4), count = moov.readUInt32BE(stsz.start + 8);
      const chunks = moov.readUInt32BE(co.start + 4), entries = moov.readUInt32BE(stsc.start + 4);
      const decode = makeDecoder(cfg);
      out = openSync(output, 'w');
      writeSync(out, Buffer.alloc(44));
      let data = 0, sample = 0, e = 0;
      for (let k = 0; k < chunks && sample < count; k++) {
        while (e + 1 < entries && moov.readUInt32BE(stsc.start + 8 + (e + 1) * 12) <= k + 1) e++;
        const per = moov.readUInt32BE(stsc.start + 12 + e * 12);
        let off = co.type === 'co64' ? Number(moov.readBigUInt64BE(co.start + 8 + k * 8)) : moov.readUInt32BE(co.start + 8 + k * 4);
        const parts: Buffer[] = [];
        for (let i = 0; i < per && sample < count; i++, sample++) {
          const size = fixed || moov.readUInt32BE(stsz.start + 12 + sample * 4);
          const pkt = Buffer.allocUnsafe(size);
          if (readSync(fd, pkt, 0, size, off) !== size) throw new Error('Fichier ALAC tronqué');
          off += size;
          parts.push(decode(pkt));
        }
        const pcm = Buffer.concat(parts);
        writeSync(out, pcm);
        data += pcm.length;
      }
      const bps = cfg.bitDepth === 16 ? 16 : 24, h = Buffer.alloc(44);
      h.write('RIFF', 0); h.writeUInt32LE(36 + data, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(cfg.channels, 22);
      h.writeUInt32LE(cfg.sampleRate, 24); h.writeUInt32LE((cfg.sampleRate * cfg.channels * bps) / 8, 28); h.writeUInt16LE((cfg.channels * bps) / 8, 32); h.writeUInt16LE(bps, 34); h.write('data', 36); h.writeUInt32LE(data, 40);
      writeSync(out, h, 0, 44, 0);
      return cfg;
    }
    void root;
    throw new Error('Aucune piste ALAC');
  } finally { closeSync(fd); if (out >= 0) closeSync(out); }
}
