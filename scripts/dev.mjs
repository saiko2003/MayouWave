import { spawn } from 'node:child_process';
import { createServer } from 'vite';
import './build-main.mjs';
const server = await createServer(); await server.listen();
const url = `http://localhost:${server.config.server.port}`;
const { default: electron } = await import('electron');
const p = spawn(electron, ['.', ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, MAYOU_DEV_URL: url } });
p.on('exit', async (c) => { await server.close(); process.exit(c ?? 0); });
