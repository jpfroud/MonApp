import { useState } from 'react';
import type { WorkshopToolsSelection, WorkshopToolsState } from '../server/workshop-tools.mjs';
import './workshop-tools.css';

export type WorkshopToolsProps = {
  state: WorkshopToolsState;
  canSet: boolean;
  save: (next: WorkshopToolsSelection, expectedVersion: number) => Promise<void>;
};

export default function WorkshopTools({ state, canSet, save }: WorkshopToolsProps) {
  const [draft, setDraft] = useState<WorkshopToolsState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const displayed = draft ?? state;
  const stale = displayed.version !== state.version;
  const changed = displayed.active !== state.active || displayed.images !== state.images || displayed.drawing !== state.drawing
    || displayed.shapes !== state.shapes;

  function edit(key: keyof WorkshopToolsSelection, enabled: boolean) {
    setDraft({ ...displayed, [key]: enabled });
    setError('');
  }

  async function submit() {
    if (!canSet || !changed || stale || busy) return;
    const { active, images, drawing, shapes, version } = displayed;
    setBusy(true);
    setError('');
    try { await save({ active, images, drawing, ...(shapes !== undefined && { shapes }) }, version); setDraft(undefined); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Les outils de l’atelier n’ont pas pu être enregistrés.'); }
    finally { setBusy(false); }
  }

  return <details className="workshop-tool-options">
    <summary>Outils des participants</summary>
    {canSet ? <fieldset disabled={busy}>
      <legend>Outils proposés aux membres</legend>
      <label className="checkbox-field"><input type="checkbox" checked={displayed.active}
        onChange={event => edit('active', event.target.checked)}/> Appliquer les limites de l’atelier</label>
      <label className="checkbox-field"><input type="checkbox" checked={displayed.images}
        onChange={event => edit('images', event.target.checked)}/> Ajouter ou remplacer des images</label>
      <label className="checkbox-field"><input type="checkbox" checked={displayed.drawing}
        onChange={event => edit('drawing', event.target.checked)}/> Dessiner au crayon ou au surligneur</label>
      {displayed.shapes !== undefined && <label className="checkbox-field"><input type="checkbox" checked={displayed.shapes}
        onChange={event => edit('shapes', event.target.checked)}/> Ajouter des formes, des lignes ou des connecteurs</label>}
      <p className="field-hint">Les choix sont conservés lorsque les limites sont levées.</p>
      {stale && <p className="field-hint" role="status">Le réglage a changé. <button className="text-button" type="button"
        onClick={() => { setDraft(undefined); setError(''); }}>Relire les outils</button></p>}
      <button className="button button-secondary" type="button" disabled={!changed || stale || busy} onClick={() => void submit()}>
        {busy ? 'Enregistrement…' : 'Enregistrer les outils'}
      </button>
      {error && <p className="form-error" role="alert">{error}</p>}
    </fieldset> : <p className="field-hint">{state.active && (!state.images || !state.drawing || state.shapes === false)
      ? `Outils retirés pendant l’atelier · ${[!state.images && 'Images', !state.drawing && 'Crayon et surligneur', state.shapes === false && 'Formes, lignes et connecteurs'].filter(Boolean).join(', ')}`
      : 'Les outils suivent les droits habituels du tableau.'}</p>}
  </details>;
}
