import { shell, WebContentsView, type BrowserWindow, type Rectangle } from 'electron';
import { ytId } from '../providers/catalogs';

export type Site = 'youtube' | 'music' | 'soundcloud';
export interface ExploreState { open: boolean; site: Site; url: string; title: string; /** Adresse du titre affiché, que MayouWave sait lire. */ item: string | null; list: string | null; back: boolean; forward: boolean; loading: boolean }
interface SiteDef { part: string; bg: string; hosts: RegExp; search: (q: string, lists?: boolean) => string; read: (u: URL) => { item: string | null; list: string | null } }
const google = (u: URL) => { const id = ytId(u), l = u.searchParams.get('list'); return { item: id ? `https://www.youtube.com/watch?v=${id}` : null, list: l && /^[\w-]{10,60}$/.test(l) && !l.startsWith('RD') ? `youtube:${l}` : null }; };
const GOOGLE = /(^|\.)(youtube\.com|youtu\.be|google\.[a-z.]{2,6}|youtube-nocookie\.com)$/;
const SC_PAGES = new Set(['search', 'discover', 'you', 'stream', 'charts', 'upload', 'pages', 'popular', 'tags', 'settings', 'messages', 'notifications', 'people', 'signin', 'logout', 'jobs', 'imprint', 'terms-of-use', 'feed', 'library']), SC_TABS = new Set(['tracks', 'albums', 'sets', 'reposts', 'popular-tracks', 'likes', 'followers', 'following', 'comments', 'spotlight']);
const SITES: Record<Site, SiteDef> = {
  youtube: { part: 'persist:youtube', bg: '#0F0F0F', hosts: GOOGLE, search: (q, lists) => (q ? `https://www.youtube.com/results?${new URLSearchParams({ search_query: q, ...(lists ? { sp: 'EgIQAw==' } : {}) })}` : 'https://www.youtube.com/'), read: google },
  music: { part: 'persist:youtube', bg: '#030303', hosts: GOOGLE, search: (q) => (q ? `https://music.youtube.com/search?${new URLSearchParams({ q })}` : 'https://music.youtube.com/'), read: google },
  soundcloud: { part: 'persist:soundcloud', bg: '#121212', hosts: /(^|\.)soundcloud\.com$/, search: (q, lists) => (q ? `https://soundcloud.com/search${lists ? '/sets' : ''}?${new URLSearchParams({ q })}` : 'https://soundcloud.com/discover'), read: (u) => { const p = u.pathname.split('/').filter(Boolean); return { item: p.length === 2 && !SC_PAGES.has(p[0]!) && !SC_TABS.has(p[1]!) ? `https://soundcloud.com/${p[0]}/${p[1]}` : null, list: null }; } },
};
const none: ExploreState = { open: false, site: 'youtube', url: '', title: '', item: null, list: null, back: false, forward: false, loading: false };
/**
 * Site officiel de YouTube, YouTube Music ou SoundCloud, affiché dans la fenêtre comme dans un navigateur : rien n'est extrait ni modifié.
 * MayouWave lit seulement l'adresse de la page ouverte pour proposer d'écouter le titre choisi.
 */
export class Explorer {
  private view: WebContentsView | null = null;
  private host: BrowserWindow | null = null;
  private site: Site = 'youtube';
  onChange: (s: ExploreState) => void = () => {};
  state(): ExploreState {
    const w = this.view?.webContents;
    if (!w) return none;
    let read: { item: string | null; list: string | null } = { item: null, list: null };
    try { read = SITES[this.site].read(new URL(w.getURL())); } catch { /* page vide */ }
    return { open: true, site: this.site, url: w.getURL(), title: w.getTitle().replace(/^\(\d+\)\s*/, '').replace(/ - YouTube( Music)?$/, ''), ...read, back: w.navigationHistory.canGoBack(), forward: w.navigationHistory.canGoForward(), loading: w.isLoading() };
  }
  open(win: BrowserWindow, site: Site, query: string, lists = false): void {
    const def = SITES[site];
    if (this.view && SITES[this.site].part !== def.part) this.close();
    this.site = site;
    if (!this.view) {
      const v = new WebContentsView({ webPreferences: { partition: def.part, contextIsolation: true, sandbox: true, nodeIntegration: false } });
      this.view = v; this.host = win;
      v.setBorderRadius(14);
      // L'écran de consentement de Google n'a pas de fond : il est écrit pour une page blanche.
      const w = v.webContents, tell = () => { if (this.view !== v) return; v.setBackgroundColor(/^https:\/\/consent\./.test(w.getURL()) ? '#FFFFFF' : SITES[this.site].bg); this.onChange(this.state()); };
      w.session.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'fullscreen'));
      const inside = (u: string): boolean => { try { return def.hosts.test(new URL(u).hostname); } catch { return false; } };
      w.setWindowOpenHandler(({ url: u }) => { if (inside(u)) void w.loadURL(u).catch(() => {}); else if (/^https:\/\//.test(u)) void shell.openExternal(u); return { action: 'deny' }; });
      w.on('will-navigate', (e) => { if (inside(e.url)) return; e.preventDefault(); if (/^https:\/\//.test(e.url)) void shell.openExternal(e.url); });
      for (const ev of ['did-navigate', 'did-navigate-in-page', 'page-title-updated', 'did-start-loading', 'did-stop-loading'] as const) w.on(ev as 'did-navigate', tell);
      win.contentView.addChildView(v); v.setVisible(false);
    }
    this.view.setBackgroundColor(def.bg);
    void this.view.webContents.loadURL(def.search(query, lists)).catch(() => {});
  }
  bounds(r: Rectangle | null): void { if (!this.view) return; if (!r || r.width < 200 || r.height < 200) { this.view.setVisible(false); return; } this.view.setBounds({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) }); this.view.setVisible(true); }
  /** Fenêtre masquée ou titre lancé dans MayouWave : la page se met en pause. */
  hush(): void { void this.view?.webContents.executeJavaScript('document.querySelectorAll("video, audio").forEach((v) => v.pause())', true).catch(() => {}); }
  private close(): void { if (!this.view) return; this.host?.contentView.removeChildView(this.view); this.view.webContents.close(); this.view = null; }
  nav(a: 'back' | 'forward' | 'reload' | 'close'): void {
    const w = this.view?.webContents;
    if (!w) return;
    if (a === 'back') w.navigationHistory.goBack(); else if (a === 'forward') w.navigationHistory.goForward(); else if (a === 'reload') w.reload(); else { this.close(); this.onChange(this.state()); }
  }
}
