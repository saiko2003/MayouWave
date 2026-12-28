import '@fontsource-variable/geologica/full.css';
import './styles.css';
import { Component, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { FolderDown } from 'lucide-react';
import { act, go, init, scroller, toast, useStore, rightTab } from './lib/store';
import { api, on } from './lib/api';
import { useShortcuts, commands } from './lib/keys';
import { t, useT } from './lib/i18n';
import { glow, usePalette } from './lib/color';
import { MenuHost, Spinner, ToastHost, TooltipHost } from './components/ui';
import { PlayerBar, RightPanel, Sidebar, TopBar } from './components/shell';
import { DialogHost } from './components/dialogs';
import { Palette } from './components/palette';
import { Fullscreen } from './components/fullscreen';
import { Home } from './pages/home';
import { SearchPage } from './pages/search';
import { AlbumPage, ArtistPage, HistoryPage, LibraryPage, LikesPage, MixPage, PlaylistPage } from './pages/lists';
import { ImportPage } from './pages/import';
import { StatsPage } from './pages/stats';
import { SettingsPage } from './pages/settings';
import { VisualsPage } from './pages/visuals';
import { DuplicatesPage } from './pages/duplicates';
import { ExplorePage, OfficialFrame } from './components/official';
import { Visual } from './components/visuals';
import { PROFILES } from './gfx/looks';
import { ReactionLayer, RoomsPage } from './pages/rooms';
import { ProfilePage } from './pages/profile';

function Content() {
  const p = useStore((s) => s.stack[s.at]!.p);
  switch (p.page) {
    case 'home': return <Home />; case 'search': return <SearchPage />; case 'library': return <LibraryPage tab={p.tab ?? 'titles'} />; case 'likes': return <LikesPage />; case 'playlist': return <PlaylistPage id={p.id} key={p.id} />; case 'album': return <AlbumPage id={p.id} key={p.id} />; case 'artist': return <ArtistPage id={p.id} key={p.id} />;
    case 'settings': return <SettingsPage section={p.id} />; case 'stats': return <StatsPage />; case 'history': return <HistoryPage />; case 'import': return <ImportPage id={p.id} />; case 'rooms': return <RoomsPage code={p.id} />; case 'profile': return <ProfilePage id={p.id} />; case 'mix': return <MixPage id={p.id} key={p.id} />; case 'explore': return <ExplorePage q={p.q} site={p.site} want={p.for} key={`${p.q}|${p.for?.id}`} />; case 'duplicates': return <DuplicatesPage />; case 'visuals': return <VisualsPage id={p.id} />;
  }
}
/** Une page qui échoue ne coupe jamais le lecteur. */
class Guard extends Component<{ children: ReactNode; k: string }, { e: Error | null }> {
  override state: { e: Error | null } = { e: null };
  static getDerivedStateFromError(e: Error) { return { e }; }
  override componentDidUpdate(p: { k: string }) { if (p.k !== this.props.k && this.state.e) this.setState({ e: null }); }
  override componentDidCatch(e: Error) { console.error(e); }
  override render() { return this.state.e ? <div className="empty"><h3>{t('Cette page a rencontré un problème.')}</h3><p>{this.state.e.message}</p><button type="button" className="btn" onClick={() => { this.setState({ e: null }); go({ page: 'home' }); }}>{t('Accueil')}</button></div> : this.props.children; }
}
function Main() {
  const at = useStore((s) => s.at), entry = useStore((s) => s.stack[s.at]!), ref = useRef<HTMLElement>(null), k = JSON.stringify(entry.p);
  useLayoutEffect(() => { scroller.el = ref.current; }, []);
  // Le contenu arrive parfois après la page : on retente jusqu'à retrouver la hauteur mémorisée.
  useLayoutEffect(() => { const el = ref.current!, want = entry.scroll; el.scrollTop = want; if (!want) return; const t0 = performance.now(); let id = 0; const again = () => { if (Math.abs(el.scrollTop - want) < 2 || performance.now() - t0 > 1500) return; el.scrollTop = want; id = requestAnimationFrame(again); }; id = requestAnimationFrame(again); const stop = () => cancelAnimationFrame(id); el.addEventListener('wheel', stop, { once: true, passive: true }); return () => { stop(); el.removeEventListener('wheel', stop); }; }, [at, k]);
  return <main ref={ref} className="content" id="content" tabIndex={-1}><Guard k={k}><div className="view" key={`${at}${k}`}><Content /></div></Guard></main>;
}
function useTheme(): void {
  const s = useStore((x) => x.settings), [c] = usePalette(useStore((x) => x.player.item?.track.artwork));
  useEffect(() => {
    const r = document.documentElement, th = s.themes?.find((x) => x.id === s.themeId) ?? s.themes?.[0];
    if (!th) return;
    for (const [k, v] of Object.entries({ '--bg': th.bg, '--s1': th.surface, '--s2': th.surface2, '--ac': th.accent, '--soft': th.accentSoft, '--hi': th.highlight, '--tx': th.text, '--side': `${s.sidebarWidth}px`, '--right': `${s.rightWidth}px`, '--ts': String(s.textScale) })) r.style.setProperty(k, v);
    r.classList.toggle('flat', !PROFILES[s.gfx ?? 'high'].blur); r.classList.toggle('hc', s.highContrast); r.classList.toggle('reduced', s.reduceMotion === 'on'); r.classList.toggle('full-motion', s.reduceMotion === 'off'); r.lang = s.language;
  }, [s]);
  useEffect(() => { document.documentElement.style.setProperty('--cover', glow(c)); }, [c]);
}
function DropZone() {
  const t = useT(), [over, setOver] = useState(false);
  useEffect(() => {
    let n = 0;
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => { if (files(e)) { n++; setOver(true); } }, leave = (e: DragEvent) => { if (files(e) && --n <= 0) { n = 0; setOver(false); } }, move = (e: DragEvent) => { if (files(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => { n = 0; setOver(false); if (!files(e)) { e.preventDefault(); return; } e.preventDefault(); const paths = [...e.dataTransfer!.files].map((f) => window.mayou.pathForFile(f)).filter(Boolean); if (paths.length) void act(api('library.addPaths', { paths })).then((r) => { if (!r) return; if (r.imports[0]) go({ page: 'import', id: r.imports[0] }); else toast('Ajouté à ta bibliothèque'); }); };
    window.addEventListener('dragenter', enter); window.addEventListener('dragleave', leave); window.addEventListener('dragover', move); window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave); window.removeEventListener('dragover', move); window.removeEventListener('drop', drop); };
  }, []);
  return over && <div className="dropzone"><FolderDown size={44} /><b>{t('Dépose pour ajouter')}</b><p>{t('Fichiers audio, dossiers, ou playlists M3U, PLS, CSV et JSON')}</p></div>;
}
/** La nuit derrière l'application : une seule surface, très légère, commune à toutes les pages. */
function Backdrop() { const v = useStore((s) => s.settings.visual?.ambient ?? 'none'), ok = useStore((s) => PROFILES[s.settings.gfx ?? 'high'].ambient), fs = useStore((s) => s.fullscreen); return <div className="night">{v !== 'none' && ok && <Visual id={v} scale={v === 'mist' ? 0.3 : 0.55} fps={30} frozen={fs} />}</div>; }
/** Fenêtre du second écran : la scène seule. */
function StageWindow() { const ready = useStore((s) => s.ready); useTheme(); return ready ? <><Fullscreen solo /><MenuHost /><TooltipHost /></> : <div className="boot"><Spinner size={28} /></div>; }
function App() {
  const ready = useStore((s) => s.ready), rail = useStore((s) => s.settings.sidebarCollapsed), right = useStore((s) => rightTab(s) !== 'none'), fs = useStore((s) => s.fullscreen);
  useTheme(); useShortcuts();
  useEffect(() => on<string>('command', (c) => commands[c]?.()), []);
  if (!ready) return <div className="boot"><Spinner size={28} /></div>;
  return <><Backdrop /><div className={`app ${rail ? 'rail' : ''} ${right ? 'with-right' : ''}`} inert={fs}><TopBar /><Sidebar /><Main /><RightPanel /><PlayerBar /></div>{fs && <Fullscreen />}<OfficialFrame /><ReactionLayer /><DialogHost /><Palette /><MenuHost /><TooltipHost /><ToastHost /><DropZone /></>;
}
void init(!new URLSearchParams(location.search).has('stage')).catch((e: Error) => { document.body.textContent = `MayouWave n’a pas pu démarrer : ${e.message}`; });
createRoot(document.getElementById('root')!).render(new URLSearchParams(location.search).has('stage') ? <StageWindow /> : <App />);
