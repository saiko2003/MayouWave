import { spawn } from 'node:child_process';
/** Les trois compilations sont indépendantes : elles tournent ensemble. */
const run = (args) => new Promise((ok, ko) => spawn(process.execPath, args, { stdio: 'inherit' }).on('exit', (c) => (c ? ko(new Error(args[0])) : ok())));
await Promise.all([run(['scripts/build-main.mjs']), run(['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn'])]);
