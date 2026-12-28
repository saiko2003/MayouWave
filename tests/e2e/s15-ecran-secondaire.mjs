import { peak, scenario, sleep, until } from './harness.mjs';

const VIDEO = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
/** Second écran simulé : une zone de bureau qui recouvre le vrai écran, pour que la fenêtre vidéo y soit réellement affichée. */
const FAKE = { id: 4242, bounds: { x: 0, y: 0, width: 960, height: 540 }, workArea: { x: 0, y: 0, width: 960, height: 540 }, scaleFactor: 1, rotation: 0, internal: false, touchSupport: 'unknown', monochrome: false, accelerometerSupport: 'unknown', colorDepth: 24, depthPerComponent: 8, colorSpace: 'srgb', displayFrequency: 60, size: { width: 960, height: 540 }, workAreaSize: { width: 960, height: 540 } };

await scenario('15. Second écran : la vidéo YouTube joue dans sa propre fenêtre, affichée, jamais cachée', async ({ check, start }) => {
  const a = await start({ volume: 0.03 });
  /** Branche ou débranche le second écran dans le processus principal, comme le ferait Windows. */
  const plug = (on) => a.eval(({ screen }, [on, f]) => {
    globalThis.__realDisplays ??= screen.getAllDisplays.bind(screen);
    const real = globalThis.__realDisplays;
    screen.getAllDisplays = on ? () => [...real(), f] : real;
    screen.emit(on ? 'display-added' : 'display-removed', {}, f);
    return real().length;
  }, [on, FAKE]);
  const st = () => a.eval(({ screen }) => {
    const { win, player, official } = globalThis.mayou.ctx, s = player.snapshot(), v = win.video, live = !!v && !v.isDestroyed() && v.isVisible() && !v.isMinimized();
    return { main: win.main.isVisible() && !win.main.isMinimized(), host: official.host, status: s.status, held: s.held, official: !!s.official, pos: player.position(), video: live, vb: live ? v.getBounds() : null, cb: live ? v.getContentBounds() : null, widget: win.widgetUp(), displays: screen.getAllDisplays().length };
  });
  const film = async () => { const w = a.app.windows().find((x) => x.url().endsWith('widget.html')); return w ? w.locator('.film').count() : -1; };
  const when = (label, fn, ms = 25000) => until(async () => { const s = await st(); return fn(s) && s; }, ms, label).catch(() => null);
  const inside = (b) => !!b && b.x >= FAKE.workArea.x && b.y >= FAKE.workArea.y && b.x + b.width <= FAKE.workArea.x + FAKE.workArea.width && b.y + b.height <= FAKE.workArea.y + FAKE.workArea.height;
  /** Points de la fenêtre vidéo recouverts par autre chose que le lecteur (règle de YouTube : rien devant le lecteur). */
  const cover = () => a.app.windows().find((x) => x.url().endsWith('video.html'))?.evaluate(() => { const f = document.querySelector('.video-frame'), r = f.getBoundingClientRect(); let n = 0; for (let i = 1; i < 12; i++) for (let j = 1; j < 8; j++) if (document.elementFromPoint(r.left + (r.width * i) / 12, r.top + (r.height * j) / 8) !== f) n++; return n; }) ?? Promise.resolve(-1);
  const minimize = () => a.eval(() => globalThis.mayou.ctx.win.main.minimize());
  const showMain = () => a.eval(() => globalThis.mayou.ctx.win.showMain());
  const closeVideo = () => a.eval(() => globalThis.mayou.ctx.win.video.close());
  const play = () => a.eval(() => globalThis.mayou.ctx.player.play());

  // 1. Fenêtre principale affichée : la lecture reste dans l’appli, rien sur le second écran.
  await plug(true);
  const v = await a.api('catalog.link', { url: VIDEO });
  await a.api('player.play', { refs: [v], index: 0, context: { kind: 'search', id: v.id, name: '' } });
  const first = await when('YouTube dans la fenêtre principale', (s) => s.status === 'playing' && s.pos > 2500, 25000);
  check('fenêtre principale affichée : lecture dans l’appli, rien sur le second écran', !!first && first.host === 'main' && !first.video, first ?? await st());

  // 2. Réduite : la vidéo passe sur le second écran et joue, sans être cachée.
  await minimize();
  const shown = await when('vidéo sur le second écran', (s) => s.video && s.host === 'video' && s.status === 'playing' && s.pos > first.pos + 500);
  check('réduite : la vidéo s’affiche sur le second écran et joue', !!shown, shown ?? await st());
  check('la fenêtre vidéo reste entièrement sur le second écran, zone de lecture 200 × 200 au moins', !!shown && inside(shown.vb) && shown.cb.width >= 200 && shown.cb.height >= 200, shown ? `${shown.cb.width} × ${shown.cb.height}` : '');
  const covered = await cover();
  check('rien ne recouvre le lecteur', covered === 0, `${covered} point(s) recouvert(s)`);
  check('le widget ne porte pas le lecteur : il reste compact', (await film()) <= 0, `film ${await film()}`);
  check('son réel depuis la fenêtre vidéo', (await peak(a, 900)) > 0.0002);

  // 3. Fenêtre rouverte : la vidéo se range, la lecture continue dans l’appli.
  await showMain();
  const back = await when('retour dans la fenêtre principale', (s) => s.main && s.host === 'main' && !s.video && s.status === 'playing' && s.pos > shown.pos + 1200);
  check('fenêtre rouverte : la vidéo se range et la lecture continue dans l’appli', !!back, back ?? await st());

  // 4. Réduite de nouveau : la vidéo revient.
  await minimize();
  const again = await when('de nouveau sur le second écran', (s) => s.video && s.host === 'video' && s.status === 'playing' && s.pos > back.pos + 800);
  check('de nouveau réduite : la vidéo revient et joue', !!again, again ?? await st());

  // Vidéo mini : la fenêtre se réduit sur le même coin, le lecteur garde 200 × 200.
  const before = (await st()).vb;
  await a.api('settings.set', { patch: { widget: { miniVideo: true } } }); await sleep(1200);
  const m = await st(), c = m.cb;
  check('vidéo mini : lecteur de 200 × 200 au même coin, la musique continue', m.video && c.width >= 200 && c.width < 215 && c.height >= 200 && c.height < 215 && Math.abs(m.vb.x + m.vb.width - (before.x + before.width)) <= 2 && Math.abs(m.vb.y + m.vb.height - (before.y + before.height)) <= 2 && m.pos > again.pos, `${c.width} × ${c.height}`);
  check('rien ne recouvre le lecteur mini', (await cover()) === 0);
  await a.api('settings.set', { patch: { widget: { miniVideo: false } } }); await sleep(1200);
  const g = (await st()).vb; check('grande vidéo retrouvée à sa place', Math.abs(g.width - before.width) <= 2 && Math.abs(g.height - before.height) <= 2 && Math.abs(g.x - before.x) <= 2 && Math.abs(g.y - before.y) <= 2, `${g.width} × ${g.height}`);

  // 5. Fermée à la main : pause, aucune vidéo cachée qui joue.
  await closeVideo();
  const closed = await when('fermée : lecture en pause', (s) => !s.video && s.held && s.status === 'paused', 6000);
  check('fermée à la main : lecture en pause, aucune vidéo cachée', !!closed, closed ?? await st());
  await sleep(600);
  const quiet = await peak(a, 700);
  check('silence réel après fermeture', quiet < 0.0001, `crête ${quiet}`);

  // 6. Lecture relancée : la vidéo se rouvre et joue.
  await play();
  const replay = await when('lecture relancée', (s) => s.video && s.host === 'video' && s.status === 'playing' && s.pos > closed.pos + 800);
  check('lecture relancée : la vidéo se rouvre et joue', !!replay, replay ?? await st());

  // 7. Second écran débranché : la vidéo disparaît, la lecture passe au widget (une seule fenêtre à la fois).
  if (!(await st()).widget) await a.api('widget.toggle', { show: true });
  await until(async () => (await st()).widget, 8000, 'widget ouvert').catch(() => {});
  await plug(false);
  const moved = await when('lecture passée au widget', (s) => !s.video && s.host === 'widget' && s.status === 'playing' && s.pos > replay.pos + 800);
  check('second écran débranché : la vidéo disparaît, la lecture passe au widget', !!moved, moved ?? await st());
  check('le widget repasse en mode film, avec le lecteur', await until(async () => (await film()) === 1, 8000).then(() => true, () => false), `film ${await film()}`);
  check('son réel depuis le widget', (await peak(a, 900)) > 0.0002);

  // 8. Second écran rebranché : la vidéo revient d’elle-même.
  await plug(true);
  const back2 = await when('vidéo revenue après rebranchement', (s) => s.video && s.host === 'video' && s.status === 'playing' && s.pos > moved.pos + 800);
  check('second écran rebranché : la vidéo revient et joue', !!back2, back2 ?? await st());
}, 150000);
