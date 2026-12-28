import { copyFileSync, cpSync, renameSync, rmSync, mkdirSync } from 'node:fs'; import path from 'node:path';
import { launch, scenario, sleep, tmp, until } from './harness.mjs'; import { fixtures } from '../fixtures.mjs';
await scenario('2. Dossier hors ligne : accents, doublons, formats, fichier corrompu, redémarrage', async ({ check, start }) => {
  const src = await fixtures(), dir = path.join(tmp('mw-musique'), 'Mes sons — été'), profile = tmp('mw-profil'); mkdirSync(dir, { recursive: true });
  cpSync(src, dir, { recursive: true, filter: (f) => !/boucle|\\ok$/.test(f) });
  let a = await start({ profile, args: ['--proxy-server=127.0.0.1:9'] });
  const done = () => a.eval(() => (globalThis.mayou.ctx.library ?? globalThis.mayou.ctx.lib).progress.state === 'done');
  await a.api('settings.set', { patch: { lyricsView: { online: false } } });
  await a.api('library.addPaths', { paths: [dir] }); await until(done, 20000, 'analyse');
  const list = async (f) => (await a.api('library.list', { sort: 'title', desc: false, offset: 0, limit: 200, ...f })); let l = await list({});
  check('17 titres indexés, pas un de moins', l.total === 17, l.total); const ov = await a.api('library.overview'); check('fichier corrompu signalé sans bloquer', ov.failures.length === 1 && ov.failures[0].file === 'Corrompu.mp3', ov.failures);
  check('recherche sans accent', (await list({ filter: 'eclats ete' })).total >= 3); check('recherche en japonais', (await list({ filter: '夜の' })).total === 1);
  check('les deux copies restent distinctes', l.tracks.filter((t) => t.title === 'Éclats d’été').length === 2); check('pochette pour chaque titre de l’album', l.tracks.filter((t) => t.album === 'Été à Genève').every((t) => t.artwork));
  const res = [];
  for (const t of l.tracks.filter((t) => t.album === 'Été à Genève' || t.title === 'Vague' || t.title === '夜の歌')) { await a.api('player.play', { refs: [t.id], index: 0, context: { kind: 'library', id: '', name: '' } }); const ok = await until(async () => (await a.snap()).status === 'playing' && await a.pos() > 350, 5000).then(() => true, () => false); res.push(`${t.codec}${ok ? '' : ' ✘'}`); }
  check('MP3, FLAC, WAV, Vorbis, Opus, AAC et ALAC lus', new Set(res).size === 7 && !res.some((x) => x.includes('✘')), [...new Set(res)].join(', '));
  copyFileSync(path.join(dir, 'Longs', '1.mp3'), path.join(dir, 'Nouveau.mp3')); check('nouveau fichier détecté tout seul', await until(async () => (await list({})).total === 18, 12000).then(() => true, () => false));
  const nb = l.tracks.find((t) => t.title === 'Nuit bleue'); await a.api('collection.like', { refs: [nb.id], on: true }); const old = path.join(dir, 'Été à Genève', '02 - Nuit bleue.flac'); renameSync(old, path.join(dir, 'Déplacée.flac'));
  check('fichier déplacé : favori et identité conservés', await until(async () => { const r = (await list({ filter: 'nuit bleue' })).tracks; return r.length === 1 && r[0].id === nb.id && !r[0].missing && r[0].liked; }, 15000).then(() => true, () => false), (await list({ filter: 'nuit bleue' })).tracks.map((t) => [t.id === nb.id, t.missing, t.liked]));
  const L = l.tracks.filter((t) => t.album === 'Longs'); await a.api('player.play', { refs: L.map((t) => t.id), index: 1, context: { kind: 'album', id: 'x', name: 'Longs' } }); await until(async () => await a.pos() > 200, 5000); await a.api('player.cmd', { type: 'seek', ms: 30000 }); await a.api('queue.add', { refs: [nb.id], where: 'end' }); await a.api('player.cmd', { type: 'volume', v: 0.03 }); await sleep(1500);
  const before = await a.snap(); await a.close(true); a = await start({ profile, volume: 0.03, args: ['--proxy-server=127.0.0.1:9'] }); const s = await a.snap(), q = await a.api('queue.get');
  check('redémarrage : même titre, en pause', s.item.track.id === before.item.track.id && s.status === 'paused'); check('position retrouvée', Math.abs(s.positionMs - before.positionMs) < 1500, `${Math.round(before.positionMs)} → ${Math.round(s.positionMs)} ms`); check('file et ajout manuel retrouvés', q.manual.length === 1 && q.upcoming.length === 2, [q.manual.length, q.upcoming.length]);
  await a.api('player.cmd', { type: 'play' }); check('reprise au bon endroit', await until(async () => (await a.snap()).status === 'playing' && await a.pos() > 30000, 6000).then(() => true, () => false));
  renameSync(path.join(dir, 'Longs', '4.mp3'), path.join(dir, '..', 'ailleurs.mp3')); check('fichier perdu signalé, pas effacé', await until(async () => (await a.api('library.overview')).missing === 1, 12000).then(() => true, () => false));
  await a.close(); rmSync(path.dirname(dir), { recursive: true, force: true });
});
