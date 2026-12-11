import { useLayoutEffect, useRef, useState } from 'react';
import { objectBodyFill, textStyle } from './canvas-object-style';
import type { BoardObject } from './model';
import OutlineInstruction, { type OutlineInstructionAccess, type OutlineInstructionTarget } from './OutlineInstruction';
import { projectStickySketch, stickySketchInk, stickySketchStrokeWidth } from './sticky-sketch';
import { stickyTextLayout } from './sticky-text-layout';
import './presentation.css';

export type PresentationOutlineState = {
  version: string;
  instructionsSupported?: boolean;
  paragraphsSupported?: boolean;
  steps: { id: string; generation: number; kind?: 'text'; instructionPreview?: string }[];
};

type Props = {
  rows: (PresentationOutlineState['steps'][number] & { note: BoardObject })[];
  loading: boolean;
  busy: boolean;
  canEdit: boolean;
  present?: boolean;
  error?: string;
  orderStatus?: string;
  instructionAccess?: OutlineInstructionAccess;
  onMove?: (id: string, anchorId: string, side: 'before' | 'after') => void;
  onOpen: (id: string, generation: number) => void;
  onRemove: (id: string) => void;
  onRetry: () => void;
};

function outlineLabel(note: BoardObject) {
  const label = note.text?.trim().replace(/\s+/gu, ' ') || (note.type === 'text' ? 'Paragraphe sans texte' : 'Post-it sans texte');
  const excerpt = label.match(/^.{1,112}/u)?.[0] ?? label;
  return excerpt === label ? label : `${excerpt.trimEnd()}…`;
}

function StepPreview({ note, label }: { note: BoardObject; label: string }) {
  const paragraph = note.type === 'text';
  const rotation = note.rotationActive ? note.rotation ?? 0 : 0;
  const angle = rotation * Math.PI / 180;
  const horizontal = Math.abs(Math.cos(angle));
  const vertical = Math.abs(Math.sin(angle));
  const width = Math.max(1, note.w);
  const height = Math.max(1, note.h);
  const scale = Math.min(128 / (width * horizontal + height * vertical), 86 / (width * vertical + height * horizontal));
  const { textAlign, textColor, fontSize, fontStyle, fontWeight } = textStyle(note);
  const sketch = paragraph ? [] : projectStickySketch({ x: 0, y: 0, w: width, h: height, stickySketch: note.stickySketch });
  const strokeWidth = stickySketchStrokeWidth(width, height);
  const borderWidth = paragraph ? 0 : note.strokeWidth ?? 1;
  const excerpt = paragraph ? note.text?.trim().match(/^[\s\S]{1,180}/u)?.[0] ?? label : label;
  const scaledFontSize = (paragraph ? fontSize : stickyTextLayout(note, label).size) * scale;
  return <span className={paragraph ? 'presentation-outline-paragraph' : 'presentation-outline-note'} aria-hidden="true" style={{
    width: width * scale, height: height * scale, backgroundColor: objectBodyFill(note),
    color: textColor, fontWeight, fontStyle, textAlign, fontSize: Math.min(20, Math.max(9, scaledFontSize)),
    borderRadius: note.shape === 'ellipse' ? '50%' : 6, borderColor: note.stroke ?? '#25244614',
    borderWidth: borderWidth ? Math.max(1, borderWidth * scale) : 0, opacity: note.opacity ?? 1, transform: `rotate(${rotation}deg)`,
  }}>
    {sketch.length > 0 && <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {sketch.map((stroke, index) => stroke.length === 1
        ? <circle key={index} cx={stroke[0].x} cy={stroke[0].y} r={strokeWidth / 2} fill={stickySketchInk}/>
        : <polyline key={index} points={stroke.map(({ x, y }) => `${x},${y}`).join(' ')} fill="none" stroke={stickySketchInk}
          strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>)}
    </svg>}
    <span className="presentation-outline-note-label">{excerpt}</span>
  </span>;
}

export default function PresentationOutline({ rows, loading, busy, canEdit, present, error, orderStatus, instructionAccess, onMove, onOpen,
  onRemove, onRetry }: Props) {
  const [tiles, setTiles] = useState(false);
  const [instruction, setInstruction] = useState<(OutlineInstructionTarget & { trigger: HTMLButtonElement })>();
  const listButton = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef<{ id: string; from: number; trigger: HTMLButtonElement } | undefined>(undefined);
  useLayoutEffect(() => {
    const pending = moveFocus.current;
    if (!pending || rows.findIndex(step => step.id === pending.id) === pending.from) return;
    moveFocus.current = undefined;
    if (document.activeElement === document.body) {
      (pending.trigger.isConnected ? pending.trigger : listButton.current)?.focus({ preventScroll: true });
    }
  }, [rows]);

  function move(trigger: HTMLButtonElement, from: number, offset: -1 | 1) {
    const anchor = rows[from + offset];
    if (!onMove || busy || !anchor) return;
    moveFocus.current = { id: rows[from].id, from, trigger };
    onMove(rows[from].id, anchor.id, offset === -1 ? 'before' : 'after');
  }

  const instructionNote = instruction && rows.find(row => row.id === instruction.id && row.generation === instruction.generation);
  useLayoutEffect(() => {
    if (!instruction || instructionNote) return;
    setInstruction(undefined);
    if (document.activeElement === document.body) listButton.current?.focus({ preventScroll: true });
  }, [instruction, instructionNote]);

  function closeInstruction() {
    setInstruction(undefined);
    if (instruction?.trigger.isConnected) instruction.trigger.focus({ preventScroll: true });
    else listButton.current?.focus({ preventScroll: true });
  }

  if (loading) return <p className="field-hint" role="status">Chargement du plan de présentation…</p>;
  if (error) return <div className="presentation-sequence">
    <p className="form-error" role="alert">{error}</p>
    <div><button type="button" className="button button-secondary" disabled={busy} onClick={onRetry}>Réessayer</button></div>
  </div>;

  const action = present ? 'Présenter' : 'Cadrer';
  return <div className="presentation-sequence">
    {busy && <p className="field-hint" role="status">Mise à jour du plan…</p>}
    {orderStatus && <p className="field-hint" role="status">{orderStatus}</p>}
    {instructionAccess && instructionNote && <OutlineInstruction key={JSON.stringify([instructionNote.id, instructionNote.generation])}
      id={instructionNote.id} generation={instructionNote.generation} label={outlineLabel(instructionNote.note)}
      access={instructionAccess} onClose={closeInstruction}/>}
    {rows.length ? <>
      <div className="presentation-outline-view" role="group" aria-label="Affichage du plan de présentation">
        <button ref={listButton} type="button" className="button button-secondary" aria-pressed={!tiles} onClick={() => setTiles(false)}>Liste</button>
        <button type="button" className="button button-secondary" aria-pressed={tiles} onClick={() => setTiles(true)}>Tuiles</button>
      </div>
      <ol className={tiles ? 'presentation-sequence-list presentation-outline-tiles' : 'presentation-sequence-list'} role="list"
        aria-label="Repères du plan de présentation" aria-busy={busy}>
        {rows.map(({ id, generation, note, instructionPreview }, index) => {
          const label = outlineLabel(note);
          const instructionAction = instructionAccess?.save ? instructionPreview ? 'Modifier' : 'Ajouter' : 'Lire';
          return <li key={JSON.stringify([id, generation])}>
            {tiles ? <button type="button" className="presentation-outline-tile" aria-label={`${action} ${label}`}
              disabled={busy} onClick={() => onOpen(id, generation)}><StepPreview note={note} label={label}/></button>
              : <div className="presentation-sequence-name"><strong>{label}</strong>
                {instructionPreview && <span className="presentation-outline-instruction-preview">{instructionPreview}</span>}
              </div>}
            <div className="presentation-sequence-controls">
              {!tiles && <button type="button" className="button button-secondary" aria-label={`${action} ${label}`}
                disabled={busy} onClick={() => onOpen(id, generation)}>{action}</button>}
              {!tiles && onMove && rows.length > 1 && <>
                <button type="button" className="button button-secondary presentation-outline-move" aria-label={`Monter ${label}`}
                  aria-disabled={busy || index === 0} onBlur={event => {
                    if (event.relatedTarget instanceof Node) moveFocus.current = undefined;
                  }} onClick={event => move(event.currentTarget, index, -1)}>↑</button>
                <button type="button" className="button button-secondary presentation-outline-move" aria-label={`Descendre ${label}`}
                  aria-disabled={busy || index === rows.length - 1} onBlur={event => {
                    if (event.relatedTarget instanceof Node) moveFocus.current = undefined;
                  }} onClick={event => move(event.currentTarget, index, 1)}>↓</button>
              </>}
              {canEdit && <button type="button" className="button button-secondary" aria-label={`Retirer ${label}`}
                disabled={busy} onClick={() => onRemove(id)}>Retirer</button>}
              {instructionAccess && (instructionAccess.save || instructionPreview) &&
                <button type="button" className="button button-secondary" aria-label={`${instructionAction} la consigne de ${label}`}
                  disabled={busy} onClick={event => setInstruction({ id, generation, trigger: event.currentTarget })}>
                  {instructionAccess.save ? 'Consigne' : 'Lire la consigne'}
                </button>}
            </div>
          </li>;
        })}
      </ol>
    </> : !busy && <p className="field-hint" role="status">Aucun repère dans le plan de présentation.</p>}
  </div>;
}
