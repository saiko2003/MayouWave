import './video.css';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PictureInPicture } from 'lucide-react';
import type { Anchor } from '@shared/widget';
import { api, on } from '../renderer/lib/api';
import { OFFICIAL, useOfficialLink } from '../renderer/lib/official';
import { init, saveSettings } from '../renderer/lib/store';
import { useT } from '../renderer/lib/i18n';

/**
 * Fenêtre vidéo : le lecteur officiel, avec au plus un bouton dessous. Rien ne se superpose à lui (règle de YouTube).
 * C'est le processus principal qui décide quand il joue ; cette page ne fait que le relier.
 */
function Video() {
  const t = useT(), frame = useRef<HTMLIFrameElement>(null), [attach, setAttach] = useState(false);
  useOfficialLink(frame);
  useEffect(() => { void api('widget.anchor').then((a) => setAttach(!!a?.attach)); return on<Anchor>('widget', (a) => setAttach(!!a.attach)); }, []);
  return <><iframe ref={frame} className="video-frame" src={`${OFFICIAL}/official.html`} title={t('Lecteur officiel')} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" />
    {attach && <button type="button" className="attach" onClick={() => saveSettings({ widget: { videoDetached: false } })}><PictureInPicture size={15} aria-hidden />{t('Rattacher au widget')}</button>}</>;
}
void init(false);
createRoot(document.getElementById('root')!).render(<Video />);
