import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { createApp } from './app';
import { openStore } from './db';

const env = process.env, port = Number(env['PORT'] ?? 8787), host = env['HOST'] ?? '127.0.0.1';
const oauth = (p: string) => (env[`${p}_CLIENT_ID`] && env[`${p}_CLIENT_SECRET`] ? { id: env[`${p}_CLIENT_ID`]!, secret: env[`${p}_CLIENT_SECRET`]! } : undefined);
const dataDir = env['DATA_DIR'] ?? path.resolve('server/.data/pg');
if (!env['DATABASE_URL'] && dataDir !== 'memory://') mkdirSync(dataDir, { recursive: true });
const store = await openStore({ databaseUrl: env['DATABASE_URL'], dataDir, migrations: env['MIGRATIONS_DIR'] ?? path.resolve('server/migrations') });
const app = createApp(store, { publicUrl: env['PUBLIC_URL'] ?? `http://localhost:${port}`, google: oauth('GOOGLE'), discord: oauth('DISCORD'), trustProxy: env['TRUST_PROXY'] === '1' });
app.server.listen(port, host, () => console.log(`MayouWave social : http://${host}:${port} (${env['DATABASE_URL'] ? 'PostgreSQL' : 'base locale embarquée'})`));
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => { void app.close().then(() => store.close()).then(() => process.exit(0)); });
