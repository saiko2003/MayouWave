import { useEffect, useRef, type RefObject } from 'react';
import type { OfficialCommand } from '@shared/types';
import { on } from './api';

export const OFFICIAL = 'mayou://official';
/** Relie la page du lecteur officiel (cadre isolé) au processus principal : mêmes règles dans la fenêtre et dans le widget. */
export function useOfficialLink(frame: RefObject<HTMLIFrameElement | null>, hear?: (c: OfficialCommand) => void, listed?: () => void): void {
  const early = useRef<OfficialCommand[]>([]), h = useRef({ hear, listed }); h.current = { hear, listed };
  useEffect(() => {
    const off = on<OfficialCommand>('official', (c) => { h.current.hear?.(c); const w = frame.current?.contentWindow; if (w && frame.current!.dataset['ok']) w.postMessage({ official: c }, OFFICIAL); else if (c.c !== 'list' && c.c !== 'load') early.current.push(c); else early.current = [c]; });
    const got = (m: MessageEvent): void => { if (m.origin !== OFFICIAL || m.source !== frame.current?.contentWindow) return; const e = (m.data as { official?: { e: string } }).official; if (!e) return; if (e.e === 'list') h.current.listed?.(); if (e.e === 'ready') { frame.current!.dataset['ok'] = '1'; const l = early.current.filter((c) => c.c === 'list'); early.current = []; for (const c of l) frame.current!.contentWindow!.postMessage({ official: c }, OFFICIAL); } void window.mayou.invoke('official.event', e); };
    addEventListener('message', got); return () => { off(); removeEventListener('message', got); };
  }, []);
}
