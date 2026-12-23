import { useState } from 'react';
import { isBoardCanvasBounds, maxCanvasDimension, minCanvasDimension,
  type BoardCanvasBounds, type BoardCanvasBoundsState } from '../server/board-canvas-bounds.mjs';
import { canvasAroundContent, objectsOutsideCanvas } from './canvas-bounds';
import type { BoardObject } from './model';

interface Props {
  state: BoardCanvasBoundsState;
  /** Le serveur sait placer le cadre ailleurs qu’à l’origine. */
  centers: boolean;
  editable: boolean;
  /** Objets du tableau, pour dire combien resteraient dehors. */
  objects: () => readonly BoardObject[];
  save: (bounds: BoardCanvasBounds | null, expectedVersion: number) => Promise<void>;
}

function fromState(state: BoardCanvasBoundsState) {
  return { version: state.version, bounded: state.bounds !== null,
    width: String(state.bounds?.width ?? 1920), height: String(state.bounds?.height ?? 1080) };
}

export default function CanvasBoundsSettings({ state, centers, editable, objects, save }: Props) {
  const [draft, setDraft] = useState<ReturnType<typeof fromState>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const displayed = draft ?? fromState(state);
  const stale = displayed.version !== state.version;
  const dimensions = { width: Number(displayed.width), height: Number(displayed.height) };
  const valid = !displayed.bounded || isBoardCanvasBounds(dimensions);
  const content = displayed.bounded && valid ? objects() : [];
  const frame: BoardCanvasBounds = centers ? canvasAroundContent(content, dimensions) : dimensions;
  const resized = dimensions.width !== state.bounds?.width || dimensions.height !== state.bounds?.height;
  const moved = valid && (frame.x !== state.bounds?.x || frame.y !== state.bounds?.y);
  const changed = displayed.bounded ? resized || moved : state.bounds !== null;
  const outside = objectsOutsideCanvas(content, frame);

  function edit(patch: Partial<Pick<typeof displayed, 'bounded' | 'width' | 'height'>>) {
    setDraft({ ...displayed, ...patch });
    setError('');
  }

  async function submit() {
    if (!editable || busy || stale || !valid || !changed) return;
    setBusy(true);
    setError('');
    try { await save(displayed.bounded ? frame : null, displayed.version); setDraft(undefined); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Les dimensions du canevas n’ont pas pu être enregistrées.'); }
    finally { setBusy(false); }
  }

  return <fieldset className="appearance-section">
    <legend>Dimensions partagées du canevas</legend>
    {editable ? <>
      <label>Mode du canevas<select value={displayed.bounded ? 'bounded' : 'infinite'} disabled={busy}
        onChange={event => edit({ bounded: event.target.value === 'bounded' })}>
        <option value="infinite">Infini</option><option value="bounded">Borné</option>
      </select></label>
      {displayed.bounded && <div className="canvas-bounds-inputs">
        <label>Largeur du canevas<input type="number" min={minCanvasDimension} max={maxCanvasDimension} step={1} value={displayed.width}
          disabled={busy} onChange={event => edit({ width: event.target.value })}/></label>
        <label>Hauteur du canevas<input type="number" min={minCanvasDimension} max={maxCanvasDimension} step={1} value={displayed.height}
          disabled={busy} onChange={event => edit({ height: event.target.value })}/></label>
      </div>}
      {displayed.bounded && <p className="appearance-feedback">De 320 à 60 000 unités par côté.{centers && ' Le cadre se centre sur le contenu.'} Les objets gardent leur position.</p>}
      {outside > 0 && <p className="appearance-feedback" role="status">{outside === 1 ? 'Un objet reste' : `${outside.toLocaleString('fr-FR')} objets restent`} hors
        de ces dimensions. Dans l’affichage, « Voir hors limites » montre ce qui dépasse.</p>}
      {stale && <p className="appearance-feedback" role="status">Le réglage partagé a changé. <button className="text-button" type="button"
        onClick={() => { setDraft(undefined); setError(''); }}>Relire les dimensions</button></p>}
      <button className="button button-secondary" type="button" disabled={busy || stale || !valid || !changed} onClick={() => void submit()}>
        {busy ? 'Enregistrement…' : displayed.bounded && moved && !resized ? 'Recentrer le cadre' : 'Enregistrer les dimensions'}
      </button>
    </> : <p className="appearance-feedback">{state.bounds ? `Canevas borné · ${state.bounds.width} × ${state.bounds.height}` : 'Canevas infini'}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </fieldset>;
}
