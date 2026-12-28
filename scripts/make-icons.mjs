import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const dir = 'assets/brand';
/** Fichier ICO contenant des PNG, une entrée par taille. */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach(({ size, data }, i) => { const p = 6 + 16 * i; head[p] = size % 256; head[p + 1] = size % 256; head.writeUInt16LE(1, p + 4); head.writeUInt16LE(32, p + 6); head.writeUInt32LE(data.length, p + 8); head.writeUInt32LE(off, p + 12); off += data.length; });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}
// Le logo fourni a un fond : on le détoure par remplissage depuis les bords, sans toucher à l'intérieur.
const src = sharp(`${dir}/logo-source.webp`).ensureAlpha();
const { data, info } = await src.raw().toBuffer({ resolveWithObject: true });
const { width: w, height: h } = info;
const isBg = (i) => data[i + 3] < 8 || (data[i] > 236 && data[i + 1] > 236 && data[i + 2] > 236);
const seen = new Uint8Array(w * h), stack = [];
for (let x = 0; x < w; x++) stack.push(x, x + (h - 1) * w);
for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
while (stack.length) { const p = stack.pop(); if (seen[p] || !isBg(p * 4)) continue; seen[p] = 1; const x = p % w, y = (p / w) | 0; if (x) stack.push(p - 1); if (x < w - 1) stack.push(p + 1); if (y) stack.push(p - w); if (y < h - 1) stack.push(p + w); }
for (let p = 0; p < w * h; p++) {
  if (seen[p]) { data[p * 4 + 3] = 0; continue; }
  // Liseré : la clarté héritée du fond devient de la transparence.
  const x = p % w, y = (p / w) | 0;
  let edge = false;
  for (let dy = -2; dy <= 2 && !edge; dy++) for (let dx = -2; dx <= 2; dx++) { const q = p + dx + dy * w; if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h && seen[q]) { edge = true; break; } }
  if (edge) { const g = data[p * 4 + 1], a = Math.max(0, Math.min(1, 1 - (g - 60) / 180)); if (g > 60) { data[p * 4 + 3] = Math.round(255 * a); if (a > 0.02) for (let k = 0; k < 3; k++) data[p * 4 + k] = Math.max(0, Math.min(255, Math.round((data[p * 4 + k] - 255 * (1 - a)) / a))); } }
}
const cut = await sharp(data, { raw: { width: w, height: h, channels: 4 } }).trim().toBuffer({ resolveWithObject: true });
const side = Math.round(Math.max(cut.info.width, cut.info.height) * 1.04);
const logo = await sharp({ create: { width: side, height: side, channels: 4, background: '#0000' } }).composite([{ input: await sharp(cut.data, { raw: cut.info }).png().toBuffer(), gravity: 'centre' }]).png().toBuffer();
await sharp(logo).resize(1024).png().toFile(`${dir}/logo.png`);
await sharp(logo).resize(256).webp({ quality: 90 }).toFile(`${dir}/logo-256.webp`);

const HEAD = 'M6.2 13.2C4.6 9.4 4.4 5 5.6 2.6 6 1.8 6.9 1.6 7.7 2c2.6 1.2 4.6 2.8 6 4.4a14 14 0 0 1 4.6 0c1.4-1.6 3.4-3.2 6-4.4.8-.4 1.7-.2 2.1.6 1.2 2.4 1 6.8-.6 10.6a13.4 13.4 0 1 1-19.6 0Z';
const PLAY = 'M13 14.2v9.6c0 .9 1 1.4 1.7.9l7.2-4.8c.6-.4.6-1.4 0-1.8l-7.2-4.8c-.7-.5-1.7 0-1.7.9Z';
const simple = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 37"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C53CFF"/><stop offset="1" stop-color="#8A00FF"/></linearGradient></defs><path d="${HEAD}" fill="url(#g)"/><circle cx="16" cy="22.2" r="10.8" fill="#0B0514"/><g transform="translate(0 3.1)"><path d="${PLAY}" fill="#F3E3FF"/><path d="M7.9 22a8.6 8.6 0 0 0 5 5" stroke="#22F5FF" stroke-width="2.4" stroke-linecap="round" fill="none"/></g></svg>`;
const mono = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 37"><path fill="#fff" fill-rule="evenodd" d="${HEAD}${PLAY.replace('M13 14.2', 'M13 17.3')}"/></svg>`;
await writeFile(`${dir}/logo-simple.svg`, simple);
await writeFile(`${dir}/logo-mono.svg`, mono);
const png = async (s, size) => ({ size, data: await sharp(s, typeof s === 'string' ? {} : { density: 600 }).resize(size, size, { fit: 'contain', background: '#0000' }).png().toBuffer() });
const small = Buffer.from(simple);
await writeFile(`${dir}/icon.ico`, ico(await Promise.all([png(small, 16), png(small, 20), png(small, 24), ...[32, 40, 48, 64, 128, 256].map((s) => sharp(logo).resize(s, s).png().toBuffer().then((d) => ({ size: s, data: d })))])));
await writeFile(`${dir}/tray.ico`, ico(await Promise.all([16, 20, 24, 32, 40, 48].map((s) => png(small, s)))));
await writeFile(`${dir}/tray-mono.ico`, ico(await Promise.all([16, 20, 24, 32].map((s) => png(Buffer.from(mono), s)))));
await sharp({ create: { width: 640, height: 200, channels: 4, background: '#0B0514' } }).composite([{ input: await sharp(logo).resize(160).toBuffer(), left: 20, top: 20 }, { input: await sharp(small, { density: 900 }).resize(118, 136).toBuffer(), left: 220, top: 32 }, { input: (await png(small, 16)).data, left: 380, top: 90 }, { input: (await png(small, 32)).data, left: 420, top: 82 }, { input: await sharp(Buffer.from(mono), { density: 900 }).resize(88, 102).toBuffer(), left: 500, top: 48 }]).png().toFile('tests/.out/icons.png');
