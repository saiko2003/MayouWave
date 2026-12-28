/** Capture les fenêtres annexes et les dialogues. node tests/e2e/fenetres.mjs annexes|dialogues|vide */
import { mkdirSync } from 'node:fs'; import { launch, sleep } from './harness.mjs'; import { seed } from './seed.mjs';
const mode = process.argv[2], out = 'tests/.out/f'; mkdirSync(out, { recursive: true });
const a = await launch({ volume: 0.02 });
if (mode === 'vide') { await sleep(3500); await a.shot('main', `${out}/vide.png`); }
else {
  const T = await seed(a, { history: true }); await a.resize(1280, 800); await a.api('player.play', { refs: T.slice(0, 5).map((t) => t.id), index: T.findIndex((t) => /Éclats/.test(t.title)) % 5, context: { kind: 'library', id: 'l', name: 'l' } }); await sleep(1500);
  if (mode === 'annexes') {
    await a.api('settings.set', { patch: { lyricsWindow: { visible: true } } }); await sleep(2500); await a.shot('lyrics', `${out}/paroles.png`).catch((e) => console.log(e.message));
    await a.eval(() => globalThis.mayou.ctx.win.toggleStage(true)); await sleep(4500); await a.shot('stage', `${out}/scene.png`).catch((e) => console.log(e.message)); await a.eval(() => globalThis.mayou.ctx.win.toggleStage(false));
  } else for (const [n, q] of [['minuterie', 'minuterie'], ['gouts', 'goûts'], ['intelligente', 'intelligente'], ['egaliseur', 'son et effets']]) {
    await a.main.keyboard.press('Control+k'); await sleep(500); await a.main.keyboard.type(q); await sleep(700); await a.shot('main', `${out}/palette-${n}.png`); await a.main.keyboard.press('Enter'); await sleep(900); await a.shot('main', `${out}/${n}.png`); await a.main.keyboard.press('Escape'); await sleep(400);
  }
}
console.log(mode, 'erreurs', a.errors.slice(0, 4)); await a.close(); process.exit(0);
