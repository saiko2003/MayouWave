import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronRight, Check, LoaderCircle } from 'lucide-react';
import { fold } from '@shared/text';
import type { Playability, ProviderId } from '@shared/types';
import { setState, useStore, type MenuItem } from '../lib/store';
import { useT } from '../lib/i18n';
import { Sigil } from '../gfx/sigil';
import { Spring } from '../gfx/motion';

/** Pochette. Sans image, un signe original est tracé localement à partir du titre. */
export function Art({ url, title, size, round, className = '' }: { url: string | null | undefined; title: string; size?: number; round?: boolean; className?: string }) {
  const [bad, setBad] = useState<string | null>(null);
  const style: CSSProperties = size ? { width: size, height: size } : {};
  const cls = `art ${round ? 'round' : ''} ${className}`;
  if (url && bad !== url) return <img className={cls} style={style} src={`${url}${size && size <= 72 ? '?s=s' : ''}`} alt="" draggable={false} loading="lazy" decoding="async" onError={() => setBad(url)} />;
  return <Sigil seed={fold(title) || 'mayou'} className={cls} style={style} />;
}
export function IconBtn({ label, onClick, children, active, className = '', hint, disabled, badge }: { label: string; onClick?: (e: React.MouseEvent) => void; children: ReactNode; active?: boolean; className?: string; hint?: string | undefined; disabled?: boolean; badge?: boolean }) {
  const t = useT(), l = t(label);
  return <button type="button" className={`ib ${active ? 'on' : ''} ${className}`} aria-label={l} aria-pressed={active} data-tip={hint ? `${l}  ${hint}` : l} disabled={disabled} onClick={onClick}>{children}{badge && <i className="dot" />}</button>;
}
export function Slider({ value, max = 1, min = 0, step, onChange, onCommit, label, format, className = '', vertical }: { value: number; max?: number; min?: number; step?: number; onChange?: (v: number) => void; onCommit?: (v: number) => void; label: string; format?: (v: number) => string; className?: string; vertical?: boolean }) {
  const ref = useRef<HTMLDivElement>(null), [drag, setDrag] = useState<number | null>(null), sq = useRef<{ s: Spring; x: number; t: number } | null>(null);
  /* Le curseur s'étire avec la vitesse du geste, puis reprend sa forme. */
  const pull = (e: React.PointerEvent) => { const p = vertical ? e.clientY : e.clientX, n = performance.now(), q = (sq.current ??= { s: new Spring(0, (x) => ref.current?.style.setProperty('--sq', x.toFixed(3)), 210, 15), x: p, t: n }), sp = Math.min(1.4, Math.abs(p - q.x) / Math.max(8, n - q.t) * 0.5); q.x = p; q.t = n; q.s.x = Math.max(q.s.x, sp); q.s.set(0); };
  const v = drag ?? value, pct = Math.max(0, Math.min(1, (v - min) / (max - min || 1))) * 100, st = step ?? (max - min) / 100;
  const at = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(), k = vertical ? 1 - (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width; return Math.round((min + Math.max(0, Math.min(1, k)) * (max - min)) / st) * st; };
  return (
    <div ref={ref} className={`slider ${vertical ? 'v' : ''} ${className} ${drag != null ? 'drag' : ''}`} role="slider" tabIndex={0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={v} aria-valuetext={format?.(v)} aria-orientation={vertical ? 'vertical' : 'horizontal'}
      onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); const x = at(e); setDrag(x); onChange?.(x); }} onPointerMove={(e) => { if (drag == null) return; pull(e); const x = at(e); setDrag(x); onChange?.(x); }}
      onPointerUp={() => { if (drag != null) { onCommit?.(drag); setDrag(null); } }} onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => { const d = ['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : ['ArrowLeft', 'ArrowDown'].includes(e.key) ? -1 : 0; if (!d || e.ctrlKey || e.altKey) return; e.preventDefault(); e.stopPropagation(); const x = Math.max(min, Math.min(max, value + d * (step ?? (max - min) / 20))); onChange?.(x); onCommit?.(x); }}>
      <div className="track"><div className="fill" style={vertical ? { height: `${pct}%` } : { width: `${pct}%` }} /></div><div className="thumb" style={vertical ? { bottom: `${pct}%` } : { left: `${pct}%` }} />
    </div>
  );
}
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) { return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`switch ${on ? 'on' : ''}`} onClick={() => onChange(!on)}><i /></button>; }
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) { const t = useT(); return <div className="seg" role="radiogroup" aria-label={label}>{options.map(([v, l]) => <button type="button" key={v} role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{t(l)}</button>)}</div>; }
export const Spinner = ({ size = 18 }: { size?: number }) => <LoaderCircle size={size} className="spin" aria-label="Chargement" />;
export const Bars = ({ paused }: { paused?: boolean }) => <span className={`bars ${paused ? 'still' : ''}`} aria-hidden><i /><i /><i /></span>;

const PLAY_LABEL: Record<Exclude<Playability, 'full'>, string> = { embed: 'Lecteur officiel', preview: 'Extrait', login: 'Connexion requise', external: 'Fiche', unavailable: 'Indisponible' };
export const SOURCE: Record<ProviderId, string> = { local: 'Fichier local', audius: 'Audius', archive: 'Internet Archive', radio: 'Radio', url: 'Adresse directe', jamendo: 'Jamendo', deezer: 'Deezer', itunes: 'Apple Music', openverse: 'Openverse', youtube: 'YouTube', bandcamp: 'Bandcamp', spotify: 'Spotify', soundcloud: 'SoundCloud', mixcloud: 'Mixcloud', hearthis: 'hearthis.at', ccmixter: 'ccMixter', musicbrainz: 'MusicBrainz', unknown: '?' };
export function Badge({ p, id }: { p: Playability; id?: string }) {
  const t = useT(), whole = useStore((s) => !!id && !!s.whole[id]), seek = useStore((s) => s.settings.fullFirst && !s.settings.previews); if (p === 'full' || (seek && whole)) return null;
  // Sans version entière connue d'avance, l'étiquette le dit : elle sera cherchée au clic.
  if (seek && (p === 'preview' || p === 'external')) return <span className="badge find" data-tip={t('MayouWave cherche la version entière au moment de la lecture.')}>{t('À trouver')}</span>;
  return <span className={`badge ${p}`}>{t(PLAY_LABEL[p])}</span>;
}

export function Empty({ title, text, children, icon }: { title: string; text?: string; children?: ReactNode; icon?: ReactNode }) { return <div className="empty">{icon}<h3>{title}</h3>{text && <p>{text}</p>}{children && <div className="row">{children}</div>}</div>; }

/** Menu contextuel, navigable au clavier et toujours contenu dans la fenêtre. */
export function MenuHost() {
  const m = useStore((s) => s.menu);
  useEffect(() => { if (!m) return; const c = () => setState({ menu: null }); window.addEventListener('blur', c); window.addEventListener('resize', c); return () => { window.removeEventListener('blur', c); window.removeEventListener('resize', c); }; }, [m]);
  if (!m) return null;
  return <div className="menu-host" onPointerDown={(e) => { if (e.target === e.currentTarget) setState({ menu: null }); }} onContextMenu={(e) => { e.preventDefault(); setState({ menu: null }); }}><MenuList items={m.items} x={m.x} y={m.y} /></div>;
}
/** Rien ne passe devant le lecteur officiel visible : c'est une règle de YouTube. */
export function player(): DOMRect | null { const e = document.querySelector('.official:not(.away)'); return e ? e.getBoundingClientRect() : null; }
const over = (a: DOMRect, x: number, y: number, w: number, h: number): boolean => x < a.right && x + w > a.left && y < a.bottom && y + h > a.top;
function MenuList({ items, x, y, from }: { items: MenuItem[]; x: number; y: number; from?: DOMRect }) {
  const t = useT(), ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState<{ left: number; top: number; transformOrigin: string } | null>(null), [sub, setSub] = useState<{ i: number; r: DOMRect } | null>(null);
  useLayoutEffect(() => {
    const b = { width: ref.current!.offsetWidth }, W = window.innerWidth, H = window.innerHeight;
    let left = x, top = y;
    if (from) { left = from.right - 4; if (left + b.width > W - 8) left = from.left - b.width + 4; top = from.top - 6; } else if (left + b.width > W - 8) left = Math.max(8, x - b.width);
    const h = ref.current!.offsetHeight; let y0 = Math.max(8, Math.min(top, H - h - 8)); const of = player(); if (of && over(of, left, y0, b.width, h)) { if (of.left - b.width - 8 >= 8) left = of.left - b.width - 8; else if (of.top - h - 8 >= 8) y0 = of.top - h - 8; else if (of.bottom + h + 8 < H) y0 = of.bottom + 8; } setPos({ left, top: y0, transformOrigin: from ? `${left < from.left ? '100%' : '0%'} ${from.top - y0 + 12}px` : `${x - left}px ${y - y0}px` });
    if (!from) ref.current!.querySelector<HTMLElement>('[role=menuitem]:not([disabled])')?.focus();
  }, [x, y, from]);
  const move = (d: number) => { const l = [...ref.current!.querySelectorAll<HTMLElement>(':scope > [role=menuitem]:not([disabled])')], i = l.indexOf(document.activeElement as HTMLElement); l[(i + d + l.length) % l.length]?.focus(); };
  return (
    <>
      <div ref={ref} className="menu" role="menu" style={pos ?? { left: x, top: y, visibility: 'hidden' }} onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); move(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); } else if (e.key === 'Tab') e.preventDefault(); }}>
        {items.map((it, i) => (it.sep ? <hr key={i} /> : (
          <button type="button" role="menuitem" key={i} disabled={it.disabled} className={`${it.danger ? 'danger' : ''} ${sub?.i === i ? 'open' : ''}`} aria-haspopup={it.sub ? 'menu' : undefined}
            onPointerEnter={(e) => setSub(it.sub ? { i, r: e.currentTarget.getBoundingClientRect() } : null)} onKeyDown={(e) => { if (it.sub && (e.key === 'ArrowRight' || e.key === 'Enter')) { e.preventDefault(); setSub({ i, r: e.currentTarget.getBoundingClientRect() }); } }}
            onClick={(e) => { if (it.sub) { setSub({ i, r: e.currentTarget.getBoundingClientRect() }); return; } setState({ menu: null }); it.run?.(); }}>
            <span className="mi">{it.checked ? <Check size={16} /> : it.icon}</span><span className="ml">{t(it.label)}</span>{it.hint && <kbd>{it.hint}</kbd>}{it.sub && <ChevronRight size={14} />}
          </button>
        )))}
      </div>
      {sub && items[sub.i]?.sub && <MenuList key={sub.i} items={items[sub.i]!.sub!} x={0} y={0} from={sub.r} />}
    </>
  );
}

/** Infobulle unique, déléguée au document. */
export function TooltipHost() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number; up: boolean } | null>(null);
  useEffect(() => {
    let timer = 0;
    const show = (e: Event) => { const el = (e.target as HTMLElement).closest?.('[data-tip]') as HTMLElement | null; clearTimeout(timer); setTip(null); if (!el) return; timer = window.setTimeout(() => { if (!el.isConnected) return; const r = el.getBoundingClientRect(), up = r.top > 60; const of = player(), tw = el.dataset['tip']!.length * 8 + 22; if (of && over(of, r.left + r.width / 2 - tw / 2, up ? r.top - 40 : r.bottom, tw, 40)) return; setTip({ text: el.dataset['tip']!, x: Math.max(70, Math.min(innerWidth - 70, r.left + r.width / 2)), y: up ? r.top - 8 : r.bottom + 8, up }); }, 380); };
    const hide = () => { clearTimeout(timer); setTip(null); };
    document.addEventListener('pointerover', show); document.addEventListener('focusin', show); document.addEventListener('pointerdown', hide); document.addEventListener('focusout', hide);
    return () => { clearTimeout(timer); document.removeEventListener('pointerover', show); document.removeEventListener('focusin', show); document.removeEventListener('pointerdown', hide); document.removeEventListener('focusout', hide); };
  }, []);
  return tip && <div className={`tip ${tip.up ? 'up' : ''}`} role="tooltip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>;
}
export function ToastHost() { const ts = useStore((s) => s.toasts), t = useT(); return <div className="toasts" role="status" aria-live="polite">{ts.map((x) => <div key={x.id} className={`toast ${x.kind} ${x.out ? 'out' : ''}`}><span>{t(x.message)}</span>{x.action && <button type="button" onClick={() => { x.action!.run(); setState((s) => ({ toasts: s.toasts.filter((y) => y.id !== x.id) })); }}>{t(x.action.label)}</button>}</div>)}</div>; }

/** Lecture et pause : une seule forme qui se transforme. */
export function PlayGlyph({ on, size = 20 }: { on: boolean; size?: number }) { return <svg className={`glyph ${on ? 'on' : ''}`} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path className="g1" /><path className="g2" /></svg>; }
/** Pochette survolée : elle s'incline vers le pointeur et accroche un reflet. */
export const tilt = {
  onPointerMove: (e: React.PointerEvent<HTMLElement>): void => { if (e.pointerType === 'touch') return; const el = e.currentTarget, r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5; el.style.setProperty('--rx', `${(-y * 11).toFixed(1)}deg`); el.style.setProperty('--ry', `${(x * 13).toFixed(1)}deg`); el.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(0)}%`); el.style.setProperty('--gy', `${((y + 0.5) * 100).toFixed(0)}%`); },
  onPointerLeave: (e: React.PointerEvent<HTMLElement>): void => { for (const k of ['--rx', '--ry']) e.currentTarget.style.setProperty(k, '0deg'); },
};
