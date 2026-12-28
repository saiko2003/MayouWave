import { useStore } from './store';
import { en } from './en';

/** Le français est la langue source ; l'anglais est un dictionnaire de remplacement. */
export function translate(lang: string, s: string, vars?: Record<string, string | number>): string {
  let out = lang === 'en' ? (en[s] ?? s) : s;
  if (vars && 'n' in vars && out.includes('{s}')) {
    const n = Number(String(vars['n']).replace(/[^\d]/g, ''));
    out = out.replaceAll('{s}', (lang === 'en' ? n === 1 : n < 2) ? '' : 's');
  }
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
  return out;
}
export function useT(): (s: string, vars?: Record<string, string | number>) => string { const lang = useStore((x) => x.settings.language); return (s, v) => translate(lang, s, v); }
export const t = (s: string, v?: Record<string, string | number>): string => translate(useStore.getState().settings.language, s, v);
