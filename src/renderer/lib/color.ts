import { useEffect, useState } from 'react';
import { api } from './api';
import { useStore } from './store';

type RGB = [number, number, number];
const rgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const hex = (c: RGB): string => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
export const mix = (a: string, b: string, t: number): string => { const x = rgb(a), y = rgb(b); return hex([0, 1, 2].map((i) => x[i]! + (y[i]! - x[i]!) * t) as RGB); };
export function luminance(h: string): number { const [r, g, b] = rgb(h).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as RGB; return 0.2126 * r + 0.7152 * g + 0.0722 * b; }
export const contrast = (a: string, b: string): number => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** Assombrit une teinte jusqu'à garantir la lisibilité du texte clair posé dessus. */
export function backdrop(c: string, min = 5): string { let out = c; for (let i = 0; i < 20 && contrast(out, '#F6F1FC') < min; i++) out = mix(out, '#0B0514', 0.12); return out; }
/** Éclaircit une teinte pour qu'elle reste visible sur le fond sombre. */
export function glow(c: string, min = 4.5): string { let out = c; for (let i = 0; i < 20 && contrast(out, '#0B0514') < min; i++) out = mix(out, '#CB9CFF', 0.12); return out; }

const cache = new Map<string, [string, string]>();
export function usePalette(url: string | null | undefined): [string, string] {
  const violet = useStore((s) => s.settings.accent === 'violet');
  const [p, set] = useState<[string, string]>(() => (url && cache.get(url)) || ['#5B16A8', '#2A0F52']);
  useEffect(() => {
    if (violet || !url) { set(['#5B16A8', '#2A0F52']); return; }
    const hit = cache.get(url);
    if (hit) { set(hit); return; }
    let live = true;
    void api('art.palette', { url }).then((r) => { if (r) { cache.set(url, r); if (live) set(r); } }).catch(() => {});
    return () => { live = false; };
  }, [url, violet]);
  return p;
}
