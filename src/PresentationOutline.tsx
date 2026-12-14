import { useLayoutEffect, useRef, useState } from 'react';
import { objectBodyFill, textStyle } from './canvas-object-style';
import { frameAppearance } from '../server/frame-appearance.mjs';
import type { BoardObject } from './model';
import OutlineInstruction, { type OutlineInstructionAccess, type OutlineInstructionTarget } from './OutlineInstruction';
import OutlineTitleEditor, { type OutlineTitleAccess } from './OutlineTitleEditor';
import { projectStickySketch, stickySketchInk, stickySketchStrokeWidth } from './sticky-sketch';
import { stickyTextLayout } from './sticky-text-layout';
import { visibleBranches, type OutlineRow } from './outline-branches';
import { useOutlineMove } from './use-outline-move';
import './presentation.css';
import './outline-move.css';

export type PresentationOutlineState = {
  version: string;
  instructionsSupported?: boolean;
  paragraphsSupported?: boolean;
  framesSupported?: boolean;
  nestingSupported?: boolean;
  titlesSupported?: boolean;
  steps: { id: string; generation: number; parentId?: string; kind?: 'text' | 'frame'; instructionPreview?: string; title?: string | null; titleVersion?: string }[];
};

const tools = {
  focus: 'M8 3H4a1 1 0 0 0-1 1v4m13-5h4a1 1 0 0 1 1 1v4M3 16v4a1 1 0 0 0 1 1h4m13-5v4a1 1 0 0 1-1 1h-4M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  present: 'M6 4v16l13-8z',
  up: 'M6 11l6-6 6 6m-6-6v14',
  down: 'M6 13l6 6 6-6m-6 6V5',
  edit: 'M4 20l4-1L20 7l-3-3L5 16zM14 7l3 3',
  instruction: 'M5 3h14v14l-5 4H5zM9 8h6m-6 4h6m-6 4h2',
  link: 'M10 14l4-4m-5 1-3 3a3 3 0 0 0 4 4l3-3m2-2 3-3a3 3 0 0 0-4-4l-3 3',
  remove: 'M8 12h8M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0',
};

function OutlineIcon({ name }: { name: keyof typeof tools }) {
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={tools[name]}/></svg>;
}

type Props = {
  stepAddress?: (id: string, generation: number) => string | undefined;
  areaObjects?: BoardObject[];
  rows: OutlineRow[];
  loading: boolean;
  busy: boolean;
  canEdit: boolean;
  present?: boolean;
  error?: string;
  orderStatus?: string;
  instructionAccess?: OutlineInstructionAccess;
  titleAccess?: OutlineTitleAccess;
  onMove?: (id: string, anchorId: string, side: 'before' | 'after') => void;
  moveScope?: string;
  onOpen: (id: string, generation: number) => void;
  onRemove: (id: string) => void;
  onRetry: () => void;
};

function outlineLabel(note: BoardObject) {
  const label = note.text?.trim().replace(/\s+/gu, ' ') || (note.type === 'frame' ? 'Zone sans titre'
    : note.type === 'text' ? 'Paragraphe sans texte' : 'Post-it sans texte');
  const excerpt = label.match(/^.{1,112}/u)?.[0] ?? label;
  return excerpt === label ? label : `${excerpt.trimEnd()}…`;
}

function StepPreview({ note, label, members }: { note: BoardObject; label: string; members?: BoardObject[] }) {
  const paragraph = note.type === 'text';
  const rotation = note.rotationActive ? note.rotation ?? 0 : 0;
  const angle = rotation * Math.PI / 180;
  const horizontal = Math.abs(Math.cos(angle));
  const vertical = Math.abs(Math.sin(angle));
  const width = Math.max(1, note.w);
  const height = Math.max(1, note.h);
  const scale = Math.min(128 / (width * horizontal + height * vertical), 86 / (width * vertical + height * horizontal));
  if (note.type === 'frame') {
    const { fill, stroke, strokeWidth, linePattern } = frameAppearance(note);
    return <span className="presentation-outline-area" aria-hidden="true" style={{
      width: width * scale, height: height * scale, backgroundColor: fill, opacity: note.opacity ?? 1,
      borderStyle: linePattern, borderColor: stroke, borderWidth: strokeWidth ? Math.max(1, strokeWidth * scale) : 0,
    }}>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="100%">
        {members?.map(member => {
          const x = member.x - note.x;
          const y = member.y - note.y;
          const angle = member.rotationActive ? member.rotation ?? 0 : 0;
          const rounded = member.type === 'ellipse' || member.shape === 'ellipse';
          return <rect key={member.id} x={x} y={y} width={member.w} height={member.h}
            rx={rounded ? member.w / 2 : 3 / scale} ry={rounded ? member.h / 2 : 3 / scale}
            transform={`rotate(${angle} ${x + member.w / 2} ${y + member.h / 2})`}
            fill={member.type === 'text' ? '#bfc6d7' : objectBodyFill(member)} opacity={member.opacity ?? 1}
            stroke="#25244638" strokeWidth={0.75 / scale}/>;
        })}
      </svg>
    </span>;
  }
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

export default function PresentationOutline({ areaObjects, rows: sources, stepAddress, loading, busy, canEdit, present, error, orderStatus, instructionAccess, titleAccess, moveScope, onMove, onOpen,
  onRemove, onRetry }: Props) {
  const [tiles, setTiles] = useState(false);
  const [expandedKeys, setExpandedKeys] = useState(() => new Set<string>());
  const rows = visibleBranches(sources, expandedKeys, tiles);
  useLayoutEffect(() => {
    if (!expandedKeys.size) return;
    const available = new Set(sources.map(step => JSON.stringify([step.id, step.generation])));
    const kept = [...expandedKeys].filter(key => available.has(key));
    if (kept.length !== expandedKeys.size) setExpandedKeys(new Set(kept));
  }, [sources, expandedKeys]);
  function toggleBranch(key: string) {
    setExpandedKeys(previous => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }
  const copyAttempt = useRef<symbol | undefined>(undefined);
  const [copy, setCopy] = useState<{ key: string; fallback?: string }>();
  const address = useRef<HTMLInputElement>(null);
  const showCopy = copy && stepAddress && !tiles && rows.some(row => row.key === copy.key);
  useLayoutEffect(() => {
    if (!showCopy && copy) setCopy(undefined);
    if (showCopy && copy?.fallback) {
      address.current?.focus();
      address.current?.select();
    }
  }, [showCopy, copy]);

  async function copyLink(target: HTMLButtonElement, key: string, id: string, generation: number) {
    const token = Symbol();
    copyAttempt.current = token;
    setCopy(undefined);
    const href = stepAddress?.(id, generation);
    if (!href) return;
    const stillCurrent = () => token === copyAttempt.current && target.isConnected && !target.disabled;
    try {
      await navigator.clipboard.writeText(href);
      if (stillCurrent()) setCopy({ key });
    } catch {
      if (stillCurrent()) setCopy({ key, fallback: href });
    }
  }

  const [instruction, setInstruction] = useState<(OutlineInstructionTarget & { trigger: HTMLButtonElement })>();
  const [titleTarget, setTitleTarget] = useState<(OutlineInstructionTarget & { trigger: HTMLElement })>();
  const [titleStatus, setTitleStatus] = useState('');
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
    const source = rows[from];
    const anchor = rows[source.siblings[source.rank + offset]];
    if (!onMove || busy || !anchor) return;
    moveFocus.current = { id: rows[from].id, from, trigger };
    onMove(rows[from].id, anchor.id, offset === -1 ? 'before' : 'after');
  }

  const instructionNote = instruction && sources.find(row => row.id === instruction.id && row.generation === instruction.generation);
  const titleNote = titleTarget && sources.find(row => row.id === titleTarget.id && row.generation === titleTarget.generation);
  useLayoutEffect(() => {
    if (!instruction || instructionNote) return;
    setInstruction(undefined);
    if (document.activeElement === document.body) listButton.current?.focus({ preventScroll: true });
  }, [instruction, instructionNote]);

  useLayoutEffect(() => {
    if (!titleTarget || (titleNote && titleAccess)) return;
    setTitleTarget(undefined);
    if (document.activeElement === document.body) listButton.current?.focus({ preventScroll: true });
  }, [titleTarget, titleNote, titleAccess]);

  function closeInstruction() {
    setInstruction(undefined);
    if (instruction?.trigger.isConnected) instruction.trigger.focus({ preventScroll: true });
    else listButton.current?.focus({ preventScroll: true });
  }

  function closeTitle() {
    setTitleTarget(undefined);
    if (titleTarget?.trigger instanceof HTMLButtonElement && titleTarget.trigger.isConnected) titleTarget.trigger.focus({ preventScroll: true });
    else listButton.current?.focus({ preventScroll: true });
  }

  const order = useOutlineMove(rows, tiles, busy || loading || error || titleTarget || instruction ? undefined : moveScope,
    (onMove && canEdit) ? (id, anchorId, side, trigger) => {
      const from = rows.findIndex(row => row.id === id);
      moveFocus.current = { id, from, trigger };
      onMove(id, anchorId, side);
    } : undefined);
  if (loading) return <p className="field-hint" role="status">Chargement du plan de présentation…</p>;
  if (error) return <div className="presentation-sequence">
    <p className="form-error" role="alert">{error}</p>
    <div><button type="button" className="button button-secondary" disabled={busy} onClick={onRetry}>Réessayer</button></div>
  </div>;

  // Geometry only, restricted to visible direct children already available in this view.
  const areas = new Map<string, BoardObject[]>();
  if (tiles && areaObjects) {
    for (const child of areaObjects) {
      if (!child.frameParentId || child.w <= 0 || child.h <= 0 || child.type === 'connector') continue;
      const members = areas.get(child.frameParentId) ?? [];
      if (members.length < 200) members.push(child);
      areas.set(child.frameParentId, members);
    }
  }
  const action = present ? 'Présenter' : 'Cadrer';
  return <div className="presentation-sequence">
    {busy && <p className="field-hint" role="status">Mise à jour du plan…</p>}
    {orderStatus && <p className="field-hint" role="status">{orderStatus}</p>}
    {titleStatus && <p className="field-hint" role="status">{titleStatus}</p>}
    {showCopy && copy && (copy.fallback ? <div className="outline-address">
      <label>Adresse du repère<input ref={address} readOnly value={copy.fallback} onFocus={event => event.currentTarget.select()}/></label>
      <span>Copiez ce lien pour une personne qui a déjà accès au tableau.</span>
      <button type="button" className="button button-secondary" onClick={() => setCopy(undefined)}>Fermer le lien</button>
    </div> : <p className="field-hint" role="status">Lien du repère copié.</p>)}
    {titleAccess && titleNote && <OutlineTitleEditor key={JSON.stringify([titleNote.id, titleNote.generation])} target={titleNote}
      sourceLabel={outlineLabel(titleNote.note)} initial={{ title: titleNote.title ?? null, titleVersion: titleNote.titleVersion ?? null,
        outlineVersion: titleAccess.outlineVersion }} access={titleAccess} onClose={closeTitle} onSaved={text => {
        setTitleStatus(text ? 'Titre du repère enregistré.' : 'Titre du repère réinitialisé.');
        closeTitle();
      }}/>}
    {instructionAccess && instructionNote && <OutlineInstruction key={JSON.stringify([instructionNote.id, instructionNote.generation])}
      id={instructionNote.id} generation={instructionNote.generation} label={instructionNote.title ?? outlineLabel(instructionNote.note)}
      access={instructionAccess} onClose={closeInstruction}/>}
    {rows.length ? <>
      <div className="presentation-outline-view" role="group" aria-label="Affichage du plan de présentation">
        {onMove && rows.length > 1 && <span className="presentation-outline-position" role="status">{order.message}</span>}
        <button ref={listButton} type="button" className="button button-secondary" aria-pressed={!tiles} onClick={() => setTiles(false)}>Liste</button>
        <button type="button" className="button button-secondary" aria-pressed={tiles} onClick={() => setTiles(true)}>Tuiles</button>
      </div>
      <ol ref={order.list} className={tiles ? 'presentation-sequence-list presentation-outline-tiles' : 'presentation-sequence-list'} role="list"
        aria-label="Repères du plan de présentation" aria-busy={busy}>
        {rows.map(({ id, generation, note, instructionPreview, title, level, rank, siblings, key, expandable, expanded }, index) => {
          const sourceLabel = outlineLabel(note);
          const label = title ?? sourceLabel;
          const instructionAction = instructionAccess?.save ? instructionPreview ? 'Modifier' : 'Ajouter' : 'Lire';
          const rename = (trigger: HTMLElement) => {
            setTitleStatus('');
            setTitleTarget({ id, generation, trigger });
          };
          const grip = onMove && canEdit && siblings.length > 1 && <button type="button" className="presentation-outline-grip"
            aria-label={`Déplacer ${label}`} {...order.bind(index)}>
            <svg width="16" height="20" viewBox="0 0 16 20" fill="currentColor" aria-hidden="true">
              <circle cx="5" cy="4" r="1.6"/><circle cx="11" cy="4" r="1.6"/>
              <circle cx="5" cy="10" r="1.6"/><circle cx="11" cy="10" r="1.6"/>
              <circle cx="5" cy="16" r="1.6"/><circle cx="11" cy="16" r="1.6"/>
            </svg>
          </button>;
          return <li key={key} data-outline-index={index} aria-level={level}
            data-outline-source={order.marker?.source === index || undefined} data-insert={order.insertion(index)}>
            {!tiles && grip}
            {expandable && <button type="button" className="presentation-branch-toggle" disabled={busy}
              aria-label={`${expanded ? 'Replier' : 'Déplier'} ${label}`} aria-expanded={expanded} onClick={() => toggleBranch(key)}>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>}
            {tiles ? <button type="button" className="presentation-outline-tile" aria-label={`${action} ${label}`}
              disabled={busy} onClick={() => onOpen(id, generation)}>
              <StepPreview note={note} label={sourceLabel} members={areas.get(note.id)}/>
              {(title || note.type === 'frame') && <span className="presentation-outline-tile-title" aria-hidden="true">{label}</span>}
            </button>
              : <div className="presentation-sequence-name"><strong onDoubleClick={titleAccess && !busy ? event => rename(event.currentTarget) : undefined}>{label}</strong>
                {instructionPreview && <span className="presentation-outline-instruction-preview">{instructionPreview}</span>}
              </div>}
            <div className="presentation-sequence-controls">
              {tiles && grip}
              {!tiles && <button type="button" className="button button-secondary outline-focus" aria-label={`${action} ${label}`}
                title={present ? 'Présenter ce repère' : 'Cadrer sur le tableau'} disabled={busy} onClick={() => onOpen(id, generation)}>
                <OutlineIcon name={present ? 'present' : 'focus'}/>
              </button>}
              {!tiles && onMove && siblings.length > 1 && <>
                <button type="button" className="button button-secondary presentation-outline-move" aria-label={`Monter ${label}`}
                  title="Monter" aria-disabled={busy || rank === 0} onBlur={event => {
                    if (event.relatedTarget instanceof Node) moveFocus.current = undefined;
                  }} onClick={event => move(event.currentTarget, index, -1)}><OutlineIcon name="up"/></button>
                <button type="button" className="button button-secondary presentation-outline-move" aria-label={`Descendre ${label}`}
                  title="Descendre" aria-disabled={busy || rank === siblings.length - 1} onBlur={event => {
                    if (event.relatedTarget instanceof Node) moveFocus.current = undefined;
                  }} onClick={event => move(event.currentTarget, index, 1)}><OutlineIcon name="down"/></button>
              </>}
              {!tiles && titleAccess && <button type="button" className="button button-secondary" aria-label={`Renommer ${label}`}
                title="Renommer le repère" aria-expanded={titleTarget?.id === id && titleTarget.generation === generation}
                disabled={busy} onClick={event => rename(event.currentTarget)}><OutlineIcon name="edit"/></button>}
              {instructionAccess && (instructionAccess.save || instructionPreview) &&
                <button type="button" className="button button-secondary" aria-label={`${instructionAction} la consigne de ${label}`}
                  title={`${instructionAction} la consigne`} data-instruction={!!instructionPreview || undefined}
                  disabled={busy} onClick={event => setInstruction({ id, generation, trigger: event.currentTarget })}>
                  <OutlineIcon name="instruction"/>
                </button>}
              {!tiles && stepAddress && <button type="button" className="button button-secondary" aria-label={`Copier le lien vers ${label}`}
                title="Copier le lien du repère" disabled={busy} onClick={event => void copyLink(event.currentTarget, key, id, generation)}>
                <OutlineIcon name="link"/>
              </button>}
              {canEdit && <button type="button" className="button button-secondary outline-remove" aria-label={`Retirer ${label}`}
                title="Retirer du plan et conserver l’objet" disabled={busy} onClick={() => onRemove(id)}><OutlineIcon name="remove"/></button>}
            </div>
          </li>;
        })}
      </ol>
    </> : !busy && <p className="field-hint" role="status">Aucun repère dans le plan de présentation.</p>}
  </div>;
}
