import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Eye, EyeOff, LayoutGrid, List, Play } from 'lucide-react';
import { objectBodyFill, textStyle } from './canvas-object-style';
import { frameAppearance, frameBox } from '../server/frame-appearance.mjs';
import type { BoardObject } from './model';
import { outlineObjectKinds, type OutlineObjectKind } from '../server/outline-step-kinds.mjs';
import { readableText } from './object-text';
import OutlineInstruction, { type OutlineInstructionAccess, type OutlineInstructionTarget } from './OutlineInstruction';
import OutlineTitleEditor, { type OutlineTitleAccess } from './OutlineTitleEditor';
import { projectStickySketch, sketchInk, stickySketchStrokeWidth } from './sticky-sketch';
import { stickyTextLayout } from './sticky-text-layout';
import { visibleBranches, type OutlineRow } from './outline-branches';
import { SketchPreview } from './outline/SketchPreview';
import { AddStep, type OutlineAdditions } from './outline/AddStep';
import { useOutlineMove } from './use-outline-move';
import { sourceLabel as outlineLabel, stepLabel } from './outline/step-label';
import BoardContextMenu, { type BoardContextAction } from './BoardContextMenu';
import './presentation.css';
import { shapeRotationDegrees } from '../server/shape-rotation.mjs';
import './outline-move.css';
import './outline/outline-panel.css';
import { t } from './i18n/text.ts';
import { fieldOpen } from './typing/unasked-close.ts';

export type PresentationOutlineState = {
  version: string;
  instructionsSupported?: boolean;
  paragraphsSupported?: boolean;
  framesSupported?: boolean;
  nestingSupported?: boolean;
  objectsSupported?: boolean;
  titlesSupported?: boolean;
  steps: { id: string; generation: number; parentId?: string; kind?: 'text' | 'frame' | OutlineObjectKind; instructionPreview?: string; title?: string | null; titleVersion?: string }[];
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
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};

function OutlineIcon({ name }: { name: keyof typeof tools }) {
  return <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={tools[name]}/></svg>;
}

type Props = {
  /** Un titre ou une consigne s’écrit : le plan garde sa forme. */
  writing?: (open: boolean) => void;
  /** Volet ouvert à côté du tableau ; sinon, une fenêtre par-dessus. */
  panel?: { closeButton: RefObject<HTMLButtonElement | null> };
  currentId?: string;
  /** Étape qui vient d’être ajoutée et dont le titre reste à taper. */
  rename?: string;
  onRenaming?: () => void;
  stepAddress?: (id: string, generation: number) => string | undefined;
  areaObjects?: BoardObject[];
  /** Traits de chaque étape dessinée ; un croquis en a plusieurs. */
  drawings?: ReadonlyMap<string, readonly BoardObject[]>;
  rows: OutlineRow[];
  loading: boolean;
  busy: boolean;
  canEdit: boolean;
  present?: boolean;
  presentVeiled?: { frameIds: readonly string[]; open: (id: string, generation: number) => void };
  error?: string;
  orderStatus?: string;
  instructionAccess?: OutlineInstructionAccess;
  titleAccess?: OutlineTitleAccess;
  onMove?: (id: string, anchorId: string, side: 'before' | 'after') => void;
  moveScope?: string;
  onOpen: (id: string, generation: number) => void;
  onRemove: (id: string) => void;
  onRetry: () => void;
  additions?: OutlineAdditions;
  /**
   * `hidden` : les étapes masquées sur le tableau. `content` : tout ce que leurs rideaux cachent, étapes comprises.
   * Sans `toggle`, elles sont signalées et leur contenu n’est pas nommé.
   */
  covers?: { hidden: ReadonlySet<string>; content: ReadonlySet<string>; toggle?: (id: string, generation: number, hide: boolean) => void };
  onPresent?: () => void;
};

function StepPreview({ note, label, members, strokes, widthLimit = 128 }: { note: BoardObject; label: string; members?: BoardObject[]; strokes?: readonly BoardObject[]; widthLimit?: number }) {
  if (strokes?.length) return <SketchPreview strokes={strokes} widthLimit={widthLimit}/>;
  const paragraph = note.type === 'text';
  const rotation = shapeRotationDegrees(note);
  const angle = rotation * Math.PI / 180;
  const horizontal = Math.abs(Math.cos(angle));
  const vertical = Math.abs(Math.sin(angle));
  const { x: left, y: top, w, h } = note.type === 'frame' ? frameBox(note) : note;
  const width = Math.max(1, w);
  const height = Math.max(1, h);
  const scale = Math.min(widthLimit / (width * horizontal + height * vertical), 86 / (width * vertical + height * horizontal));
  if (note.type === 'frame') {
    const { fill, stroke, strokeWidth, linePattern } = frameAppearance(note);
    return <span className="presentation-outline-area" aria-hidden="true" style={{
      width: width * scale, height: height * scale, backgroundColor: fill, opacity: note.opacity ?? 1,
      borderStyle: linePattern, borderColor: stroke, borderWidth: strokeWidth ? Math.max(1, strokeWidth * scale) : 0,
    }}>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height="100%">
        {members?.map(member => {
          const x = member.x - left;
          const y = member.y - top;
          const angle = shapeRotationDegrees(member);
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
  const other = outlineObjectKinds.has(note.type);
  const sketch = paragraph || other ? [] : projectStickySketch({ x: 0, y: 0, w: width, h: height, stickySketch: note.stickySketch });
  const strokeWidth = stickySketchStrokeWidth(width, height);
  const borderWidth = paragraph ? 0 : note.strokeWidth ?? 1;
  const excerpt = paragraph ? note.text?.trim().match(/^[\s\S]{1,180}/u)?.[0] ?? label : other ? readableText(note).slice(0, 60) : label;
  const scaledFontSize = other ? 9 : (paragraph ? fontSize : stickyTextLayout(note, label).size) * scale;
  return <span className={paragraph ? 'presentation-outline-paragraph' : 'presentation-outline-note'} aria-hidden="true" style={{
    width: width * scale, height: height * scale, backgroundColor: objectBodyFill(note),
    color: textColor, fontWeight, fontStyle, textAlign, fontSize: Math.min(20, Math.max(9, scaledFontSize)),
    borderRadius: note.type === 'ellipse' || note.shape === 'ellipse' ? '50%' : 6, borderColor: note.stroke ?? '#25244614',
    borderWidth: borderWidth ? Math.max(1, borderWidth * scale) : 0, opacity: note.opacity ?? 1, transform: `rotate(${rotation}deg)`,
  }}>
    {sketch.length > 0 && <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {sketch.map((stroke, index) => stroke.length === 1
        ? <circle key={index} cx={stroke[0].x} cy={stroke[0].y} r={strokeWidth / 2} fill={sketchInk(note)}/>
        : <polyline key={index} points={stroke.map(({ x, y }) => `${x},${y}`).join(' ')} fill="none" stroke={sketchInk(note)}
          strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>)}
    </svg>}
    <span className="presentation-outline-note-label">{excerpt}</span>
  </span>;
}

/** Emplacement d’une saisie en cours : elle suit sa carte sans être recréée, donc sans perdre son texte. */
function EditorSlot({ host }: { host: HTMLElement }) {
  const place = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { place.current?.append(host); }, [host]);
  return <div ref={place} className="outline-editor-slot"/>;
}

export default function PresentationOutline({ writing, panel, currentId, areaObjects, drawings, rows: sources, stepAddress, loading, busy, canEdit, present, presentVeiled, error, orderStatus, instructionAccess, titleAccess, moveScope, onMove, onOpen,
  onRemove, onRetry, additions, covers, onPresent, rename, onRenaming }: Props) {
  const [tiles, setTiles] = useState(false);
  const instructionId = useId();
  const [expandedKeys, setExpandedKeys] = useState(() => new Set<string>());
  const rows = visibleBranches(sources, expandedKeys, tiles);
  // L’étape présentée ou sélectionnée reste visible, même rangée sous une autre.
  useLayoutEffect(() => {
    const byId = new Map(sources.map(step => [step.id, step]));
    const branch: string[] = [];
    for (let parent = currentId && byId.get(currentId)?.parentId; parent; parent = byId.get(parent)?.parentId) {
      const step = byId.get(parent);
      if (step) branch.push(JSON.stringify([step.id, step.generation]));
    }
    if (branch.length) setExpandedKeys(previous => branch.every(key => previous.has(key)) ? previous : new Set([...previous, ...branch]));
    // Une seule fois par étape : la replier ensuite reste possible.
  }, [currentId]);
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
  const [copy, setCopy] = useState<{ key: string; trigger: HTMLButtonElement; fallback?: string }>();
  const address = useRef<HTMLInputElement>(null);
  const showCopy = copy && stepAddress && rows.some(row => row.key === copy.key);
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
      if (stillCurrent()) setCopy({ key, trigger: target });
    } catch {
      if (stillCurrent()) setCopy({ key, trigger: target, fallback: href });
    }
  }

  const [instructionHost] = useState(() => document.createElement('div'));
  const [instruction, setInstruction] = useState<(OutlineInstructionTarget & { trigger: HTMLButtonElement })>();
  const [titleTarget, setTitleTarget] = useState<(OutlineInstructionTarget & { trigger: HTMLButtonElement })>();
  const [titleStatus, setTitleStatus] = useState('');
  const written = useRef(writing);
  useLayoutEffect(() => { written.current = writing; });
  const editing = Boolean(instruction || titleTarget);
  useLayoutEffect(() => {
    if (!editing) return;
    written.current?.(true);
    return () => written.current?.(false);
  }, [editing]);
  const listButton = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ key: string; trigger: HTMLButtonElement; scrolled: number | undefined }>();
  useLayoutEffect(() => {
    if (!menu || (!loading && !error && !busy && menu.trigger.isConnected && rows.some(row => row.key === menu.key))) return;
    if (document.activeElement === document.body) {
      (menu.trigger.isConnected ? menu.trigger : listButton.current)?.focus({ preventScroll: true });
    }
    setMenu(undefined);
  }, [menu, rows, loading, error, busy]);

  function closeMenu(restoreFocus: boolean) {
    setMenu(undefined);
    if (restoreFocus && menu?.trigger.isConnected) menu.trigger.focus({ preventScroll: true });
  }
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

  // ↑ et ↓ vont d’étape en étape et la vue suit. Pendant une lecture du plan, seule la dernière étape atteinte est retenue.
  const awaitedStep = useRef<OutlineInstructionTarget>(undefined);
  useEffect(() => {
    const step = awaitedStep.current;
    if (busy || !step) return;
    awaitedStep.current = undefined;
    onOpen(step.id, step.generation);
  }, [busy]);

  function stepThrough(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const offset = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!offset || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const step = rows[index + offset];
    const target = order.list.current?.querySelector<HTMLButtonElement>(`[data-outline-index="${index + offset}"] :is(.outline-focus, .presentation-outline-tile)`);
    if (!step || !target) return;
    target.focus();
    if (!panel) return;
    if (busy) awaitedStep.current = step;
    else onOpen(step.id, step.generation);
  }

  /** Contenu caché à cette personne : qui anime garde la main sur l’étape masquée. */
  const concealed = (id: string) => !covers?.toggle && Boolean(covers?.content.has(id));
  const instructionNote = instruction && !concealed(instruction.id)
    ? sources.find(row => row.id === instruction.id && row.generation === instruction.generation) : undefined;
  const titleNote = titleTarget && sources.find(row => row.id === titleTarget.id && row.generation === titleTarget.generation);
  const focusedStep = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!panel || !focusedStep.current || focusedStep.current.isConnected) return;
    focusedStep.current = null;
    if (document.activeElement === document.body) (listButton.current ?? panel.closeButton.current)?.focus({ preventScroll: true });
  });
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

  const newStep = rename && !busy && titleAccess ? sources.find(row => row.id === rename) : undefined;
  useLayoutEffect(() => {
    if (!newStep || !listButton.current) return;
    // Le champ ne prend jamais le clavier à qui écrit déjà, ici ou sur le tableau.
    if (!titleTarget && !instruction && !fieldOpen()) setTitleTarget({ id: newStep.id, generation: newStep.generation, trigger: listButton.current });
    onRenaming?.();
  }, [newStep]);

  function closeTitle(restoreFocus = true) {
    setTitleTarget(undefined);
    if (!restoreFocus) return;
    if (titleTarget?.trigger.isConnected) titleTarget.trigger.focus({ preventScroll: true });
    else listButton.current?.focus({ preventScroll: true });
  }

  const order = useOutlineMove(rows, tiles, busy || loading || error || titleTarget || instruction ? undefined : moveScope,
    (onMove && canEdit) ? (id, anchorId, side, trigger) => {
      const from = rows.findIndex(row => row.id === id);
      moveFocus.current = { id, from, trigger };
      onMove(id, anchorId, side);
    } : undefined);
  // Le message le plus récent prend la ligne.
  const { dismiss: dismissMove } = order;
  useLayoutEffect(() => {
    if (!orderStatus) return;
    setTitleStatus('');
    setCopy(current => current?.fallback ? current : undefined);
    dismissMove();
  }, [dismissMove, orderStatus]);
  if (loading) return <p className="field-hint" role="status">{t('Chargement du plan de présentation…')}</p>;
  if (error) return <div className="presentation-sequence">
    <p className="form-error" role="alert">{error}</p>
    <div><button type="button" className="button button-secondary" disabled={busy} onClick={onRetry}>{t('Réessayer')}</button></div>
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
  const titleEditor = titleAccess && titleNote && <OutlineTitleEditor key={JSON.stringify([titleNote.id, titleNote.generation])} target={titleNote}
    sourceLabel={outlineLabel(titleNote.note)} initial={{ title: titleNote.title ?? null, titleVersion: titleNote.titleVersion ?? null,
      outlineVersion: titleAccess.outlineVersion }} access={titleAccess} onClose={closeTitle} onSaved={(text, restoreFocus) => {
      setCopy(undefined);
      setTitleStatus(text ? t('Titre de l’étape enregistré.') : t('Titre de l’étape réinitialisé.'));
      closeTitle(restoreFocus);
    }}/>;
  const instructionEditor = instructionAccess && instructionNote && <OutlineInstruction key={JSON.stringify([instructionNote.id, instructionNote.generation])}
    id={instructionNote.id} generation={instructionNote.generation} label={stepLabel(instructionNote, concealed(instructionNote.id))}
    written={Boolean(instructionNote.instructionPreview)}
    access={instructionAccess} onClose={closeInstruction}/>;
  const canPresentFrameVeiled = (note: BoardObject) => note.type === 'frame' && !note.frameParentId && !note.gridArea
    && presentVeiled?.frameIds.includes(note.id);
  return <div className="presentation-sequence">
    {showCopy && copy?.fallback && <div className="outline-address">
      <label>{t('Adresse de l’étape')}<input ref={address} readOnly value={copy.fallback} onFocus={event => event.currentTarget.select()}/></label>
      <span>{t('Copiez ce lien pour une personne qui a déjà accès au tableau.')}</span>
      <button type="button" className="button button-secondary" onClick={() => {
        setCopy(undefined);
        (copy.trigger.isConnected ? copy.trigger : listButton.current)?.focus({ preventScroll: true });
      }}>{t('Fermer le lien')}</button>
    </div>}
    {tiles && titleEditor}
    {instructionEditor && (tiles || !rows.some(row => row.id === instructionNote.id)) && <EditorSlot host={instructionHost}/>}
    {rows.length ? <>
      {presentVeiled && rows.some(({ note }) => canPresentFrameVeiled(note)) && <p className="field-hint">
        {t('Le voile concerne uniquement les personnes qui suivent la présentation commune.')}
      </p>}
      <div className="presentation-outline-view" role="group" aria-label={t('Affichage du plan de présentation')}>
        {/* Une seule ligne réservée : un message qui pousserait la liste ferait manquer le second clic d’un double-clic. */}
        <span className="presentation-outline-position" role="status" data-busy={busy || undefined}>{busy ? t('Mise à jour du plan…')
          : order.message || (showCopy && !copy?.fallback ? t('Lien de l’étape copié.') : titleStatus || orderStatus)}</span>
        <button ref={listButton} type="button" className="button button-secondary" aria-label={t('Liste')} title={t('Liste')} aria-pressed={!tiles}
          onClick={() => setTiles(false)}><List size={17} aria-hidden="true"/></button>
        <button type="button" className="button button-secondary" aria-label={t('Tuiles')} title={t('Tuiles')} aria-pressed={tiles}
          onClick={() => setTiles(true)}><LayoutGrid size={16} aria-hidden="true"/></button>
      </div>
      <ol ref={order.list} className={tiles ? 'presentation-sequence-list presentation-outline-tiles' : 'presentation-sequence-list'} role="list"
        aria-label={t('Étapes du plan de présentation')} aria-busy={busy} onScroll={event => {
          // Le navigateur annonce un défilement après coup : celui d’avant l’ouverture du menu ne le ferme pas.
          if (menu && event.currentTarget.scrollTop !== menu.scrolled) closeMenu(true);
        }}>
        {rows.map(({ id, generation, note, instructionPreview: written, title, level, rank, number, siblings, key, expandable, expanded }, index) => {
          const covered = covers?.hidden.has(id);
          const instructionPreview = concealed(id) ? undefined : written;
          const label = stepLabel({ note, title }, concealed(id));
          const named = present ? t('Présenter {name}', { name: label }) : t('Cadrer {name}', { name: label });
          const editingTitle = !tiles && titleNote?.id === id && titleEditor;
          const instructionAction = instructionAccess?.save ? instructionPreview ? t('Modifier la consigne') : t('Ajouter la consigne') : t('Lire la consigne');
          const canOpenInstruction = instructionAccess && !concealed(id) && (instructionAccess.save || instructionPreview);
          const canPresentVeiled = canPresentFrameVeiled(note);
          const hasMenu = Boolean(titleAccess || canOpenInstruction || stepAddress || canEdit || canPresentVeiled);
          const activeMenu = hasMenu && menu?.key === key ? menu : undefined;
          const actions: BoardContextAction[] = [];
          if (activeMenu) {
            const trigger = activeMenu.trigger;
            if (canPresentVeiled) actions.push({ label: t('Présenter sous voile'), icon: <EyeOff size={17} aria-hidden="true"/>,
              run: () => presentVeiled?.open(id, generation) });
            if (titleAccess) actions.push({ label: t('Renommer'), icon: <OutlineIcon name="edit"/>, run: () => {
              setTitleStatus('');
              setTitleTarget({ id, generation, trigger });
            } });
            if (canOpenInstruction) actions.push({ label: instructionAction, icon: <OutlineIcon name="instruction"/>,
              run: () => setInstruction({ id, generation, trigger }) });
            if (stepAddress) actions.push({ label: t('Copier le lien'), icon: <OutlineIcon name="link"/>,
              run: () => void copyLink(trigger, key, id, generation) });
            if (canEdit && onMove && siblings.length > 1) {
              actions.push({ label: t('Monter'), icon: <OutlineIcon name="up"/>, disabled: rank === 0,
                run: () => move(trigger, index, -1) });
              actions.push({ label: t('Descendre'), icon: <OutlineIcon name="down"/>, disabled: rank === siblings.length - 1,
                run: () => move(trigger, index, 1) });
            }
            if (canEdit) actions.push({ label: t('Retirer du plan'), icon: <OutlineIcon name="remove"/>, danger: true, run: () => {
              const fallback = rows.length > 1 ? listButton.current
                : panel?.closeButton.current ?? trigger.closest('dialog')?.querySelector<HTMLButtonElement>('.dialog-heading button');
              fallback?.focus({ preventScroll: true });
              onRemove(id);
            } });
          }
          const grip = onMove && canEdit && siblings.length > 1 && <button type="button" className="presentation-outline-grip"
            aria-label={t('Déplacer {label}', { label })} {...order.bind(index)}>
            <svg width="16" height="20" viewBox="0 0 16 20" fill="currentColor" aria-hidden="true">
              <circle cx="5" cy="4" r="1.6"/><circle cx="11" cy="4" r="1.6"/>
              <circle cx="5" cy="10" r="1.6"/><circle cx="11" cy="10" r="1.6"/>
              <circle cx="5" cy="16" r="1.6"/><circle cx="11" cy="16" r="1.6"/>
            </svg>
          </button>;
          const current = currentId === id || undefined;
          const stepButton = {
            ...(grip && order.bindStep(index)),
            'aria-current': current, disabled: !panel && busy, 'aria-disabled': panel && busy ? true : undefined,
            onFocus: panel ? (event: FocusEvent<HTMLButtonElement>) => { focusedStep.current = event.currentTarget; } : undefined,
            onBlur: panel ? (event: FocusEvent<HTMLButtonElement>) => {
              if (event.relatedTarget) focusedStep.current = null;
            } : undefined,
            onClick: () => { if (!busy) onOpen(id, generation); },
            onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => stepThrough(event, index),
            onDoubleClick: titleAccess ? (event: MouseEvent<HTMLButtonElement>) => {
              setTitleStatus('');
              setTitleTarget({ id, generation, trigger: event.currentTarget });
            } : undefined,
          };
          const eye = covers && (covers.toggle && (covered || (drawings?.get(id)?.length ?? 0) < 2)
            ? <button type="button" className="button button-secondary" aria-label={covered ? t('Révéler {name}', { name: label }) : t('Masquer {name}', { name: label })}
              title={covered ? t('Révéler l’étape sur le tableau') : t('Masquer l’étape sur le tableau')} aria-pressed={covered} aria-disabled={busy}
              onClick={() => { if (!busy) covers.toggle?.(id, generation, !covered); }}>
              {covered ? <EyeOff size={17} aria-hidden="true"/> : <Eye size={17} aria-hidden="true"/>}
            </button>
            : covered && <span className="outline-step-hidden" title={t('Étape masquée')}><EyeOff size={17} aria-hidden="true"/></span>);
          return <li key={key} data-outline-index={index} aria-level={level}
            data-outline-source={order.marker?.source === index || undefined} data-insert={order.insertion(index)} data-covered={covered || undefined}>
            {!tiles && <span className="outline-step-number" aria-hidden="true">{number}</span>}
            {!tiles && grip}
            {expandable && <button type="button" className="presentation-branch-toggle" disabled={busy}
              aria-label={expanded ? t('Replier {name}', { name: label }) : t('Déplier {name}', { name: label })} aria-expanded={expanded} onClick={() => toggleBranch(key)}>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </button>}
            {tiles ? <button type="button" className="presentation-outline-tile" aria-label={named}
              {...stepButton}>
              {covered || concealed(id) ? <span className="outline-tile-cover" aria-hidden="true"><EyeOff size={22}/></span>
                : <StepPreview note={note} label={outlineLabel(note)} members={areas.get(note.id)} strokes={drawings?.get(id)} widthLimit={panel ? 88 : undefined}/>}
              {(title || covered || concealed(id) || note.type === 'frame' || (outlineObjectKinds.has(note.type) && !readableText(note))) && <span className="presentation-outline-tile-title" aria-hidden="true">{label}</span>}
            </button>
              : editingTitle || <button type="button" className="presentation-sequence-name outline-focus" aria-label={named}
                aria-describedby={instructionPreview ? `${instructionId}-${index}` : undefined}
                title={present ? t('Présenter cette étape') : t('Cadrer sur le tableau')} {...stepButton}>
                <span className="presentation-row-label">
                  <strong>{label}</strong>
                  {instructionPreview && <span id={`${instructionId}-${index}`} className="presentation-outline-instruction-preview">{instructionPreview}</span>}
                </span>
              </button>}
            {(tiles && grip || hasMenu || eye) && <div className="presentation-sequence-controls">
              {tiles && <span className="outline-step-number" aria-hidden="true">{number}</span>}
              {tiles && grip}
              {eye}
              {!tiles && canPresentVeiled && <button type="button" className="button button-secondary"
                aria-label={t('Présenter {label} sous voile', { label })} title={t('Présenter sous voile dans la projection commune')}
                aria-disabled={busy} onClick={() => { if (!busy) presentVeiled?.open(id, generation); }}>
                <EyeOff size={17} aria-hidden="true"/>
              </button>}
              {hasMenu && <button type="button" className="button button-secondary" aria-label={t('Actions pour {label}', { label })}
                title={t('Actions de l’étape')} aria-haspopup="menu" aria-expanded={!!activeMenu} aria-disabled={busy}
                onBlur={event => {
                  if (event.relatedTarget instanceof Node) moveFocus.current = undefined;
                }} onClick={event => {
                  if (busy) return;
                  if (activeMenu) closeMenu(true);
                  else setMenu({ key, trigger: event.currentTarget, scrolled: order.list.current?.scrollTop });
                }}>
                <OutlineIcon name="more"/>
              </button>}
              {activeMenu && !busy && <BoardContextMenu anchor={activeMenu.trigger}
                label={t('Actions pour {label}', { label })} actions={actions} close={closeMenu}/>}
            </div>}
            {!tiles && instructionNote?.id === id && instructionEditor && <EditorSlot host={instructionHost}/>}
          </li>;
        })}
      </ol>
    </> : !busy && <div className="outline-empty">
      <p className="field-hint" role="status">{t('Aucune étape dans le plan de présentation.')}</p>
      {canEdit && <p>{t('Une étape est une zone ou un objet du tableau. Leur ordre ici est celui de la présentation, seul ou à plusieurs.')}</p>}
    </div>}
    {instructionEditor && createPortal(instructionEditor, instructionHost)}
    {covers?.toggle && covers.hidden.size > 0 && <p className="field-hint">{t('Masquer cache une étape à l’écran seulement : les membres et les visiteurs qui peuvent modifier la reçoivent, et les exports la gardent. N’y laissez rien de confidentiel.')}</p>}
    {(onPresent || additions) && <div className="outline-footer">
      {additions && <AddStep additions={additions} busy={busy}/>}
      {onPresent && <button type="button" className="button button-primary" onClick={onPresent}><Play size={16} aria-hidden="true"/>{t('Présenter')}</button>}
    </div>}
  </div>;
}
