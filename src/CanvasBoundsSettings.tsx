import { useState } from 'react';
import { isBoardCanvasBounds, maxCanvasDimension, minCanvasDimension,
  type BoardCanvasBounds, type BoardCanvasBoundsState } from '../server/board-canvas-bounds.mjs';
import { canvasAroundContent, objectsOutsideCanvas } from './canvas-bounds';
import type { BoardObject } from './model';
import { locale, plural, t } from './i18n/text.ts';
import { rich } from './i18n/rich';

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
    catch (failure) { setError(failure instanceof Error ? failure.message : t('Les dimensions du canevas n’ont pas pu être enregistrées.')); }
    finally { setBusy(false); }
  }

  return <fieldset className="appearance-section">
    <legend>{t('Dimensions partagées du canevas')}</legend>
    {editable ? <>
      <label>{t('Mode du canevas')}<select value={displayed.bounded ? 'bounded' : 'infinite'} disabled={busy}
        onChange={event => edit({ bounded: event.target.value === 'bounded' })}>
        <option value="infinite">{t('Infini')}</option><option value="bounded">{t('Borné')}</option>
      </select></label>
      {displayed.bounded && <div className="canvas-bounds-inputs">
        <label>{t('Largeur du canevas')}<input type="number" min={minCanvasDimension} max={maxCanvasDimension} step={1} value={displayed.width}
          disabled={busy} onChange={event => edit({ width: event.target.value })}/></label>
        <label>{t('Hauteur du canevas')}<input type="number" min={minCanvasDimension} max={maxCanvasDimension} step={1} value={displayed.height}
          disabled={busy} onChange={event => edit({ height: event.target.value })}/></label>
      </div>}
      {displayed.bounded && <p className="appearance-feedback">{t('De 320 à 60 000 unités par côté.')}{centers && t(' Le cadre se centre sur le contenu.')}{' '}{t('Les objets gardent leur position.')}</p>}
      {outside > 0 && <p className="appearance-feedback" role="status">{plural(outside, 'Un objet reste hors de ces dimensions. Dans l’affichage, « Voir hors limites » montre ce qui dépasse.',
        '{count} objets restent hors de ces dimensions. Dans l’affichage, « Voir hors limites » montre ce qui dépasse.', { count: outside.toLocaleString(locale) })}</p>}
      {stale && <p className="appearance-feedback" role="status">{rich('Le réglage partagé a changé. <link>Relire les dimensions</link>', { link: text => <button className="text-button" type="button"
        onClick={() => { setDraft(undefined); setError(''); }}>{text}</button> })}</p>}
      <button className="button button-secondary" type="button" disabled={busy || stale || !valid || !changed} onClick={() => void submit()}>
        {busy ? t('Enregistrement…') : displayed.bounded && moved && !resized ? t('Recentrer le cadre') : t('Enregistrer les dimensions')}
      </button>
    </> : <p className="appearance-feedback">{state.bounds ? t('Canevas borné · {width} × {height}', { width: state.bounds.width, height: state.bounds.height }) : t('Canevas infini')}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </fieldset>;
}
