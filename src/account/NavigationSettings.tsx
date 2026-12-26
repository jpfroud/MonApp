import { useState } from 'react';
import { readCanvasDragPans, readCanvasWheelMode, readConnectionPoints, saveCanvasDragPans, saveCanvasWheelMode, saveConnectionPoints } from '../canvas-navigation-settings';
import { t } from '../i18n/text.ts';

const wheelModes = [
  ['auto', t('Détection automatique'), t('Selon l’appareil qui défile.')],
  ['mouse', t('Souris'), t('La molette zoome.')],
  ['trackpad', t('Pavé tactile'), t('Deux doigts déplacent la vue ; les écarter zoome.')],
] as const;

/** Les réglages de navigation du tableau, gardés par ce navigateur : un tableau les relit quand il s’ouvre. */
export default function NavigationSettings({ accountId }: { accountId: string }) {
  const [wheel, setWheel] = useState(() => readCanvasWheelMode(accountId));
  const [dragPans, setDragPans] = useState(() => readCanvasDragPans(accountId));
  const [points, setPoints] = useState(() => readConnectionPoints(accountId));
  return <>
    <fieldset className="account-block account-choices"><legend>{t('Souris ou pavé tactile')}</legend>
      {wheelModes.map(([mode, label, hint]) => <label key={mode}><input type="radio" name="wheel" checked={wheel === mode}
        onChange={() => { setWheel(mode); saveCanvasWheelMode(accountId, mode); }}/><span><strong>{label}</strong><small>{hint}</small></span></label>)}
    </fieldset>
    <fieldset className="account-block account-choices"><legend>{t('Gestes sur le tableau')}</legend>
      <label><input type="checkbox" checked={dragPans} onChange={event => { setDragPans(event.currentTarget.checked); saveCanvasDragPans(accountId, event.currentTarget.checked); }}/>
        <span><strong>{t('Cliquer et glisser pour déplacer la vue')}</strong><small>{t('Maj et glisser trace alors le cadre de sélection.')}</small></span></label>
      <label><input type="checkbox" checked={points} onChange={event => { setPoints(event.currentTarget.checked); saveConnectionPoints(accountId, event.currentTarget.checked); }}/>
        <span><strong>{t('Points de connexion')}</strong><small>{t('Ils paraissent autour d’un objet pour en tirer un trait.')}</small></span></label>
    </fieldset>
    <p className="field-hint">{t('Un tableau déjà ouvert prend ces choix à sa prochaine ouverture.')}</p>
  </>;
}
