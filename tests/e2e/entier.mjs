/** Titre entier à la place d'un extrait, et sites officiels intégrés. node tests/e2e/entier.mjs entier|sites */
import { writeFileSync } from 'node:fs'; import { launch, sleep, until } from './harness.mjs';
const mode = process.argv[2], a = await launch({ volume: 0.02 }), ctx = { kind: 'search', id: 'x', name: 'x' };
if (mode === 'entier') {
  const list = await a.eval(async () => { const d = globalThis.mayou.ctx.providers.get('deezer'), out = []; for (const q of ['toby fox megalovania', 'daft punk one more time', 'kordhell murder in my mind', 'deadmau5 strobe', 'skrillex bangarang']) { const t = (await d.search(q, { limit: 5, offset: 0 })).tracks[0]; if (t) { const t0 = Date.now(), f = await globalThis.mayou.ctx.search.findFull(t, 9000); out.push({ t, f, ms: Date.now() - t0 }); } } return out; });
  for (const { t, f, ms } of list) console.log(`${t.artist} – ${t.title} [${t.version}] ${Math.round(t.durationMs / 1000)} s →`, f ? `${f.provider} : ${f.artist} – ${f.title} [${f.version}] ${Math.round(f.durationMs / 1000)} s` : 'rien', ms, 'ms');
  const none = list.find((x) => !x.f)?.t ?? list[0].t, yes = list.find((x) => x.f);
  if (yes) { await a.api('player.play', { refs: [yes.t], index: 0, context: ctx }); await until(async () => (await a.snap()).status === 'playing', 15000); const s = await a.snap(); console.log('joué :', s.item.track.provider, s.item.track.playability, s.durationMs); }
  await a.api('player.play', { refs: [none], index: 0, context: ctx }); await until(async () => (await a.snap()).status === 'playing', 15000); let s = await a.snap(); console.log('sans version entière :', s.item.track.provider, s.item.track.playability);
  await a.api('player.play', { refs: [{ ...none, id: 'itunes:1', provider: 'itunes', providerId: '1', playability: 'external' }], index: 0, context: ctx }); await sleep(2500); console.log('fiche seule →', (await a.snap()).status, await a.main.evaluate(() => document.querySelector('.ex-t')?.textContent));
  const pick = await a.eval(async (_e, t) => { const v = await globalThis.mayou.ctx.providers.get('youtube').track('dQw4w9WgXcQ'); return v.title; }, none); console.log('oEmbed', pick); await a.shot('main', 'tests/.out/entier.png');
} else {
  const see = async (site, q, wait) => { await a.eval((_e, [s, q]) => { const c = globalThis.mayou.ctx; c.explorer.open(c.win.main, s, q); c.explorer.bounds({ x: 300, y: 120, width: 900, height: 620 }); }, [site, q]); await sleep(wait); const st = await a.eval(() => globalThis.mayou.ctx.explorer.state()), png = await a.eval(async () => (await globalThis.mayou.ctx.explorer.view.webContents.capturePage()).toPNG().toString('base64')); writeFileSync(`tests/.out/site-${site}.png`, Buffer.from(png, 'base64')); console.log(site, JSON.stringify({ url: st.url.slice(0, 120), title: st.title, item: st.item })); };
  await see('youtube', 'undertale ost', 6000); await see('music', 'undertale ost', 6000); await see('soundcloud', 'undertale ost', 7000);
}
console.log('erreurs', a.errors.slice(0, 5)); await a.close(); process.exit(0);
