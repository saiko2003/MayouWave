import { useEffect, useMemo, useRef, useState } from 'react';
import { Trash2, Undo2 } from 'lucide-react';
import { EQ_FREQS, EQ_PRESETS } from '@shared/engine';
import type { AudioFx } from '@shared/types';
import { act, cmd, saveSettings, setState, useStore } from '../lib/store';
import { api } from '../lib/api';
import { useFrame } from '../lib/clock';
import { useT } from '../lib/i18n';
import { activeTheme } from '../gfx/looks';
import { fit, levels, useAnalysed, useLevels, useReduced } from './visuals';
import { IconBtn, Seg, Slider, Switch } from './ui';

const db = (v: number): string => `${v > 0 ? '+' : ''}${v.toFixed(v % 1 ? 1 : 0)} dB`, LO = 24, HI = 20000, X = (f: number): number => Math.log(f / LO) / Math.log(HI / LO), Y = (g: number): number => 0.5 - g / 32;
/** Réponse réelle des filtres du moteur, calculée avec les mêmes cellules. */
let off: OfflineAudioContext | null = null;
function response(bands: number[], bass: number): number[] {
  off ??= new OfflineAudioContext(1, 1, 48000); const n = 220, hz = Float32Array.from({ length: n }, (_, i) => LO * (HI / LO) ** (i / (n - 1))), mag = new Float32Array(n), ph = new Float32Array(n), out = Array<number>(n).fill(0);
  const add = (type: BiquadFilterType, f: number, g: number, q: number): void => { const b = off!.createBiquadFilter(); b.type = type; b.frequency.value = f; b.gain.value = g; b.Q.value = q; b.getFrequencyResponse(hz, mag, ph); for (let i = 0; i < n; i++) out[i]! += 20 * Math.log10(mag[i]!); };
  EQ_FREQS.forEach((f, i) => { if (bands[i]) add(i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking', f, bands[i]!, 1.1); }); if (bass > 0) add('lowshelf', 95, bass, 1);
  return out;
}
function Curve() {
  const t = useT(), s = useStore((x) => x.settings), ref = useRef<HTMLCanvasElement>(null), box = useRef<HTMLDivElement>(null), [drag, setDrag] = useState<number | null>(null), live = useAnalysed(), red = useReduced(), eased = useRef<number[]>([]), sp = useRef<number[]>(Array(48).fill(0)), want = useMemo(() => response(s.eqEnabled ? s.eqBands : s.eqBands.map(() => 0), s.fx.bass), [s.eqBands, s.eqEnabled, s.fx.bass]), th = activeTheme(s)!;
  useLevels(live && !red);
  const paint = (): void => {
    const c = ref.current; if (!c || !c.clientWidth) return; const g = fit(c), W = c.clientWidth, H = c.clientHeight, e = eased.current;
    g.strokeStyle = 'rgba(245,241,255,.07)'; g.lineWidth = 1; for (const d of [-12, -6, 0, 6, 12]) { g.beginPath(); g.moveTo(0, Y(d) * H); g.lineTo(W, Y(d) * H); g.stroke(); }
    // Le spectre réel, derrière la courbe.
    g.beginPath(); g.moveTo(0, H); let px = 0, py = H; for (let i = 0; i < 48; i++) { const v = live ? levels.v.bands[i] ?? 0 : 0; sp.current[i]! += (v - sp.current[i]!) * 0.25; const a = sp.current, sm = (a[Math.max(0, i - 1)]! + a[i]! * 2 + a[Math.min(47, i + 1)]!) / 4, x = X(35 * (15000 / 35) ** ((i + 0.5) / 48)) * W, y = H - sm * H * 0.86; g.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2); px = x; py = y; } g.quadraticCurveTo(px, py, W, H); g.closePath(); const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, `${th.accent}cc`); gr.addColorStop(1, `${th.accent}10`); g.fillStyle = gr; g.fill();
    g.beginPath(); want.forEach((v, i) => { e[i] = e[i] == null || red ? v : e[i]! + (v - e[i]!) * 0.22; const x = (i / (want.length - 1)) * W, y = Y(e[i]!) * H; if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.strokeStyle = s.eqEnabled || s.fx.bass ? th.highlight : 'rgba(245,241,255,.35)'; g.lineWidth = 2.5; g.lineJoin = 'round'; g.shadowColor = th.highlight; g.shadowBlur = s.eqEnabled ? 14 : 0; g.stroke(); g.shadowBlur = 0;
  };
  useFrame(paint, !red, 60); useEffect(() => { if (red) paint(); });
  const set = (i: number, v: number): void => saveSettings({ eqEnabled: true, eqPreset: '', eqBands: s.eqBands.map((x, k) => (k === i ? Math.max(-12, Math.min(12, Math.round(v * 2) / 2)) : x)) });
  const at = (e: React.PointerEvent): number => { const r = box.current!.getBoundingClientRect(); return (0.5 - (e.clientY - r.top) / r.height) * 32; };
  return <div className={`curve ${s.eqEnabled ? '' : 'off'}`} ref={box}><canvas ref={ref} aria-hidden />{EQ_FREQS.map((f, i) => <button type="button" key={f} className={`node ${drag === i ? 'drag' : ''}`} role="slider" aria-label={`${f} Hz`} aria-valuemin={-12} aria-valuemax={12} aria-valuenow={s.eqBands[i]!} aria-valuetext={db(s.eqBands[i]!)} style={{ left: `${X(f) * 100}%`, top: `${Y(s.eqBands[i]!) * 100}%` }}
    onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(i); }} onPointerMove={(e) => { if (drag === i) set(i, at(e)); }} onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)} onDoubleClick={() => set(i, 0)} onKeyDown={(e) => { const d = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 0.5 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -0.5 : 0; if (d) { e.preventDefault(); e.stopPropagation(); set(i, s.eqBands[i]! + d); } }}><i /><output>{db(s.eqBands[i]!)}</output><small>{f < 1000 ? f : `${f / 1000}k`}</small></button>)}<span className="sr">{t('Glisse un point pour façonner le son')}</span></div>;
}
const Knob = ({ l, v, max, min = 0, step, f, set, hint }: { l: string; v: number; max: number; min?: number; step: number; f: (v: number) => string; set: (v: number) => void; hint?: string }) => { const t = useT(); return <div className="opt"><span>{t(l)}{hint && <small>{t(hint)}</small>}</span><Slider label={t(l)} min={min} max={max} step={step} value={v} format={f} onChange={set} /><span className="val">{f(v)}</span></div>; };
/** Studio son : courbe dessinée à la main, couleurs et espace. L'original reste intact. */
export function Sound() {
  const t = useT(), s = useStore((x) => x.settings), p = useStore((x) => x.player), custom = Object.fromEntries(s.eqCustom.map((c) => [c.name, c])), all = { ...EQ_PRESETS, ...custom }, fx = (v: Partial<AudioFx>): void => saveSettings({ fx: { ...v, preset: 'custom' } }), pct = (v: number): string => `${Math.round(v * 100)} %`;
  const curved = !!p.official;
  return <div className="sound">{curved && <p className="notice">{t('Le lecteur officiel joue ce titre : son signal n’est pas modifiable. Les réglages s’appliquent aux autres sources.')}</p>}
    <div className="row"><Switch label={t('Égaliseur')} on={s.eqEnabled} onChange={(eqEnabled) => saveSettings({ eqEnabled })} /><div className="presets">{Object.keys(all).map((k) => <button type="button" key={k} className={`chip ${s.eqEnabled && s.eqPreset === k ? 'on' : ''}`} onClick={() => saveSettings({ eqEnabled: true, eqPreset: k, eqPreamp: all[k]!.preamp, eqBands: all[k]!.bands })}>{t(k)}</button>)}</div><button type="button" className="btn small ghost" onClick={() => setState({ dialog: { kind: 'text', title: 'Enregistrer le profil', label: 'Nom', value: '', action: 'Enregistrer', run: (name) => { saveSettings({ eqCustom: [...s.eqCustom.filter((c) => c.name !== name), { name, preamp: s.eqPreamp, bands: s.eqBands }], eqPreset: name }); setState({ dialog: { kind: 'eq' } }); } } })}>{t('Enregistrer')}</button>{custom[s.eqPreset] && <IconBtn label="Supprimer le profil" className="sm" onClick={() => saveSettings({ eqCustom: s.eqCustom.filter((c) => c.name !== s.eqPreset), eqPreset: '' })}><Trash2 size={16} /></IconBtn>}<IconBtn label="Remettre à plat" className="sm" onClick={() => saveSettings({ eqPreset: 'Plat', eqPreamp: 0, eqBands: EQ_PRESETS['Plat']!.bands })}><Undo2 size={16} /></IconBtn></div>
    <Curve />
    <div className="fx-pick" role="radiogroup" aria-label={t('Effets d’écoute')}>{([['none', 'Original', 'Le titre tel qu’il a été enregistré'], ['slowed', 'Slowed + Reverb', 'Plus lent, plus grave, dans une grande pièce'], ['nightcore', 'Nightcore', 'Plus rapide et plus aigu']] as const).map(([id, l, h]) => <button type="button" key={id} role="radio" aria-checked={s.fx.preset === id} className={s.fx.preset === id ? 'on' : ''} onClick={() => void act(api('fx.preset', { id }))}><b>{t(l)}</b><small>{t(h)}</small></button>)}</div>
    <div className="two"><div><Knob l="Basses" v={s.fx.bass} max={12} step={0.5} f={db} set={(bass) => fx({ bass })} /><Knob l="Vitesse" v={p.rate} min={0.5} max={2} step={0.01} f={(v) => `× ${v.toFixed(2)}`} set={(rate) => cmd({ type: 'rate', rate })} /><Knob l="Hauteur" v={s.fx.pitch} min={-12} max={12} step={1} f={(v) => `${v > 0 ? '+' : ''}${v} dt`} set={(pitch) => fx({ pitch })} /><div className="opt"><span>{t('La vitesse garde la hauteur')}</span><Switch label={t('La vitesse garde la hauteur')} on={s.preservePitch} onChange={(preservePitch) => saveSettings({ preservePitch, fx: { preset: 'custom' } })} /></div></div>
      <div><Knob l="Réverbération" v={s.fx.reverb} max={1} step={0.02} f={pct} set={(reverb) => fx({ reverb })} /><Knob l="Taille de la pièce" v={s.fx.room} max={1} step={0.1} f={pct} set={(room) => fx({ room })} /><div className="opt"><span>{t('Espace')}</span><Seg label={t('Espace')} value={s.fx.spatial} onChange={(spatial) => fx({ spatial })} options={[['off', 'Stéréo'], ['wide', 'Large'], ['orbit', 'Orbite']]} /></div><Knob l="Balance" v={s.balance} min={-1} max={1} step={0.05} f={(v) => (v === 0 ? t('Centre') : `${t(v < 0 ? 'G' : 'D')} ${Math.round(Math.abs(v) * 100)}`)} set={(balance) => saveSettings({ balance })} /></div></div>
    <div className="two"><Knob l="Préampli" v={s.eqPreamp} min={-15} max={6} step={0.5} f={db} set={(eqPreamp) => saveSettings({ eqEnabled: true, eqPreset: '', eqPreamp })} /><div className="opt"><span>{t('Limiteur')}<small>{t('Évite la saturation quand on pousse le son')}</small></span><Switch label={t('Limiteur')} on={s.limiter} onChange={(limiter) => saveSettings({ limiter })} /></div></div></div>;
}
