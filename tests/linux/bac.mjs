/** Ce que le noyau dit d'un processus de page : filtre d'appels système (seccomp) et espace de processus séparé. */
import { readFileSync } from 'node:fs';

export function isolation(pid) {
  const status = readFileSync(`/proc/${pid}/status`, 'utf8');
  const seccomp = /^Seccomp:\s*(\d)/m.exec(status)?.[1] ?? '?';
  const niveaux = /^NSpid:\s*(.+)$/m.exec(status)?.[1].trim().split(/\s+/).length ?? 0; // 2 et plus : processus enfermé
  const option = readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('--no-sandbox');
  return { seccomp, niveaux, option, enferme: seccomp === '2' && niveaux > 1 && !option };
}
