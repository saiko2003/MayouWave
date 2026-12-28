import { peak, scenario, sleep, until } from './harness.mjs';

const VIDEO = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

await scenario('16. Un seul écran : la vidéo se détache du widget, reste visible, puis s’y rattache', async ({ check, start }) => {
  const a = await start({ volume: 0.03 });
  const st = () => a.eval(({ screen }) => {
    const { win, player, official } = globalThis.mayou.ctx, s = player.snapshot(), v = win.video, live = !!v && !v.isDestroyed() && v.isVisible() && !v.isMinimized(), up = win.widgetUp() && win.widget.isVisible(), p = up ? win.cardPosition() : null, z = up ? win.card() : null;
    return { screens: screen.getAllDisplays().length, area: screen.getPrimaryDisplay().workArea, host: official.host, status: s.status, held: s.held, pos: player.position(), video: live, vb: live ? v.getBounds() : null, top: live && v.isAlwaysOnTop(), card: up ? { x: p.x, y: p.y, width: z.w, height: z.h } : null };
  });
  const page = (f) => a.app.windows().find((x) => x.url().endsWith(f));
  const film = async () => (page('widget.html') ? page('widget.html').locator('.film').count() : -1);
  const when = (label, fn, ms = 25000) => until(async () => { const s = await st(); return fn(s) && s; }, ms, label).catch(() => null);
  const inside = (b, w) => !!b && b.x >= w.x && b.y >= w.y && b.x + b.width <= w.x + w.width && b.y + b.height <= w.y + w.height;
  const apart = (p, q) => !!p && !!q && (p.x + p.width <= q.x || q.x + q.width <= p.x || p.y + p.height <= q.y || q.y + q.height <= p.y);
  /** Lecteur dans la fenêtre vidéo : sa taille, ce qui le recouvre, et le bouton sous lui. */
  const player = () => page('video.html')?.evaluate(() => { const f = document.querySelector('.video-frame'), r = f.getBoundingClientRect(), b = document.querySelector('.attach')?.getBoundingClientRect(); let n = 0; for (let i = 1; i < 12; i++) for (let j = 1; j < 8; j++) if (document.elementFromPoint(r.left + (r.width * i) / 12, r.top + (r.height * j) / 8) !== f) n++; return { w: Math.round(r.width), h: Math.round(r.height), covered: n, button: !!b && b.top >= r.bottom - 1 && b.bottom <= innerHeight + 1 }; });
  /** Comme un glissé de la souris qui s'arrête là. */
  const drop = (x, y) => a.eval((_e, [x, y]) => { const v = globalThis.mayou.ctx.win.video; v.setPosition(x, y); v.emit('moved'); }, [x, y]);

  const v = await a.api('catalog.link', { url: VIDEO });
  await a.api('player.play', { refs: [v], index: 0, context: { kind: 'search', id: v.id, name: '' } });
  await when('lecture dans la fenêtre principale', (s) => s.status === 'playing' && s.pos > 2000);
  await a.eval(() => globalThis.mayou.ctx.win.main.minimize());
  const inWidget = await when('lecteur dans le widget', (s) => s.host === 'widget' && s.status === 'playing' && !s.video);
  check('un seul écran : le lecteur est dans le widget, comme avant', !!inWidget && inWidget.screens === 1 && (await until(async () => (await film()) === 1, 8000).then(() => true, () => false)), inWidget ? `${inWidget.screens} écran` : await st());

  await page('widget.html').getByRole('button', { name: 'Détacher la vidéo' }).click();
  const out = await when('vidéo détachée', (s) => s.video && s.host === 'video' && s.status === 'playing' && s.pos > inWidget.pos + 800);
  check('« Détacher » : la vidéo passe dans sa fenêtre et continue', !!out, out ?? await st());
  check('le widget redevient compact', await until(async () => (await film()) === 0, 8000).then(() => true, () => false), `film ${await film()}`);
  await sleep(1200);
  let s = await st(), p = await player();
  check('fenêtre entière à l’écran, devant les autres, sans toucher le widget', inside(s.vb, s.area) && s.top && apart(s.vb, s.card), { video: s.vb, widget: s.card, devant: s.top });
  check('lecteur de 200 × 200 au moins, rien par-dessus, bouton « Rattacher » dessous', !!p && p.w >= 200 && p.h >= 200 && p.covered === 0 && p.button, p);
  check('son réel depuis la fenêtre détachée', (await peak(a, 900)) > 0.0002);

  await drop(s.area.x + s.area.width - 40, s.area.y - 120); await sleep(900);
  s = await st(); check('poussée hors de l’écran : elle revient entière', inside(s.vb, s.area) && apart(s.vb, s.card), s.vb);
  await drop(s.card.x - 30, s.card.y - 30); await sleep(900);
  s = await st(); check('posée sur le widget : elle s’écarte', inside(s.vb, s.area) && apart(s.vb, s.card), { video: s.vb, widget: s.card });

  await a.api('settings.set', { patch: { widget: { miniVideo: true } } }); await sleep(1500);
  s = await st(); p = await player();
  check('vidéo mini détachée : lecteur de 200 × 200, bouton toujours là', !!p && p.w >= 200 && p.w < 215 && p.h >= 200 && p.h < 215 && p.covered === 0 && p.button && inside(s.vb, s.area) && apart(s.vb, s.card), p);
  await a.api('settings.set', { patch: { widget: { miniVideo: false } } }); await sleep(1200);

  await a.eval(() => globalThis.mayou.ctx.win.showMain());
  const back = await when('retour dans la fenêtre principale', (x) => x.host === 'main' && !x.video && x.status === 'playing');
  check('fenêtre principale rouverte : la vidéo y revient', !!back, back ?? await st());
  await a.eval(() => globalThis.mayou.ctx.win.main.minimize());
  const again = await when('de nouveau détachée', (x) => x.video && x.host === 'video' && x.status === 'playing' && x.pos > back.pos + 800);
  check('réduite de nouveau : la vidéo revient détachée', !!again, again ?? await st());

  await page('video.html').getByRole('button', { name: 'Rattacher au widget' }).click();
  const home = await when('rattachée', (x) => !x.video && x.host === 'widget' && x.status === 'playing' && x.pos > again.pos + 800);
  check('« Rattacher » : la vidéo revient dans le widget et continue', !!home && (await until(async () => (await film()) === 1, 8000).then(() => true, () => false)), home ?? await st());

  await a.api('player.cmd', { type: 'pause' }); await sleep(700);
  await a.api('settings.set', { patch: { widget: { videoDetached: true } } });
  const paused = await when('détachée en pause', (x) => x.video && x.host === 'video', 8000);
  check('détachée en pause : la fenêtre s’ouvre et rien ne se relance seul', !!paused && paused.status === 'paused', paused ?? await st());
  await a.eval(() => globalThis.mayou.ctx.player.play());
  const resumed = await when('reprise', (x) => x.video && x.status === 'playing' && x.pos > home.pos + 500);
  check('lecture : elle reprend dans la fenêtre détachée', !!resumed, resumed ?? await st());
  await a.eval(() => globalThis.mayou.ctx.win.video.close());
  const closed = await when('fermée', (x) => !x.video && x.held && x.status === 'paused', 8000);
  check('fenêtre fermée : pause, aucune vidéo cachée qui joue', !!closed, closed ?? await st());
}, 150000);
