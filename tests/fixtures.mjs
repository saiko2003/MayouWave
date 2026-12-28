/** Fabrique des fichiers de test avec ffmpeg. Sortie : tests/.out/musique (jamais livrée). */
import { execFile } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
const run = promisify(execFile);
export const OUT = path.resolve(import.meta.dirname, '.out/musique');
const ff = (...a) => run('ffmpeg', ['-v', 'error', '-y', ...a]);
export async function fixtures() {
  const A = path.join(OUT, 'Été à Genève'), G = path.join(OUT, 'Sans blanc'), L = path.join(OUT, 'Longs');
  if (existsSync(path.join(OUT, 'ok'))) return OUT;
  for (const d of [A, path.join(A, 'copie'), G, L]) mkdirSync(d, { recursive: true });
  const cover = path.join(A, 'folder.jpg');
  await ff('-f', 'lavfi', '-i', 'gradients=s=600x600:c0=0x0E7C86:c1=0xF08A24:d=1', '-frames:v', '1', cover);
  // Un battement grave, une note et du souffle : de quoi vérifier les trois bandes d'analyse.
  const src = (f, s) => ['-f', 'lavfi', '-t', String(s), '-i', `aevalsrc='0.45*sin(2*PI*55*t)*exp(-9*mod(t,0.5))+0.22*sin(2*PI*${f}*t)+0.04*sin(2*PI*6000*t)|0.45*sin(2*PI*55*t)*exp(-9*mod(t,0.5))+0.22*sin(2*PI*${f}*t)+0.04*sin(2*PI*7000*t)':s=44100`];
  const tag = (o) => Object.entries(o).flatMap(([k, v]) => ['-metadata', `${k}=${v}`]);
  const T = (title, n, x = {}) => tag({ title, artist: 'Zoé Lumière', album: 'Été à Genève', album_artist: 'Zoé Lumière', track: n, date: 2021, genre: 'Électronique', ...x });
  await Promise.all([
    ff(...src(440, 9), '-i', cover, '-map', '0:a', '-map', '1:v', '-c:a', 'libmp3lame', '-b:a', '192k', '-id3v2_version', '3', '-disposition:v', 'attached_pic', ...T('Éclats d’été', 1), path.join(A, '01 - Éclats d’été.mp3')),
    ff(...src(494, 9), '-c:a', 'flac', ...T('Nuit bleue', 2, { replaygain_track_gain: '-6.50 dB' }), path.join(A, '02 - Nuit bleue.flac')),
    ff(...src(523, 9), '-c:a', 'pcm_s16le', path.join(A, '03 - Vague.wav')),
    ff(...src(587, 9), '-c:a', 'libvorbis', ...T('Rêve', 4), path.join(A, '04 - Rêve.ogg')),
    ff(...src(659, 9), '-ar', '48000', '-c:a', 'libopus', ...T('Ópalo', 5), path.join(A, '05 - Ópalo.opus')),
    ff(...src(698, 9), '-c:a', 'aac', ...T('Café', 6), path.join(A, '06 - Café.m4a')),
    ff(...src(784, 9), '-c:a', 'alac', ...T('Señal', 7), path.join(A, '07 - Señal.m4a')),
    ff(...src(784, 9), '-c:a', 'alac', '-sample_fmt', 's32p', '-bits_per_raw_sample', '24', ...T('Señal 24 bits', 8), path.join(A, '08 - Señal 24.m4a')),
    ff(...src(880, 9), '-c:a', 'libmp3lame', ...tag({ title: '夜の歌', artist: '月光', album: 'Remixes', genre: 'J-Pop', date: 2019 }), path.join(A, '日本語 – 夜.mp3')),
    ff(...src(440, 9), '-c:a', 'libmp3lame', ...tag({ title: 'Éclats d’été (Remix)', artist: 'Zoé Lumière', album: 'Remixes' }), path.join(A, 'Éclats remix.mp3')),
    // Un seul son continu, coupé en deux à un échantillon précis.
    ff('-f', 'lavfi', '-t', '6', '-i', 'sine=f=330:r=44100', '-af', 'volume=4dB,atrim=end_sample=132300', '-c:a', 'flac', ...tag({ title: 'Continu A', artist: 'Test', album: 'Sans blanc', track: 1 }), path.join(G, '1.flac')),
    ff('-f', 'lavfi', '-t', '6', '-i', 'sine=f=330:r=44100', '-af', 'volume=4dB,atrim=start_sample=132300,asetpts=PTS-STARTPTS', '-c:a', 'flac', ...tag({ title: 'Continu B', artist: 'Test', album: 'Sans blanc', track: 2 }), path.join(G, '2.flac')),
    ...[1, 2, 3, 4].map((n) => ff(...src(260 + n * 60, 75), '-c:a', 'libmp3lame', '-b:a', '128k', ...tag({ title: `Long ${n}`, artist: 'Endurance', album: 'Longs', track: n }), path.join(L, `${n}.mp3`))),
  ]);
  copyFileSync(path.join(A, '01 - Éclats d’été.mp3'), path.join(A, 'copie', '01 - Éclats d’été.mp3'));
  writeFileSync(path.join(A, 'Corrompu.mp3'), Buffer.from('ceci n’est pas du son '.repeat(400)));
  writeFileSync(path.join(A, '01 - Éclats d’été.lrc'), '[ti:Éclats d’été]\n[00:00.50]<00:00.50>Les <00:00.90>vagues <00:01.40>dansent<00:02.00>\n[00:02.50]<00:02.50>sous <00:02.90>la <00:03.20>lune<00:04.00>\n[00:05.00]<00:05.00>et <00:05.40>la <00:05.70>nuit <00:06.00>s’allume<00:07.00>\n');
  writeFileSync(path.join(A, '02 - Nuit bleue.lrc'), '[00:01.00]Première ligne\n[00:03.00]Deuxième ligne\n[00:05.00]Troisième ligne\n[00:07.00]Dernière ligne\n');
  try { symlinkSync(OUT, path.join(A, 'boucle'), 'junction'); } catch { /* déjà là */ }
  writeFileSync(path.join(OUT, 'ok'), '');
  return OUT;
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) console.log(await fixtures());
