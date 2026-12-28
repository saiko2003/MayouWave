import { spawnSync } from 'node:child_process';
const b = spawnSync(process.execPath, ['scripts/build-main.mjs', 'server'], { stdio: 'inherit' }); if (b.status) process.exit(b.status);
await import('../dist/server/main.mjs');
