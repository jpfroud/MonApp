import { focusPanel as focusPanelContent } from '../board-shell/focus-panel';
import { localImageAccept } from '../image-formats';
import { tableCellActions } from '../table-cells/table-cell-actions';
import { ChevronDown, CircleQuestionMark, Copy, CopyPlus, Radio, DoorOpen, Ellipsis, Expand, Eye, EyeOff, Frame, Image as ImageIcon, Keyboard, Layers, LogIn, Maximize, Plus, Presentation as PresentationIcon, Search, Vote, Map as MapIcon, MessageSquare,
  MousePointer2, Pencil, Redo2, Scissors, SquareMousePointer, Spline, StickyNote, Trash2, Type, Undo2, UsersRound, ClipboardPaste, BookOpen, Table2, X } from 'lucide-react';
import { use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { canvasToolAllowed } from '../facilitation/participant-limits';
import { acceptsVote, cutText, voteText } from '../../server/voting-objects.mjs';
import { linkedPlaceholder } from '../board-accessibility';
import BoardContextMenu, { blocksCanvasShortcuts, selectsWholeBoard, type BoardContextAction } from '../BoardContextMenu';
import { boardBackgrounds, defaultBoardBackground } from '../board-background';
import { darkPaperInk } from '../board-ink';
import FollowBar, { FollowFrame } from '../board-panels/FollowBar';
import { heldLeaveNotice } from '../board-panels/follow-state';
import { boardTagList, tagColorsOf } from '../board-tags';
import { AreaRemovalDialog } from '../board-shell/AreaRemovalDialog';
import BarButton from '../board-shell/BarButton';
import BoardReactions from '../BoardReactions';
import BoardMenu from '../board-shell/BoardMenu';
import BoardTitle from '../board-shell/BoardTitle';
import DrawBar from '../board-shell/DrawBar';
import MultiSelectBar from '../board-shell/MultiSelectBar';
import { touchHint } from '../board-shell/touch-hint';
import { pickPhoto } from '../images/pick-photo';
import { useTapSelection } from '../board-shell/use-tap-selection';
import NavigationBar, { focusModeEnd, focusModeStart } from '../board-shell/NavigationBar';
import PasteOptions from '../board-shell/PasteOptions';
import PresenceBar, { type PresencePerson } from '../board-shell/PresenceBar';
import type { LastChoices } from '../board-shell/quick-place';
import { connectorChoices, type ConnectorChoice } from '../board-shell/ShapesPanel';
import { useDrawingTools } from '../drawing/use-drawing-tools';
import { useSketch } from '../drawing/use-sketch';
import { isConnectionLine } from '../connection-line';
import LiveTimer from '../facilitation/LiveTimer';
import PrivateNotice from '../facilitation/PrivateNotice';
import { useVoting } from '../facilitation/use-voting';
import { visitorVoting } from '../facilitation/voting-api';
import { votingFocus } from '../facilitation/voting-focus';
import { votedPicture } from '../facilitation/voted-picture';
import VotingBar from '../facilitation/VotingBar';
import { readGridPreferences, visibleGridSpacing } from '../grid-settings';
import ImageViewer, { canViewImage } from '../images/ImageViewer';
import type { BoardObject, BoardView, CameraCommand, CanvasContextRequest, CanvasPlacementSurface, Point, ShapeKind, Tool } from '../model';
import Celebration from '../Celebration';
import { visitorConnectorObject } from '../visitor-connector';
import { shapeOptions } from '../shape-options';
import { defaultStickyDimensions } from '../sticky-appearance';
import ObjectBar, { BarAction, BarGroup } from '../object-bar/ObjectBar';
import { boardCanvasRectangle } from '../canvas-bounds';
import { useUnaimedLanding } from '../use-unaimed-landing';
import { usePastingPoint } from '../use-pasting-point';
import { coveredView, curtainObjects, withoutCovered } from '../outline/covers';
import OutlineCovers from '../outline/OutlineCovers';
import { isBackToBoard } from '../keyboard/back-to-board';
import { aimsAtBoard, cutsOnBoard, focusChosenCell } from '../keyboard/board-keys';
import KindChip from '../keyboard/KindChip';
import { useVisitorReading } from './use-visitor-reading';
import { holdsBoardFocus, searchesFromBoardText } from '../typing/typed-keys';
import { Mark } from '../ui';
import { useCompactBoard, useTouchScreen } from '../use-compact-board';
import VisitorNoteComments, { sameCommentTarget, type VisitorCommentDraft, type VisitorCommentTarget } from '../VisitorNoteComments';
import type { VisitorSnapshot } from '../visitor-board-api';
import { readHiddenSteps } from '../outline/step-label';
import { visitorAbility, VisitorAvatar, visitorName, VisitorThemeContext, type VisitorIdentity } from './identity';
import { visitorView } from './scene';
import type { VisitorEditing } from './use-visitor-edits';
import { useVisitorGestures } from './use-visitor-gestures';
import { useScreenChange, type ShowFollowedView } from '../board-panels/use-followed-view';
import { useVisitorPresence } from './use-visitor-presence';
import { useOwnPresentation } from './use-own-presentation';
import { useVisitorStage } from './use-visitor-stage';
import { useVisitorSearch } from './use-visitor-search';
import { useVisitorVotes } from './use-visitor-votes';
import { useVoteMarks } from '../facilitation/use-shown-votes';
import { voteMenuActions } from '../facilitation/vote-menu';
import VotingResults from '../facilitation/VotingResults';
import { useLastView, visitorViews } from '../last-view';
import type { VisitorVisit } from './use-visitor-visit';
import VisitorLeaveDialog from './VisitorLeaveDialog';
import VisitorLinkDialog, { canBeLinked } from './VisitorLinkDialog';
import { catchTypedTail, typedWithin } from '../typing/unasked-close.ts';
import VisitorNameDialog from './VisitorNameDialog';
import VisitorObjectBar from './VisitorObjectBar';
import VisitorPeople from './VisitorPeople';
import VisitorPresentation, { VisitorOwnPresentation } from './VisitorPresentation';
import VisitorRequestDialog from './VisitorRequestDialog';
import VisitorReader, { isReadable, readingLabels } from './VisitorReader';
import VisitorSearch from './VisitorSearch';
import VisitorShortcuts from './VisitorShortcuts';
import VisitorTools, { type VisitorPanel } from './VisitorTools';
import { t, tc } from '../i18n/text.ts';

/** Un visiteur lit le nom, les types et les vues ; il ne voit pas la liste des membres. */
const visitorTables = { people: [] };

type CanvasModule = typeof import('../Canvas');
type Dialog = 'shortcuts' | 'name' | 'leave' | 'request';
const toolShortcuts = new Map<string, Tool>([['v', 'select'], ['h', 'hand'], ['n', 'sticky'], ['t', 'text'], ['f', 'frame'], ['r', 'rect'], ['o', 'ellipse'],
  ['l', 'connector'], ['p', 'pen'], ['e', 'eraser']]);
const insertShortcuts = new Map<string, Parameters<CanvasModule['createCanvasObjectAt']>[1]>([['KeyH', 'heading'], ['KeyT', 'paragraph'], ['KeyR', 'rect'], ['KeyO', 'ellipse']]);
const lens = new Map<Tool, string>([['frame', t('Zone')], ['ellipse', t('Ellipse')], ['connector', t('Connecteur')], ['line', t('Ligne')], ['arrow', t('Flèche')]]);
const editsField = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(target.tagName));
const inDialog = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('dialog[open]'));

/** Note que cet invité peut commenter, d’après la dernière lecture faite par la liaison en cours. */
export function currentCommentTarget(snapshot: VisitorSnapshot | null, connection: VisitorVisit['connection'], read: VisitorVisit['snapshotRead'],
  id: string): VisitorCommentTarget | undefined {
  const permissions = snapshot?.contribution;
  if (!snapshot || !connection?.writable || snapshot.linkId !== connection.linkId || read?.scope !== connection.scope
    || read.connectionEpoch !== connection.epoch || !permissions?.noteComments || !permissions.writable) return;
  const note = snapshot.objects.find(object => object.id === id);
  const permission = permissions.notes.find(object => object.id === id);
  if (!permission || !note || note.type !== 'sticky' || note.locked || note.groupId) return;
  return { linkId: snapshot.linkId, scope: connection.scope, objectId: id, createdRevision: permission.createdRevision };
}

/** Le tableau d’un invité, dans la coquille des membres : mêmes barres, mêmes panneaux, mêmes gestes, moins ce que le serveur lui refuse. */
export default function VisitorWorkspace({ visit, snapshot, module, editing, identity, rename, commentDrafts, changeCommentDraft }: {
  visit: VisitorVisit;
  snapshot: VisitorSnapshot;
  module: CanvasModule;
  editing: VisitorEditing;
  identity: VisitorIdentity;
  rename: (name: string) => void;
  /** Un commentaire commencé par fil. */
  commentDrafts: readonly VisitorCommentDraft[];
  changeCommentDraft: (target: VisitorCommentTarget, draft: VisitorCommentDraft | undefined) => void;
}) {
  const { default: Canvas } = module;
  const { connection, contributionLink, liveLink, snapshotRead, readyEpoch, currentSnapshot, watchComments, setCameraCommand, cameraCommand } = visit;
  const compact = useCompactBoard();
  const [chosenTool, setTool] = useState<Tool>('select');
  const [temporaryConnector, setTemporaryConnector] = useState(false);
  const [shape, setShape] = useState<ShapeKind>('rounded-rectangle');
  const [connector, setConnector] = useState<ConnectorChoice>(connectorChoices[2]);
  const [connectionPoints, setConnectionPoints] = useState(true);
  const [assistedDrawing, setAssistedDrawing] = useState(false);
  const [chosenPanel, setPanel] = useState<VisitorPanel | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [nodeToEdit, setNodeToEdit] = useState<string | null>(null);
  const [lastChoices, setLastChoices] = useState<LastChoices>({});
  const rememberChoice = useCallback((choice: LastChoices) => setLastChoices(previous => ({ ...previous, ...choice })), []);
  const [labelRequest, setLabelRequest] = useState<{ object: BoardObject }>();
  const [grid, setGrid] = useState(() => readGridPreferences(''));
  const [minimap, setMinimap] = useState(false);
  const [contentInView, setContentInView] = useState(true);
  const [focusMode, setFocusMode] = useState(false);
  const focusTrigger = useRef<HTMLButtonElement>(null);
  const [zoom, setZoom] = useState(1);
  const [menu, setMenu] = useState(false);
  const [barMenu, setBarMenu] = useState<{ id: 'help' | 'visitor' | 'vote'; anchor: HTMLButtonElement }>();
  const [context, setContext] = useState<CanvasContextRequest & { anchor?: HTMLButtonElement }>();
  const [dialog, setDialog] = useState<Dialog>();
  const [linkFrom, setLinkFrom] = useState<BoardObject>();
  const [viewedImageId, setViewedImageId] = useState<string>();
  const [reader, setReader] = useState<{ id: string; trigger: HTMLElement | null }>();
  const [commentTarget, setCommentTarget] = useState<VisitorCommentTarget>();
  const [touch, setTouch] = useState(false);
  const touchScreen = useTouchScreen() || touch;
  const [placing, setPlacing] = useState<BoardObject>();
  const [commenting, setCommenting] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [showCursors, setShowCursors] = useState(true);
  const canvasArea = useRef<HTMLDivElement>(null);
  const [surface, setSurface] = useState<HTMLDivElement | null>(null);
  const keepSurface = useCallback((element: HTMLDivElement | null) => {
    canvasArea.current = element;
    setSurface(element);
  }, []);
  const header = useRef<HTMLElement>(null);
  const [voteBand, setVoteBand] = useState<HTMLElement | null>(null);
  const voteBoundary = useMemo(() => voteBand && { current: voteBand }, [voteBand]);
  const toolbar = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const panelHost = useRef<HTMLDivElement>(null);
  const panelTrigger = useRef<HTMLButtonElement | null>(null);
  const focusPanel = useRef(false);
  const placement = useRef<CanvasPlacementSurface>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const sideColumn = useRef<HTMLDivElement>(null);
  const viewCenter = useRef<Point>({ x: 0, y: 0 });
  const commentRetryUntil = useRef(0);

  const { tools, hiddenTools, setNotice, drafting } = editing;
  /** Ce qu’un lecteur d’écran entend d’une commande au clavier ; `turn` fait redire le même texte. */
  const [spoken, setSpoken] = useState<{ text: string; turn: number }>();
  const say = useCallback((text: string) => setNotice(text ? { text } : undefined), [setNotice]);
  const focusCanvas = useCallback(() => canvasArea.current?.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]')?.focus({ preventScroll: true }), []);
  /** Ce qui s’ajoute sans viser se pose autour du milieu de la vue, à côté de ce qui s’y trouve déjà. */
  const landing = useUnaimedLanding({
    objects: () => objects,
    covers: () => curtains ?? [],
    view: () => placement.current?.shownArea(),
    limit: () => { const { canvasBounds } = editing; return canvasBounds ? boardCanvasRectangle(canvasBounds) : undefined; },
    spacing: () => grid.snap && grid.style !== 'none' ? visibleGridSpacing(shownView.current?.zoom ?? 1) : 0,
    show: bounds => command('center', { bounds }),
  });
  const center = useCallback(() => landing.unaimed({ ...viewCenter.current }), [landing]);
  const pastingPoint = usePastingPoint(placement);
  /** Cadre visible sur un petit écran : zones et tableaux neufs y tiennent en entier. */
  const phoneView = () => compact && surface && shownView.current
    ? { ...viewCenter.current, zoom: shownView.current.zoom, width: surface.clientWidth, height: surface.clientHeight } : undefined;
  const moveCamera = useCallback((action: CameraCommand['action'], extra?: Partial<CameraCommand>) =>
    setCameraCommand(previous => ({ action, ...extra, token: (previous?.token ?? 0) + 1 })), [setCameraCommand]);

  // Le vote garde sa portée pendant une coupure : le lien n’a pas changé.
  // Une relecture faite pendant la coupure n’en porte pas : la dernière connue reste.
  const lastScope = useRef<{ link?: string; scope?: string }>({});
  const currentScope = connection?.scope ?? snapshotRead?.scope;
  if (currentScope) lastScope.current = { link: liveLink, scope: currentScope };
  const votingScope = currentScope ?? (lastScope.current.link === liveLink ? lastScope.current.scope : undefined);
  const votingAccess = useMemo(() => contributionLink && votingScope ? visitorVoting(contributionLink, votingScope) : null, [contributionLink, votingScope]);
  const voting = useVoting(votingAccess);
  const { changed: votingChanged } = voting;
  const [voteStarter, setVoteStarter] = useState<string>();
  const observeRoom = connection?.observe;
  useEffect(() => observeRoom?.(message => { if (message.type === 'visitor-voting') { setVoteStarter(message.startedBy); votingChanged(); } }), [observeRoom, votingChanged]);
  // Un lien en lecture ne vote pas, mais lit les votes terminés comme le reste du tableau.
  const votesAccess = useMemo(() => liveLink && votingScope ? visitorVoting(liveLink, votingScope) : null, [liveLink, votingScope]);

  const showView = useCallback<ShowFollowedView>((view, canApply) => moveCamera('follow', { view, canApply }), [moveCamera]);
  const paused = Boolean(contributionLink && connection && !connection.writable);
  /** Vue d’avant la présentation, rendue à sa fin. */
  const viewBeforePresenting = useRef<BoardView>(undefined);
  const returnToView = useCallback(() => {
    const view = viewBeforePresenting.current;
    viewBeforePresenting.current = undefined;
    if (view) moveCamera('start', { view });
    else moveCamera('fit');
  }, [moveCamera]);
  const stage = useVisitorStage({ connection, ended: useCallback(() => {
    say(t('La présentation est terminée.'));
    returnToView();
  }, [returnToView, say]) });
  const contributes = tools !== undefined;
  const scene = useMemo(() => contributes ? visitorView(editing.objects, editing.editable) : readHiddenSteps(editing.objects), [contributes, editing.editable, editing.objects]);
  const covered = useMemo(() => coveredView(scene, snapshot.outlineCovers), [scene, snapshot.outlineCovers]);
  const own = useOwnPresentation({ linkId: contributionLink, scope: votingScope, scene, covered, stopped: paused || !contributes, say });
  const presenting = stage.shown !== null || own.shown !== undefined;
  const votes = useVisitorVotes({ access: votesAccess, linkId: snapshot.linkId, voting, observe: observeRoom, paused, contributes: Boolean(votingAccess), stayOnBoard: presenting, say });
  const voteMarks = useVoteMarks(voting, votes.shown?.entries);
  const keepLastView = useLastView(visitorViews, snapshot.linkId, presenting, cameraCommand);
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  const dockBoundary = useMemo(() => dock && { current: dock }, [dock]);
  const saving = useRef(false);
  saving.current = editing.settling;
  const presence = useVisitorPresence({ connection, identity, silent: voting.joined || presenting, suspended: paused || Boolean(voting.round), saving: () => saving.current, object: id => editing.objects.find(object => object.id === id), revision: snapshot.revision, showView, say });
  const shownView = useRef<BoardView>(undefined);
  const { shareView } = presence;
  const shareShownView = useCallback(() => {
    const { clientWidth: width = 0, clientHeight: height = 0 } = canvasArea.current ?? {};
    if (shownView.current) shareView({ ...shownView.current, ...(width && height && { width, height }) });
  }, [shareView]);
  useScreenChange(shareShownView);
  const { following, follow } = presence;
  const followBlocked = following?.held ? t('{name} guide votre vue.', { name: following.name }) : paused ? t('Le suivi reprend à la fin du mode privé.')
    : voting.round ? t('Le suivi reprend à la fin du vote.') : presence.connected ? undefined : t('Le suivi reprend avec la connexion au tableau.');
  const leaveHeld = () => { if (following && !presence.leaveHeld()) say(heldLeaveNotice(following.name)); };
  /** Commande de navigation d’une personne : elle reprend sa vue, sauf si quelqu’un guide le groupe. */
  const command: typeof moveCamera = (action, extra) => {
    if (following?.held) { say(followBlocked!); return; }
    presence.navigate();
    moveCamera(action, extra);
  };

  const canEdit = editing.scope !== null && !voting.joined && !presenting;
  /** Une coupure de la liaison ne ferme pas le champ ouvert : la frappe continue, et part au retour. */
  const editingReturns = editing.returns && !voting.joined && !presenting;
  const tool = temporaryConnector ? 'connector' : chosenTool;
  const allowed = useCallback((next: Tool) => next === 'select' || next === 'hand' || contributes && next !== 'laser' && canvasToolAllowed(hiddenTools, next),
    [contributes, hiddenTools]);
  const shownTool = canEdit && allowed(tool) || tool === 'hand' ? tool : 'select';
  const chosen: VisitorPanel | null = tool === 'sticky' || tool === 'text' ? tool : chosenPanel;
  // L’animation peut retirer un outil pendant que son volet est ouvert.
  const panel = !canEdit || !tools || chosen && chosen !== 'more' && !tools[chosen] ? null : chosen;
  const inkTools = useDrawingTools(shownTool, setTool, undefined, darkPaperInk(snapshot.board.background));
  const { drawing } = inkTools;

  const curtains = useMemo(() => curtainObjects(covered.panels), [covered.panels]);
  /** Ce qui se voit et se choisit : une étape masquée garde sous son rideau ce qu’elle porte. */
  const objects = useMemo(() => withoutCovered(scene, covered.hidden), [scene, covered]);
  const speak = useCallback((text: string) => setSpoken(current => ({ text, turn: (current?.turn ?? 0) + 1 })), []);
  const reading = useVisitorReading({ objects, say: speak, reach: (id, bounds) => {
    if (following?.held) { say(followBlocked!); return false; }
    setSelectedIds(voting.joined ? [] : [id]);
    setTool('select');
    command('center', { bounds });
    return true;
  } });
  const voteFocus = useMemo(() => voting.joined && voting.round ? votingFocus(objects, voting.round) : undefined, [objects, voting.joined, voting.round]);
  const selection = useMemo(() => {
    const chosen = new Set(selectedIds);
    return voting.joined || presenting ? [] : objects.filter(object => chosen.has(object.id));
  }, [objects, presenting, selectedIds, voting.joined]);
  const selected = selection.length === 1 ? selection[0] : undefined;
  const writable = canEdit && selection.length > 0 && selection.every(object => !object.locked);
  // La poignée déplace toute la sélection ; un simple clic confie un objet seul au pointeur, posé au clic suivant.
  const moving = !writable || selected && isConnectionLine(selected) ? undefined
    : selection.find(object => !isConnectionLine(object) && object.type !== 'pen') ?? selection[0];
  const canPlace = selected !== undefined && writable && (selected.type === 'sticky' ? !selected.groupId : ['text', 'rect', 'ellipse'].includes(selected.type));
  const placed = canPlace && placing === selected && !context ? placing : undefined;
  const sketch = useSketch(drawing && !presenting, ids => {
    const drawn = ids.filter(id => scene.some(object => object.id === id));
    if (drawn.length && shownTool === 'select' && !selectedIds.length) setSelectedIds(drawn);
  });
  const gestures = useVisitorGestures({ landing, sketch, connectorStyle: connector.style, editing, objects: scene, covered, selection, module, say, select: setSelectedIds, type: setNodeToEdit,
    show: bounds => command('center', { bounds }), reveal: bounds => { if (placement.current?.reveal(bounds)) presence.navigate(); }, holdView: () => placement.current?.holdView(), view: phoneView,
    busy: () => voting.joined ? 'closed' : drafting.current || placement.current?.writing() ? 'typing' : undefined });
  const spacing = grid.snap && grid.style !== 'none' ? visibleGridSpacing(zoom) : 0;
  const background = snapshot.board.background ?? defaultBoardBackground;
  const searching = useVisitorSearch({ available: !voting.joined && !presenting, objects, formats: editing.shownFormats, background, selectedIds,
    select: ids => { chooseTool('select'); setSelectedIds(ids); }, show: (action, extra) => command(action, extra), compact, focusCanvas });
  const tags = useMemo(() => boardTagList(snapshot.tagColors) ?? [], [snapshot.tagColors]);

  const busyTyping = () => {
    if (drafting.current) say(t('Terminez la saisie en cours avant de changer d’outil.'));
    return drafting.current;
  };
  const chooseTool = (next: Tool) => {
    setPanel(null);
    setTool(next);
  };
  const closePanel = useCallback((restoreFocus = false) => {
    setPanel(null);
    if (!restoreFocus) return;
    if (panelTrigger.current?.isConnected) panelTrigger.current.focus({ preventScroll: true });
    else focusCanvas();
  }, [focusCanvas]);
  function togglePanel(id: VisitorPanel, trigger: HTMLButtonElement, keyboard: boolean) {
    setMenu(false);
    setContext(undefined);
    setTool('select');
    if (panel === id) return closePanel(true);
    if (busyTyping()) return;
    // Depuis « Plus d’outils », le bouton choisi disparaît avec son volet : le focus reviendra au bouton de la barre.
    if (!trigger.closest('.tool-panel')) panelTrigger.current = trigger;
    focusPanel.current = keyboard;
    setPanel(id);
  }
  useLayoutEffect(() => {
    const byKeyboard = focusPanel.current;
    focusPanel.current = false;
    if (panel) focusPanelContent(panelHost.current, byKeyboard);
  }, [panel]);

  // Le clavier agit sur le tableau dès l’ouverture.
  useEffect(() => { if (!document.activeElement || document.activeElement === document.body) focusCanvas(); }, [focusCanvas]);
  // Pendant une mise à jour, un serveur plus ancien peut répondre sans la commande de modification.
  const closedToEditing = Boolean(contributionLink) && !contributes;
  useEffect(() => { if (closedToEditing) say(t('La modification n’est pas disponible pour le moment. Vous pouvez lire le tableau.')); }, [closedToEditing, say]);
  // Entré pour lire, le visiteur devient visible des autres : il l’apprend au moment où cela arrive.
  const couldContribute = useRef(contributes);
  useEffect(() => {
    if (contributes && !couldContribute.current) say(t('Vous pouvez maintenant modifier ce tableau. Les personnes présentes voient votre nom, votre vue et votre curseur.'));
    couldContribute.current = contributes;
  }, [contributes, say]);

  const read = (object: BoardObject, trigger: HTMLElement | null) => { if (isReadable(object)) setReader({ id: object.id, trigger }); };
  const opened = reader && objects.find(object => object.id === reader.id);
  // Un objet supprimé puis rendu ne rouvre pas sa lecture tout seul.
  useEffect(() => { if (reader && !opened) setReader(undefined); }, [opened, reader]);
  const { w: noteWidth, h: noteHeight } = defaultStickyDimensions;
  const createSticky = (point: Point) => gestures.create([module.createCanvasSticky({ x: point.x - noteWidth / 2, y: point.y - noteHeight / 2 }, undefined, spacing)], 'type');

  const commentRead = useRef({ connection, snapshotRead });
  useLayoutEffect(() => { commentRead.current = { connection, snapshotRead }; }, [connection, snapshotRead]);
  const commentAuthorized = useCallback((target: VisitorCommentTarget, epoch: symbol) => {
    const observed = commentRead.current;
    if (readyEpoch.current !== epoch || observed.connection?.epoch !== epoch) return false;
    const current = currentCommentTarget(currentSnapshot.current, observed.connection, observed.snapshotRead, target.objectId);
    return current !== undefined && sameCommentTarget(target, current);
  }, [currentSnapshot, readyEpoch]);
  const closeComments = useCallback(() => setCommentTarget(undefined), []);
  const commentDraft = commentTarget && commentDrafts.find(({ target }) => sameCommentTarget(commentTarget, target));
  const writtenComment = useRef({ commentTarget, commentDraft });
  useLayoutEffect(() => { writtenComment.current = { commentTarget, commentDraft }; });
  /** Le fil se ferme sans que l’invité l’ait demandé : ce qu’il tape encore rejoint son commentaire, et n’agit nulle part sur le tableau. */
  const loseComments = useCallback(() => {
    const { commentTarget: target, commentDraft: draft } = writtenComment.current;
    const field = document.activeElement;
    if (target && field instanceof HTMLTextAreaElement && !field.readOnly && field.closest('dialog')) {
      const written = draft?.text ?? '';
      // Qui lisait seulement n’écrit pas : ses touches restent des raccourcis.
      if (written || typedWithin(1500)) catchTypedTail(written, text => { if (text !== written) changeCommentDraft(target, { target, text }); });
    }
    setCommentTarget(undefined);
  }, [changeCommentDraft]);
  // Lien retiré ou visite finie : tout le tableau part, et la page d’entrée rend le commentaire entier.
  useLayoutEffect(() => () => loseComments(), [loseComments]);
  const commentable = selected?.type === 'sticky' && !voting.joined ? currentCommentTarget(snapshot, connection, snapshotRead, selected.id) : undefined;
  useEffect(() => {
    // Pendant l’appui sur C, l’outil est un connecteur provisoire : le relâcher décide.
    if (!commenting || temporaryConnector) return;
    if (!canEdit || shownTool !== 'select' || panel) return setCommenting(false);
    if (!selection.length) return;
    setCommenting(false);
    if (commentable) { setReader(undefined); setCommentTarget(commentable); } else say(t('Ce contenu ne se commente pas ici. Choisissez un post-it.'));
  }, [canEdit, commentable, commenting, panel, say, selection.length, shownTool, temporaryConnector]);
  useEffect(() => {
    if (!commenting) return;
    // Avant le tableau, qui garde Échap pour lui.
    const leave = (event: KeyboardEvent) => { if (event.key === 'Escape') setCommenting(false); };
    window.addEventListener('keydown', leave, true);
    return () => window.removeEventListener('keydown', leave, true);
  }, [commenting]);
  const commentCurrent = commentTarget && currentCommentTarget(snapshot, connection, snapshotRead, commentTarget.objectId);
  const commentEpoch = commentTarget && commentCurrent && sameCommentTarget(commentTarget, commentCurrent) ? connection?.epoch : undefined;
  const readIsCurrent = connection !== null && snapshotRead?.connectionEpoch === connection.epoch;
  useLayoutEffect(() => {
    if (commentTarget && connection && (connection.linkId !== commentTarget.linkId || connection.scope !== commentTarget.scope || !connection.writable
      || readIsCurrent && !commentEpoch || covered.hidden.has(commentTarget.objectId))) loseComments();
  }, [loseComments, commentEpoch, commentTarget, connection, covered, readIsCurrent]);

  const viewedImage = objects.find(object => object.id === viewedImageId && canViewImage(object));
  useEffect(() => { if (viewedImageId && !viewedImage) setViewedImageId(undefined); }, [viewedImageId, viewedImage]);
  const tapSelection = useTapSelection(touch && shownTool === 'select' && !voting.joined && !presenting && !dialog && !linkFrom && !opened);
  const choosingActions = (): BoardContextAction[] => touch && !tapSelection.active && !voting.joined
    ? [{ group: t('Choix'), label: t('Choisir plusieurs'), icon: <SquareMousePointer size={16}/>, run: () => { chooseTool('select'); tapSelection.start(); } }] : [];
  function objectActions(): BoardContextAction[] {
    const connectorLine = selected && isConnectionLine(selected) && writable;
    const linkable = selected && writable && tools?.shapes && canBeLinked(selected) ? selected : undefined;
    return [
      ...choosingActions(),
      ...(isReadable(selected) ? [{ group: t('Contenu'), label: readingLabels[selected.type].open, icon: <BookOpen size={16}/>,
        run: () => read(selected, canvasArea.current?.querySelector('canvas[tabindex="0"]') ?? null) }] : []),
      ...(canViewImage(selected) ? [{ group: t('Contenu'), label: t('Voir en grand'), icon: <Expand size={16}/>, run: () => setViewedImageId(selected.id) }] : []),
      ...(commentable ? [{ group: t('Contenu'), label: t('Commenter le post-it'), icon: <MessageSquare size={16}/>, run: () => { setReader(undefined); setCommentTarget(commentable); } }] : []),
      ...(linkable ? [{ group: t('Contenu'), label: t('Relier à un autre objet'), icon: <Spline size={16}/>, run: () => setLinkFrom(linkable) }] : []),
      ...(connectorLine ? [{ group: t('Contenu'), label: t('Modifier le libellé'), icon: <Type size={16}/>, run: () => setLabelRequest({ object: selected }) }] : []),
      ...(writable ? [
        { group: t('Ordre'), label: t('Mettre au premier plan'), icon: <Layers size={16}/>, shortcut: 'Control+] Meta+]', run: () => gestures.arrangeSelection('front') },
        { group: t('Ordre'), label: t('Mettre à l’arrière-plan'), icon: <Layers size={16}/>, shortcut: 'Control+[ Meta+[', run: () => gestures.arrangeSelection('back') }] : []),
      { group: t('Ordre'), label: t('Zoomer sur la sélection'), icon: <Expand size={16}/>, shortcut: 'Alt+2', run: () => command('selection', { selectionIds: selection.map(({ id }) => id) }) },
      ...(canEdit ? [
        { group: t('Copie'), label: t('Dupliquer'), icon: <CopyPlus size={16}/>, shortcut: 'Control+D Meta+D', run: gestures.duplicate },
        { group: t('Copie'), label: t('Copier'), icon: <Copy size={16}/>, shortcut: 'Control+C Meta+C', run: () => gestures.keep() },
        ...(writable ? [{ group: t('Copie'), label: t('Couper'), icon: <Scissors size={16}/>, shortcut: 'Control+X Meta+X', run: () => gestures.keep(true) }] : [])] : []),
      ...(canEdit && selection.some(object => !object.locked) ? [{ group: t('Suppression'), label: t('Supprimer'), icon: <Trash2 size={16}/>, danger: true, shortcut: 'Delete', run: () => gestures.remove() }] : []),
    ];
  }
  const boardActions = (point: Point): BoardContextAction[] => [
    ...choosingActions(),
    ...(canEdit ? [
      ...(tools?.sticky || tools?.text || tools?.tables ? [{ group: t('Ajout'), label: t('Ajouter du contenu'), icon: <Plus size={16}/>, submenu: [
        ...(tools.sticky ? [{ group: t('Ajout'), label: t('Ajouter un post-it'), icon: <StickyNote size={16}/>, run: () => void createSticky(point) }] : []),
        ...(tools.text ? [{ group: t('Ajout'), label: t('Ajouter un titre'), icon: <Type size={16}/>, run: () => void gestures.insert(point, 'heading') }] : []),
        ...(tools.tables ? [{ group: t('Ajout'), label: t('Ajouter une zone'), icon: <Frame size={16}/>, run: () => void gestures.insert(point, 'frame') }] : []),
      ] }] : []),
      { group: t('Copie'), label: t('Coller ici'), icon: <ClipboardPaste size={16}/>, run: () => void gestures.pasteHere(point) },
      ...(tools?.images ? [{ group: t('Copie'), label: t('Coller comme image'), icon: <ImageIcon size={16}/>, run: () => void gestures.pasteHere(point, true) }] : []),
      { group: t('Copie'), label: tc('geste', 'Annuler'), icon: <Undo2 size={16}/>, shortcut: 'Control+Z Meta+Z', disabled: !editing.canUndo, run: () => void editing.undo() },
      ...(touch ? [{ group: t('Copie'), label: t('Rétablir'), icon: <Redo2 size={16}/>, disabled: !editing.canRedo, run: () => void editing.redo() }] : [])] : []),
    { group: t('Affichage'), label: t('Tout afficher'), icon: <Maximize size={16}/>, shortcut: 'Alt+1', run: () => command('fit') },
    { group: t('Affichage'), label: t('Afficher la grille'), icon: <Table2 size={16}/>, checked: grid.style !== 'none', checkType: 'checkbox',
      run: () => setGrid(current => ({ ...current, style: current.style === 'none' ? 'dots' : 'none' })) },
  ];

  function openContext(request: CanvasContextRequest & { anchor?: HTMLButtonElement }) {
    const { objectId } = request;
    if (!objectId) setSelectedIds([]);
    else if (!selectedIds.includes(objectId)) {
      const group = objects.find(({ id }) => id === objectId)?.groupId;
      setSelectedIds(group ? objects.filter(object => object.groupId === group).map(({ id }) => id) : [objectId]);
    }
    setMenu(false);
    setPanel(null);
    setContext(request);
  }
  const closeContext = useCallback((restoreFocus: boolean) => {
    setContext(undefined);
    if (restoreFocus && !focusChosenCell(canvasArea.current)) focusCanvas();
  }, [focusCanvas]);

  const shortcut = useRef<(event: KeyboardEvent) => void>(() => {});
  useLayoutEffect(() => {
    shortcut.current = event => {
      const { key, code, altKey, shiftKey, repeat, target } = event;
      if (event.defaultPrevented || event.isComposing || presenting || dialog || linkFrom || opened || inDialog(target) || editsField(target) && !searchesFromBoardText(event)) return;
      const act = (run?: () => unknown, once = true) => {
        event.preventDefault();
        if (!repeat || !once) run?.();
      };
      const modified = event.ctrlKey || event.metaKey;
      const altGraph = event.getModifierState('AltGraph');
      if (isBackToBoard(event)) return act(focusCanvas);
      if (selectsWholeBoard(event)) return act(() => { focusCanvas(); placement.current?.selectAll(shiftKey); });
      if (blocksCanvasShortcuts(target)) {
        if (key === 'Delete' || key === 'Backspace') event.preventDefault();
        return;
      }
      const onCanvas = holdsBoardFocus(target) || target === document.body;
      const letter = key.toLowerCase();
      if (modified && altKey && !shiftKey && !altGraph && onCanvas) {
        if (code === 'Digit0' || code === 'Numpad0') return act(() => command('reset'));
        const kind = event.ctrlKey ? insertShortcuts.get(code) : undefined;
        if (kind && canEdit && (kind === 'heading' || kind === 'paragraph' ? tools?.text : tools?.shapes)) act(() => gestures.insert(center(), kind, true));
        return;
      }
      if (modified && !altKey) {
        if (letter === 'f' && !shiftKey && !voting.joined) return act(openSearch);
        if (letter === 'z') return act(() => (shiftKey ? editing.redo : editing.undo)(event.repeat), false);
        if (letter === 'y') return act(() => editing.redo(event.repeat), false);
        if (!onCanvas || !canEdit || !selection.length) return;
        if (letter === 'd') return act(() => { if (aimsAtBoard(target)) gestures.duplicate(); });
        if (!writable) return;
        if (key === (shiftKey ? 'ArrowUp' : ']')) act(() => gestures.arrangeSelection('front'));
        else if (key === (shiftKey ? 'ArrowDown' : '[')) act(() => gestures.arrangeSelection('back'));
        return;
      }
      if (canEdit && onCanvas && placement.current?.write(event)) return;
      if (altKey && !modified && !shiftKey && onCanvas) {
        if (code === 'Digit1') act(() => command('fit'));
        else if (code === 'Digit2' && selection.length) act(() => command('selection', { selectionIds: selection.map(({ id }) => id) }));
        return;
      }
      if (modified || altKey) return;
      if (key === 'Delete' || key === 'Backspace') {
        act(() => { if (canEdit && aimsAtBoard(target)) gestures.remove(); });
      } else if (key === 'Escape' && reading.leaveKind()) {
        event.preventDefault();
      } else if (key === 'Escape') {
        tapSelection.stop();
        if (following?.held && !selection.length) leaveHeld();
        setSelectedIds([]);
        chooseTool('select');
        setMenu(false);
      } else if (key === '?') act(() => setDialog('shortcuts'));
      else if (letter === 'c' && !shiftKey && commentsNotes && canEdit) act(askComment);
      else if (letter === 'f' && shiftKey) { if (!paused && !presenting) act(() => { if (!repeat) toggleFocusMode(); }, false); }
      else if (key === '0') act(() => command('fit'));
      else if (key === '=' || key === '+') act(() => command('in'), false);
      else if (key === '-') act(() => command('out'), false);
      else {
        // D alterne le crayon et la sélection, comme sur le tableau lui-même.
        const next = letter === 'd' ? tool === 'pen' ? 'select' : 'pen' : toolShortcuts.get(letter);
        if (!next || letter === 'd' && (repeat || shiftKey) || next === 'hand' && (repeat || shiftKey) || !allowed(next) || !canEdit && next !== 'select' && next !== 'hand') return;
        if (next === 'rect') setShape('rounded-rectangle');
        setPanel(null);
        setTool(next);
      }
    };
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => shortcut.current(event);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  const pasteCenter = () => { const point = pastingPoint(); return point ? landing.underMouse(point) : center(); };
  const clipboard = useRef<(event: ClipboardEvent) => void>(() => {});
  useLayoutEffect(() => {
    clipboard.current = event => {
      const { target, clipboardData: data } = event;
      if (!data || !canEdit || dialog || linkFrom || opened || inDialog(target) || editsField(target) || blocksCanvasShortcuts(target)) return;
      if (event.type === 'cut' && (!cutsOnBoard(event) || focusChosenCell(canvasArea.current))) return;
      const handled = event.type === 'paste' ? gestures.paste(data, pasteCenter())
        : window.getSelection()?.isCollapsed !== false && gestures.copy(data, event.type === 'cut');
      if (handled) event.preventDefault();
    };
  });
  useEffect(() => {
    const listen = (event: ClipboardEvent) => clipboard.current(event);
    const kinds = ['copy', 'cut', 'paste'] as const;
    for (const kind of kinds) window.addEventListener(kind, listen);
    return () => { for (const kind of kinds) window.removeEventListener(kind, listen); };
  }, []);

  const pickImage = (camera = false) => pickPhoto(imageInput.current, camera);
  const leave = () => {
    setDialog(undefined);
    void visit.leave();
  };
  const helpActions: BoardContextAction[] = [{ label: t('Raccourcis clavier'), icon: <Keyboard size={16}/>, shortcut: '?', run: () => setDialog('shortcuts') }];
  const visitorActions: BoardContextAction[] = [
    { label: t('Changer de nom'), icon: <Pencil size={16}/>, run: () => setDialog('name') },
    { label: t('Se connecter ou créer un compte'), icon: <LogIn size={16}/>, run: () => window.location.assign('/') },
    { label: t('Fermer la visite'), icon: <DoorOpen size={16}/>, disabled: visit.busy, run: () => { if (editing.saving) setDialog('leave'); else leave(); } },
  ];
  const ownName = visitorName(identity, use(VisitorThemeContext));
  const ownPerson: PresencePerson = { id: 'visitor', name: ownName, animal: identity.animal, color: presence.ownColor, role: contributes ? t('Visiteur') : t('Visiteur en lecture seule'), own: true, actions: [
    ...(presence.available ? [
      { label: t('Partager mon curseur'), icon: <MousePointer2 size={16}/>, checked: !presence.cursorHidden, checkType: 'checkbox' as const, run: presence.toggleCursor },
      { label: t('Afficher les curseurs'), icon: <MousePointer2 size={16}/>, checked: showCursors, checkType: 'checkbox' as const, run: () => setShowCursors(shown => !shown) }] : []),
    ...visitorActions] };
  const others = presence.people.map((person): PresencePerson => {
    const followed = following?.id === person.id;
    const blocked = Boolean(followBlocked) && !(followed && !following.held);
    const toggle = () => follow(followed ? null : person);
    return { ...person, role: person.animal ? visitorAbility.title : presence.watching ? t('Anime la séance') : t('Membre'), following: followed, toggleFollow: blocked ? undefined : toggle, actions: [
      { label: followed ? t('Arrêter de suivre {name}', { name: person.name }) : t('Suivre {name}', { name: person.name }), icon: followed ? <EyeOff size={16}/> : <Eye size={16}/>, disabled: blocked, run: toggle }] };
  });
  const showPeople = (open: boolean) => {
    // Au téléphone, un seul volet à la fois ; en mode concentration, le volet serait caché.
    if (open && compact) setPanel(null);
    if (open) { setFocusMode(false); searching.hide(); }
    setPeopleOpen(open);
  };
  /** Un seul volet à droite à la fois. */
  const openSearch = () => {
    if (voting.joined || presenting) return;
    if (compact) setPanel(null);
    setFocusMode(false);
    setMenu(false);
    setPeopleOpen(false);
    closeComments();
    searching.start();
  };
  const togglePeople = () => showPeople(!peopleOpen);
  const closePeople = () => {
    setPeopleOpen(false);
    focusCanvas();
  };
  /** Un lien en lecture qui voit les animateurs a sa liste, elle aussi : lui-même et eux. */
  const listsPeople = presence.available || presence.watching;
  const peopleShown = peopleOpen && listsPeople;
  const status = !liveLink ? undefined : connection ? 'live' : 'connecting';
  const focused = focusMode && !paused && !presenting;
  /** Le tableau se range avant une présentation, la sienne ou celle que l’on rejoint. */
  const clearForPresentation = () => {
    if (!presenting) viewBeforePresenting.current = shownView.current && { ...shownView.current };
    follow(null);
    setMenu(false);
    setBarMenu(undefined);
    setPeopleOpen(false);
    setFocusMode(false);
    loseComments();
    chooseTool('select');
    setSelectedIds([]);
  };
  const joinPresentation = () => {
    if (following?.held) return say(followBlocked!);
    if (busyTyping()) return;
    clearForPresentation();
    own.stop();
    stage.join();
  };
  const presentable = useRef<() => boolean>(() => true);
  useLayoutEffect(() => { presentable.current = () => !stage.shown && !following?.held && !drafting.current && !voting.joined && !paused; });
  const presentAlone = () => {
    if (following?.held) return say(followBlocked!);
    if (paused) return say(t('La présentation reprend à la fin du mode privé.'));
    if (voting.joined) return say(t('Revenez au tableau avant de présenter : vous êtes en train de voter.'));
    if (busyTyping()) return;
    void own.start(() => {
      if (!presentable.current()) return false;
      clearForPresentation();
      return true;
    });
  };
  const leavePresentation = () => {
    flushSync(() => { if (own.shown) own.stop(); else stage.leave(); });
    returnToView();
    focusCanvas();
  };
  const canPresent = Boolean(contributionLink) && contributes;
  const commentsNotes = contributes && Boolean(snapshot.contribution?.noteComments);
  /** Choisir « Commentaire » ouvre ceux du post-it choisi, sinon ceux du prochain que l’on désigne. Un second appui y renonce. */
  const askComment = () => {
    if (commenting) { setCommenting(false); return; }
    if (commentable) { setReader(undefined); setCommentTarget(commentable); return; }
    if (busyTyping()) return;
    setSelectedIds([]);
    chooseTool('select');
    setCommenting(true);
  };
  const voteActions = () => voteMenuActions({ finished: votes.finished, open: Boolean(voting.round), shown: Boolean(votes.shown), openResults: () => votes.openPage(),
    show: () => votes.show(), hide: votes.hide });
  const liveTimer = (idle?: ReactNode, onShown?: (shown: boolean) => void) => stage.timer ? <LiveTimer timer={stage.timer} shared idle={idle} onShown={onShown}/> : idle;
  const react = presence.connected && !paused && contributes && !stage.reactionsMuted ? stage.react : undefined;
  const leaveFocusMode = () => {
    flushSync(() => setFocusMode(false));
    say(focusModeEnd);
    focusTrigger.current?.focus({ preventScroll: true });
  };
  const toggleFocusMode = () => {
    if (focused) { leaveFocusMode(); return; }
    setMenu(false);
    setBarMenu(undefined);
    setPanel(null);
    closeContext(false);
    setFocusMode(true);
    say(focusModeStart(touchScreen));
    focusCanvas();
  };
  const openBarMenu = (id: 'help' | 'visitor' | 'vote') => (event: { currentTarget: HTMLButtonElement }) => {
    setMenu(false);
    setBarMenu(barMenu?.id === id ? undefined : { id, anchor: event.currentTarget });
  };
  const more = touch && selection.length > 0 && <>
    {selection.some(object => !object.locked) && <BarAction label={t('Supprimer')} icon={<Trash2 size={18} aria-hidden="true"/>} run={() => gestures.remove()}/>}
    <button type="button" className="object-bar__button" data-touch-target aria-haspopup="menu"
    aria-label={t('Autres actions')} title={t('Autres actions')} aria-expanded={Boolean(context?.anchor)}
    onClick={event => { const { left, bottom: top } = event.currentTarget.getBoundingClientRect();
      openContext({ clientX: left, clientY: top, point: viewCenter.current, objectId: selection[0].id, anchor: event.currentTarget }); }}><Ellipsis size={18} aria-hidden="true"/></button>
  </>;
  const armed = canEdit && !panel && !drawing && (shownTool === 'rect' ? shapeOptions[shape] : lens.get(shownTool));

  return <div className={`board-app${drawing ? ' is-drawing' : ''}${tapSelection.active ? ' is-choosing' : ''}${focused ? ' is-canvas-only' : ''}${presenting ? ' is-presenting' : ''}`} id="board-app" data-visitor>
    <header className="board-header" ref={header}>
      <div className="board-bar board-identity">
        <button type="button" className="home-mark" data-tooltip={t('Mes tableaux')} aria-label={t('Mes tableaux')} onClick={() => window.location.assign('/')}><Mark/></button>
        <BoardTitle name={snapshot.board.name}/>
        <BarButton ref={menuButton} label={t('Options du tableau')} className="board-menu-trigger" icon={<ChevronDown size={18} aria-hidden="true"/>}
          expanded={menu} controls={menu ? 'board-options-panel' : undefined} onClick={() => { setBarMenu(undefined); setPanel(null); setMenu(!menu); }}/>
        {menu && <BoardMenu sections={[
          [{ label: t('Tout afficher'), icon: <Maximize size={16}/>, shortcut: '0', run: () => { setMenu(false); command('fit'); } },
            { label: t('Vue d’ensemble'), icon: <MapIcon size={16}/>, checked: minimap, run: () => setMinimap(value => !value) },
            { label: t('Afficher la grille'), icon: <Table2 size={16}/>, checked: grid.style !== 'none',
              run: () => setGrid(current => ({ ...current, style: current.style === 'none' ? 'dots' : 'none' })) }],
          ...(voting.joined ? [] : [[{ label: t('Rechercher dans le tableau'), icon: <Search size={16}/>, shortcut: 'Ctrl+F', run: openSearch }]]),
          [{ label: t('Raccourcis clavier'), icon: <Keyboard size={16}/>, shortcut: '?', opensDialog: true, run: () => { setMenu(false); setDialog('shortcuts'); } }],
        ]} dismiss={restoreFocus => {
          setMenu(false);
          if (restoreFocus) menuButton.current?.focus({ preventScroll: true });
        }}/>}
        {!contributes && <span className="board-access-mode">{t('Lecture seule')}</span>}
        {!contributes && <BarButton label={t('Demander à modifier')} text={compact ? undefined : t('Demander à modifier')} icon={<Pencil size={18} aria-hidden="true"/>} popup="dialog" onClick={() => setDialog('request')}/>}
        {status && <div id="connection-status" className={`connection-status connection-${status}`} role="status"><span/>{status === 'live' ? paused ? t('Contribution en pause') : t('En direct') : t('Reconnexion…')}</div>}
        {contributes && <>
          <span className="board-bar__divider"/>
          <BarButton label={t('Annuler (Ctrl+Z)')} icon={<Undo2 size={19} aria-hidden="true"/>} onClick={editing.undo} disabled={!editing.canUndo} awaited={editing.settling}/>
          <BarButton label={t('Rétablir (Ctrl+Maj+Z)')} className="bar-narrow-hidden" icon={<Redo2 size={19} aria-hidden="true"/>} onClick={editing.redo} disabled={!editing.canRedo} awaited={editing.settling}/>
        </>}
      </div>
      <div className="board-bar board-actions" role="group" aria-label={t('Commandes du tableau')}>
        {stage.offered?.dismissed && <BarButton label={t('Rejoindre la présentation')} text={t('Rejoindre')} icon={<Radio size={18} aria-hidden="true"/>} onClick={joinPresentation}/>}
        {!compact && votes.available && <BarButton label={t('Vote')} icon={<Vote size={20} aria-hidden="true"/>} popup="menu" expanded={barMenu?.id === 'vote'}
          onClick={event => { votes.refresh(); openBarMenu('vote')(event); }}/>}
        {!compact && canPresent && <BarButton id="present-board" label={t('Présenter')} icon={<PresentationIcon size={20} aria-hidden="true"/>} disabled={paused} onClick={presentAlone}/>}
        {!compact && listsPeople && <BarButton label={t('Personnes')} icon={<UsersRound size={20} aria-hidden="true"/>} active={peopleShown} onClick={togglePeople}/>}
        {!compact && <BarButton label={t('Aide')} icon={<CircleQuestionMark size={20} aria-hidden="true"/>} popup="menu" expanded={barMenu?.id === 'help'} onClick={openBarMenu('help')}/>}
        <BarButton label={t('Votre visite : {ownName}', { ownName })} hint={ownName} className="account-button" icon={<VisitorAvatar animal={identity.animal} color={presence.ownColor}/>}
          popup="menu" expanded={barMenu?.id === 'visitor'} onClick={event => { if (compact) votes.refresh(); openBarMenu('visitor')(event); }}/>
      </div>
      {barMenu && <BoardContextMenu anchor={barMenu.anchor} align="end" label={{ help: t('Aide'), vote: t('Vote'), visitor: t('Votre visite') }[barMenu.id]}
        actions={barMenu.id === 'help' ? helpActions : barMenu.id === 'vote' ? voteActions() : compact ? [
          ...(votes.available ? [{ label: t('Vote'), icon: <Vote size={16}/>, submenu: voteActions() }] : []),
          ...(canPresent ? [{ label: t('Présenter'), icon: <PresentationIcon size={16}/>, disabled: paused, run: presentAlone }] : []),
          ...(listsPeople ? [{ label: t('Personnes'), icon: <UsersRound size={16}/>, run: togglePeople }] : []),
          ...visitorActions, ...helpActions] : visitorActions}
        close={restoreFocus => { if (restoreFocus) barMenu.anchor.focus({ preventScroll: true }); setBarMenu(undefined); }}/>}
    </header>
    <main className="work-area" aria-label={presenting ? t('Présentation de {name}', { name: snapshot.board.name }) : t('Tableau {name}', { name: snapshot.board.name })}>
      <div className="canvas-area" ref={keepSurface} data-dark={'ink' in boardBackgrounds[background] || undefined} data-projection-veiled={stage.shown?.veiled || undefined}
        onPointerDownCapture={event => {
          setTouch(event.pointerType !== 'mouse');
          if (holdsBoardFocus(event.target) && chosenPanel) setPanel(null);
        }}>
        <Canvas dynamicTables={visitorTables} objects={objects} layoutObjects={covered.hidden.size ? scene : undefined} world={covered.panels.length > 0 && <OutlineCovers panels={covered.panels}/>} worldObjects={curtains} background={background} tagColors={tagColorsOf(tags)} richTextFormats={editing.shownFormats} richTextScope={contributes ? votingScope : undefined}
          richTextLists={contributes} richTextShapeLabels={contributes} beginRichText={editing.beginRichText} submitRichText={editing.submitRichText}
          onRichTextDraftChange={dirty => { drafting.current = dirty; }} onDraftKept={editing.keepDraft} readOnlyTexts={editing.linkedTexts}
          awaitsRemoval={editing.awaitsRemoval} onIdleEscape={focused ? leaveFocusMode : following?.held && tool === 'select' ? leaveHeld : undefined}
          appendSticky={canEdit && tools?.sticky && !commentTarget && !opened ? (id, value, signal) => selected?.id === id ? editing.appendSticky(id, value, signal) : undefined : undefined}
          tableCells={canEdit || editingReturns ? gestures.tableCells : undefined}
          selectedIds={selection.map(({ id }) => id)} canEdit={canEdit} writingReturns={editingReturns} tool={shownTool} shape={shape}
          voting={voting.joined && voting.round ? { press: voting.press, refuse: voting.refuse, accepts: object => acceptsVote(voting.round!, object) } : undefined} voteMarks={voteMarks} searchMatchIds={voteFocus ?? searching.matchIds}
          workshopCreation={{ drawing: tools?.drawing ?? false, shapes: tools?.shapes ?? false, allows: allowed }}
          brushPresets={inkTools.canvasBrushes} eraser={tools?.drawing ? inkTools.eraser : { ...inkTools.eraser, mode: 'stroke' }} assistedDrawing={assistedDrawing} areaBatches={canEdit} areaGrids={canEdit && snapshot.contribution?.areaGrids ? 'alone' : false} scaleBatches={canEdit && snapshot.contribution?.scaleBatches === true}
          getStickySizeForDoubleClick={gestures.stickySize} canReuseStickyPaper={() => canEdit} freeNotesOverGrids
          shapesConnector={canEdit && snapshot.contribution?.handRoutes && allowed('connector') ? line => !line.locked && editing.editable.has(line.id) : undefined}
          stickyResizeRevision={canEdit ? snapshot.revision : undefined} textResizeRevision={canEdit ? snapshot.revision : undefined}
          onSelection={setSelectedIds} onToolChange={next => { if (allowed(next)) setTool(next); }}
          onOperation={gestures.operation} onOperations={gestures.operations} onSeparateOperations={next => gestures.operations(next)} onEraseStrokes={gestures.erase} onDeleteSelection={() => gestures.remove()}
          onMindMapBranch={tools?.mindMaps ? gestures.growMindMap : undefined} nodeToEdit={nodeToEdit}
          connectionLabelEditRequest={labelRequest && selected?.id === labelRequest.object.id ? labelRequest : undefined}
          onOpenImage={image => setViewedImageId(image.id)}
          onDropLocalFiles={canEdit && tools?.images ? (files, point) => point ? void gestures.importImages(files, point)
            : say(t('Rien n’est ajouté. Déposez à l’intérieur du canevas, une fois l’action en cours terminée.')) : undefined}
          prepareObjectDragCopy={canEdit ? gestures.prepareCopy : undefined}
          notePlacement={placed} onNotePlacementDone={source => { setPlacing(undefined); return placed === source; }}
          selectionToolbar={placed || tapSelection.active || context && !context.anchor ? undefined : writable ? <VisitorObjectBar selection={selection} objects={objects} editing={editing} background={background} tags={tags}
            noteSize={(note, format) => Math.round(module.stickyLabelFontSize(note, format))} focusCanvas={focusCanvas} select={setSelectedIds}
            editConnectionLabel={object => setLabelRequest({ object })} gestures={gestures} more={more} report={say}
            move={moving && { object: moving, run: () => { if (canPlace) { setPlacing(selected); focusCanvas(); } } }}/>
            : isReadable(selected) ? <ObjectBar label={t('Lecture de l’objet')} owner={selected.id} kind={selected.type} focusCanvas={focusCanvas}>
              <BarGroup><button type="button" className="object-bar__button object-bar__button--text" onClick={event => read(selected, event.currentTarget)}>
                <BookOpen size={17} aria-hidden="true"/>{readingLabels[selected.type].open}</button></BarGroup></ObjectBar> : undefined}
          selectionToolbarEditsText selectionToolbarMove={moving && { object: moving, place: canPlace ? () => { setPlacing(selected); focusCanvas(); } : undefined }}
          selectionToolbarTopBoundary={presenting && voteBoundary || header} selectionToolbarBottomBoundary={dockBoundary ?? (compact ? toolbar : bottom)} selectionToolbarSideBoundary={compact ? undefined : toolbar}
          selectionToolbarRightBoundary={compact ? undefined : sideColumn}
          wheelMode="auto" touchPans={compact} tapToggles={tapSelection.active} keyboardPan={!dialog} keyboardCreation={canEdit && !dialog}
          onCreationShortcut={(action, point) => {
            if (action === 'line') return gestures.insert(landing.unaimed(point), 'line');
            if (busyTyping()) return false;
            if (action === 'connector') return allowed('connector') && gestures.insert(landing.unaimed(point), 'connector');
            if (!tools?.images) return false;
            pickImage();
            return true;
          }}
          onPlaceText={(point, variant) => gestures.insert(point, variant)}
          onCommentKey={commentsNotes ? askComment : undefined} onTemporaryConnector={setTemporaryConnector} toolBeforeConnector={temporaryConnector ? chosenTool : undefined}
          toolPanel={panel === 'sticky' || panel === 'text' ? panel : undefined} toolPanelHost={panelHost}
          onToolPanelClose={restoreFocus => { setTool(current => current === 'sticky' || current === 'text' ? 'select' : current); closePanel(restoreFocus); }}
          placement={placement} onPaletteChoice={rememberChoice} onUndo={editing.undo} linkedObjects={canEdit ? gestures.linkedObjects : undefined} connectorStyle={connector.style} connectionPoints={connectionPoints}
          cameraCommand={cameraCommand} onZoomChange={setZoom} onContentInView={setContentInView} onViewCenter={(point, level) => { viewCenter.current = point; shownView.current = { ...point, zoom: level }; keepLastView(shownView.current); shareShownView(); }}
          writingEnded={paused}
          onManualNavigate={presence.navigate} viewLocked={following?.held}
          gridStyle={presenting ? 'none' : grid.style} snapToGrid={grid.snap} alignObjects={grid.align} showCursors={showCursors && !presenting} cursorOverlay={presence.overlay} followedOverlay={presence.followedOverlay} typing={presence.typing} motions={presence.motions} laserOverlay={stage.laser}
          showMinimap={minimap && !presenting}
          onContextMenu={voting.joined || presenting ? undefined : openContext} onInteractionError={say} onKeyboardNavigationAnnouncement={speak} {...!presenting && reading.props} onPresence={presence.sharePointer}
          onCodeRequest={presenting ? undefined : read} onDocumentRequest={presenting ? undefined : read} onChartRequest={presenting ? undefined : read}/>
        {stage.shown?.veiled && <div className="presentation__veil" aria-hidden="true">{stage.shown.interrupted ? t('Présentation interrompue. Quittez-la pour revoir le tableau.') : t('Projection en pause.')}</div>}
        <span className="sr-only" aria-live="polite" aria-atomic="true" data-testid="canvas-object-announcement">{spoken && <span key={spoken.turn}>{spoken.text}</span>}</span>
        {!presenting && liveTimer()}
        {reading.walked && !presenting && <KindChip walked={reading.walked}/>}
        {commenting && <div className="board-lens" role="status">{t('Commentaire')}
          <span>{touchScreen ? t('Touchez un post-it pour le commenter') : t('Cliquez un post-it pour le commenter · Échap pour annuler')}</span></div>}
        {armed && <div className="board-lens" role="status">{armed}
          <span>{touchScreen ? touchHint(shownTool) : shownTool === 'connector' ? t('Tracez d’un objet à l’autre · Échap pour annuler') : t('Cliquez ou tracez sur le tableau · Entrée pour poser · Échap pour annuler')}</span></div>}
        {objects.length === 0 && <div className="canvas-empty"><span className="canvas-empty-icon"><StickyNote size={28} aria-hidden="true"/></span>
          <h2>{canEdit ? t('Un tableau à remplir') : t('Le tableau est vide')}</h2>{canEdit && <p>{compact ? t('Touchez le post-it, en bas, pour écrire votre première idée.')
            : touchScreen ? t('Touchez deux fois où vous voulez pour ajouter un post-it.') : t('Double-cliquez où vous voulez pour ajouter un post-it.')}</p>}</div>}
      </div>
      <BoardReactions reactions={stage.reactions}/>
      <Celebration reactions={stage.reactions}/>
      {stage.shown && <VisitorPresentation presentation={stage.shown} scene={scene} covered={covered} timer={liveTimer} react={react} reactionError={stage.reactionError}
        moveCamera={moveCamera} dock={setDock} leave={leavePresentation}/>}
      {own.shown && !stage.shown && <VisitorOwnPresentation {...own.shown} currentId={own.currentId} choose={own.setCurrentId} scene={scene} timer={liveTimer} react={react}
        reactionError={stage.reactionError} moveCamera={moveCamera} dock={setDock} leave={leavePresentation}/>}
      <VisitorTools module={module} editing={editing} enabled={canEdit} tool={shownTool} connector={connector} panel={panel} compact={compact} focused={focused} objects={objects}
        surface={surface} placement={placement} bar={toolbar} host={panelHost} connectionPoints={{ enabled: connectionPoints, change: setConnectionPoints }}
        comment={commentsNotes ? { active: commenting, run: askComment } : undefined}
        chooseTool={next => { setCommenting(false); chooseTool(next); }} toggle={togglePanel} show={setPanel} close={() => { setTool('select'); closePanel(true); }} dismiss={() => { setPanel(null); focusCanvas(); }}
        arm={choice => { setConnector(choice); setTool('connector'); }} last={lastChoices} remember={rememberChoice} stickySize={gestures.stickySize} report={say}
        create={(object, then) => { if (busyTyping()) return false; return gestures.create([object], then); }}
        pickImage={pickImage} dropImages={files => void gestures.importImages(files, landing.imported(center()))} center={center} landing={landing} view={phoneView}/>
      {tapSelection.active && <MultiSelectBar count={selectedIds.length} done={() => { tapSelection.stop(); focusCanvas(); }}/>}
      {drawing && <DrawBar tool={inkTools.active} choose={inkTools.choose} pens={tools?.drawing ?? false} brush={inkTools.preset} change={inkTools.change}
        eraser={inkTools.eraser} changeEraser={inkTools.changeEraser}
        assisted={tools?.shapes ? { active: assistedDrawing, toggle: () => setAssistedDrawing(value => !value) } : undefined}
        history={{ undo: editing.undo, redo: editing.redo, canUndo: editing.canUndo, canRedo: editing.canRedo, awaited: editing.settling }}
        done={() => { setTool('select'); focusCanvas(); }}/>}
      <div className="board-bottom" ref={bottom}>
        <PresenceBar people={[ownPerson, ...others]} total={presence.available ? presence.total : Math.max(1, connection?.participants ?? 1) + others.length} limit={compact ? 2 : 6}
          showAll={listsPeople ? togglePeople : undefined} allShown={peopleShown}
          reactions={contributes && presence.available ? { disabled: !react, closed: stage.reactionsMuted, error: stage.reactionError || undefined, send: stage.react } : undefined}>
          {connection && !presence.available && connection.participants > 1 && <span className="presence-visitors">{t('{participants} visiteurs', { participants: connection.participants })}</span>}
        </PresenceBar>
        <NavigationBar percent={Math.round(zoom * 100)} fit={() => command('fit')} lost={!contentInView} zoomIn={() => command('in')} zoomOut={() => command('out')}
          setZoom={level => level === 100 ? command('reset') : command('zoom', { zoomScale: level / 100 })} minimap={{ shown: minimap, toggle: () => setMinimap(value => !value) }}
          focusMode={paused ? undefined : { active: focused, ref: focusTrigger, toggle: toggleFocusMode }}/>
      </div>
      {following && <FollowFrame color={following.color}/>}
      <div className="board-banners">
        {stage.offered && !stage.offered.dismissed && <div className="board-attention">
          <Radio size={16} aria-hidden="true"/><span role="status">{stage.offered.host ? t('{name} présente ce tableau.', { name: stage.offered.host.name }) : t('Une présentation est en cours.')}</span>
          <button type="button" className="button button-primary" aria-label={t('Rejoindre la présentation')} onClick={joinPresentation}>{compact ? t('Rejoindre') : t('Rejoindre la présentation')}</button>
          <button type="button" className="icon-button" aria-label={t('Masquer l’invitation à présenter')} title={t('Masquer l’invitation à présenter')} onClick={stage.dismiss}><X size={16} aria-hidden="true"/></button>
        </div>}
        {!presenting && <FollowBar offer={presence.offer} dismiss={() => { presence.dismissOffer(); focusCanvas(); }} accept={() => { follow(presence.offer ?? null); focusCanvas(); }}
          followed={following ?? undefined} stop={() => { presence.navigate(); focusCanvas(); }} leave={() => { leaveHeld(); focusCanvas(); }} followers={presence.followers} count={presence.followerCount} holding={false}
          release={() => { presence.release(); focusCanvas(); }} showPeople={() => showPeople(true)}/>}
      </div>
      <div className="side-panel-column" ref={sideColumn}>
        {peopleShown && <VisitorPeople presence={presence} name={ownName} identity={identity} blocked={followBlocked} compact={compact} close={closePeople}/>}
        {searching.open && <VisitorSearch searching={searching} selectedIds={selectedIds}/>}
      </div>
      {paused ? <PrivateNotice detail={t('Votre contribution reprend à la fin')}/>
        : (voting.round || !presenting) && <VotingBar starter={presence.people.find(({ id }) => id === voteStarter)?.name} voting={{ ...voting, join: () => { own.stop(); setSelectedIds([]); chooseTool('select'); voting.join(); } }} objects={withoutCovered(editing.objects, covered.hidden)} covered={covered.hidden} onBand={setVoteBand} touch={touch || compact}
          votes={votes} openResults={votes.available ? votes.openPage : undefined}/>}
      {votes.page && votes.access && !paused && <VotingResults key={votes.page.id ?? ''} access={votes.access} changes={votes.changes} initialId={votes.page.id} canManage={false} voteOpen={Boolean(voting.round)}
        textOf={id => cutText(voteText(objects.find(object => object.id === id)!), 500)} linked={id => objects.some(object => object.id === id && linkedPlaceholder(object))} exists={id => objects.some(object => object.id === id)}
        close={votes.closePage} picture={id => votedPicture(module, objects, id)}
        show={results => { votes.choose(results); votes.closePage(); command('fit'); }}
        locate={id => { votes.closePage(); chooseTool('select'); setSelectedIds([id]); command('selection', { selectionIds: [id] }); }}/>}
      {context && <BoardContextMenu {...(context.anchor ? { anchor: context.anchor } : { x: context.clientX, y: context.clientY })} byPointer={context.byPointer}
        label={context.objectId ? t('Actions de la sélection') : t('Actions du tableau')} actions={context.objectId ? context.anchor ? objectActions() : tableCellActions(selected, canEdit ? gestures.tableCells : undefined, { whole: objectActions() }) : boardActions(context.point)} close={closeContext}/>}
      {commentTarget && <VisitorNoteComments target={commentTarget} epoch={commentEpoch} readyEpoch={readyEpoch} watch={watchComments}
        draft={commentDraft} changeDraft={draft => changeCommentDraft(commentTarget, draft)}
        retryUntil={commentRetryUntil} isAuthorized={commentAuthorized} unavailable={loseComments} close={closeComments} restoreFocus={focusCanvas}/>}
    </main>
    <input type="file" ref={imageInput} accept={localImageAccept} multiple hidden onChange={event => {
      const files = Array.from(event.currentTarget.files ?? []);
      event.currentTarget.value = '';
      void gestures.importImages(files, landing.imported(center()));
    }}/>
    {gestures.externalPaste && canEdit && <PasteOptions plan={gestures.externalPaste.plan} error={gestures.externalPaste.error}
      restoreFocus={canvasArea.current?.querySelector<HTMLCanvasElement>('canvas[tabindex="0"]')} choose={gestures.applyExternalPaste}
      pasteImage={gestures.pasteAsImage} close={gestures.closeExternalPaste}/>}
    {opened && isReadable(opened) && <VisitorReader key={opened.id} object={opened} trigger={reader.trigger} close={() => setReader(undefined)}/>}
    {viewedImage && <ImageViewer key={viewedImage.id} image={viewedImage} close={() => setViewedImageId(undefined)} restoreFocus={focusCanvas}/>}
    {gestures.areaRemoval && <AreaRemovalDialog removal={gestures.areaRemoval} onClose={() => { gestures.cancelRemoval(); focusCanvas(); }}
      onRemove={content => { gestures.remove(selection, content); focusCanvas(); }}/>}
    {linkFrom && canEdit && <VisitorLinkDialog from={linkFrom} objects={objects.filter(object => editing.editable.has(object.id) && canBeLinked(object))}
      connect={to => { gestures.create([{ ...visitorConnectorObject(crypto.randomUUID(), linkFrom, { x: 0, y: 0 }, to), ...connector.style }]); }}
      close={() => { setLinkFrom(undefined); focusCanvas(); }}/>}
    {dialog === 'shortcuts' && <VisitorShortcuts tools={tools} comments={commentsNotes} close={() => setDialog(undefined)}/>}
    {dialog === 'leave' && <VisitorLeaveDialog saving={editing.saving} leave={leave} close={() => setDialog(undefined)}/>}
    {dialog === 'request' && <VisitorRequestDialog boardId={snapshot.board.id} close={() => { setDialog(undefined); focusCanvas(); }}/>}
    {dialog === 'name' && <VisitorNameDialog identity={identity} rename={rename} close={() => setDialog(undefined)}/>}
  </div>;
}
