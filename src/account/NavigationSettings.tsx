import { useState } from 'react';
import { readCanvasDragPans, readCanvasWheelMode, readConnectionPoints, saveCanvasDragPans, saveCanvasWheelMode, saveConnectionPoints } from '../canvas-navigation-settings';

const wheelModes = [
  ['auto', 'Détection automatique', 'Selon l’appareil qui défile.'],
  ['mouse', 'Souris', 'La molette zoome.'],
  ['trackpad', 'Pavé tactile', 'Deux doigts déplacent la vue ; les écarter zoome.'],
] as const;

/** Les réglages de navigation du tableau, gardés par ce navigateur : un tableau les relit quand il s’ouvre. */
export default function NavigationSettings({ accountId }: { accountId: string }) {
  const [wheel, setWheel] = useState(() => readCanvasWheelMode(accountId));
  const [dragPans, setDragPans] = useState(() => readCanvasDragPans(accountId));
  const [points, setPoints] = useState(() => readConnectionPoints(accountId));
  return <>
    <fieldset className="account-block account-choices"><legend>Souris ou pavé tactile</legend>
      {wheelModes.map(([mode, label, hint]) => <label key={mode}><input type="radio" name="wheel" checked={wheel === mode}
        onChange={() => { setWheel(mode); saveCanvasWheelMode(accountId, mode); }}/><span><strong>{label}</strong><small>{hint}</small></span></label>)}
    </fieldset>
    <fieldset className="account-block account-choices"><legend>Gestes sur le tableau</legend>
      <label><input type="checkbox" checked={dragPans} onChange={event => { setDragPans(event.currentTarget.checked); saveCanvasDragPans(accountId, event.currentTarget.checked); }}/>
        <span><strong>Cliquer et glisser pour déplacer la vue</strong><small>Maj et glisser trace alors le cadre de sélection.</small></span></label>
      <label><input type="checkbox" checked={points} onChange={event => { setPoints(event.currentTarget.checked); saveConnectionPoints(accountId, event.currentTarget.checked); }}/>
        <span><strong>Points de connexion</strong><small>Ils paraissent autour d’un objet pour en tirer un trait.</small></span></label>
    </fieldset>
    <p className="field-hint">Un tableau déjà ouvert prend ces choix à sa prochaine ouverture.</p>
  </>;
}
