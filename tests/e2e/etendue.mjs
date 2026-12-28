/** Étendue réelle de la recherche : résultats par catégorie après N pages, puis lecture entière. node tests/e2e/etendue.mjs [page] */
import { launch, sleep, until } from './harness.mjs';
const mode = process.argv[2] ?? 'tout', a = await launch({ volume: 0.02 });
const n = (r) => ({ titres: r.tracks.length, albums: r.albums.length, artistes: r.artists.length, playlists: r.playlists.length, radios: r.radios.length, entiers: r.tracks.filter((t) => ['full', 'embed'].includes(t.playability)).length, suite: r.more });
if (mode !== 'lecture') for (const q of (process.env.Q ?? 'phonk').split(',')) {
  const t0 = Date.now(), r = await a.eval((_e, q) => globalThis.mayou.ctx.search.run(q, 1, (x) => { globalThis.res = x; }), q); console.log(q, Date.now() - t0, 'ms', JSON.stringify(n(r))); console.log('  ', Object.entries(r.providers).map(([k, p]) => `${k}:${p.state === 'ok' ? p.count : p.state + ' ' + (p.message ?? '')}(${p.ms ?? '-'})`).join(' '));
  for (let i = 0; i < Number(process.env.N ?? 2); i++) { const t = Date.now(); await a.eval(() => globalThis.mayou.ctx.search.more()); const x = await a.eval(() => globalThis.res); console.log('   page', i + 2, Date.now() - t, 'ms', JSON.stringify(n(x))); if (!x.more) break; }
}
if (mode !== 'pages') {
  const essai = async (id, q) => { const r = await a.eval((_e, [id, q]) => globalThis.mayou.ctx.providers.get(id).search(q, { limit: 10, offset: 0 }), [id, q]).catch((e) => ({ tracks: [], e: e.message })); const t = r.tracks[0]; if (!t) return console.log(id, 'aucun titre'); await a.api('player.play', { refs: [t], index: 0, context: { kind: 'search', id: 'x', name: 'x' } }); try { await until(async () => (await a.snap()).status === 'playing', 20000, id); await sleep(3000); const s = await a.snap(); console.log(id, '|', t.title, '|', s.status, Math.round(s.positionMs), 'sur', s.durationMs, s.official ?? 'moteur interne'); } catch (e) { const s = await a.snap(); console.log(id, t.title, 'ÉCHEC', s.status, JSON.stringify(s.error)); } };
  await essai('hearthis', 'undertale'); await essai('mixcloud', 'phonk mix');
  await a.api('player.cmd', { type: 'seek', ms: 120000 }); await sleep(2500); console.log('mixcloud après saut', Math.round(await a.pos())); await a.api('player.cmd', { type: 'pause' }); await sleep(800); console.log('pause', (await a.snap()).status);
  const pl = await a.eval(async () => { const r = await globalThis.mayou.ctx.providers.get('deezer').search('phonk', { limit: 50, offset: 0 }), p = r.playlists.sort((x, y) => y.trackCount - x.trackCount)[0], d = await globalThis.mayou.ctx.providers.get('deezer').album(p.key.slice(7)); return [p.title, p.trackCount, d.tracks.length]; }); console.log('playlist Deezer', pl.join(' | '));
  const hs = await a.eval(async () => { const r = await globalThis.mayou.ctx.providers.get('hearthis').search('undertale', { limit: 10, offset: 0 }), p = r.playlists[0]; return p ? [p.title, (await globalThis.mayou.ctx.providers.get('hearthis').album(p.key.slice(9))).tracks.length] : ['aucune']; }).catch((e) => [e.message]); console.log('playlist hearthis', hs.join(' | '));
}
console.log('erreurs', a.errors.slice(0, 5)); await a.close(); process.exit(0);
