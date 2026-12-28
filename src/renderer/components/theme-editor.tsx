import { useState } from 'react';
import type { Theme } from '@shared/types';
import { getState, saveSettings, setState, toast, useStore } from '../lib/store';
import { contrast } from '../lib/color';
import { useT } from '../lib/i18n';
import { Modal } from './dialogs';

const PARTS: [keyof Omit<Theme, 'id' | 'name'>, string][] = [['bg', 'Nuit'], ['surface', 'Verre'], ['surface2', 'Verre clair'], ['accent', 'Accent'], ['accentSoft', 'Accent doux'], ['highlight', 'Position et repères'], ['text', 'Texte']];
/** Un thème n'est que sept couleurs et un nom : rien d'exécutable ne peut y entrer. */
export function ThemeEditor({ id }: { id?: string | undefined }) {
  const t = useT(), themes = useStore((s) => s.settings.themes), cur = useStore((s) => s.settings.themeId), src = themes.find((x) => x.id === (id ?? cur)) ?? themes[0]!, own = id && !['mayou', 'rose', 'abysse', 'braise', 'encre'].includes(id), [v, setV] = useState<Theme>(own ? src : { ...src, id: '', name: `${src.name} 2` }), low = contrast(v.text, v.surface) < 7 || contrast(v.accentSoft, v.surface) < 4.5;
  const save = (): void => { const th = { ...v, id: v.id || `perso-${Date.now().toString(36)}`, name: v.name.trim() || t('Mon thème') }; const l = getState().settings.themes; saveSettings({ themes: [...l.filter((x) => x.id !== th.id), th], themeId: th.id }); setState({ dialog: null }); toast('Thème enregistré'); };
  return <Modal title={t(own ? 'Modifier le thème' : 'Créer un thème')} wide><div className="th-ed"><div className="th-pre" style={{ background: v.bg, color: v.text }}><div style={{ background: v.surface }}><i style={{ background: `linear-gradient(140deg, ${v.accent}, ${v.accentSoft})` }} /><b>{v.name || t('Mon thème')}</b><small style={{ color: v.accentSoft }}>MayouWave</small><span style={{ background: v.surface2 }}><em style={{ background: v.accent, width: '58%' }} /><em style={{ background: v.highlight, width: 7 }} /></span></div></div>
    <div className="stack"><label className="lab">{t('Nom')}<input className="field" maxLength={60} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>{PARTS.map(([k, l]) => <label className="opt slim" key={k}><span>{t(l)}</span><code>{v[k]}</code><input type="color" value={v[k]} aria-label={t(l)} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>)}</div></div>
    {low && <p className="notice">{t('Contraste faible : certains textes seront difficiles à lire.')}</p>}<footer><button type="button" className="btn ghost" onClick={() => setState({ dialog: null })}>{t('Annuler')}</button><button type="button" className="btn primary" onClick={save}>{t('Enregistrer')}</button></footer></Modal>;
}
