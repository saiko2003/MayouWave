import { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import type { SceneId, Stats } from '@shared/types';
import { formatLong } from '@shared/text';
import { act, getState, setState, toast, useStore } from '../lib/store';
import { api } from '../lib/api';
import { useT } from '../lib/i18n';
import { Art, IconBtn } from './ui';
import { useReduced, Visual } from './visuals';

type T = (x: string, v?: Record<string, string | number>) => string;
const SCENES: SceneId[] = ['nebula', 'dust', 'saiko', 'eclipse', 'aurora'];
function Count({ to }: { to: number }) { const ref = useRef<HTMLSpanElement>(null), red = useReduced(); useEffect(() => { const t0 = performance.now(); let id = 0; const f = (n: number): void => { const u = red ? 1 : Math.min(1, (n - t0) / 1300), k = 1 - (1 - u) ** 4; if (ref.current) ref.current.textContent = Math.round(to * k).toLocaleString(getState().settings.language); if (u < 1) id = requestAnimationFrame(f); }; f(t0); return () => cancelAnimationFrame(id); }, [to, red]); return <span ref={ref} />; }
/** Récapitulatif raconté en cinq tableaux, dessiné par le moteur visuel, puis exportable en image. */
export function Recap({ year, month }: { year: number; month?: number | undefined }) {
  const t = useT(), [s, setS] = useState<Stats | null>(null), [i, setI] = useState(0), busy = useRef(false), lang = useStore((x) => x.settings.language), close = (): void => setState({ dialog: null }), name = month ? new Date(year, month - 1, 1).toLocaleDateString(lang, { month: 'long', year: 'numeric' }) : String(year);
  useEffect(() => { void act(api('stats.get', { range: 'all', year, ...(month ? { month } : {}) })).then((r) => { if (!r?.plays) { toast('Pas encore assez d’écoutes sur cette période.', 'error'); close(); } else setS(r); }); }, [year, month]);
  useEffect(() => { const k = (e: KeyboardEvent): void => { if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); setI((x) => Math.min(4, x + 1)); } if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1)); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  if (!s) return null;
  const save = async (): Promise<void> => { if (busy.current) return; busy.current = true; try { const png = await drawRecap(s, name, t); if (await act(api('stats.export', { png }))) toast('Récapitulatif enregistré'); } finally { busy.current = false; } };
  const top = s.topTracks[0], hour = s.hours.indexOf(Math.max(...s.hours)), day = [...s.days].sort((a, b) => b.ms - a.ms)[0];
  const view = [
    <><p>{t('Ta musique, {p}', { p: name })}</p><h2><Count to={Math.round(s.listenedMs / 60000)} /></h2><p>{t('minutes écoutées, vraiment écoutées')}</p></>,
    <><p>{t('{n} titres différents, mais un surtout', { n: s.tracks })}</p>{top && <><Art url={top.track.artwork} title={top.track.title} size={230} /><h2 className="md">{top.track.title}</h2><p>{top.track.artist} · {formatLong(top.ms)}</p></>}</>,
    <><p>{t('Ils t’ont accompagné')}</p><ol className="rc-l">{s.topArtists.slice(0, 5).map((a, k) => <li key={a.name} style={{ animationDelay: `${k * 90}ms` }}><Art url={a.artwork} title={a.name} size={52} round /><b>{a.name}</b><small>{formatLong(a.ms)}</small></li>)}</ol></>,
    <><p>{t('Ton heure')}</p><h2>{hour} h</h2><p>{t(hour < 5 || hour > 21 ? 'Tu écoutes comme un chat : la nuit.' : hour < 12 ? 'Tu démarres la journée en musique.' : 'L’après-midi t’appartient.')}{day && ` ${t('Ton plus grand jour : le {d}.', { d: new Date(`${day.day}T12:00`).toLocaleDateString(lang, { day: 'numeric', month: 'long' }) })}`}</p></>,
    <><p>{name}</p><h2 className="md">{t('À garder, ou à montrer')}</h2><button type="button" className="btn primary" onClick={(e) => { e.stopPropagation(); void save(); }}><Download size={16} />{t('Enregistrer l’image')}</button></>,
  ][i];
  return <div className="recap" role="dialog" aria-label={t('Récapitulatif {y}', { y: name })} onClick={() => setI((x) => Math.min(4, x + 1))}><img className="rc-bg" src={`/scenes/${SCENES[i]}.webp`} alt="" /><Visual id={SCENES[i]!} className="rc-bg" pointer /><div className="rc-bars">{SCENES.map((_, k) => <button type="button" key={k} aria-label={`${k + 1} / 5`} className={k <= i ? 'on' : ''} onClick={(e) => { e.stopPropagation(); setI(k); }} />)}</div><IconBtn label="Fermer" className="solid" onClick={(e) => { e.stopPropagation(); close(); }}><X size={18} /></IconBtn><div className={`rc-c ${i === 3 ? 'rc-hour' : ''}`} key={i}>{view}</div></div>;
}
async function drawRecap(s: Stats, name: string, t: T): Promise<string> {
  const W = 1080, H = 1920, c = document.createElement('canvas'); c.width = W; c.height = H; await document.fonts.load('700 40px "Geologica Variable"');
  const g = c.getContext('2d')!, img = (src: string) => new Promise<HTMLImageElement | null>((r) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
  g.fillStyle = '#07050D'; g.fillRect(0, 0, W, H); const sky = await img('/scenes/nebula.webp'); if (sky) { g.globalAlpha = 0.95; g.drawImage(sky, -420, 0, 1920, 1200); g.globalAlpha = 1; } const v = g.createLinearGradient(0, 0, 0, 1200); v.addColorStop(0, '#07050D55'); v.addColorStop(0.42, '#07050DB0'); v.addColorStop(1, '#07050D'); g.fillStyle = v; g.fillRect(0, 0, W, H);
  const text = (x: string, px: number, X: number, Y: number, w = 640, col = '#F5F1FF', max = W - X - 80): void => { g.font = `${w} ${px}px "Geologica Variable", sans-serif`; g.fillStyle = col; let y = x; while (y.length > 1 && g.measureText(y).width > max) y = `${y.slice(0, -2)}…`; g.fillText(y, X, Y); };
  const logo = await img('/logo.webp'); if (logo) g.drawImage(logo, 74, 78, 120, 120 * (logo.height / logo.width));
  text(`MayouWave · ${name}`, 42, 220, 156, 500, '#D1A5FF'); text(formatLong(s.listenedMs), 156, 72, 430, 800); text(t('de musique, {n} titre{s} et {a} artistes', { n: s.tracks, a: s.artists }), 40, 80, 500, 420, '#CFC4E0'); text(t('Mes titres'), 54, 80, 660, 700);
  let y = 710;
  for (const [i, x] of s.topTracks.slice(0, 5).entries()) { const a = x.track.artwork && (await img(x.track.artwork)); g.save(); g.beginPath(); g.roundRect(80, y, 120, 120, 26); g.clip(); if (a) { const k = Math.min(a.width, a.height); g.drawImage(a, (a.width - k) / 2, (a.height - k) / 2, k, k, 80, y, 120, 120); } else { g.fillStyle = '#5B16A8'; g.fillRect(80, y, 120, 120); text(String(i + 1), 60, 122, y + 82, 800); } g.restore(); text(x.track.title, 42, 230, y + 54, 600); text(x.track.artist, 32, 230, y + 100, 400, '#A99DBD'); y += 146; }
  y += 70; text(t('Mes artistes'), 54, 80, y, 700); y += 70;
  for (const [i, a] of s.topArtists.slice(0, 5).entries()) { text(String(i + 1), 40, 80, y, 700, '#22F5FF'); text(a.name, 42, 140, y, 560, '#F5F1FF', 600); g.font = '420 32px "Geologica Variable"'; const l = formatLong(a.ms); text(l, 32, W - 80 - g.measureText(l).width, y, 420, '#A99DBD', 400); y += 66; }
  return c.toDataURL('image/png');
}
