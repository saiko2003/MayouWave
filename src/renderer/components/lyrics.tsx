import { memo, useEffect, useRef, useState, type CSSProperties } from 'react';
import { CircleMinus, CirclePlus, Clock, Download, FileUp, ListRestart, MicVocal, Pencil, RefreshCw, Settings2, SquarePen } from 'lucide-react';
import type { LyricLine } from '@shared/types';
import { activeLine } from '@shared/lyrics';
import { act, cmd, openMenu, saveSettings, setState, toast, useStore } from '../lib/store';
import { api } from '../lib/api';
import { position, useFrame } from '../lib/clock';
import { useT } from '../lib/i18n';
import { IconBtn, Spinner } from './ui';
import { useReduced } from './visuals';

export const KIND: Record<string, string> = { word: 'Mot à mot', line: 'Ligne à ligne', plain: 'Sans synchronisation', instrumental: 'Instrumental' };
/** Remplit progressivement les mots. Sans horodatage au mot, la ligne entière s'allume : aucune fausse précision. */
export function paintWords(el: HTMLElement | null, line: LyricLine | undefined, ms: number, karaoke: boolean): void {
  if (!el || !line?.words) return;
  const spans = el.children;
  line.words.forEach((w, i) => { const s = spans[i] as HTMLElement | undefined; if (!s) return; const k = !karaoke ? (ms >= w.start ? 1 : 0) : Math.max(0, Math.min(1, (ms - w.start) / Math.max(1, w.end - w.start))); const v = `${Math.round(k * 100)}%`; if (s.style.getPropertyValue('--k') !== v) s.style.setProperty('--k', v); });
}
const Line = memo(function Line({ l, i, state, onSeek }: { l: LyricLine; i: number; state: 'past' | 'active' | 'next'; onSeek: (i: number) => void }) {
  const blank = !l.text;
  return <p data-l={i} role="button" tabIndex={state === 'active' ? 0 : -1} className={`ll ${state} ${l.agent ?? ''} ${blank ? 'blank' : ''}`} onClick={() => onSeek(i)} onKeyDown={(e) => { if (e.key === 'Enter') onSeek(i); }}>{blank ? <span className="gap"><i /><i /><i /></span> : l.words ? <span className="words">{l.words.map((w, k) => <span key={k}>{w.text}</span>)}</span> : l.text}</p>;
});
export function LyricsView({ big }: { big?: boolean }) {
  const t = useT(), st = useStore((s) => s.lyrics), v = useStore((s) => s.settings.lyricsView), has = useStore((s) => !!s.player.item), live = useStore((s) => s.player.item?.track.live), box = useRef<HTMLDivElement>(null), [cur, setCur] = useState(-1), [free, setFree] = useState(false), reduced = useReduced(), auto = useRef(0);
  const ly = st?.lyrics, synced = ly?.kind === 'word' || ly?.kind === 'line', off = st?.offsetMs ?? 0;
  useEffect(() => { setCur(-1); setFree(false); box.current?.scrollTo({ top: 0 }); }, [st?.trackId, ly?.sourceId]);
  useFrame(() => { if (!synced) return; const ms = position() - off, i = activeLine(ly.lines, ms); if (i !== cur) setCur(i); paintWords(box.current?.querySelector<HTMLElement>(`[data-l="${i}"] .words`) ?? null, ly.lines[i], ms, v.karaoke); }, synced);
  useEffect(() => {
    if (free || !synced) return;
    const b = box.current, el = b?.querySelector<HTMLElement>(`[data-l="${Math.max(0, cur)}"]`);
    if (!b || !el) return;
    auto.current = performance.now() + 900;
    b.scrollTo({ top: el.offsetTop - b.clientHeight * (big ? 0.36 : 0.3), behavior: reduced ? 'auto' : 'smooth' });
  }, [cur, free, synced, big, reduced]);
  if (!has) return <Note text={t('Les paroles du titre en cours s’affichent ici.')} />;
  if (live) return <Note text={t('Pas de paroles pour une radio en direct.')} />;
  if (!st || st.status === 'loading') return <div className="ly-note"><Spinner size={24} /></div>;
  if (st.status === 'error') return <Note text={st.message ?? ''} retry />;
  if (!ly) return <Note text={t('Aucune parole trouvée pour ce titre.')} retry add />;
  if (ly.kind === 'instrumental') return <Note text={t('Morceau instrumental.')} add />;
  const seek = (i: number) => { if (synced) { cmd({ type: 'seek', ms: Math.max(0, ly.lines[i]!.start + off) }); setFree(false); } };
  return <div className="ly-wrap" style={{ '--ls': `${big ? v.size : Math.round(v.size * 0.64)}px`, '--dim': v.contrast, '--lt': `${v.transition}ms`, textAlign: v.align } as CSSProperties}>
    <div ref={box} className={`ly ${synced ? 'synced' : 'plain'}`} onWheel={() => { if (synced) setFree(true); }} onTouchMove={() => setFree(true)}>{ly.lines.map((l, i) => <Line key={i} l={l} i={i} onSeek={seek} state={!synced ? 'active' : i < cur ? 'past' : i === cur ? 'active' : 'next'} />)}<footer>{ly.source}{ly.note && ly.note !== ly.source ? ` · ${ly.note}` : ''}</footer></div>
    {free && synced && <button type="button" className="btn small live-back" onClick={() => setFree(false)}><ListRestart size={15} />{t('Revenir au direct')}</button>}
  </div>;
}
function Note({ text, retry, add }: { text: string; retry?: boolean; add?: boolean }) { const t = useT(); return <div className="ly-note"><MicVocal size={28} /><p>{text}</p><div className="row">{retry && <button type="button" className="btn small ghost" onClick={() => void act(api('lyrics.get', { refresh: true })).then((l) => l && setState({ lyrics: l }))}><RefreshCw size={14} />{t('Chercher à nouveau')}</button>}{(add || retry) && <button type="button" className="btn small ghost" onClick={() => setState({ dialog: { kind: 'lyrics' } })}><SquarePen size={14} />{t('Ajouter mes paroles')}</button>}</div></div>; }
export function LyricsTools() {
  const t = useT(), st = useStore((s) => s.lyrics), off = st?.offsetMs ?? 0, set = (ms: number) => void act(api('lyrics.offset', { ms })), synced = st?.lyrics?.kind === 'word' || st?.lyrics?.kind === 'line';
  if (!st || !['ok', 'none', 'error'].includes(st.status)) return null;
  return <div className="ly-tools">
    <button type="button" className="lt-src" onClick={(e) => openMenu(e, [...st.alternatives.map((a) => ({ label: `${a.label} — ${t(KIND[a.kind]!)}`, checked: a.id === st.lyrics?.sourceId, run: () => void act(api('lyrics.choose', { source: a.id })) })), ...(st.alternatives.length ? [{ label: '', sep: true }] : []),
      { label: 'Chercher à nouveau', icon: <RefreshCw size={16} />, run: () => void act(api('lyrics.get', { refresh: true })).then((l) => l && setState({ lyrics: l })) }, { label: 'Importer un fichier…', icon: <FileUp size={16} />, run: () => void act(api('lyrics.importFile')) }, { label: 'Modifier et synchroniser…', icon: <Pencil size={16} />, run: () => setState({ dialog: { kind: 'lyrics' } }) }, { label: 'Exporter en LRC…', icon: <Download size={16} />, disabled: !st.lyrics?.lines.length, run: () => void act(api('lyrics.export')).then((r) => r && toast('Paroles exportées')) }, ...(st.alternatives.some((a) => a.source === 'Personnel') ? [{ label: 'Supprimer mes paroles', danger: true, run: () => void act(api('lyrics.removePersonal')) }] : [])])}>{st.lyrics ? `${st.lyrics.source} · ${t(KIND[st.lyrics.kind]!)}` : t('Paroles')}</button>
    {synced && <span className="lt-off"><IconBtn label="Paroles plus tôt (50 ms)" className="sm" onClick={() => set(off - 50)}><CircleMinus size={16} /></IconBtn><button type="button" data-tip={t('Remettre le décalage à zéro')} onClick={() => set(0)}><Clock size={13} />{(off / 1000).toFixed(2)} s</button><IconBtn label="Paroles plus tard (50 ms)" className="sm" onClick={() => set(off + 50)}><CirclePlus size={16} /></IconBtn></span>}
    <IconBtn label="Affichage des paroles" className="sm" onClick={(e) => { const v = useStore.getState().settings.lyricsView; openMenu(e, [{ label: 'Taille', sub: [26, 34, 42, 52, 64].map((n) => ({ label: `${n}`, checked: v.size === n, run: () => saveSettings({ lyricsView: { size: n } }) })) }, { label: 'Alignement', sub: (['left', 'center'] as const).map((a) => ({ label: a === 'left' ? 'Gauche' : 'Centre', checked: v.align === a, run: () => saveSettings({ lyricsView: { align: a } }) })) }, { label: 'Transitions', sub: ([[150, 'Rapides'], [420, 'Normales'], [900, 'Lentes']] as const).map(([n, l]) => ({ label: l, checked: v.transition === n, run: () => saveSettings({ lyricsView: { transition: n } }) })) }, { label: 'Lignes voisines', sub: ([[0.2, 'Très discrètes'], [0.35, 'Discrètes'], [0.6, 'Lisibles']] as const).map(([n, l]) => ({ label: l, checked: v.contrast === n, run: () => saveSettings({ lyricsView: { contrast: n } }) })) }, { label: 'Mode karaoké', checked: v.karaoke, run: () => saveSettings({ lyricsView: { karaoke: !v.karaoke } }) }]); }}><Settings2 size={16} /></IconBtn>
  </div>;
}
export const LyricsPane = () => <div className="ly-pane"><LyricsTools /><LyricsView /></div>;
