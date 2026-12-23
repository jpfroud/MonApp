import { useState, type CSSProperties } from 'react';
import CanvasBoundsSettings from './CanvasBoundsSettings';
import type { BoardCanvasBounds, BoardCanvasBoundsState } from '../server/board-canvas-bounds.mjs';
import { boardBackgrounds, type BoardBackground } from './board-background';
import type { BoardObject } from './model';
import type { GridPreferences, GridStyle } from './grid-settings';
import './board-appearance.css';

export default function BoardAppearance({ background, canSetBackground, grid, onBackground, onGrid, canvasBounds }: {
  background: BoardBackground;
  canSetBackground: boolean;
  grid: GridPreferences;
  onBackground: (background: BoardBackground) => Promise<void>;
  onGrid: (grid: GridPreferences) => void;
  canvasBounds?: { state: BoardCanvasBoundsState; centers: boolean; editable: boolean; objects: () => readonly BoardObject[]; save: (bounds: BoardCanvasBounds | null, expectedVersion: number) => Promise<void> };
}) {
  const [pending, setPending] = useState<BoardBackground | null>(null);
  const [failure, setFailure] = useState('');

  async function save(choice: BoardBackground) {
    if (!canSetBackground || pending || choice === background) return;
    setPending(choice);
    setFailure('');
    try { await onBackground(choice); }
    catch (error) { setFailure(error instanceof Error ? error.message : 'Le fond du tableau n’a pas pu être enregistré.'); }
    finally { setPending(null); }
  }

  return <div className="board-appearance">
    <fieldset className="appearance-section">
      <legend>Fond partagé</legend>
      <div className="board-background-palette">{(Object.keys(boardBackgrounds) as BoardBackground[]).map(choice => {
        const { label, surface } = boardBackgrounds[choice];
        return <button type="button" className="board-background-choice" key={choice} disabled={!canSetBackground || pending !== null}
          aria-pressed={background === choice} onClick={() => void save(choice)}>
          <span className="board-background-sample" style={{ '--background-choice': surface } as CSSProperties} aria-hidden="true"/>
          <span>{label}</span>
        </button>;
      })}</div>
      {pending && <p className="appearance-feedback" role="status">Enregistrement du fond…</p>}
      {failure && <p className="form-error" role="alert">{failure}</p>}
    </fieldset>
    {canvasBounds && <CanvasBoundsSettings {...canvasBounds}/>}
    <fieldset className="appearance-section">
      <legend>Grille personnelle</legend>
      <label>Motif de la grille<select value={grid.style} onChange={event => onGrid({ ...grid, style: event.currentTarget.value as GridStyle })}>
        <option value="dots">Points</option><option value="lines">Lignes</option><option value="none">Aucune</option>
      </select></label>
      <label className="checkbox-field"><input type="checkbox" checked={grid.snap && grid.style !== 'none'} disabled={grid.style === 'none'}
        onChange={event => onGrid({ ...grid, snap: event.currentTarget.checked })}/> Aligner les gestes sur la grille</label>
    </fieldset>
    <fieldset className="appearance-section"><legend>Guides d’alignement</legend>
      <label className="checkbox-field"><input type="checkbox" checked={grid.align} onChange={event => onGrid({ ...grid, align: event.currentTarget.checked })}/>
        Aligner sur les autres objets</label>
    </fieldset>
  </div>;
}
