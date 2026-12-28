import './video.css';
import { useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { OFFICIAL, useOfficialLink } from '../renderer/lib/official';
import { init } from '../renderer/lib/store';
import { useT } from '../renderer/lib/i18n';

/**
 * Fenêtre vidéo : le lecteur officiel seul, plein cadre. Rien ne se superpose à lui (règle de YouTube).
 * C'est le processus principal qui décide quand il joue ; cette page ne fait que le relier.
 */
function Video() {
  const t = useT(), frame = useRef<HTMLIFrameElement>(null);
  useOfficialLink(frame);
  return <iframe ref={frame} className="video-frame" src={`${OFFICIAL}/official.html`} title={t('Lecteur officiel')} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" />;
}
void init(false);
createRoot(document.getElementById('root')!).render(<Video />);
