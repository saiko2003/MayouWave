import { useEffect, useRef, useState } from 'react';
import type { PlayerSnapshot } from '@shared/types';

/** Position dérivée d'un instantané et de l'horloge monotone de la fenêtre. Aucun rendu React par image. */
let ref = { pos: 0, at: 0, rate: 1, playing: false, dur: 0 };
export function anchor(s: PlayerSnapshot): void { ref = { pos: s.positionMs, at: performance.now(), rate: s.rate, playing: s.status === 'playing', dur: s.durationMs }; }
export function position(): number { const p = ref.playing ? ref.pos + (performance.now() - ref.at) * ref.rate : ref.pos; return Math.max(0, ref.dur ? Math.min(p, ref.dur) : p); }

/** Exécute `fn` à chaque image, seulement si la fenêtre est visible. `fps` plafonne le coût ; 0 suit la cadence de l'écran. */
export function useFrame(fn: (now: number) => void, active = true, fps = 60): void {
  const f = useRef(fn);
  f.current = fn;
  useEffect(() => {
    if (!active) return;
    let id = 0, last = 0;
    const loop = (t: number) => { id = requestAnimationFrame(loop); if (fps && t - last < 1000 / fps - 3) return; last = t; f.current(t); };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [active, fps]);
}
/** Position arrondie à la seconde, pour les libellés. */
export function useSecond(): number {
  const [s, set] = useState(() => Math.floor(position() / 1000));
  useEffect(() => { const t = setInterval(() => set(Math.floor(position() / 1000)), 200); return () => clearInterval(t); }, []);
  return s * 1000;
}
