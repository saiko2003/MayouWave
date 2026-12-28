import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { decodeAlacToWav } from '../../src/main/library/alac';

const dir = mkdtempSync(path.join(os.tmpdir(), 'mw-alac-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const pcm = (f: string, fmt: string) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-f', fmt, '-'], { maxBuffer: 1 << 28 });
/** Notre décodeur doit rendre exactement les mêmes échantillons que ffmpeg. */
describe('décodeur ALAC', () => {
  for (const [name, src, args, fmt] of [
    ['16 bits stéréo', "aevalsrc='0.5*sin(440*2*PI*t)+0.1*random(0)|0.4*sin(443*2*PI*t)':s=44100:d=3", ['-sample_fmt', 's16p'], 's16le'], ['16 bits mono', 'sine=f=300:d=2', ['-ac', '1', '-sample_fmt', 's16p'], 's16le'],
    ['24 bits 96 kHz', "aevalsrc='0.7*sin(200*2*PI*t)*random(0)|0.6*sin(900*2*PI*t)':s=96000:d=2", ['-sample_fmt', 's32p', '-bits_per_raw_sample', '24'], 's24le'], ['bruit incompressible', 'anoisesrc=a=1:d=1:r=44100', ['-ac', '2', '-sample_fmt', 's16p'], 's16le'], ['silence', 'anullsrc=r=44100:cl=stereo:d=1', ['-sample_fmt', 's16p'], 's16le'],
  ] as const) it(`${name} : identique à ffmpeg`, () => {
    const m4a = path.join(dir, `${name}.m4a`), wav = path.join(dir, `${name}.wav`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', src, '-c:a', 'alac', ...args, m4a]);
    decodeAlacToWav(m4a, wav);
    const a = pcm(wav, fmt), b = pcm(m4a, fmt); expect(a.length).toBe(b.length); expect(a.equals(b)).toBe(true); expect(readFileSync(wav).toString('latin1', 0, 4)).toBe('RIFF');
  });
  it('rejette proprement un fichier abîmé', () => { expect(() => decodeAlacToWav(import.meta.filename, path.join(dir, 'x.wav'))).toThrow(); });
});
