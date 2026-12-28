import '@fontsource-variable/geologica/full.css';
import '../renderer/base.css';
import './lyrics.css';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { Lock, LockOpen, Minus, Pin, PinOff, Plus, X } from 'lucide-react';
import type { Settings } from '@shared/types';
import { activeLine } from '@shared/lyrics';
import { cmd, init, saveSettings, useStore } from '../renderer/lib/store';
import { api } from '../renderer/lib/api';
import { position, useFrame } from '../renderer/lib/clock';
import { useT } from '../renderer/lib/i18n';
import { levels, useAnalysed, useLevels, useReduced } from '../renderer/components/visuals';
import { paintWords } from '../renderer/components/lyrics';

const set = (lyricsWindow: Partial<Settings['lyricsWindow']>) => saveSettings({ lyricsWindow });
/** Un halo discret suit les basses derrière le texte. */
function useLevelGlow(on: boolean) { const ref = useRef<HTMLElement>(null), an = useAnalysed(), red = useReduced(), v = useRef(0); useLevels(on && an && !red); useFrame(() => { v.current += ((on && an ? levels.v.bass : 0) - v.current) * 0.18; ref.current?.style.setProperty('--b', v.current.toFixed(3)); }, on && an && !red, 30); return ref; }
function Floating() {
  const t = useT(), s = useStore((x) => x.settings.lyricsWindow), kar = useStore((x) => x.settings.lyricsView.karaoke), st = useStore((x) => x.lyrics), tr = useStore((x) => x.player.item?.track), playing = useStore((x) => x.player.status === 'playing'), box = useRef<HTMLDivElement>(null), [cur, setCur] = useState(-1), ly = st?.lyrics, synced = ly?.kind === 'word' || ly?.kind === 'line', off = st?.offsetMs ?? 0;
  useEffect(() => setCur(-1), [st?.trackId]);
  const upd = () => { if (!ly || !synced) return; const ms = position() - off, i = activeLine(ly.lines, ms); if (i !== cur) setCur(i); paintWords(box.current?.querySelector<HTMLElement>('.f1 .words') ?? null, ly.lines[i], ms, kar); };
  useFrame(upd, synced && playing, 60); useEffect(upd);
  const l = synced ? ly.lines[cur] : undefined, n = synced ? ly.lines.slice(cur + 1).find((x) => x.text) : undefined;
  const gl = useLevelGlow(playing && s.bg > 0), css = { '--tx': s.color, fontFamily: `"${s.font}", "Geologica Variable", sans-serif`, fontSize: s.size, '--st': `${s.stroke}px`, '--sc': s.strokeColor, background: `rgb(7 5 13 / ${s.bg})` } as CSSProperties;
  return <div className={`fl ${s.locked ? 'locked' : ''}`} style={css}><i ref={gl} className="halo" aria-hidden />
    <div className="tools">{([[s.locked ? 'Déverrouiller' : 'Verrouiller', s.locked ? <Lock key="a" size={15} /> : <LockOpen key="a" size={15} />, () => set({ locked: !s.locked })], ['Toujours au-dessus', s.alwaysOnTop ? <Pin key="b" size={15} /> : <PinOff key="b" size={15} />, () => set({ alwaysOnTop: !s.alwaysOnTop })], ['Réduire le texte', <Minus key="c" size={15} />, () => set({ size: Math.max(18, s.size - 4) })], ['Agrandir le texte', <Plus key="d" size={15} />, () => set({ size: Math.min(96, s.size + 4) })], ['Fermer', <X key="e" size={15} />, () => void api('lyricsWindow.toggle', { show: false })]] as const).map(([label, icon, run]) => <button type="button" key={label} title={t(label)} aria-label={t(label)} onClick={run}>{icon}</button>)}</div>
    <div ref={box} className="fl-t">{!tr ? <p className="f2">{t('Rien en lecture')}</p> : synced ? <><p key={cur} className="f1 active" data-text={l?.text} onDoubleClick={() => cmd({ type: 'toggle' })}>{l?.words ? <span className="words">{l.words.map((w, k) => <span key={k}>{w.text}</span>)}</span> : l?.text || '♪'}</p><p className="f2">{n?.text}</p></> : <><p className="f1">{tr.title}</p><p className="f2">{tr.artist}</p></>}</div></div>;
}
function App() { return useStore((s) => s.ready) ? <Floating /> : null; }
void init(false);
createRoot(document.getElementById('root')!).render(<App />);
