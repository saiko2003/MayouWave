/** Titres entiers par défaut et playlists : le parcours de quelqu'un qui cherche, clique et ouvre une playlist. En ligne. */
import { mkdirSync } from 'node:fs';
import { scenario, sleep, until } from './harness.mjs';
mkdirSync('tests/.out', { recursive: true });
await scenario('Titres entiers et playlists', async ({ check, start }) => {
  const a = await start({ volume: 0.02 }), ctx = { kind: 'search', id: 'x', name: 'x' }, m = a.main, dz = (q) => a.eval(async (_e, q) => (await globalThis.mayou.ctx.providers.get('deezer').search(q, { limit: 5, offset: 0 })).tracks[0], q);
  let seen = null;
  const full = (ms = 20000) => until(async () => { const s = seen = await a.snap(); return s.status === 'playing' && s.durationMs > 45000 && (await a.pos()) > 1500 && s; }, ms, 'lecture entière').catch((e) => { throw new Error(`${e.message} ${JSON.stringify({ status: seen?.status, source: seen?.item?.track?.provider, titre: seen?.item?.track?.title, duree: seen?.durationMs, erreur: seen?.error })}`); });
  const ex = () => a.eval(() => globalThis.mayou.ctx.explorer.state());
  const js = (s) => a.eval((_e, s) => globalThis.mayou.ctx.explorer.view.webContents.executeJavaScript(s, true), s);
  await a.resize(1320, 860);
  check('les extraits sont coupés par défaut', (await a.eval(() => globalThis.mayou.ctx.settings.value.previews)) === false);
  const t = await dz('daft punk one more time'); check('Deezer ne donne qu’un extrait', t.playability === 'preview');
  await a.api('player.play', { refs: [t], index: 0, context: ctx }); const s = await full(); check('le titre se joue en entier', s.item.track.provider !== 'deezer', `${s.item.track.provider} · ${Math.round(s.durationMs / 1000)} s`);
  await a.api('player.cmd', { type: 'stop' }).catch(() => {});
  // Recherche « minecraft », comme un utilisateur.
  const box = await m.waitForSelector('#search'); await box.fill('minecraft'); await box.press('Enter');
  const shelf = await until(() => m.evaluate(() => { const h = [...document.querySelectorAll('.page.search h2')].find((x) => x.textContent === 'Playlists'); const c = h?.closest('section')?.querySelectorAll('.card'); return c?.length > 5 ? { y: Math.round(h.getBoundingClientRect().top), n: c.length, txt: c[0].innerText.replace(/\s+/g, ' ') } : null; }), 15000, 'rangée Playlists');
  await sleep(2500); await a.shot('main', 'tests/.out/s12-recherche.png'); check('les playlists sont visibles dès la recherche', shelf.n > 5 && shelf.y < 720 && !/\b1 titre\b/.test(shelf.txt), shelf);
  await m.click('[data-tab=playlists]'); const cards = await until(() => m.evaluate(() => { const c = document.querySelectorAll('.page.search .grid .card'); return c.length > 5 && c.length; }), 8000, 'onglet Playlists'); await sleep(900); await a.shot('main', 'tests/.out/s12-playlists.png'); check('l’onglet Playlists est rempli', cards > 5, String(cards));
  await m.click('.page.search .grid .card'); const rows = await until(() => m.evaluate(() => document.querySelectorAll('[role=row]').length), 12000, 'titres de la playlist'); await sleep(800); await a.shot('main', 'tests/.out/s12-ouverte.png'); check('une playlist s’ouvre avec ses titres', rows > 1, String(rows));
  // Playlist faite d'extraits : elle s'enchaîne en entier.
  const l = []; for (const q of ['stromae papaoutai', 'imagine dragons believer']) l.push(await dz(q));
  await a.api('player.play', { refs: l, index: 0, context: { kind: 'playlist', id: 'p', name: 'p' } }); const p1 = await full(); await a.api('player.cmd', { type: 'next' }); const p2 = await until(async () => { const s = await full(500).catch(() => null); return s && s.item.track.id !== p1.item.track.id && s; }, 20000, 'titre suivant'); check('une playlist s’enchaîne en entier', p2.durationMs > 60000, `${p1.item.track.title} → ${p2.item.track.title}`);
  // Titre introuvable seul : dit sur place, sans changer de page et sans ouvrir de site.
  const page = () => m.evaluate(() => document.querySelector('.view > *')?.className), before = await page(), lost = await dz('ninho jefe');
  await a.api('player.play', { refs: [lost], index: 0, context: ctx }); const said = await until(() => m.evaluate(() => [...document.querySelectorAll('.toast')].map((x) => x.innerText).find((x) => /Jefe/.test(x))), 20000, 'message'); await a.shot('main', 'tests/.out/s12-introuvable.png');
  check('titre introuvable : signalé sur place', /Régler ça/.test(said), said.replace(/\s+/g, ' ')); check('aucun site ne s’ouvre et la page reste la même', !(await ex()).open && (await page()) === before, before); check('aucun extrait n’est joué', (await a.snap()).status !== 'playing');
  // Dans une playlist, on passe au suivant.
  await a.api('player.play', { refs: [lost, l[0]], index: 0, context: { kind: 'playlist', id: 'p', name: 'p' } }); const p3 = await full(); check('dans une playlist, le suivant démarre', /papaoutai/i.test(p3.item.track.title), p3.item.track.title); await a.api('player.cmd', { type: 'pause' });
  // Activation guidée : Google refuse une fausse clé, rien n'est enregistré.
  await a.api('player.play', { refs: [lost], index: 0, context: ctx }); await m.click('.toast button', { timeout: 15000 }); await m.fill('.steps input', 'AIzaFausseCleDeTestMayouWave'); await m.click('.steps button'); const err = await until(() => m.evaluate(() => document.querySelector('.modal .err')?.innerText), 12000, 'refus'); await sleep(300); await a.shot('main', 'tests/.out/s12-cle.png');
  check('une fausse clé est refusée par Google', /Clé YouTube refusée/.test(err) && !(await a.api('sources.status')).youtube.key, err);
  await m.keyboard.press('Escape');
  // Avec une clé : le serveur de Google est simulé, la vidéo trouvée et sa lecture sont réelles.
  await a.eval(() => {
    const { EventEmitter } = process.getBuiltinModule('node:events'), { Readable } = process.getBuiltinModule('node:stream'), https = process.getBuiltinModule('node:https'), real = https.request, seen = (globalThis.__yt = []);
    https.request = function (...x) {
      const o = x.find((y) => typeof y === 'object' && !(y instanceof URL)) ?? {}, u = x.find((y) => typeof y === 'string' || y instanceof URL), url = u ? new URL(u) : new URL(`https://${o.hostname ?? o.host}${o.path}`); if (url.hostname !== 'www.googleapis.com') return real.apply(this, x);
      const p = url.pathname.split('/').pop(); seen.push(p); const v = { id: 'pxjsZK_fkO4', snippet: { title: 'Ninho - Jefe (Clip officiel)', channelTitle: 'Ninho', channelId: 'UCXdHJabqwLJ3NvPfx6XmS5Q' }, contentDetails: { duration: 'PT2M59S' }, status: { embeddable: true } };
      const body = p === 'search' ? { items: [{ id: { kind: 'youtube#video', videoId: v.id }, snippet: v.snippet }] } : p === 'videos' ? { items: [v] } : { items: [] }, r = new EventEmitter(); const res = Readable.from([Buffer.from(JSON.stringify(body))]); Object.assign(res, { statusCode: 200, headers: { 'content-type': 'application/json' } });
      Object.assign(r, { end: () => { setImmediate(() => { const cb = x.find((y) => typeof y === 'function'); if (cb) cb(res); r.emit('response', res); }); return r; }, write: () => true, destroy: () => r, setTimeout: () => r }); return r;
    };
  });
  await a.api('sources.secret', { id: 'youtube', value: 'CLE-DE-TEST' }); await a.api('player.play', { refs: [lost], index: 0, context: ctx });
  const s2 = await full(25000); check('avec une clé, un clic suffit : trouvé et joué dans MayouWave', s2.item.track.providerId === 'pxjsZK_fkO4' && !(await ex()).open, `${s2.item.track.title} · ${Math.round(s2.durationMs / 1000)} s · appels ${(await a.eval(() => globalThis.__yt)).join(', ')}`); await sleep(600); await a.shot('main', 'tests/.out/s12-joue.png');
}, 140000);
