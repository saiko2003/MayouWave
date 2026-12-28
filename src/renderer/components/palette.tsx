import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Clock, CornerDownLeft, Disc3, Search, Sparkles, Zap } from 'lucide-react';
import type { SearchHint } from '@shared/types';
import { SCENES } from '@shared/types';
import { WIDGET, WIDGET_STYLES } from '@shared/widget';
import { fold, queryScore } from '@shared/text';
import { act, cmd, getState, go, playList, saveSettings, setFullscreen, setState, toast, useStore, type Page } from '../lib/store';
import { api } from '../lib/api';
import { commands, LABELS } from '../lib/keys';
import { t as tr, useT } from '../lib/i18n';
import { PROFILES, SCENE_NAMES } from '../gfx/looks';
import { Art } from './ui';

interface Cmd { label: string; /** Autres mots pour la même action. */ also?: string; hint?: string; group: string; run: () => void; icon?: ReactNode; raw?: boolean }
const show = (page: Page): void => { setFullscreen(false); go(page); };
function build(): Cmd[] {
  const s = getState(), nav = (label: string, page: Page): Cmd => ({ label, group: 'Aller à', run: () => show(page), icon: <ArrowRight size={16} /> }), a = (label: string, run: () => void, group = 'Action'): Cmd => ({ label, group, run, icon: <Zap size={16} /> });
  return [
    ...Object.entries(LABELS).filter(([k]) => k !== 'palette').map(([k, l]): Cmd => ({ ...a(l, commands[k]!), hint: s.settings.shortcuts[k] ?? '' })),
    nav('Accueil', { page: 'home' }), nav('Bibliothèque', { page: 'library' }), nav('Titres likés', { page: 'likes' }), nav('Statistiques', { page: 'stats' }), nav('Historique', { page: 'history' }), nav('Titres en double', { page: 'duplicates' }), nav('Studio visuel', { page: 'visuals' }), nav('Importer une playlist', { page: 'import' }), nav('Salons', { page: 'rooms' }), nav('Profil', { page: 'profile' }),
    ...([['sources', 'Sources et clés'], ['widget', 'Widget Pulse'], ['look', 'Apparence'], ['keys', 'Raccourcis'], ['privacy', 'Confidentialité']] as const).map(([id, l]) => ({ ...nav(l, { page: 'settings', id }), group: 'Réglages' })),
    ...s.scenes.map((x): Cmd => ({ label: x.name, group: 'Profil', run: () => void act(api('scenes.apply', { id: x.id })), icon: <Sparkles size={16} /> })),
    ...SCENES.map((k): Cmd => ({ label: SCENE_NAMES[k][0], group: 'Effet plein écran', raw: true, icon: <Sparkles size={16} />, run: () => { saveSettings({ fullscreen: { scene: k } }); setFullscreen(true); } })), ...WIDGET_STYLES.map((k): Cmd => ({ label: `Widget ${WIDGET[k].name}`, group: 'Widget', raw: true, icon: <Sparkles size={16} />, run: () => { saveSettings({ widget: { style: k } }); void api('widget.toggle', { show: true }); } })),
    ...(Object.keys(PROFILES) as (keyof typeof PROFILES)[]).map((k): Cmd => ({ ...a(`Rendu ${PROFILES[k].label}`, () => saveSettings({ gfx: k }), 'Moteur graphique'), raw: true })), ...s.settings.themes.map((x): Cmd => ({ label: x.name, group: 'Thème', raw: true, icon: <i className="dotc" style={{ background: x.accent }} />, run: () => saveSettings({ themeId: x.id }) })),
    a('Lancer ma vague', () => void act(api('wave.start'))), { ...a('Studio son', () => setState({ dialog: { kind: 'eq' } })), also: 'egaliseur equalizer son et effets basses bass boost reverb' }, { ...a('Minuteur de sommeil', () => setState({ dialog: { kind: 'sleep' } })), also: 'minuterie dormir arret programme sleep timer' }, { ...a('Mes goûts', () => setState({ dialog: { kind: 'taste' } })), also: 'gouts preferences artistes favoris taste' }, a('Paroles flottantes', () => void act(api('lyricsWindow.toggle', {}))), a('Afficher sur le second écran', () => void act(api('stage.toggle', {}))), a('Nouvelle playlist', () => setState({ dialog: { kind: 'playlist' } })), a('Playlist intelligente', () => setState({ dialog: { kind: 'smart' } })), a('Ajouter un dossier de musique', () => void act(api('library.pick', { kind: 'folder' }))), a('Récapitulatif de l’année', () => setState({ dialog: { kind: 'recap', year: new Date().getFullYear() } })),
    a('Slowed + Reverb', () => void act(api('fx.preset', { id: 'slowed' }))), a('Nightcore', () => void act(api('fx.preset', { id: 'nightcore' }))), a('Son d’origine', () => void act(api('fx.preset', { id: 'none' }))),
    a('Écoute privée', () => { saveSettings({ privateSession: !s.settings.privateSession }); toast(s.settings.privateSession ? 'Écoute privée désactivée' : 'Écoute privée activée'); }), a('Mode streamer', () => { saveSettings({ streamer: !s.settings.streamer }); toast(s.settings.streamer ? 'Mode streamer désactivé' : 'Mode streamer activé'); }), a('Vider la file', () => void act(api('queue.clear', { what: 'all' }))), ...[0.75, 1, 1.25, 1.5].map((r) => a(`Vitesse × ${r}`, () => cmd({ type: 'rate', rate: r }))), a('Quitter MayouWave', () => void api('app.quit')),
  ];
}
export function Palette() { const open = useStore((s) => s.palette); return open ? <Inner /> : null; }
/** Une seule entrée pour tout : commandes, réglages, effets, bibliothèque et catalogues. */
function Inner() {
  const t = useT(), [q, setQ] = useState(''), [i, setI] = useState(0), all = useMemo(build, []), [hits, setHits] = useState<SearchHint[]>([]), streamer = useStore((s) => s.settings.streamer), playlists = useStore((s) => s.playlists), seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current; if (!q.trim()) { setHits([]); return; }
    const x = setTimeout(() => void api('search.suggest', { query: q, online: false }).then((r) => { if (n === seq.current) setHits(r); }), 40), y = setTimeout(() => void api('search.suggest', { query: q, online: true }).then((r) => { if (n === seq.current) setHits(r); }).catch(() => {}), 260);
    return () => { clearTimeout(x); clearTimeout(y); };
  }, [q]);
  const search = (text: string): void => { setState({ query: text }); show({ page: 'search' }); };
  const l = useMemo((): Cmd[] => {
    const f = fold(q); if (!f) return [...(playlists.slice(0, 4).map((p): Cmd => ({ label: p.name, group: 'Playlist', raw: true, icon: <Art url={p.cover ?? p.covers[0]} title={p.name} size={28} />, run: () => show({ page: 'playlist', id: p.id }) }))), ...all].slice(0, 40);
    const cmds = all.map((c) => ({ c, s: fold(tr(c.label)).startsWith(f) ? 3 : fold(tr(c.label)).includes(f) || (f.length > 2 && c.also?.includes(f)) ? 2 : queryScore(q, tr(c.label), tr(c.group)) })).filter((x) => x.s > 0.66).sort((a, b) => b.s - a.s);
    const found = hits.filter((h) => !(streamer && h.kind === 'history')).map((h): Cmd => ({ label: h.text, hint: h.sub ?? '', raw: true, group: { track: 'Titre', artist: 'Artiste', album: 'Album', playlist: 'Playlist', history: 'Déjà cherché' }[h.kind as string] ?? 'Résultat', icon: h.kind === 'history' ? <Clock size={16} /> : h.artwork !== undefined ? <Art url={h.artwork} title={h.text} size={28} round={h.kind === 'artist'} /> : <Disc3 size={16} />, run: () => { if (h.kind === 'playlist' && h.key) show({ page: 'playlist', id: h.key }); else if (h.kind === 'artist' && h.key) show({ page: 'artist', id: h.key }); else if (h.track) playList([h.track], 0, { kind: 'search', id: h.track.id, name: h.text }); else search(h.sub ? `${h.text} ${h.sub}` : h.text); } }));
    const top = cmds.filter((x) => x.s >= 2).slice(0, 5).map((x) => x.c), rest = cmds.filter((x) => !top.includes(x.c)).map((x) => x.c);
    return [...top, ...found, { label: t('Chercher « {q} » partout', { q: q.trim() }), group: 'Recherche', raw: true, icon: <Search size={16} />, run: () => search(q.trim()) }, ...rest].slice(0, 40);
  }, [q, all, hits, playlists, streamer]);
  const run = (c?: Cmd): void => { if (!c) return; setState({ palette: false }); setTimeout(c.run); }, sel = Math.min(i, l.length - 1);
  return <div className="modal-host top" onPointerDown={(e) => { if (e.target === e.currentTarget) setState({ palette: false }); }}><div className="palette" role="dialog" aria-label={t('Palette universelle')}><label><Search size={19} /><input autoFocus value={q} placeholder={t('Un titre, une commande, un réglage, un effet…')} aria-label={t('Palette universelle')} role="combobox" aria-expanded aria-controls="cmds" aria-activedescendant={`cmd-${sel}`} onChange={(e) => { setQ(e.target.value); setI(0); }} onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = (sel + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % (l.length || 1); setI(n); document.getElementById(`cmd-${n}`)?.scrollIntoView({ block: 'nearest' }); } if (e.key === 'Enter') { e.preventDefault(); run(l[sel]); } }} /></label>
    <ul id="cmds" role="listbox">{l.map((c, k) => <li key={`${c.group}|${c.label}|${c.hint ?? ''}|${k}`} id={`cmd-${k}`} role="option" aria-selected={k === sel} onPointerMove={() => setI(k)} onClick={() => run(c)}><span className="ic">{c.icon}</span><span className="nm">{c.raw ? c.label : t(c.label)}</span><small>{t(c.group)}</small>{c.hint && (/^(Ctrl|Alt|Shift|F\d|Space)/.test(c.hint) ? <kbd>{c.hint}</kbd> : <em>{c.hint}</em>)}{k === sel && <CornerDownLeft size={14} />}</li>)}</ul></div></div>;
}
