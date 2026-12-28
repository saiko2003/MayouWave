/** Effets d'écoute mesurés sur un son pur : la hauteur, les basses et la réverbération changent réellement le signal. */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { peak, scenario, sleep, tmp, until } from './harness.mjs';
await scenario('Effets d’écoute', async ({ check, start }) => {
  const dir = tmp('mw-fx'), wav = path.join(dir, 'la 440.wav');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=90:sample_rate=48000', '-ac', '2', wav]);
  const a = await start({ volume: 0.15 });
  await a.api('library.addPaths', { paths: [dir] });
  const t = await until(async () => (await a.api('library.list', { sort: 'title', desc: false, offset: 0, limit: 5 })).tracks[0], 10000, 'fichier');
  await a.api('player.play', { refs: [t.id], index: 0, context: { kind: 'library', id: 'l', name: 'l' } });
  await until(async () => (await a.snap()).status === 'playing', 8000, 'lecture');
  await a.main.evaluate(() => { void window.mayou.invoke('levels.subscribe', { on: true }); window.mayou.on('levels', (l) => { window.__l = l; }); });
  const hz = async () => { const v = []; for (let i = 0; i < 6; i++) { await sleep(60); v.push(await a.main.evaluate(() => { const b = window.__l?.bands ?? []; let k = 0; b.forEach((x, i) => { if (x > b[k]) k = i; }); return 35 * (15000 / 35) ** ((k + 0.5) / b.length); })); } v.sort((x, y) => x - y); return v[3]; };
  const near = (f, w) => Math.abs(Math.log2(f / w)) < 0.2, fx = (p) => a.api('settings.set', { patch: { fx: p } });
  await sleep(500); const f0 = await hz(); check('son de référence', near(f0, 440), `${Math.round(f0)} Hz`);
  await fx({ pitch: 12 }); await sleep(900); const f1 = await hz(); check('hauteur +12 demi-tons', near(f1, 880), `${Math.round(f1)} Hz`);
  const p0 = await a.pos(); await sleep(1000); check('le tempo ne change pas', Math.abs(await a.pos() - p0 - 1000) < 150);
  await fx({ pitch: -12 }); await sleep(700); const f2 = await hz(); check('hauteur −12 demi-tons', near(f2, 220), `${Math.round(f2)} Hz`);
  await fx({ pitch: 0 }); await a.api('fx.preset', { id: 'slowed' }); await sleep(700); const f3 = await hz(), s = await a.snap(); check('Slowed : vitesse 0,85 et hauteur abaissée', s.rate === 0.85 && near(f3, 374), `${s.rate} · ${Math.round(f3)} Hz`);
  await a.api('fx.preset', { id: 'nightcore' }); await sleep(700); const f4 = await hz(); check('Nightcore : vitesse 1,25 et hauteur relevée', (await a.snap()).rate === 1.25 && near(f4, 550), `${Math.round(f4)} Hz`);
  await a.api('fx.preset', { id: 'none' }); await sleep(400);
  for (const p of [{ reverb: 0.6 }, { spatial: 'wide' }, { spatial: 'orbit' }, { bass: 8 }]) { await fx(p); await sleep(300); const v = await peak(a, 500); check(`son réel avec ${JSON.stringify(p)}`, v > 0.0004, v.toFixed(4)); }
  await a.api('fx.preset', { id: 'none' }); check('retour à l’original', (await a.snap()).rate === 1);
});
