import { useEffect } from 'react';
import { cmd, getState, go, panel, setFullscreen, setState, travel, undo } from './store';
import { api } from './api';

export function combo(e: KeyboardEvent): string {
  const k = e.key === ' ' ? 'Space' : e.key.startsWith('Arrow') ? e.key.slice(5) : e.key.length === 1 ? e.key.toUpperCase() : e.key;
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super', !['Control', 'Alt', 'Shift', 'Meta'].includes(e.key) && k].filter(Boolean).join('+');
}
export const LABELS: Record<string, string> = { search: 'Rechercher', palette: 'Palette universelle', playPause: 'Lecture / pause', next: 'Titre suivant', prev: 'Titre précédent', volumeUp: 'Augmenter le volume', volumeDown: 'Baisser le volume', mute: 'Couper le son', shuffle: 'Lecture aléatoire', repeat: 'Répétition', like: 'Ajouter aux titres likés', lyrics: 'Paroles', queue: 'File d’attente', fullscreen: 'Plein écran', widget: 'Widget Pulse', undo: 'Annuler', settings: 'Réglages' };
export const GLOBAL_LABELS: Record<string, string> = { toggleWidget: 'Afficher ou masquer le widget', clickThrough: 'Clics traversant le widget', playPause: 'Lecture / pause', next: 'Titre suivant', prev: 'Titre précédent', like: 'Ajouter aux titres likés', volumeUp: 'Augmenter le volume', volumeDown: 'Baisser le volume' };
export const focusSearch = (): void => { const el = document.getElementById('search') as HTMLInputElement | null; el?.focus(); el?.select(); };
export const commands: Record<string, () => void> = {
  search: focusSearch, palette: () => setState((s) => ({ palette: !s.palette })), playPause: () => cmd({ type: 'toggle' }), next: () => cmd({ type: 'next' }), prev: () => cmd({ type: 'prev' }),
  volumeUp: () => cmd({ type: 'volume', v: Math.min(1, getState().player.volume + 0.05) }), volumeDown: () => cmd({ type: 'volume', v: Math.max(0, getState().player.volume - 0.05) }), mute: () => cmd({ type: 'mute' }),
  shuffle: () => cmd({ type: 'shuffle', on: !getState().player.shuffle }), repeat: () => { const r = getState().player.repeat; cmd({ type: 'repeat', mode: r === 'off' ? 'all' : r === 'all' ? 'one' : 'off' }); },
  like: () => cmd({ type: 'likeCurrent' }), lyrics: () => panel('lyrics'), queue: () => panel('queue'), fullscreen: () => setFullscreen(!getState().fullscreen), widget: () => void api('widget.toggle', {}), undo, settings: () => go({ page: 'settings' }),
};
export function useShortcuts(): void {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const s = getState(), el = e.target as HTMLElement, typing = el.matches('input:not([type=range]):not([type=checkbox]), textarea, select, [contenteditable]');
      if (e.key === 'Escape') { if (s.menu) setState({ menu: null }); else if (s.palette) setState({ palette: false }); else if (s.dialog) setState({ dialog: null }); else if (s.fullscreen) setFullscreen(false); else if (typing) el.blur(); return; }
      if (s.dialog || s.palette || el.closest('[data-capture]')) return;
      if (e.altKey && e.key === 'ArrowLeft') { travel(-1); return; }
      if (e.altKey && e.key === 'ArrowRight') { travel(1); return; }
      const c = combo(e), id = Object.keys(s.settings.shortcuts).find((k) => s.settings.shortcuts[k] === c);
      if (!id || !commands[id]) return;
      if (typing && !(e.ctrlKey && id !== 'undo') && !/^F\d/.test(e.key)) return;
      if (c === 'Space' && el.closest('button, [role=slider], [role=row], [role=option], [role=menuitem], [role=tab], a')) { if (!el.closest('[role=row]')) return; }
      e.preventDefault();
      commands[id]!();
    };
    const mouse = (e: MouseEvent) => { if (e.button === 3) travel(-1); else if (e.button === 4) travel(1); };
    window.addEventListener('keydown', h); window.addEventListener('mouseup', mouse);
    return () => { window.removeEventListener('keydown', h); window.removeEventListener('mouseup', mouse); };
  }, []);
}
