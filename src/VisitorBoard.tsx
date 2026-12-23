import { ChevronDown, Circle, Hand, Keyboard, MessageSquare, MousePointer2, MoveDiagonal, Palette, Pen, RectangleHorizontal, Redo2, Shapes, StickyNote, Tag, Trash2, Type, Undo2, Waypoints, X } from 'lucide-react';
import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore,
  type ComponentProps, type KeyboardEvent, type Ref } from 'react';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import BoardContextMenu from './BoardContextMenu';
import { boardBackgrounds, defaultBoardBackground } from './board-background';
import CodeBlockEditor from './CodeBlockEditor';
import { defaultBrushPresets } from './brush-settings';
import { canonicalFillColor, objectBodyFill, renderedLabelColor, textStyle } from './canvas-object-style';
import type { BoardObject, CameraCommand, CanvasContextRequest, CanvasSelectionFocusRequest } from './model';
import { gridColorName } from './color-grid';
import { VisitorColorPalette } from './SelectionColorSwatches';
import VisitorConnectorPicker from './VisitorConnectorPicker';
import VisitorConnectorStyleActions from './VisitorConnectorStyleActions';
import { readTagColors } from './board-tags';
import StickyTags from './StickyTags';
import { stickyTagKey } from './sticky-tags';
import { stickyBorderInk, type StickyFormat } from './sticky-appearance';
import VisitorNoteSize from './VisitorNoteSize';
import { stickyFormat } from './sticky-appearance';
import { coveredView, curtainObjects, withoutCovered } from './outline/covers';
import OutlineCovers from './outline/OutlineCovers';
import VisitorNoteTextStyle from './VisitorNoteTextStyle';
import VisitorNoteComments, { sameCommentTarget, type VisitorCommentDraft, type VisitorCommentTarget } from './VisitorNoteComments';
import VisitorShapeActions from './VisitorShapeActions';
import { useVisitorLive, type VisitorLiveConnection } from './use-visitor-live';
import { useVisitorNotes, type VisitorNoteRemovalTarget, type StickyShapeGeometry } from './use-visitor-notes';
import { applyVisitorProjection, type VisitorProjectionDelta } from './visitor-projection';
import { passphraseRequiredCode, VisitorRequestError, visitorRequest as request,
  type UnchangedVisitorSnapshot, type VisitorBasicShapeType, type VisitorConnectorStyleTarget, type VisitorNoteHistoryAction, type VisitorNoteTextStyleChange,
  type VisitorSnapshot, type VisitorSnapshotRead } from './visitor-board-api';
import { useCompactBoard } from './use-compact-board';
import { holdsBoardFocus } from './typing/typed-keys';
import { acceptsVote } from '../server/voting-objects.mjs';
import { useVoting } from './facilitation/use-voting';
import { visitorVoting } from './facilitation/voting-api';
import PrivateNotice from './facilitation/PrivateNotice';
import { canvasToolAllowed, noHiddenTool, type HiddenTools } from './facilitation/participant-limits';
import VotingBar from './facilitation/VotingBar';
import './visitor-board.css';

interface ReadTarget { id: string; boardId: string; linkId: string }
type VisitorNoteMenu = CanvasContextRequest & {
  comment?: VisitorCommentTarget;
  removal?: VisitorNoteRemovalTarget;
  formatting?: { id: string; scope: string; generation: number; epoch: symbol };
};
type VisitorTextObject = BoardObject & { type: 'code' | 'document' | 'chart' };
type CanvasModule = typeof import('./Canvas');
type DocumentModule = typeof import('./BoardDocumentEditor');
type ChartModule = typeof import('./BoardChartPanel');
const noAction = () => {};
const noSave = () => false;
const compactVisitorControls = '(max-width: 980px)';
const visitorToolsAtTop = () => window.matchMedia(compactVisitorControls).matches;

function watchVisitorControls(update: () => void) {
  const media = window.matchMedia(compactVisitorControls);
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}

const visitorLinkIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const readingLabels = {
  code: { title: 'Bloc de code', open: 'Lire le code', close: 'Fermer le bloc de code' },
  document: { title: 'Document', open: 'Lire le document', close: 'Fermer le document' },
  chart: { title: 'Graphique', open: 'Lire le graphique', close: 'Fermer le graphique' },
};

function isReadable(object: BoardObject): object is VisitorTextObject {
  return object.type === 'code' || object.type === 'document' || object.type === 'chart';
}

function findReadable(objects: BoardObject[], id: string) {
  return objects.find((object): object is VisitorTextObject => object.id === id && isReadable(object));
}

function currentCommentTarget(snapshot: VisitorSnapshot | null, connection: VisitorLiveConnection | null,
  read: VisitorSnapshotRead | undefined, id: string): VisitorCommentTarget | undefined {
  const permissions = snapshot?.contribution;
  if (!snapshot || !connection?.writable || snapshot.linkId !== connection.linkId || read?.scope !== connection.scope
    || read.connectionEpoch !== connection.epoch || !permissions?.noteComments || !permissions.writable) return;
  const note = snapshot.objects.find(object => object.id === id);
  const permission = permissions.notes.find(object => object.id === id);
  if (!permission || !note || note.type !== 'sticky' || note.locked || note.groupId) return;
  return { linkId: snapshot.linkId, scope: connection.scope, objectId: id, createdRevision: permission.createdRevision };
}

function VisitorStructuredReader({ kind, text, close }: { kind: 'document' | 'chart'; text: string; close: () => void }) {
  const [module, setModule] = useState<DocumentModule | ChartModule>();
  const [failed, setFailed] = useState(false);
  const label = kind === 'document' ? 'document' : 'graphique';

  useEffect(() => {
    let cancelled = false;
    const loading = kind === 'document' ? import('./BoardDocumentEditor') : import('./BoardChartPanel');
    void loading.then(value => { if (!cancelled) setModule(value); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [kind]);

  if (!module) return failed ? <p className="form-error" role="alert">Le {label} n’a pas pu être chargé.</p>
    : <p role="status">Chargement du {label}…</p>;
  const Reader = module.default;
  return <Reader text={text} readOnly save={noSave} close={close}/>;
}

function VisitorReadingDialog({ object, trigger, close }: { object: VisitorTextObject; trigger: HTMLElement | null; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const labels = readingLabels[object.type];
  const headingId = `visitor-${object.type}-title`;
  useLayoutEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    modal.showModal();
    return () => {
      if (modal.open) modal.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [trigger]);

  return <dialog ref={dialog} className="dialog dialog-wide" aria-labelledby={headingId}
    onCancel={event => { event.preventDefault(); close(); }}>
    <div className="dialog-content">
      <div className="dialog-heading">
        <h2 id={headingId}>{labels.title}</h2>
        <button type="button" className="button button-secondary" onClick={close}>{labels.close}</button>
      </div>
      {object.type === 'code' ? <CodeBlockEditor text={object.text ?? null} readOnly save={noSave} close={close}/>
        : <VisitorStructuredReader kind={object.type} text={object.text ?? ''} close={close}/>}
    </div>
  </dialog>;
}

function VisitorStrokeWidthControl({ value, disabled, choose }: { value: number; disabled: boolean; choose: (width: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  const width = Number(draft);
  const valid = draft.trim() !== '' && Number.isFinite(width) && width >= 0 && width <= 32;
  return <fieldset className="visitor-stroke-width" disabled={disabled}>
    <legend>Épaisseur du contour</legend>
    <div className="visitor-stroke-width__presets">
      {[0, 1, 2, 4, 8].map(option => <button key={option} type="button" className="button button-secondary"
        aria-label={option === 0 ? 'Masquer le contour' : `Épaisseur ${option}`} aria-pressed={option === value}
        onClick={() => choose(option)}>{option === 0 ? 'Aucun' : option}</button>)}
    </div>
    <form className="visitor-stroke-width__manual" onSubmit={event => {
      event.preventDefault();
      if (valid) choose(width);
    }}>
      <label>Épaisseur personnalisée<input type="number" min={0} max={32} step="any" value={draft}
        onChange={event => setDraft(event.currentTarget.value)}/></label>
      <button type="submit" className="button button-secondary" disabled={!valid}>Appliquer l’épaisseur</button>
    </form>
  </fieldset>;
}

function VisitorNoteActions({ note, format, disabled, group, epoch, chooseColor, colorEpoch, resize, textEpoch, changeTextStyle, remove, restoreFocus, effectiveInk,
  openSize, openText, openTags, changeTags, tagsPending, availableTags, chooseStroke, strokeEpoch, chooseStrokeWidth, strokeWidthEpoch, shape, changeFormat }: {
  note: BoardObject;
  format?: BoardLabelTextFormat;
  effectiveInk?: string;
  disabled: boolean;
  group: (element: HTMLDivElement | null) => void;
  epoch?: symbol;
  openSize: Ref<(focusFormat?: boolean) => void>;
  openText: Ref<() => void>;
  openTags: Ref<() => void>;
  changeTags?: (next: string[], expected: string[], accept?: () => void) => boolean;
  tagsPending?: boolean;
  availableTags: () => string[];
  chooseColor?: (color: string) => boolean;
  colorEpoch?: symbol;
  chooseStroke?: (color: string) => boolean;
  strokeEpoch?: symbol;
  chooseStrokeWidth?: (width: number) => boolean;
  strokeWidthEpoch?: symbol;
  resize?: ComponentProps<typeof VisitorNoteSize>['resize'];
  shape?: StickyShapeGeometry;
  changeFormat?: (before: StickyShapeGeometry, format: StickyFormat) => boolean;
  textEpoch?: symbol;
  changeTextStyle?: (change: VisitorNoteTextStyleChange) => boolean;
  remove?: () => void;
  restoreFocus: (button: HTMLButtonElement) => void;
}) {
  const [panel, setPanel] = useState<'color' | 'stroke' | 'size' | 'text' | 'tags'>();
  const root = useRef<HTMLDivElement | null>(null);
  const panelEpoch = useRef(epoch);
  const attachGroup = useCallback((element: HTMLDivElement | null) => { root.current = element; group(element); }, [group]);
  const colorId = useId();
  const tagsId = useId();
  const tagsButton = useRef<HTMLButtonElement>(null);
  const tagsInput = useRef<HTMLInputElement>(null);
  const tagsPanel = useRef<HTMLDivElement>(null);
  const colorButton = useRef<HTMLButtonElement>(null);
  const strokeButton = useRef<HTMLButtonElement>(null);
  const [colorSource, setColorSource] = useState<{ value: string; sampleColor?: string; epoch: symbol; choose: (value: string) => boolean;
    width?: { value: number; epoch: symbol; choose: (width: number) => boolean } }>();
  const [colorFeedback, setColorFeedback] = useState('');
  const removalPress = useRef<{ pointerId: number; remove: () => void } | null>(null);
  const activeColor = canonicalFillColor(objectBodyFill(note));
  const closeColor = useCallback(() => {
    const trigger = panel === 'stroke' ? strokeButton.current : colorButton.current;
    if (trigger) restoreFocus(trigger);
    else if (document.activeElement === document.body || root.current?.contains(document.activeElement)) {
      root.current?.closest('.monapp-canvas')?.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]')?.focus({ preventScroll: true });
    }
    setPanel(undefined);
    setColorSource(undefined);
  }, [panel, restoreFocus]);

  function showTags() {
    if (disabled || !changeTags) return;
    if (panel === 'tags') tagsInput.current?.focus({ preventScroll: true });
    else setPanel('tags');
  }
  useImperativeHandle(openTags, () => showTags);

  function closeTags() {
    setPanel(undefined);
    if (tagsButton.current) restoreFocus(tagsButton.current);
  }

  useLayoutEffect(() => {
    if (panel === 'tags') {
      const target = tagsInput.current?.disabled ? tagsPanel.current?.querySelector<HTMLButtonElement>('button:enabled') : tagsInput.current;
      target?.focus({ preventScroll: true });
    }
  }, [panel]);

  useLayoutEffect(() => {
    const connectionChanged = panelEpoch.current !== epoch;
    panelEpoch.current = epoch;
    if ((panel === 'color' && (disabled || !chooseColor || colorSource?.epoch !== colorEpoch || connectionChanged))
      || (panel === 'stroke' && (disabled || !chooseStroke || colorSource?.epoch !== strokeEpoch || connectionChanged))) closeColor();
    else if (panel && (disabled || connectionChanged || panel === 'size' && !resize || panel === 'text' && !changeTextStyle || panel === 'tags' && !changeTags)) {
      setPanel(undefined);
      if (document.activeElement === document.body || root.current?.contains(document.activeElement)) {
        root.current?.closest('.monapp-canvas')?.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]')?.focus({ preventScroll: true });
      }
    }
  }, [panel, disabled, epoch, chooseColor, colorSource?.epoch, colorEpoch, closeColor, resize, changeTextStyle, changeTags, chooseStroke, strokeEpoch]);
  const sticky = note.type === 'sticky';
  return <div ref={attachGroup} className={`selection-formatting visitor-note-actions${sticky ? '' : ' visitor-note-actions--text'}${changeTags ? ' visitor-note-actions--tags' : ''}${chooseStroke ? ' visitor-note-actions--stroke' : ''}`}
    role="group" aria-label={sticky ? 'Actions du post-it' : 'Actions du texte autonome'}
    onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (panel === 'color' || panel === 'stroke') closeColor();
      else if (panel === 'tags') closeTags();
      else event.currentTarget.closest('.monapp-canvas')?.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]')?.focus({ preventScroll: true });
    }}>
    {chooseColor && <button ref={colorButton} type="button" className="visitor-note-color__trigger" aria-label="Couleur du post-it"
      aria-description={`Couleur actuelle ${(gridColorName(activeColor) ?? activeColor).toLowerCase()}.`} title="Couleur du post-it"
      aria-expanded={panel === 'color'} aria-controls={panel === 'color' ? colorId : undefined} disabled={disabled}
      onClick={() => {
        if (panel === 'color') closeColor();
        else if (colorEpoch) {
          setColorFeedback('');
          setColorSource({ value: activeColor, epoch: colorEpoch, choose: chooseColor });
          setPanel('color');
        }
      }}>
      <span className="sticky-color-chip" style={{ backgroundColor: activeColor }} aria-hidden="true"/>
      <ChevronDown size={12} aria-hidden="true"/>
    </button>}
    {(panel === 'color' || panel === 'stroke') && colorSource && <VisitorColorPalette key={panel} id={colorId}
      title={panel === 'stroke' ? 'Couleur du contour' : 'Couleur du post-it'} activeColor={colorSource.value} sampleColor={colorSource.sampleColor}
      disabled={disabled} requestFocus={restoreFocus} close={closeColor} feedback={colorFeedback} choose={color => {
        if (colorSource.choose(color)) closeColor();
        else setColorFeedback('La couleur a changé. Fermez puis rouvrez la palette.');
      }} additionalControls={panel === 'stroke' && colorSource.width && chooseStrokeWidth && colorSource.width.epoch === strokeWidthEpoch
        ? <VisitorStrokeWidthControl value={colorSource.width.value} disabled={disabled} choose={width => {
          if (colorSource.width?.choose(width)) closeColor();
          else setColorFeedback('L’épaisseur a changé. Fermez puis rouvrez la palette.');
        }}/> : undefined}/>}
    {resize && <VisitorNoteSize geometry={{ x: note.x, y: note.y, w: note.w, h: note.h }} format={stickyFormat(note)} shape={shape} changeFormat={changeFormat} disabled={disabled} open={panel === 'size'}
      openFromMenu={openSize} onOpen={open => setPanel(open ? 'size' : undefined)} resize={resize}/>}
    {changeTextStyle && textEpoch && <VisitorNoteTextStyle note={note} format={format} disabled={disabled} open={panel === 'text'} epoch={textEpoch} effectiveInk={effectiveInk}
      openFromMenu={openText} onOpen={open => setPanel(open ? 'text' : undefined)} update={changeTextStyle} restoreFocus={restoreFocus}/>}
    {chooseStroke && <button ref={strokeButton} type="button" className="visitor-note-stroke__trigger" aria-label="Couleur du contour"
      aria-description={note.strokeWidth === 0 ? 'Contour masqué.' : note.stroke ? `Couleur actuelle ${gridColorName(canonicalFillColor(note.stroke)) ?? note.stroke}.` : 'Couleur de contour automatique.'} title="Couleur du contour"
      aria-expanded={panel === 'stroke'} aria-controls={panel === 'stroke' ? colorId : undefined} disabled={disabled}
      onClick={() => {
        if (panel === 'stroke') closeColor();
        else if (strokeEpoch) {
          setColorFeedback('');
          setColorSource({ value: note.stroke ? canonicalFillColor(note.stroke) : '', sampleColor: canonicalFillColor(stickyBorderInk(note)),
            epoch: strokeEpoch, choose: chooseStroke, ...(chooseStrokeWidth && strokeWidthEpoch && {
              width: { value: note.strokeWidth ?? 1, epoch: strokeWidthEpoch, choose: chooseStrokeWidth }
            }) });
          setPanel('stroke');
        }
      }}>
      <span className="visitor-note-stroke__chip" style={{ borderColor: stickyBorderInk(note) }} aria-hidden="true"/>
    </button>}
    {changeTags && <button ref={tagsButton} type="button" className="visitor-note-tags__toggle" aria-label="Étiquettes du post-it"
      title="Étiquettes du post-it" aria-expanded={panel === 'tags'} aria-controls={panel === 'tags' ? tagsId : undefined}
      disabled={disabled} onClick={panel === 'tags' ? closeTags : showTags}><Tag size={16} aria-hidden="true"/></button>}
    {panel === 'tags' && changeTags && <div ref={tagsPanel} id={tagsId} className="visitor-note-tags__panel"
      onFocusCapture={event => {
        const panel = event.currentTarget;
        const top = panel.getBoundingClientRect().top + panel.clientTop;
        const target = event.target.getBoundingClientRect();
        if (target.top < top) panel.scrollTop += target.top - top;
        else if (target.bottom > top + panel.clientHeight) panel.scrollTop += target.bottom - top - panel.clientHeight;
      }}>
      <StickyTags tags={note.tags ?? []} canEdit={!disabled} pending={tagsPending} available={availableTags}
        update={changeTags} inputRef={tagsInput} showHeading={false}/>
    </div>}
    {remove && <button type="button" className="visitor-note-remove__trigger" aria-label="Supprimer le post-it" title="Supprimer le post-it" disabled={disabled}
      onPointerDown={event => {
        if (event.isPrimary && event.button === 0) removalPress.current = { pointerId: event.pointerId, remove };
      }}
      onPointerCancel={event => {
        if (removalPress.current?.pointerId === event.pointerId) removalPress.current = null;
      }}
      onPointerLeave={event => {
        if (event.pointerType === 'mouse' && removalPress.current?.pointerId === event.pointerId) removalPress.current = null;
      }}
      onBlur={() => { removalPress.current = null; }}
      onClick={event => {
        const pressed = removalPress.current;
        removalPress.current = null;
        if (event.detail === 0) remove();
        else pressed?.remove();
      }}><Trash2 aria-hidden="true" size={16}/></button>}
  </div>;
}

export default function VisitorBoard({ initialToken, invalidLink, contributionHint = false }:
  { initialToken: string | null; invalidLink: boolean; contributionHint?: boolean }) {
  const [token, setToken] = useState(initialToken);
  const [active, setActive] = useState(!initialToken && !invalidLink);
  const [snapshot, setSnapshot] = useState<VisitorSnapshot | null>(null);
  const currentSnapshot = useRef<VisitorSnapshot | null>(null);
  const [snapshotRead, setSnapshotRead] = useState<VisitorSnapshotRead>();
  const [canvasModule, setCanvasModule] = useState<CanvasModule>();
  const [state, setState] = useState<'checking' | 'ready' | 'closed' | 'retry'>(invalidLink ? 'closed' : 'checking');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [needsPassphrase, setNeedsPassphrase] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [readTarget, setReadTarget] = useState<ReadTarget | null>(null);
  const [noteMenu, setNoteMenu] = useState<VisitorNoteMenu | null>(null);
  const [commentTarget, setCommentTarget] = useState<VisitorCommentTarget | null>(null);
  const [commentDraft, setCommentDraft] = useState<VisitorCommentDraft>();
  const [tool, setTool] = useState<'hand' | 'select' | 'sticky' | 'text' | 'connector' | 'pen' | VisitorBasicShapeType>('hand');
  const [connectorPickerEpoch, setConnectorPickerEpoch] = useState<symbol>();
  const [connectorLabelRequest, setConnectorLabelRequest] = useState<VisitorConnectorStyleTarget>();
  const [minimap, setMinimap] = useState(false);
  const [cameraCommand, setCameraCommand] = useState<CameraCommand>();
  const readOrigin = useRef<HTMLElement | null>(null);
  const canvasArea = useRef<HTMLElement>(null);
  const connectorPickerTrigger = useRef<HTMLButtonElement>(null);
  const commentRetryUntil = useRef(0);
  const selectionActionsGroup = useRef<HTMLDivElement>(null);
  const openNoteSize = useRef<(focusFormat?: boolean) => void>(null);
  const openNoteText = useRef<() => void>(null);
  const openNoteTags = useRef<() => void>(null);
  const selectionActionsFocus = useRef<CanvasSelectionFocusRequest | null>(null);
  const setSelectionActionsGroup = useCallback((element: HTMLDivElement | null) => {
    const previous = selectionActionsGroup.current;
    if (!element) selectionActionsFocus.current = null;
    if (!element && previous?.contains(previous.ownerDocument.activeElement)) {
      previous.closest('.monapp-canvas')?.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]')?.focus({ preventScroll: true });
    }
    selectionActionsGroup.current = element;
  }, []);
  const requestSelectionFocus = useCallback((button: HTMLButtonElement) => {
    selectionActionsFocus.current = { target: button, source: button.ownerDocument.activeElement };
  }, []);
  const version = useRef<string | null>(null);
  const sessionEpoch = useRef(0);
  const savedLink = window.history.state?.canevifVisitorLink;
  const visit = useRef<string | undefined>(!initialToken && !invalidLink && typeof savedLink === 'string'
    && visitorLinkIdPattern.test(savedLink) ? savedLink : undefined);
  const submitting = useRef(false);
  const redemption = useRef<AbortController | null>(null);
  const passphraseField = useRef<HTMLInputElement>(null);
  const navigationBar = useRef<HTMLDivElement>(null);
  const contributionBar = useRef<HTMLDivElement>(null);
  const controlsBar = useRef<HTMLDivElement>(null);
  const toolsAtTop = useSyncExternalStore(watchVisitorControls, visitorToolsAtTop);
  const compactBoard = useCompactBoard();
  const readSequence = useRef(0);
  const readScope = useRef<string | undefined>(undefined);
  const refreshBoard = useRef<(full?: boolean) => number>(() => 0);
  const refresh = useCallback((full?: boolean) => refreshBoard.current(full), []);
  const closeVisit = useCallback(() => {
    sessionEpoch.current++;
    setActive(false);
    version.current = null;
    visit.current = undefined;
    currentSnapshot.current = null;
    setSnapshot(null);
    setSnapshotRead(undefined);
    setState('closed');
    setFailure('');
  }, []);
  const applyProjection = useCallback((delta: VisitorProjectionDelta, peer: VisitorLiveConnection) => {
    const base = currentSnapshot.current;
    if (!base || base.linkId !== peer.linkId) return false;
    const next = applyVisitorProjection(base, delta);
    if (!next) return false;
    currentSnapshot.current = next;
    version.current = next.version;
    setSnapshot(next);
    setFailure('');
    return true;
  }, []);
  const contributionLink = snapshot?.contribution ? snapshot.linkId : undefined;
  const { connection, readyEpoch, reads, watchComments } = useVisitorLive(contributionLink, refresh, closeVisit, applyProjection);
  const confirmed = (revision: number) => {
    if (reads.current) reads.current.expect(revision);
    else refresh();
  };
  const notes = useVisitorNotes(snapshot, connection, snapshotRead, readyEpoch, refresh, confirmed, closeVisit);
  const boardObjects = contributionLink ? notes.objects : snapshot?.objects;
  const outlineCovers = snapshot?.outlineCovers;
  const covered = useMemo(() => coveredView(boardObjects ?? [], outlineCovers), [boardObjects, outlineCovers]);
  const curtains = useMemo(() => curtainObjects(covered.panels), [covered.panels]);
  const visibleObjects = useMemo(() => withoutCovered(boardObjects ?? [], covered.hidden), [boardObjects, covered]);
  useLayoutEffect(() => {
    if (covered.hidden.size) setSelectedIds(ids => ids.some(id => covered.hidden.has(id)) ? ids.filter(id => !covered.hidden.has(id)) : ids);
  }, [covered]);
  const connectedScope = connection?.scope;
  // Une coupure du direct ne fait pas quitter le vote : le lien et sa portée restent les mêmes.
  const votingScope = connectedScope ?? snapshotRead?.scope;
  const votingAccess = useMemo(() => contributionLink && votingScope ? visitorVoting(contributionLink, votingScope) : null, [contributionLink, votingScope]);
  const voting = useVoting(votingAccess);
  const voteMarks = useMemo(() => {
    if (!voting.joined) return voting.closed ? new Map(voting.closed.entries.map(entry => [entry.objectId, entry.count])) : undefined;
    const counts = new Map<string, number>();
    for (const id of voting.mine) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
  }, [voting.joined, voting.closed, voting.mine]);
  const connectionEpoch = connection?.epoch;
  const noteCommentsAvailable = snapshot?.contribution?.noteComments === true;
  const connectorEpoch = notes.writable && notes.connectorsWritable ? connectionEpoch : undefined;
  const penEpoch = notes.penWritable ? connectionEpoch : undefined;
  const negotiatedEpoch = notes.freeTextAvailable || notes.basicShapesAvailable || notes.connectorsAvailable
    || notes.connectorStylesAvailable || noteCommentsAvailable || notes.noteRemovalAvailable || notes.penAvailable || snapshot?.contribution?.roundNotes
    ? connectionEpoch : undefined;
  const scopedContribution = Boolean(snapshot?.contribution?.history || snapshot?.contribution?.noteColor
    || snapshot?.contribution?.noteResize || snapshot?.contribution?.noteTextStyle || snapshot?.contribution?.noteRichText
    || notes.freeTextAvailable || notes.basicShapesAvailable || notes.connectorsAvailable || notes.connectorStylesAvailable
    || noteCommentsAvailable || notes.noteRemovalAvailable || notes.penAvailable || snapshot?.contribution?.roundNotes);
  const richTextScope = snapshot?.contribution?.noteRichText || notes.freeTextAvailable ? connectedScope ?? snapshotRead?.scope : undefined;
  const hasBoard = snapshot !== null;
  const hasReadable = useMemo(() => Boolean(snapshot?.objects.some(isReadable)), [snapshot]);
  const textFormats = snapshot?.textFormats;
  const richTextFormats = useMemo(() => textFormats?.length
    ? new Map(textFormats.map(({ objectId, format }) => [objectId, format])) : undefined, [textFormats]);
  const tagColors = useMemo(() => readTagColors(snapshot?.tagColors), [snapshot]);
  const openedObject = snapshot && readTarget && snapshot.board.id === readTarget.boardId && snapshot.linkId === readTarget.linkId
    ? findReadable(withoutCovered(snapshot.objects, covered.hidden), readTarget.id) : undefined;
  const commentRead = useRef({ connection, snapshotRead });
  useLayoutEffect(() => { commentRead.current = { connection, snapshotRead }; }, [connection, snapshotRead]);
  const commentAuthorized = useCallback((target: VisitorCommentTarget, epoch: symbol) => {
    const observed = commentRead.current;
    if (readyEpoch.current !== epoch || observed.connection?.epoch !== epoch) return false;
    const current = currentCommentTarget(currentSnapshot.current, observed.connection, observed.snapshotRead, target.objectId);
    return current !== undefined && sameCommentTarget(target, current);
  }, [readyEpoch]);
  const focusCanvas = useCallback(() => {
    canvasArea.current?.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]')?.focus({ preventScroll: true });
  }, []);
  const closeConnectorPicker = useCallback(() => setConnectorPickerEpoch(undefined), []);
  const restoreConnectorFocus = useCallback(() => {
    const trigger = connectorPickerTrigger.current;
    if (trigger && !trigger.disabled) trigger.focus({ preventScroll: true });
    else focusCanvas();
  }, [focusCanvas]);
  useLayoutEffect(() => {
    if (connectorPickerEpoch && connectorPickerEpoch !== connectorEpoch) closeConnectorPicker();
  }, [closeConnectorPicker, connectorEpoch, connectorPickerEpoch]);
  const closeNoteMenu = useCallback((restoreFocus: boolean) => {
    setNoteMenu(null);
    if (restoreFocus) focusCanvas();
  }, [focusCanvas]);
  const closeComments = useCallback(() => { setCommentTarget(null); }, []);
  const activeComment = commentTarget && currentCommentTarget(snapshot, connection, snapshotRead, commentTarget.objectId);
  const commentEpoch = commentTarget && activeComment && sameCommentTarget(commentTarget, activeComment) ? connectionEpoch : undefined;
  function noteTargets(id?: string) {
    const selectedNote = id && snapshot?.contribution
      ? notes.objects.find(object => object.id === id && (object.type === 'sticky' || object.type === 'text') && !object.locked && !object.groupId)
      : undefined;
    const sticky = selectedNote?.type === 'sticky';
    const colorTarget = sticky && selectedNote ? notes.noteColorTarget(selectedNote.id) : undefined;
    const resizeTarget = sticky && selectedNote ? notes.resizeTarget(selectedNote.id) : undefined;
    const textTarget = selectedNote && notes.noteStyleTarget(selectedNote.id, sticky ? 'noteTextStyle' : 'freeTextStyle');
    const removalTarget = sticky && selectedNote ? notes.noteRemovalTarget(selectedNote.id) : undefined;
    const tagTarget = sticky && selectedNote ? notes.stickyTagsTarget(selectedNote.id) : undefined;
    const strokeTarget = sticky && selectedNote ? notes.stickyStrokeTarget(selectedNote.id) : undefined;
    const strokeWidthTarget = sticky && selectedNote ? notes.stickyStrokeWidthTarget(selectedNote.id) : undefined;
    const stickyFormatTarget = sticky && selectedNote ? notes.stickyShapeTarget(selectedNote.id) : undefined;
    return { selectedNote, colorTarget, resizeTarget, textTarget, removalTarget, tagTarget, strokeTarget, strokeWidthTarget, stickyFormatTarget,
      formattingTarget: resizeTarget ?? colorTarget ?? textTarget ?? tagTarget ?? strokeTarget ?? strokeWidthTarget ?? stickyFormatTarget };
  }

  const { selectedNote, colorTarget, resizeTarget, textTarget, removalTarget, tagTarget, strokeTarget, strokeWidthTarget, stickyFormatTarget, formattingTarget } =
    noteTargets(tool === 'select' && selectedIds.length === 1 ? selectedIds[0] : undefined);
  const menuComment = noteMenu?.comment;
  const currentMenuComment = menuComment && currentCommentTarget(snapshot, connection, snapshotRead, menuComment.objectId);
  const commentAction = menuComment && currentMenuComment && sameCommentTarget(menuComment, currentMenuComment) ? menuComment : undefined;
  const menuRemoval = noteMenu?.removal;
  const removalAction = notes.writable && menuRemoval && removalTarget && removalTarget.id === menuRemoval.id
    && removalTarget.scope === menuRemoval.scope && removalTarget.epoch === menuRemoval.epoch
    && removalTarget.generation === menuRemoval.generation ? menuRemoval : undefined;
  const noteReadCurrent = Boolean(connection && connection.scope === snapshotRead?.scope && connectionEpoch === snapshotRead.connectionEpoch);
  const canOpenComments = Boolean(noteCommentsAvailable && connection?.writable && snapshot?.contribution?.writable && noteReadCurrent);

  const canFormatNote = notes.writable && noteReadCurrent && (snapshot?.contribution?.noteColor
    || snapshot?.contribution?.noteResize || snapshot?.contribution?.noteTextStyle || notes.freeTextStyleWritable || snapshot?.contribution?.stickyTags || snapshot?.contribution?.stickyStroke);
  const menuFormatting = noteMenu?.formatting;
  const formattingAction = canFormatNote && menuFormatting && formattingTarget && formattingTarget.id === menuFormatting.id
    && formattingTarget.scope === menuFormatting.scope && connectionEpoch === menuFormatting.epoch
    && formattingTarget.generation === menuFormatting.generation;

  function openFormatting(command: 'text' | 'size' | 'color' | 'tags' | 'stroke' | 'shape') {
    const group = selectionActionsGroup.current;
    const toolbar = group?.closest('.monapp-canvas__selection-toolbar');
    if (!group || !toolbar || !menuFormatting) return;
    const open = () => {
      if (selectionActionsGroup.current !== group || readyEpoch.current !== menuFormatting.epoch
        || !toolbar.hasAttribute('data-positioned')) return;
      if (command === 'text') openNoteText.current?.();
      else if (command === 'size' || command === 'shape') openNoteSize.current?.(command === 'shape');
      else if (command === 'tags') openNoteTags.current?.();
      else focusNoteColor(command);
    };
    // A right click can change the selection. Canvas positions its toolbar on the next paint.
    if (toolbar.hasAttribute('data-positioned')) open();
    else requestAnimationFrame(() => { if (holdsBoardFocus(document.activeElement)) open(); });
  }

  function focusNoteColor(field: 'color' | 'stroke' = 'color') {
    const group = selectionActionsGroup.current;
    const trigger = group?.querySelector<HTMLButtonElement>(field === 'stroke' ? '.visitor-note-stroke__trigger' : '.visitor-note-color__trigger');
    if (!trigger || trigger.disabled) return;
    if (trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
    else {
      const button = group?.querySelector<HTMLButtonElement>('.visitor-color-palette .selection-formatting__color[aria-pressed="true"]')
        ?? group?.querySelector<HTMLButtonElement>('.visitor-color-palette .selection-formatting__color');
      (button ?? trigger).focus({ preventScroll: true });
    }
  }

  function showNoteMenu(request: CanvasContextRequest) {
    if (!request.objectId) { closeNoteMenu(false); return; }
    const target = canOpenComments ? currentCommentTarget(snapshot, connection, snapshotRead, request.objectId) : undefined;
    const comment = target && connectionEpoch !== undefined && commentAuthorized(target, connectionEpoch) ? target : undefined;
    const { removalTarget: removal, formattingTarget: style } = noteTargets(notes.writable && selectedIds.length <= 1 ? request.objectId : undefined);
    const formatting = canFormatNote && connectionEpoch && readyEpoch.current === connectionEpoch && typeof style?.generation === 'number'
      ? { id: style.id, scope: style.scope, generation: style.generation, epoch: connectionEpoch } : undefined;
    if (!comment && !removal && !formatting) { closeNoteMenu(false); return; }
    setSelectedIds([request.objectId]);
    setTool('select');
    setNoteMenu({ ...request, comment, removal, formatting });
  }

  function openComments(target: VisitorCommentTarget) {
    if (connectionEpoch === undefined || !commentAuthorized(target, connectionEpoch)) return;
    setReadTarget(null);
    setCommentTarget(target);
  }

  useLayoutEffect(() => {
    if (noteMenu && !commentAction && !removalAction && !formattingAction) closeNoteMenu(true);
    if (commentTarget && (!snapshot || (connection && (connection.linkId !== commentTarget.linkId
      || connection.scope !== commentTarget.scope || !connection.writable || noteReadCurrent && !commentEpoch)))) closeComments();
  }, [closeNoteMenu, closeComments, commentAction, commentEpoch, noteMenu, noteReadCurrent, commentTarget, connection, formattingAction, removalAction, snapshot]);

  function pinVisit(linkId: string) {
    visit.current = linkId;
    if (window.history.state?.canevifVisitorLink !== linkId) {
      window.history.replaceState({ ...window.history.state, canevifVisitorLink: linkId }, '');
    }
  }

  useLayoutEffect(() => {
    if (needsPassphrase && !busy) passphraseField.current?.focus();
  }, [busy, needsPassphrase]);

  useLayoutEffect(() => {
    function clearRedemption() {
      if (passphraseField.current) passphraseField.current.value = '';
      redemption.current?.abort();
    }
    window.addEventListener('pagehide', clearRedemption);
    return () => {
      window.removeEventListener('pagehide', clearRedemption);
      clearRedemption();
      redemption.current = null;
    };
  }, []);

  useEffect(() => {
    if (readTarget && !openedObject) closeReader();
  }, [readTarget, openedObject]);

  useEffect(() => {
    if (contributionLink) setTool('select');
  }, [contributionLink]);

  const hiddenTools = snapshot?.contribution?.hiddenTools ?? noHiddenTool;
  const offers = (id: HiddenTools[number]) => !hiddenTools.includes(id);
  useEffect(() => {
    setTool(current => canvasToolAllowed(hiddenTools, current) ? current : 'select');
  }, [hiddenTools]);
  useEffect(() => {
    setTool(current => (current === 'text' && !notes.freeTextAvailable
      || (current === 'rect' || current === 'ellipse') && !notes.basicShapesAvailable
      || current === 'connector' && !notes.connectorsAvailable || current === 'pen' && !notes.penAvailable) ? 'select' : current);
  }, [notes.freeTextAvailable, notes.basicShapesAvailable, notes.connectorsAvailable, notes.penAvailable]);

  useLayoutEffect(() => { readScope.current = connectedScope; }, [connectedScope]);
  useEffect(() => {
    if (connectedScope && scopedContribution && reads.current?.shouldPoll() !== false && !reads.current?.current()) refresh(true);
  }, [connectedScope, negotiatedEpoch, scopedContribution, reads, refresh]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const epoch = sessionEpoch.current;
    let reading = false;
    let queued = false;
    let fullSnapshot = false;
    let retryAt = 0;
    let retryTimer: number | undefined;
    let contributing = false;
    let advertisedFreeText = false;
    let advertisedFreeTextStyle = false;
    let advertisedBasicShapes = false;
    let advertisedShapeColors = false;
    let advertisedConnectors = false;
    let advertisedConnectorStyles = false;
    let advertisedNoteComments = false;
    let advertisedNoteRemoval = false;
    let advertisedPen = false;
    let advertisedRoundNotes = false;

    async function load() {
      if (controller.signal.aborted || document.hidden) return;
      if (reading) { queued = true; return; }
      if (retryAt > Date.now()) {
        if (retryTimer === undefined) retryTimer = window.setTimeout(() => {
          retryTimer = undefined;
          void load();
        }, Math.min(2147483647, retryAt - Date.now()));
        return;
      }
      reading = true;
      const requestFullSnapshot = fullSnapshot || Boolean(reads.current?.current());
      const projectionRead = reads.current?.begin(requestFullSnapshot);
      const read = { scope: projectionRead?.scope ?? readScope.current,
        connectionEpoch: projectionRead?.epoch ?? readyEpoch.current, sequence: ++readSequence.current };
      fullSnapshot = false;
      try {
        const before = version.current;
        const query = before && !requestFullSnapshot ? `?version=${encodeURIComponent(before)}` : '';
        const data = await request<VisitorSnapshot | UnchangedVisitorSnapshot>(`/board${query}`, 'GET', undefined,
          AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), visit.current, undefined, projectionRead?.channel);
        if (controller.signal.aborted || epoch !== sessionEpoch.current) return;
        if (projectionRead && reads.current?.current() !== projectionRead) return;
        if (!projectionRead && (reads.current?.current() || reads.current?.shouldPoll() === false)) return;
        if (visit.current && visit.current !== data.linkId) throw new VisitorRequestError(401);
        pinVisit(data.linkId);
        if (!('unchanged' in data)) {
          const currentEpoch = readyEpoch.current;
          const shapeColors = Boolean(data.contribution?.shapeColors && data.contribution.basicShapes);
          const connectorStyles = Boolean(data.contribution?.connectorStyles && data.contribution.connectors);
          const removesNegotiatedCapability = advertisedFreeText && !data.contribution?.freeText
            || advertisedFreeTextStyle && !data.contribution?.freeTextStyle
            || advertisedBasicShapes && !data.contribution?.basicShapes
            || advertisedShapeColors && !shapeColors
            || advertisedConnectors && !data.contribution?.connectors
            || advertisedConnectorStyles && !connectorStyles
            || advertisedNoteComments && !data.contribution?.noteComments
            || advertisedNoteRemoval && !data.contribution?.noteRemoval
            || advertisedPen && !data.contribution?.pen
            || advertisedRoundNotes && !data.contribution?.roundNotes;
          if (removesNegotiatedCapability && (!currentEpoch || read.connectionEpoch !== currentEpoch)) {
            // Only a read from the current socket can remove an advertised editing capability.
            if (currentEpoch) { fullSnapshot = true; queued = true; }
            return;
          }
          contributing = Boolean(data.contribution);
          advertisedFreeText = Boolean(data.contribution?.freeText);
          advertisedFreeTextStyle = Boolean(data.contribution?.freeText && data.contribution.freeTextStyle);
          advertisedBasicShapes = Boolean(data.contribution?.basicShapes);
          advertisedShapeColors = shapeColors;
          advertisedConnectors = Boolean(data.contribution?.connectors);
          advertisedConnectorStyles = connectorStyles;
          advertisedNoteComments = data.contribution?.noteComments === true;
          advertisedNoteRemoval = Boolean(data.contribution?.noteRemoval);
          advertisedPen = Boolean(data.contribution?.pen);
          advertisedRoundNotes = data.contribution?.roundNotes === true;
          if (before === null) {
            const view = data.startView;
            setCameraCommand(view ? { action: 'start', view, token: 0 } : { action: 'fit', token: 0 });
          }
          const { projectionBasis, ...scene } = data;
          currentSnapshot.current = scene;
          version.current = scene.version;
          setSnapshot(scene);
          setSnapshotRead(read);
          const current = new Set(data.objects.map(object => object.id));
          setSelectedIds(ids => ids.filter(id => current.has(id)));
          if (projectionRead) reads.current?.installed(projectionRead, projectionBasis, scene.revision);
        }
        version.current = data.version;
        setState('ready');
        setFailure('');
      } catch (error) {
        if (controller.signal.aborted || epoch !== sessionEpoch.current) return;
        if (projectionRead && reads.current?.current() !== projectionRead) return;
        if (!projectionRead && (reads.current?.current() || reads.current?.shouldPoll() === false)) return;
        if (projectionRead && error instanceof VisitorRequestError && error.code === 'visitor_projection_channel_unavailable') {
          reads.current?.installed(projectionRead, undefined, currentSnapshot.current?.revision ?? -1);
          fullSnapshot = true;
          queued = true;
          return;
        }
        if (error instanceof VisitorRequestError && [401, 403, 404, 410].includes(error.status)) {
          closeVisit();
          return;
        }
        if (contributing) {
          fullSnapshot ||= requestFullSnapshot;
          if (error instanceof VisitorRequestError && error.status === 429) {
            retryAt = error.retryAt ?? Date.now() + 60000;
            queued ||= retryAt > Date.now();
          }
          setFailure('La synchronisation du tableau est en attente.');
          return;
        }
        version.current = null;
        currentSnapshot.current = null;
        setSnapshot(null);
        setActive(false);
        setState('retry');
        setFailure('Le tableau est momentanément indisponible.');
      } finally {
        reading = false;
        if (queued) {
          queued = false;
          if (fullSnapshot || reads.current?.shouldPoll() !== false) void load();
        }
      }
    }

    refreshBoard.current = full => {
      const next = readSequence.current + 1;
      fullSnapshot ||= full === true;
      if (!full && reads.current?.shouldPoll() === false) return next;
      void load();
      return next;
    };
    void load();
    function onVisible() { if (!document.hidden && reads.current?.shouldPoll() !== false) void load(); }
    const timer = window.setInterval(onVisible, 10000);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    window.addEventListener('online', onVisible);
    return () => {
      controller.abort();
      refreshBoard.current = () => 0;
      window.clearInterval(timer);
      window.clearTimeout(retryTimer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
      window.removeEventListener('online', onVisible);
    };
  }, [active, closeVisit, readyEpoch, reads]);

  const expiresAt = snapshot?.expiresAt;
  useEffect(() => {
    if (!expiresAt) return;
    const remaining = Math.max(0, Date.parse(expiresAt) - Date.now());
    const timer = window.setTimeout(closeVisit, remaining);
    return () => window.clearTimeout(timer);
  }, [expiresAt, closeVisit]);

  useEffect(() => {
    if (!hasBoard || canvasModule) return;
    let cancelled = false;
    void import('./Canvas').then(module => { if (!cancelled) setCanvasModule(module); })
      .catch(() => {
        if (!cancelled) {
          version.current = null;
          setActive(false);
          currentSnapshot.current = null;
          setSnapshot(null);
          setState('retry');
          setFailure('Le canevas n’a pas pu être chargé. Rechargez cette page pour réessayer.');
        }
      });
    return () => { cancelled = true; };
  }, [canvasModule, hasBoard]);

  async function redeem() {
    if (!token || submitting.current) return;
    const field = passphraseField.current;
    const passphrase = needsPassphrase ? field?.value : undefined;
    if (needsPassphrase && !passphrase) return;
    if (field) field.value = '';
    const controller = new AbortController();
    redemption.current = controller;
    submitting.current = true;
    setBusy(true);
    setFailure('');
    try {
      const body = passphrase === undefined ? { token } : { token, passphrase };
      const result = await request<{ linkId: string }>('/redeem', 'POST', body,
        AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]));
      if (controller.signal.aborted) return;
      pinVisit(result.linkId);
      sessionEpoch.current++;
      setToken(null);
      setNeedsPassphrase(false);
      setState('checking');
      setActive(true);
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof VisitorRequestError && error.code === passphraseRequiredCode) {
        setNeedsPassphrase(true);
        if (passphrase !== undefined) setFailure('La phrase secrète est incorrecte. Réessayez.');
      } else if (error instanceof VisitorRequestError && [401, 403, 404, 410].includes(error.status)) {
        setToken(null);
        setNeedsPassphrase(false);
        setState('closed');
      } else if (error instanceof VisitorRequestError && error.status === 429) {
        setFailure(error.code === 'visitor_session_limit'
          ? 'Ce lien est complet. Réessayez lorsqu’une place se libère.'
          : 'Trop de tentatives. Réessayez dans un instant.');
      } else setFailure('L’ouverture n’a pas abouti. Réessayez dans un instant.');
    } finally {
      if (redemption.current === controller) {
        redemption.current = null;
        submitting.current = false;
        setBusy(false);
      }
    }
  }

  async function leave() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await request('/session', 'DELETE', undefined, AbortSignal.timeout(8000), visit.current);
      closeVisit();
    } catch (error) {
      if (error instanceof VisitorRequestError && error.status === 401) closeVisit();
      else setFailure('La session de visite n’a pas pu être fermée.');
    }
    finally { submitting.current = false; setBusy(false); }
  }

  function camera(action: 'fit' | 'in' | 'out') {
    setCameraCommand(previous => ({ action, token: (previous?.token ?? 0) + 1 }));
  }

  function readObject(object: BoardObject, trigger: HTMLElement | null) {
    if (!snapshot || !isReadable(object)) return;
    readOrigin.current = trigger;
    setReadTarget({ id: object.id, boardId: snapshot.board.id, linkId: snapshot.linkId });
  }

  function closeReader() {
    readOrigin.current = null;
    setReadTarget(null);
  }

  function onCanvasShortcut(event: KeyboardEvent<HTMLElement>) {
    if (!contributionLink || openedObject || event.defaultPrevented || event.nativeEvent.isComposing || event.repeat || event.altKey
      || !(event.target instanceof HTMLCanvasElement) || !event.target.classList.contains('monapp-canvas__surface')) return;
    const key = event.key.toLowerCase();
    if (!event.ctrlKey && !event.metaKey) {
      if (key === 'l' && !event.shiftKey && connectorEpoch && offers('shapes')) {
        event.preventDefault();
        setTool('connector');
      }
      return;
    }
    let kind: VisitorNoteHistoryAction | undefined;
    if (key === 'z') kind = event.shiftKey ? 'redo' : 'undo';
    else if (key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey) kind = 'redo';
    if (kind && notes.historyAction(kind)) event.preventDefault();
  }

  const savedComment = commentDraft?.text.trim() ? <div className="visitor-comment-draft">
    <label>Commentaire non publié<textarea readOnly value={commentDraft.text} rows={3}
      onFocus={event => event.currentTarget.select()}/></label>
    <button type="button" className="text-button" onClick={() => setCommentDraft(undefined)}>Fermer le brouillon de commentaire</button>
  </div> : null;
  const savedConnectorLabel = notes.connectorDraft !== null ? <div className="visitor-comment-draft">
    <label>{notes.draft === null ? 'Texte non enregistré' : 'Libellé non enregistré'}
      <textarea readOnly value={notes.connectorDraft} rows={3} onFocus={event => event.currentTarget.select()}/>
    </label>
    <button type="button" className="text-button" onClick={notes.clearConnectorDraft}>Fermer le brouillon de libellé</button>
  </div> : null;

  if (snapshot && canvasModule) {
    const { default: Canvas } = canvasModule;
    const shapeTool = tool === 'rect' || tool === 'ellipse' ? tool : undefined;
    const shapeSuspended = shapeTool && notes.basicShapesAvailable && !notes.basicShapesWritable;
    const connectorSuspended = tool === 'connector' && notes.connectorsAvailable && !connectorEpoch;
    const penSuspended = tool === 'pen' && notes.penAvailable && !penEpoch;
    const toolUnavailable = tool === 'text' && !notes.freeTextAvailable || shapeTool && !notes.basicShapesAvailable
      || tool === 'connector' && !notes.connectorsAvailable || tool === 'pen' && !notes.penAvailable;
    const canvasTool = shapeSuspended || connectorSuspended || penSuspended ? 'hand' : toolUnavailable ? 'select' : tool;
    const selectedObject = selectedIds.length === 1 ? findReadable(snapshot.objects, selectedIds[0]) : undefined;
    const geometryTarget = resizeTarget || (selectedIds.length === 1 && notes.shapeResizeTarget(selectedIds[0]));
    const noteTarget = formattingTarget ?? removalTarget;
    const visitorBackground = boardBackgrounds[snapshot.board.background ?? defaultBoardBackground];
    const surfaceInk = 'ink' in visitorBackground ? visitorBackground.ink : undefined;
    const shapePermission = tool === 'select' && selectedIds.length === 1 && notes.shapeColorsAvailable
      ? snapshot.contribution?.basicShapes?.objects.find(shape => shape.id === selectedIds[0]) : undefined;
    const selectedShape = shapePermission && notes.objects.find(object => object.id === shapePermission.id && object.type === shapePermission.type);
    const shapeTarget = selectedShape && notes.shapeColorTarget(selectedShape.id);
    const connectorStyleTarget = tool === 'select' && selectedIds.length === 1 && notes.writable
      ? notes.connectorStyleTarget(selectedIds[0]) : undefined;
    const selectedConnector = connectorStyleTarget && notes.objects.find(object => object.id === connectorStyleTarget.id);
    const selectionToolbar = selectedConnector && connectorStyleTarget
      ? <VisitorConnectorStyleActions key={JSON.stringify([connectorStyleTarget.id, connectorStyleTarget.scope,
        connectorStyleTarget.generation, connectorStyleTarget.from, connectorStyleTarget.to])}
        connector={selectedConnector} group={setSelectionActionsGroup} requestFocus={requestSelectionFocus}
        editLabel={() => setConnectorLabelRequest({ ...connectorStyleTarget })}
        change={(field, before, value) => notes.changeConnectorStyle(connectorStyleTarget, field, before, value)}/>
      : selectedShape && shapePermission
      ? <VisitorShapeActions key={JSON.stringify([shapePermission.id, shapePermission.type, shapePermission.createdRevision])}
        shape={selectedShape} target={shapeTarget} disabled={!shapeTarget || !notes.writable} group={setSelectionActionsGroup}
        chooseColor={notes.chooseShapeColor} requestFocus={requestSelectionFocus}/>
      : selectedNote && noteTarget && <VisitorNoteActions group={setSelectionActionsGroup} note={selectedNote} disabled={!notes.writable} epoch={connectionEpoch}
      key={JSON.stringify([noteTarget.id, noteTarget.scope, notes.toolbarGeneration(noteTarget.id, noteTarget.generation), notes.writable])}
      openSize={openNoteSize} openText={openNoteText} openTags={openNoteTags}
      tagsPending={notes.stickyTagsPending(selectedNote.id)} changeTags={tagTarget ? (next, expected, accept) => {
        const changed = notes.changeStickyTags(tagTarget, next, expected, accept);
        if (!changed) notes.reportInteractionError('Les étiquettes ont changé. Vérifiez la note avant de réessayer.');
        return changed;
      } : undefined}
      availableTags={() => {
        const tags = new Map<string, string>();
        for (const object of notes.objects) {
          for (const label of object.tags ?? []) {
            if (!tags.has(stickyTagKey(label))) tags.set(stickyTagKey(label), label);
            if (tags.size >= 150) break;
          }
          if (tags.size >= 150) break;
        }
        return [...tags.values()].sort(new Intl.Collator('fr').compare);
      }}
      format={richTextFormats?.get(selectedNote.id)}
      effectiveInk={selectedNote.type === 'text' ? renderedLabelColor(selectedNote, textStyle(selectedNote).textColor, surfaceInk) : undefined}
      restoreFocus={requestSelectionFocus}
      colorEpoch={colorTarget?.connectionEpoch} chooseColor={colorTarget ? color => notes.chooseColor(colorTarget, color) : undefined}
      strokeEpoch={strokeTarget?.connectionEpoch} chooseStroke={strokeTarget ? color => notes.changeStickyStroke(strokeTarget, color) : undefined}
      strokeWidthEpoch={strokeWidthTarget?.connectionEpoch} chooseStrokeWidth={strokeWidthTarget ? width => notes.changeStickyStrokeWidth(strokeWidthTarget, width) : undefined}
      resize={resizeTarget ? (before, after) => notes.resize({ ...resizeTarget, geometry: before }, after) : undefined}
      shape={stickyFormatTarget?.before} changeFormat={stickyFormatTarget ? (before, format) => notes.changeStickyShape(stickyFormatTarget, before, format) : undefined}
      textEpoch={textTarget?.connectionEpoch} changeTextStyle={textTarget ? change => notes.changeTextStyle(textTarget, change) : undefined}
      remove={removalTarget ? () => { if (notes.removeNote(removalTarget)) focusCanvas(); } : undefined}/>;
    return <div className="visitor-board">
      <header><div><h1>{snapshot.board.name}</h1><span>{contributionLink ? 'Contribution au tableau' : 'Lecture seule'}</span>
        {contributionLink && <span className="visitor-live-status" role="status">{connection ? 'En direct' : 'Reconnexion…'}</span>}
        {connection && !connection.writable && <span className="visitor-live-status">Contribution en pause</span>}
        {connection && connection.participants > 1 && <span className="visitor-live-status">{connection.participants} visiteurs</span>}
        </div><a href="/" className="button button-secondary">Mes tableaux</a>
        <button type="button" className="button button-secondary" disabled={busy} onClick={() => void leave()}>Fermer la visite</button></header>
      <main ref={canvasArea} aria-label={`Tableau ${snapshot.board.name}`} onKeyDown={onCanvasShortcut}>
        <Canvas objects={visibleObjects} world={covered.panels.length > 0 && <OutlineCovers panels={covered.panels}/>} worldObjects={curtains} background={snapshot.board.background} tagColors={tagColors}
          richTextFormats={richTextFormats} richTextScope={richTextScope} richTextLists={Boolean(richTextScope)}
          beginRichText={notes.beginRichText}
          appendSticky={snapshot.contribution?.noteRichText && offers('sticky') && !commentTarget && !openedObject
            ? (id, value, signal, observed) => selectedIds.length === 1 && selectedIds[0] === id
              ? notes.appendSticky(id, value, signal, observed) : undefined
            : undefined}
          selectedIds={voting.joined ? [] : selectedIds} peers={[]} canEdit={notes.writable && !voting.joined} tool={canvasTool}
          voting={voting.joined && voting.round ? { press: voting.press, accepts: object => acceptsVote(voting.round!, object) } : undefined}
          voteMarks={voteMarks}
          selectionToolbar={voting.joined ? undefined : selectionToolbar} selectionToolbarFocus={selectionActionsFocus} selectionToolbarTopBoundary={toolsAtTop ? contributionBar : undefined}
          selectionToolbarBottomBoundary={toolsAtTop ? navigationBar : controlsBar}
          notePermissions={contributionLink ? { canMove: notes.canMove, canEditText: notes.canEditText, generation: notes.generation,
            richTextWritable: notes.richTextWritable, freeTextAvailable: notes.freeTextAvailable, freeTextWritable: notes.freeTextWritable,
            scope: connectedScope ?? snapshotRead?.scope, stickyEpoch: notes.writable ? connectionEpoch : undefined,
            roundNotes: notes.roundNotesWritable,
            basicShapesEpoch: notes.basicShapesWritable ? connectionEpoch : undefined, penEpoch,
            connector: connectorEpoch ? { epoch: connectorEpoch, anchor: id => notes.connectorAnchors.get(id), commit: notes.connect } : undefined,
            connectorLabel: {
              request: connectorLabelRequest, target: notes.connectorStyleTarget, preserve: notes.preserveConnectorDraft,
              commit: (target, before, value) => notes.changeConnectorStyle(target, 'text', before, value),
            },
            remove: id => {
              const target = notes.noteRemovalTarget(id);
              return Boolean(target && notes.removeNote(target));
            },
            commit: notes.send, preserveDraft: notes.preserveDraft, resize: geometryTarget ? { target: geometryTarget, commit: notes.resize } : undefined } : undefined}
          getStickySizeForDoubleClick={notes.stickyCreationSize}
          wheelMode="auto" touchPans={compactBoard} shape={canvasTool === 'rect' ? 'rectangle' : undefined}
          brushPresets={defaultBrushPresets} cameraCommand={cameraCommand} showCursors={false} showMinimap={minimap}
          onSelection={setSelectedIds} onToolChange={next => {
            if (!canvasToolAllowed(hiddenTools, next)) return;
            if (next === 'hand' || next === 'select' || next === 'sticky' && notes.writable
              || next === 'text' && notes.writable && notes.freeTextWritable
              || next === 'connector' && connectorEpoch
              || next === 'pen' && penEpoch
              || (next === 'rect' || next === 'ellipse') && notes.writable && notes.basicShapesWritable) setTool(next);
          }}
          onContextMenu={!commentTarget && !openedObject && (canOpenComments || canFormatNote || notes.noteRemovalAvailable && notes.writable) ? showNoteMenu : undefined}
          onInteractionError={notes.reportInteractionError}
          onOperation={operation => notes.send(operation)} onPresence={noAction} onCodeRequest={readObject} onDocumentRequest={readObject} onChartRequest={readObject}/>
        {connection && !connection.writable ? <PrivateNotice detail="Votre contribution reprend à la fin"/>
          : <VotingBar voting={{ ...voting, join: () => { setSelectedIds([]); voting.join(); } }} objects={notes.objects} touch={compactBoard}
            shown={voting.closed ?? undefined} hideResults={voting.dismissEnded}/>}
        <div ref={controlsBar} className="visitor-controls" data-contribution={Boolean(contributionLink) || undefined}
          data-shapes={notes.basicShapesAvailable || undefined} data-connectors={notes.connectorsAvailable || undefined}>
          {contributionLink && !voting.joined && <div ref={contributionBar} className="visitor-contribution-tools" role="toolbar" aria-label="Outils de contribution">
            <button type="button" className="button button-secondary" aria-label="Sélection" title="Sélection"
              aria-pressed={tool === 'select'} onClick={() => setTool('select')}>
              <MousePointer2 className="visitor-command-icon" aria-hidden="true" size={16}/><span className="visitor-command-label">Sélection</span>
            </button>
            <button type="button" className="button button-secondary" aria-label="Main" title="Main"
              aria-pressed={tool === 'hand'} onClick={() => setTool('hand')}>
              <Hand className="visitor-command-icon" aria-hidden="true" size={16}/><span className="visitor-command-label">Main</span>
            </button>
            {offers('sticky') && <button type="button" className="button button-secondary" aria-label="Post-it" title="Post-it (N)" aria-keyshortcuts="N" aria-pressed={tool === 'sticky'}
              disabled={!notes.writable} onClick={() => setTool('sticky')}>
              <StickyNote className="visitor-command-icon" aria-hidden="true" size={16}/><span className="visitor-command-label">Post-it</span>
            </button>}
            {notes.freeTextAvailable && offers('text') && <button type="button" className="button button-secondary" aria-label="Texte" title="Texte"
              aria-pressed={tool === 'text'} disabled={!notes.writable || !notes.freeTextWritable} onClick={() => setTool('text')}>
              <Type className="visitor-command-icon" aria-hidden="true" size={16}/><span className="visitor-command-label">Texte</span>
            </button>}
            {notes.penAvailable && <button type="button" className="button button-secondary" aria-label="Stylo" title="Stylo (D)" aria-keyshortcuts="D"
              aria-pressed={tool === 'pen'} disabled={!penEpoch} onClick={() => { setTool('pen'); focusCanvas(); }}>
              <Pen className="visitor-command-icon" aria-hidden="true" size={16}/><span className="visitor-command-label">Stylo</span>
            </button>}
            {notes.basicShapesAvailable && offers('shapes') && <div className="visitor-shapes-control">
              {shapeTool === 'rect' ? <RectangleHorizontal aria-hidden="true" size={16}/> : shapeTool === 'ellipse'
                ? <Circle aria-hidden="true" size={16}/> : <Shapes aria-hidden="true" size={16}/>}
              <select className="button button-secondary visitor-shapes-picker" aria-label="Formes"
                value={shapeTool ?? ''} data-active={shapeTool !== undefined} disabled={!notes.writable || !notes.basicShapesWritable}
                onChange={event => {
                  const next = event.currentTarget.value;
                  if (next === 'rect' || next === 'ellipse') setTool(next);
                  else setTool('select');
                }}>
                <option value="">Formes</option>
                <option value="rect">Rectangle</option>
                <option value="ellipse">Ellipse</option>
              </select>
            </div>}
            {notes.connectorsAvailable && offers('shapes') && <>
              <button type="button" className="button button-secondary" aria-label="Connecteur" aria-pressed={tool === 'connector'}
                aria-keyshortcuts="L" title="Connecteur (L)" disabled={!connectorEpoch}
                onClick={() => { setTool('connector'); focusCanvas(); }}>
                <Waypoints className="visitor-command-icon" aria-hidden="true" size={16}/><span className="visitor-command-label">Connecteur</span>
              </button>
              <button type="button" ref={connectorPickerTrigger} className="button button-secondary visitor-connector-picker__trigger"
                aria-haspopup="dialog" aria-label="Relier au clavier" title="Relier au clavier"
                disabled={!connectorEpoch || notes.connectorAnchors.size < 2}
                onClick={() => setConnectorPickerEpoch(connectorEpoch)}><Keyboard aria-hidden="true" size={16}/><span>Relier au clavier</span></button>
            </>}
            {notes.history && <div className="visitor-contribution-history">
              <button type="button" className="button button-secondary" aria-label="Annuler" aria-keyshortcuts="Control+Z Meta+Z"
                title="Annuler (Ctrl ou ⌘ + Z)" disabled={!notes.canUndo} onClick={() => notes.historyAction('undo')}>
                <Undo2 aria-hidden="true" size={15}/><span>Annuler</span>
              </button>
              <button type="button" className="button button-secondary" aria-label="Rétablir" aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
                title="Rétablir (Ctrl ou ⌘ + Maj + Z)" disabled={!notes.canRedo} onClick={() => notes.historyAction('redo')}>
                <Redo2 aria-hidden="true" size={15}/><span>Rétablir</span>
              </button>
            </div>}
          </div>}
          <div ref={navigationBar} className="visitor-navigation" role="toolbar" aria-label="Navigation du tableau">
            {hasReadable && !contributionLink && <button type="button" className="button button-secondary" aria-pressed={tool === 'select'}
              onClick={() => setTool(current => current === 'select' ? 'hand' : 'select')}>Sélection</button>}
            {selectedObject && <button type="button" className="button button-secondary" onClick={event => readObject(selectedObject, event.currentTarget)}>{readingLabels[selectedObject.type].open}</button>}
            <button type="button" className="button button-secondary" aria-label="Vue d’ensemble" aria-pressed={minimap} onClick={() => setMinimap(value => !value)}>Plan</button>
            <button type="button" className="button button-secondary" aria-label="Réduire le zoom" onClick={() => camera('out')}>−</button>
            <button type="button" className="button button-secondary" aria-label="Augmenter le zoom" onClick={() => camera('in')}>+</button>
            <button type="button" className="button button-secondary" onClick={() => camera('fit')}>Ajuster au contenu</button>
          </div>
        </div>
        {openedObject && <VisitorReadingDialog key={`${openedObject.type}:${openedObject.id}`} object={openedObject}
          trigger={readOrigin.current} close={closeReader}/>}
        {connectorPickerEpoch && connectorPickerEpoch === connectorEpoch && <VisitorConnectorPicker
          objects={withoutCovered(snapshot.objects, covered.hidden)} anchors={notes.connectorAnchors} close={closeConnectorPicker} restoreFocus={restoreConnectorFocus}
          connect={(from, to) => {
            const id = notes.connect(connectorPickerEpoch, from, to);
            if (!id) return false;
            setSelectedIds([id]);
            setTool('select');
            closeConnectorPicker();
            return true;
          }}/>}
        {noteMenu && (commentAction || removalAction || formattingAction) && <BoardContextMenu x={noteMenu.clientX} y={noteMenu.clientY}
          label={selectedNote?.type === 'text' ? 'Actions du texte autonome' : 'Actions de la note'}
          actions={[
            ...(commentAction ? [{ label: 'Commenter la note', icon: <MessageSquare aria-hidden="true" size={16}/>,
              run: () => openComments(commentAction) }] : []),
            ...(formattingAction && textTarget ? [{ label: 'Format du texte', icon: <Type aria-hidden="true" size={16}/>,
              run: () => openFormatting('text') }] : []),
            ...(formattingAction && resizeTarget ? [{ label: 'Dimensions du post-it', icon: <MoveDiagonal aria-hidden="true" size={16}/>,
              run: () => openFormatting('size') }] : []),
            ...(formattingAction && colorTarget ? [{ label: 'Couleur du post-it', icon: <Palette aria-hidden="true" size={16}/>,
              run: () => openFormatting('color') }] : []),
            ...(formattingAction && stickyFormatTarget && resizeTarget ? [{ label: 'Forme du post-it', icon: <Shapes aria-hidden="true" size={16}/>,
              run: () => openFormatting('shape') }] : []),
            ...(formattingAction && strokeTarget ? [{ label: 'Couleur du contour', icon: <RectangleHorizontal aria-hidden="true" size={16}/>,
              run: () => openFormatting('stroke') }] : []),
            ...(formattingAction && tagTarget ? [{ label: 'Étiquettes du post-it', icon: <Tag aria-hidden="true" size={16}/>,
              run: () => openFormatting('tags') }] : []),
            ...(removalAction ? [{ label: 'Supprimer le post-it', icon: <Trash2 aria-hidden="true" size={16}/>, danger: true,
              run: () => notes.removeNote(removalAction) }] : []),
          ]} close={closeNoteMenu}/>}
        {commentTarget && <VisitorNoteComments target={commentTarget} epoch={commentEpoch} readyEpoch={readyEpoch} watch={watchComments}
          draft={commentDraft && sameCommentTarget(commentTarget, commentDraft.target) ? commentDraft : undefined}
          changeDraft={setCommentDraft} retryUntil={commentRetryUntil} isAuthorized={commentAuthorized}
          unavailable={closeComments} close={closeComments} restoreFocus={focusCanvas}/>}
        {(failure || notes.notice || notes.draft !== null || savedConnectorLabel || !commentTarget && savedComment) && <div className="visitor-error">
          {(failure || notes.notice) && <div className="visitor-error__message">
            <p role="alert">{failure || notes.notice}</p>
            {!failure && !notes.retryable && <button type="button" className="icon-button" aria-label="Fermer le message"
              onClick={() => { notes.reportInteractionError(''); focusCanvas(); }}><X size={15} aria-hidden="true"/></button>}
          </div>}
          {notes.retryable && <button type="button" className="button button-secondary" disabled={!connection?.writable || notes.retryNeedsFreshProjection}
            onClick={notes.retry}>Réessayer l’enregistrement</button>}
          {notes.draft !== null && <><label>Texte non enregistré<textarea readOnly value={notes.draft}
            onFocus={event => event.currentTarget.select()}/></label>
          <button type="button" className="text-button" onClick={notes.clearDraft}>Fermer le brouillon</button></>}
          {savedConnectorLabel}
          {!commentTarget && savedComment}
        </div>}
      </main>
    </div>;
  }

  return <main className="visitor-landing"><div className="visitor-card">
    <div className="visitor-wordmark">Canevif</div>
    {token ? <><h1>Ouvrir un tableau partagé</h1><p>{contributionHint ? 'Contribuez au tableau sans créer de compte.' : 'Accès en lecture seule par lien visiteur.'}</p>
      <form className="visitor-redeem" autoComplete="off" onSubmit={event => { event.preventDefault(); void redeem(); }}>
        {needsPassphrase && <label>Phrase secrète du lien
          <input ref={passphraseField} type="password" autoComplete="off" autoCapitalize="none" spellCheck={false}
            aria-describedby={failure ? 'visitor-landing-feedback' : undefined} required disabled={busy}/>
        </label>}
        <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Ouverture…' : contributionHint ? 'Ouvrir pour contribuer' : 'Ouvrir en lecture seule'}</button>
      </form></>
      : state === 'closed' ? <><h1>Visite indisponible</h1><p>Ce lien a expiré ou a été retiré.</p></>
        : state === 'retry' ? <><h1>Ouverture du tableau</h1><button type="button" className="button button-secondary" onClick={() => { setFailure(''); setState('checking'); setActive(true); }}>Réessayer</button></>
          : <><h1>Ouverture du tableau</h1><p role="status">Chargement de la visite…</p></>}
    {failure && <p id="visitor-landing-feedback" className="form-error" role="alert">{failure}</p>}
    {savedComment}
    {savedConnectorLabel}
    <a href="/" className="text-button">Mes tableaux</a>
  </div></main>;
}
