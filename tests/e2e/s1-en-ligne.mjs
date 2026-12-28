import { peak, scenario, sleep, until } from './harness.mjs';
await scenario('1. Profil vide : recherche en ligne, vrai son, titre suivant', async ({ check, start }) => {
  const a = await start({ volume: 0.05 }), m = a.main;
  check('profil vide au départ', (await a.api('library.overview')).total === 0 && (await a.snap()).status === 'idle');
  await m.keyboard.press('Control+f'); await m.keyboard.type('nigth drive', { delay: 25 });
  const n = await until(() => m.evaluate(() => document.querySelectorAll('.mini .qrow').length > 2 && document.querySelectorAll('.mini .qrow').length), 12000, 'résultats malgré la faute de frappe'); check('résultats malgré une faute de frappe', n > 2, `${n} lignes`);
  await until(() => m.evaluate(() => !document.querySelector(".page.search .spin")), 9000).catch(() => {}); await sleep(1500); const row = await m.evaluate(() => { const l = [...document.querySelectorAll('.mini .qrow')], i = l.findIndex((x) => x.textContent && !/À trouver|Extrait|Fiche|Mixcloud|YouTube|SoundCloud/i.test(x.innerHTML)); l[i]?.focus(); return i; }); check('un titre complet est proposé dès les premières lignes', row >= 0 && row < 6, `ligne ${row + 1}`); await m.keyboard.press('Enter'); const t0 = Date.now();
  await until(async () => (await a.snap()).status === 'playing' && await a.pos() > 1500, 15000, 'lecture');
  const s = await a.snap(); check('lecture complète en ligne', s.item.track.playability === 'full' && s.durationMs > 60000, `« ${s.item.track.title} » (${s.item.track.provider}), ${Math.round(s.durationMs / 1000)} s, son en ${Date.now() - t0} ms environ`);
  const p = await peak(a); check('le système mesure un signal audio', p > 0.0005, `crête ${p.toFixed(4)}`);
  if (!(await a.snap()).hasNext) await a.api('queue.add', { refs: [s.item.track], where: 'end' });
  await m.click('.player button[aria-label="Suivant"]');
  await until(async () => { const x = await a.snap(); return x.item.uid !== s.item.uid && x.status === 'playing' && await a.pos() > 800; }, 15000, 'titre suivant'); const s2 = await a.snap(); check('titre suivant', true, `« ${s2.item.track.title} »`);
  await a.api('player.cmd', { type: 'pause' }); await sleep(500); const q = await peak(a, 800); check('silence en pause', q < 0.0001, `crête ${q}`);
  const l = await a.api('search.history'); check('recherche mémorisée', l.length === 1, l);
});
