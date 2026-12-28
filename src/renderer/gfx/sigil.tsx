import { useMemo } from 'react';

/** Pochettes originales tracées sur place : chaque graine donne toujours le même signe. */
const HUES: [string, string, string][] = [['#1B0838', '#9900FF', '#D1A5FF'], ['#0A1230', '#5C4BFF', '#22F5FF'], ['#2A0830', '#E0379F', '#FF9BE9'], ['#05202B', '#1499B8', '#9BF8FF'], ['#1E0A2E', '#B52BFF', '#FF51DB'], ['#0E0A2C', '#7038FF', '#B9A8FF'], ['#250A22', '#B03A86', '#F2B4FF']];
export const seedOf = (s: string): number => { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0)!; h = Math.imul(h, 16777619); } return h >>> 0; };
export const huesOf = (s: string): [string, string, string] => HUES[seedOf(s) % HUES.length]!;
const CAT = 'M-1 .02C-1-.3-.98-.72-.92-1.12-.72-1.02-.46-.86-.3-.72-.1-.78.1-.78.3-.72.46-.86.72-1.02.92-1.12.98-.72 1-.3 1 .02A1 1 0 0 1-1 .02Z';
export type Sign = 'moon' | 'claw' | 'tide' | 'eye' | 'stars' | 'disc';
const SIGNS: Sign[] = ['moon', 'claw', 'tide', 'eye', 'stars', 'disc'];
export function Sigil({ seed, sign, tall, className = '', style, label }: { seed: string; sign?: Sign; tall?: boolean; className?: string; style?: React.CSSProperties; label?: string }) {
  const g = useMemo(() => {
    let x = seedOf(seed) || 1; const r = (): number => (x = Math.imul(x ^ (x >>> 15), 2246822519) >>> 0, x = (x ^ (x >>> 13)) >>> 0, x / 4294967296), H = tall ? 140 : 100;
    const kind = sign ?? SIGNS[Math.floor(r() * SIGNS.length)]!, [bg, a, b] = HUES[seedOf(seed) % HUES.length]!, cx = 34 + r() * 32, cy = H * (0.36 + r() * 0.16), id = `s${seedOf(seed + kind + (tall ? 't' : '')).toString(36)}`;
    const dust = Array.from({ length: 26 }, () => [r() * 100, r() * H, 0.25 + r() * 0.75, 0.25 + r() * 0.7] as const);
    const rings = Array.from({ length: 9 }, (_, i) => ({ r: 12 + i * (5 + r() * 2.4), d: `${20 + r() * 120} ${8 + r() * 60}`, o: 0.1 + r() * 0.38, t: r() * 360 }));
    const tide = Array.from({ length: 11 }, (_, i) => { const y = H * 0.52 + i * i * 0.42 + i * 1.2, p = r() * 6, m = 1.5 + i * 0.75; return `M-2 ${y}${Array.from({ length: 13 }, (_, k) => `L${k * 8.8 - 2} ${(y + Math.sin(k * 0.85 + p) * m + Math.sin(k * 2.1 + p * 2) * m * 0.35).toFixed(1)}`).join('')}`; });
    const pts = Array.from({ length: 7 }, () => [14 + r() * 72, H * 0.14 + r() * H * 0.66] as const).sort((m, n) => m[0] - n[0]), tilt = -16 + r() * 32;
    return { kind, bg, a, b, cx, cy, id, dust, rings, tide, pts, tilt, H };
  }, [seed, sign, tall]);
  const { H, id, a, b } = g;
  return <svg className={className} style={style} viewBox={`0 0 100 ${H}`} preserveAspectRatio="xMidYMid slice" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <defs><radialGradient id={`${id}h`} cx={g.cx / 100} cy={g.cy / H} r=".8"><stop offset="0" stopColor={a} stopOpacity=".62" /><stop offset=".5" stopColor={a} stopOpacity=".16" /><stop offset="1" stopColor={g.bg} stopOpacity="0" /></radialGradient><linearGradient id={`${id}s`} x1="0" y1="0" x2=".55" y2="1"><stop offset="0" stopColor={b} /><stop offset="1" stopColor={a} /></linearGradient></defs>
    <rect width="100" height={H} fill={g.bg} /><rect width="100" height={H} fill={`url(#${id}h)`} />
    {g.dust.map(([x, y, r, o], i) => <circle key={i} cx={x} cy={y} r={r * 0.62} fill={i % 7 ? '#F5F1FF' : '#22F5FF'} opacity={o * 0.75} />)}
    {(g.kind === 'disc' || g.kind === 'eye') && g.rings.map((q, i) => <circle key={i} cx={g.cx} cy={g.cy} r={q.r} fill="none" stroke={b} strokeWidth=".7" strokeDasharray={q.d} opacity={q.o} transform={`rotate(${q.t} ${g.cx} ${g.cy})`} strokeLinecap="round" />)}
    {g.kind === 'moon' && <g transform={`translate(${g.cx} ${g.cy}) rotate(${g.tilt * 0.4}) scale(21)`}><path d={CAT} fill={a} opacity=".3" transform="scale(1.32)" /><path d={CAT} fill={`url(#${id}s)`} /><circle cx=".34" cy="-.06" r=".84" fill={g.bg} opacity=".9" /></g>}
    {g.kind === 'moon' && g.tide.slice(5).map((d, i) => <path key={i} d={d} fill="none" stroke={i % 2 ? a : b} strokeWidth=".6" opacity={0.25 + i * 0.1} transform={`translate(0 ${H * 0.12})`} />)}
    {g.kind === 'claw' && <g transform={`rotate(${g.tilt} 50 ${H / 2})`}>{[-1, 0, 1].map((k) => <path key={k} d={`M${50 + k * 17} ${H * 0.14}c-9 ${H * 0.2}-12 ${H * 0.42}-7 ${H * 0.72}c2-${H * 0.28} 6-${H * 0.5} 12-${H * 0.7}z`} fill={`url(#${id}s)`} opacity={k ? 0.78 : 1} />)}</g>}
    {g.kind === 'tide' && <>{<circle cx={g.cx} cy={H * 0.32} r="13" fill={`url(#${id}s)`} />}{g.tide.map((d, i) => <path key={i} d={`${d}L102 ${H + 4}L-2 ${H + 4}Z`} fill={g.bg} fillOpacity=".72" stroke={i % 3 ? a : b} strokeWidth=".75" opacity={0.45 + i * 0.05} />)}</>}
    {g.kind === 'eye' && <g transform={`translate(${g.cx} ${g.cy}) rotate(${g.tilt * 0.5})`}><path d="M-30 3Q-6-20 30-4 4 17-30 3Z" fill={g.bg} stroke={b} strokeWidth="1" /><circle r="10.5" fill={`url(#${id}s)`} /><path d="M0-9.6Q3.6 0 0 9.6-3.6 0 0-9.6Z" fill={g.bg} /><circle cx="3.4" cy="-4" r="1.4" fill="#fff" /></g>}
    {g.kind === 'stars' && <><polyline points={g.pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={b} strokeWidth=".55" opacity=".6" />{g.pts.map(([x, y], i) => <path key={i} d="M0-4.6Q.5-.5 4.6 0 .5.5 0 4.6-.5.5-4.6 0-.5-.5 0-4.6Z" transform={`translate(${x} ${y}) scale(${0.6 + (i % 3) * 0.42})`} fill={i % 3 ? b : '#22F5FF'} />)}</>}
    {g.kind === 'disc' && <g transform={`translate(${g.cx} ${g.cy}) scale(11)`}><path d={CAT} fill={`url(#${id}s)`} /><circle r=".2" cy=".05" fill={g.bg} /></g>}
  </svg>;
}
