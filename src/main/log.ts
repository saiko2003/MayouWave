import { appendFileSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let file = '';
/** Retire jetons, paramètres d'URL, adresses e-mail et chemins personnels. */
export function redact(s: string): string {
  return s
    .replaceAll(os.homedir(), '~')
    .replace(/[A-Za-z]:\\[^\n"'<>|]*/g, '<chemin>')
    // Disques et dossiers Linux ; le chemin d'une adresse web n'est pas concerné.
    .replace(/(?<![\w.~-])\/(?:home|media|mnt|run\/media|srv)\/[^\n"'<>|]*/g, '<chemin>')
    .replace(/(https?:\/\/[^\s?"']+)\?[^\s"']*/g, '$1?…')
    .replace(/\b(bearer|token|secret|password|client_id|signature|code)\b["':=\s]+[^\s"',}]+/gi, '$1=…')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<e-mail>');
}
export function initLog(dir: string): void {
  mkdirSync(dir, { recursive: true });
  file = path.join(dir, 'mayouwave.log');
  for (const k of ['warn', 'error'] as const) {
    const orig = console[k].bind(console);
    console[k] = (...a: unknown[]) => { orig(...a); write(k, a); };
  }
  process.on('uncaughtException', (e) => console.error('[fatal]', e));
  process.on('unhandledRejection', (e) => console.error('[promesse]', e));
}
function write(level: string, a: unknown[]): void {
  try {
    try { if (statSync(file).size > 512 * 1024) renameSync(file, `${file}.1`); } catch { /* premier lancement */ }
    appendFileSync(file, `${new Date().toISOString()} ${level} ${redact(a.map((x) => (x instanceof Error ? (x.stack ?? x.message) : typeof x === 'string' ? x : JSON.stringify(x))).join(' '))}\n`);
  } catch { /* disque plein */ }
}
export const readLog = (): string => { try { return redact(readFileSync(file, 'utf8')); } catch { return 'Journal vide.\n'; } };
