import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('engine', {
  on: (cb: (c: unknown) => void) => { ipcRenderer.on('engine:cmd', (_e, c) => cb(c)); },
  send: (e: unknown) => ipcRenderer.send('engine:ev', e),
});
