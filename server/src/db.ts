import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export interface Store { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>; close(): Promise<void> }

/** PostgreSQL en production ; PGlite (le même moteur, embarqué) pour le développement et les tests. */
export async function openStore(o: { databaseUrl?: string | undefined; dataDir?: string | undefined; migrations: string }): Promise<Store> {
  let run: (sql: string, p?: unknown[]) => Promise<{ rows: unknown[] }>, script: (sql: string) => Promise<unknown>, close: () => Promise<void>;
  if (o.databaseUrl) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: o.databaseUrl, max: 10 });
    pg.types.setTypeParser(20, Number);
    run = (s, p) => pool.query(s, p); script = (s) => pool.query(s); close = () => pool.end();
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const db = new PGlite(o.dataDir);
    await db.waitReady;
    run = (s, p) => db.query(s, p); script = (s) => db.exec(s); close = () => db.close();
  }
  await script('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())');
  const done = new Set(((await run('SELECT name FROM migrations')).rows as { name: string }[]).map((r) => r.name));
  for (const f of (await readdir(o.migrations)).filter((x) => x.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    await script(`BEGIN;\n${await readFile(path.join(o.migrations, f), 'utf8')}\nINSERT INTO migrations(name) VALUES ('${f.replace(/'/g, '')}');\nCOMMIT;`);
  }
  return { query: async <T>(s: string, p?: unknown[]) => (await run(s, p)).rows as T[], close };
}
