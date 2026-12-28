/** La mémoire monte-t-elle à chaque ouverture du widget, ou se stabilise-t-elle ? */
import { launch, sleep } from './harness.mjs'; import { seed } from './seed.mjs';
const a = await launch({ volume: 0.02 }), T = await seed(a, { history: false }); await a.api('player.play', { refs: T.filter((t) => t.album === 'Longs').map((t) => t.id), index: 0, context: { kind: 'library', id: '', name: '' } });
const mem = () => a.eval(({ app }) => Object.fromEntries(app.getAppMetrics().map((p) => [`${p.type}${p.pid}`, Math.round(p.memory.privateBytes / 1024)])));
await a.api('widget.toggle', { show: true }); await sleep(2500);
let prev = await mem(); const tot = (m) => Object.values(m).reduce((x, y) => x + y, 0); console.log('départ', tot(prev), JSON.stringify(prev));
for (let k = 0; k < 5; k++) { if (process.argv[2] !== 'fixe') for (let i = 0; i < 20; i++) { await a.api('widget.toggle', { show: false }); await sleep(60); await a.api('widget.toggle', { show: true }); await sleep(110); } else await sleep(3600); await sleep(2500); const m = await mem(); console.log(`${(k + 1) * 20}`, tot(m), JSON.stringify(m)); }
await a.close(); process.exit(0);
