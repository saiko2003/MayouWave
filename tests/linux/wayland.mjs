/** Sous une session Wayland, l'application doit passer par XWayland : sinon le widget et la vidéo ne choisissent plus leur place. */
import { execFileSync } from 'node:child_process';
import { scenario, sleep, until } from '../e2e/harness.mjs';

await scenario('Linux sous Wayland : les fenêtres se placent', async ({ check, start }) => {
  const a = await start();
  await a.eval(() => globalThis.mayou.ctx.win.main.setPosition(120, 90)); await sleep(800);
  const [x, y] = await a.eval(() => globalThis.mayou.ctx.win.main.getPosition());
  check('la fenêtre va où on la demande', x > 0 && y > 0, `${x}, ${y}`);
  const seen = await until(() => /MayouWave/.test(execFileSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' })), 6000).then(() => true, () => false);
  check('la fenêtre passe par XWayland', seen);
}, 60000);
