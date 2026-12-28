import { Menu, nativeImage, Notification, Tray, type MenuItemConstructorOptions } from 'electron';
import type { PlayerSnapshot, Settings } from '@shared/types';

export interface TrayActions { toggle(): void; next(): void; prev(): void; volume(v: number): void; mute(): void; widget(): void; clickThrough(): void; miniVideo(): void; videoDetached(): void; lyrics(): void; open(): void; quit(): void }
export class AppTray {
  private tray: Tray;
  private key = '';
  constructor(icon: string, private a: TrayActions) {
    const image = nativeImage.createFromPath(icon);
    // Le logo PNG de Linux est grand : la barre système attend une petite icône.
    this.tray = new Tray(process.platform === 'linux' ? image.resize({ width: 32, height: 32, quality: 'best' }) : image);
    this.tray.on('click', () => a.open());
    this.tray.on('double-click', () => a.open());
  }
  update(p: PlayerSnapshot, s: Settings, widget = s.widget.visible): void {
    const t = p.item?.track, playing = p.status === 'playing' || p.status === 'loading' || p.status === 'buffering';
    const key = [t?.id, playing, Math.round(p.volume * 20), p.muted, widget, s.widget.clickThrough, s.widget.miniVideo, s.widget.videoDetached, s.lyricsWindow.visible, s.language].join('|');
    if (key === this.key) return;
    this.key = key;
    const fr = s.language === 'fr', L = (a: string, b: string) => (fr ? a : b);
    this.tray.setToolTip(t ? `${t.title} — ${t.artist}`.slice(0, 120) : 'MayouWave');
    const m: MenuItemConstructorOptions[] = [
      { label: t ? `${t.title} — ${t.artist}`.slice(0, 70).replace(/&/g, '&&') : L('Rien en lecture', 'Nothing playing'), enabled: !!t, click: () => this.a.open() }, { type: 'separator' },
      { label: playing ? 'Pause' : L('Lecture', 'Play'), enabled: !!t, click: () => this.a.toggle() }, { label: L('Suivant', 'Next'), enabled: p.hasNext, click: () => this.a.next() }, { label: L('Précédent', 'Previous'), enabled: p.hasPrev, click: () => this.a.prev() },
      { label: `Volume (${Math.round(p.volume * 100)} %)`, submenu: [...[1, 0.75, 0.5, 0.25, 0.1].map((v): MenuItemConstructorOptions => ({ label: `${v * 100} %`, type: 'radio', checked: Math.abs(p.volume - v) < 0.03, click: () => this.a.volume(v) })), { type: 'separator' }, { label: L('Muet', 'Mute'), type: 'checkbox', checked: p.muted, click: () => this.a.mute() }] }, { type: 'separator' },
      { label: widget ? L('Masquer le widget', 'Hide widget') : L('Afficher le widget', 'Show widget'), click: () => this.a.widget() },
      { label: L('Clics traversant le widget', 'Click-through widget'), type: 'checkbox', checked: s.widget.clickThrough, enabled: widget, click: () => this.a.clickThrough() },
      { label: L('Vidéo mini (200 × 200)', 'Mini video (200 × 200)'), type: 'checkbox', checked: s.widget.miniVideo, click: () => this.a.miniVideo() },
      { label: L('Vidéo détachée du widget', 'Video detached from the widget'), type: 'checkbox', checked: s.widget.videoDetached, click: () => this.a.videoDetached() },
      { label: L('Paroles flottantes', 'Floating lyrics'), type: 'checkbox', checked: s.lyricsWindow.visible, click: () => this.a.lyrics() }, { type: 'separator' },
      { label: L('Ouvrir MayouWave', 'Open MayouWave'), click: () => this.a.open() }, { label: L('Quitter MayouWave', 'Quit MayouWave'), click: () => this.a.quit() },
    ];
    this.tray.setContextMenu(Menu.buildFromTemplate(m));
  }
  /** La bulle de la zone de notification n'existe que sous Windows : ailleurs, une notification du système. */
  balloon(title: string, content: string): void { if (process.platform === 'win32') this.tray.displayBalloon({ title, content, iconType: 'custom', noSound: true }); else if (Notification.isSupported()) new Notification({ title, body: content, silent: true }).show(); }
  destroy(): void { this.tray.destroy(); }
}
