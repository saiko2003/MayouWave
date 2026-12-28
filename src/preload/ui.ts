import { contextBridge, ipcRenderer, webUtils } from 'electron';

/** Passerelle minimale : un appel nommé, une écoute, et le chemin d'un fichier déposé par l'utilisateur. */
const EVENTS = new Set(['snapshot', 'queue', 'levels', 'settings', 'scan', 'library', 'search', 'collection', 'import', 'toast', 'devices', 'lyrics', 'social', 'reaction', 'navigate', 'widget', 'command', 'window', 'official', 'explore', 'missing']);
contextBridge.exposeInMainWorld('mayou', {
  invoke: (name: string, arg?: unknown) => ipcRenderer.invoke('mw', name, arg),
  on: (event: string, cb: (v: unknown) => void) => {
    if (!EVENTS.has(event)) throw new Error('Événement inconnu');
    const h = (_: unknown, v: unknown) => cb(v);
    ipcRenderer.on(`mw:${event}`, h);
    return () => { ipcRenderer.removeListener(`mw:${event}`, h); };
  },
  pathForFile: (f: File) => webUtils.getPathForFile(f),
});
