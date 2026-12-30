import { serverText } from './i18n/text.ts';
import type { MotionFrame } from './motions/object-motions';
import type { MotionControl } from './motions/use-object-motions';
import type { KeptText } from './typing/kept-typing';
import type { TypingControl, TypingFrame } from './typing/typing-previews';
import type { FileUpload } from './files/use-board-files';
import type { TableCellsControl } from './table-cells/table-cells-model';
import type { OwnWrites } from './command-queue';
import type { VisitorRefusals } from './sharing/visitor-refusal';
export type Role = 'owner' | 'editor' | 'commenter' | 'viewer';
export type ObjectType = 'sticky' | 'rect' | 'ellipse' | 'text' | 'pen' | 'line' | 'arrow' | 'frame' | 'image' | 'connector' | 'card' | 'table' | 'code' | 'document' | 'chart' | 'video';
import { omitDefaultFrameAppearance, type FrameAppearance } from '../server/frame-appearance.mjs';
import { drawingLookFields } from '../server/drawing-looks.mjs';
import type { LineBend } from './line-bend';
import type { LineLabelDrag } from './line-label-drag';
import { omitRootMindMapBranchStyle, type MindMapBranchStyle } from '../server/mind-map-branch-style.mjs';
import type { ReactNode, Ref, RefObject } from 'react';
import type { BrushPresets } from './brush-settings';
import type { CardDates, CardDetails, CardFields } from './card-fields';
import type { WalkedKind } from './keyboard/kind-walk';
import type { LaserOverlay, LaserTrail } from './laser-trail';
import type { CursorMove } from './live-playback/cursors';
import type { TimerSound } from './facilitation/timer-sound';
import type { BoardSettings } from '../server/board-settings.mjs';
import type { MindMapRelation } from './mind-map';
import type { MindMapSide } from './mind-map-tools/branch-layout';
import type { MindMapToolsControl } from './mind-map-tools/MindMapTools';
import type { BoardBackground } from './board-background';
import type { BoardTag, BoardTagRegistry, BoardTagsChange } from './board-tags';
import type { BoardCanvasBoundsState } from '../server/board-canvas-bounds.mjs';
import type { ConnectorDrop } from '../server/connected-shape.mjs';
import type { WorkshopToolsState } from '../server/workshop-tools.mjs';
import type { ClassificationLabel } from './board-classification';
import type { CallRoster, CallSignal, CallTurnCredentials, GroupScreenRequest, OutgoingCallSignal } from './boardCallMedia';
import type { GridStyle } from './grid-settings';
import type { GridAreaEdit, GridAreaMarker, GridAreaPreview } from './grid-area';
import type { GridPlace } from '../server/grid-area-settle.mjs';
import type { CanvasWheelMode } from './canvas-navigation-settings';
import type { BpmnShapeKind } from './bpmn-shape';
import type { BreakoutSession } from './BreakoutFrames';
import type { NativeTable } from '../server/board-native-tables.mjs';
import type { BoardCellTextFormat, BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import type { BoardRichTextStyleSample } from './board-rich-text-selection';
import type { TableRowLayout } from '../server/table-row-layout.mjs';
import type { CellWordFormats } from './table-cells/cell-word-formats';
import type { TableFieldLayout, TableFieldState } from '../server/table-field-data.mjs';
import type { StickySketch } from '../server/sticky-sketch.mjs';
import type { ImageSizeGuard } from '../server/image-sizing.mjs';
import type { FollowControlMessage } from './board-panels/follow-state';

export type ApiRequest = <T>(path: string, method?: string, body?: unknown, signal?: AbortSignal,
  headers?: Record<string, string>, inspectHeaders?: (headers: Headers) => void) => Promise<T>;

export type Tool = 'select' | 'hand' | 'highlight' | 'eraser' | 'laser' | 'comment' | Exclude<ObjectType, 'video'>;
export type CanvasPlacementKind = 'heading' | 'paragraph' | 'rect' | 'ellipse' | 'line' | 'connector' | 'frame';
export type CanvasCreationShortcut = 'line' | 'connector' | 'image';
export type ShapeKind = BpmnShapeKind | 'rectangle' | 'rounded-rectangle' | 'ellipse' | 'triangle' | 'diamond' | 'hexagon' | 'star'
  | 'parallelogram' | 'trapezoid' | 'pentagon' | 'chevron' | 'octagon' | 'block-arrow';
export type LineRoute = 'straight' | 'elbow' | 'curve';
export type LinePattern = 'solid' | 'dashed' | 'dotted';
export type LineArrow = 'none' | 'arrow';
/** Bout varié d’une liaison ; il complète `arrow`. */
export type LineTip = 'triangle' | 'open-triangle' | 'circle' | 'diamond' | 'bar';
/** Silhouette ajoutée à une forme simple : voir `server/drawing-looks.mjs`. */
export type Figure = 'cylinder' | 'cloud' | 'bubble-round-left' | 'bubble-round-right' | 'bubble-square-left' | 'bubble-square-right'
  | 'bubble-thought-left' | 'bubble-thought-right'
  | 'terminator' | 'document' | 'documents' | 'internal-storage' | 'subprocess' | 'manual-operation' | 'manual-input' | 'display' | 'off-page' | 'delay'
  | 'or' | 'junction' | 'merge' | 'sort' | 'collate' | 'stored-data' | 'direct-data' | 'brackets' | 'braces'
  | 'arrow-left' | 'arrow-up' | 'arrow-down' | 'arrow-both' | 'arrow-up-down' | 'arrow-turn' | 'arrow-return' | 'arrow-tag'
  | 'ribbon' | 'banner-wave' | 'banner-notched';
/** Réglages d’une liaison qu’un `null` rend à leur valeur d’origine. */
export type ConnectionLook = { labelPosition?: number | null; startTip?: LineTip | null; endTip?: LineTip | null; dashGap?: 'wide' | null; bend?: Point | null; handRoute?: HandRoute | null };
export type HandRoute = { from?: number; to?: number; axis?: 'x' | 'y'; turns?: Array<[share: number, offset: number]>; quarters?: [from: number, to: number] };
/** Forme choisie à l’écran : une forme enregistrée, ou une silhouette. */
export type DrawnShape = ShapeKind | Figure;

export interface User {
  id: string;
  name: string;
  email: string;
}

export type BoardStatus = 'draft' | 'in-review' | 'approved' | 'done' | 'outdated';

export interface BoardSummary {
  id: string;
  name: string;
  description: string | null;
  status: BoardStatus | null;
  background?: BoardBackground;
  role: Role;
  ownerId: string;
  /** Donné par la liste de l’accueil. */
  ownerName?: string;
  createdAt: string;
  updatedAt: string;
  thumbnailColor?: string;
  coverTag?: string;
  classification?: ClassificationLabel;
  favorite?: boolean;
  /** Auteur de la dernière modification du contenu ; absent après un renommage ou l’écriture d’un visiteur. */
  lastEditor?: { id: string; name: string };
  organizationId?: string;
  spaceId?: string;
  hasSyncedCopies?: true;
  /** Invité de l’espace : ni niveau de classification, ni copie liée. */
  guest?: true;
  /** Le serveur propose les couleurs de l’espace du tableau. */
  spaceColors?: true;
}

export interface Member {
  userId: string;
  name: string;
  email: string;
  role: Role;
  directRole?: Role | null;
  inheritedRole?: Exclude<Role, 'owner'> | null;
  groupRole?: Exclude<Role, 'owner'>;
  /** Éditeur que le propriétaire a désigné pour animer avec lui. */
  facilitator?: true;
}

export interface Point { x: number; y: number }
/** `width` et `height` : écran de la personne qui montre sa vue, en pixels. Absents d’une vue enregistrée ou d’une version précédente. */
export interface BoardView extends Point { zoom: number; width?: number; height?: number }
export interface PresenterNote { text: string | null; version: string | null; frameRevision: number }
export type ReactionKind = 'approve' | 'love' | 'laugh' | 'surprise' | 'think' | 'celebrate';
/** Réactions en direct : elles passent sur le tableau et ne laissent rien. `confetti` tombe en pluie. */
export type LiveReactionKind = ReactionKind | 'applaud' | 'sad' | 'disapprove' | 'confetti';
/** `mine` : la personne en est. Un serveur plus ancien ne le dit pas. */
export type StickyReactionCount = { kind: ReactionKind; count: number; mine?: boolean };
/** Réaction peinte sous le pointeur ; sa boîte est en coordonnées de la fenêtre. */
export type StickyReactionHover = StickyReactionCount & {
  objectId: string;
  observedRevision: number;
  box: { x: number; y: number; width: number; height: number };
};
export type StickyReactionCounts = ReadonlyMap<string, readonly StickyReactionCount[]>;
export type StickyReactionCountMessage = { type: 'sticky-reaction-counts-changed' | 'sticky-reaction-counts-retry'; watchId: string }
  | { type: 'sticky-reaction-counts'; watchId: string; notes: { objectId: string; reactions: StickyReactionCount[] }[] };
export interface BoardReaction { id: string; userId: string; name: string; kind: LiveReactionKind; count?: number }
export interface SharedPresentation {
  id: string;
  step: number;
  frameId: string;
  index: number;
  count: number;
  host: { id: string; name: string };
  canControl?: true;
  canvas?: true;
  veiled?: true;
  /** Suit les étapes du plan, qui ne sont pas toutes des zones. */
  plan?: true;
  veilSupported?: true;
  commentsSupported?: true;
  commentsAvailable?: true;
  commentsPosting?: true;
  frameIds?: string[];
  outlineTarget?: { id: string; generation: number; sourceRevision: number; kind?: 'text' | 'frame' };
  lifts?: number;
  /** Sur cette page seulement (workshopReturn.ts). */
  interrupted?: true;
  held?: true;
}

export interface SharedPresentationOffer {
  id: string;
  sessionId: string;
  host: SharedPresentation['host'];
  expiresInMs: number;
}

export interface BoardObject extends CardFields, CardDetails {
  id: string;
  type: ObjectType;
  cardAssigneeId?: string | null;
  readonly cardMirrorOf?: string;
  cardDependency?: true;
  tags?: string[];
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  color?: string;
  fill?: string;
  stroke?: string;
  shape?: ShapeKind;
  strokeWidth?: number;
  lineRoute?: LineRoute;
  lineAnchors?: 'center' | 'outline';
  linePattern?: LinePattern;
  lineStartArrow?: LineArrow;
  lineEndArrow?: LineArrow;
  startTip?: LineTip;
  endTip?: LineTip;
  /** Tirets espacés, quand `linePattern` vaut `dashed`. */
  dashGap?: 'wide';
  /** Milieu d’une courbe, depuis celui de ses deux bouts : le long de la corde, puis en travers, en parts de sa longueur. */
  bend?: Point;
  /** Tracé à angles droits façonné à la main. */
  handRoute?: HandRoute;
  figure?: Figure;
  /** Place du libellé sur le trait, de 0 (départ) à 1 (arrivée). Absent : au milieu. */
  labelPosition?: number;
  opacity?: number;
  fontSize?: number;
  textColor?: string;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  textAlign?: 'left' | 'center' | 'right';
  rotation?: number;
  rotationActive?: boolean;
  /** Angle d’un objet que les versions précédentes ne savent pas tourner : voir `shapeRotationDegrees`. */
  turned?: boolean;
  layer?: number;
  groupId?: string | null;
  locked?: boolean;
  points?: Point[];
  stickySketch?: StickySketch;
  url?: string;
  imageAlt?: string | null;
  attachmentId?: string | null;
  linkUrl?: string | null;
  fromId?: string;
  toId?: string;
  mindMapParentId?: string | null;
  mindMapBranchStyle?: MindMapBranchStyle;
  /** Écrit sur la liaison qui mène à ce nœud. */
  mindMapBranchLabel?: { text: string; labelPosition?: number };
  frameParentId?: string | null;
  frameTitleHidden?: boolean;
  gridArea?: GridAreaMarker;
  prototypeTargetId?: string | null;
  prototypeBranch?: PrototypeBranch | null;
  prototypeControl?: 'checkbox';
}

export interface PrototypeBranch {
  checkboxId: string;
  andCheckboxId?: string;
  checkedTargetId: string;
  uncheckedTargetId: string;
}

type SyncedPortableType = 'sticky' | 'text' | 'rect' | 'ellipse' | 'document' | 'chart' | 'code' | 'table';
type SyncedDisplayFields = Pick<BoardObject, 'text' | 'fill' | 'color' | 'stroke' | 'shape' | 'strokeWidth'
  | 'textColor' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'textAlign' | 'opacity'>;
export type SyncedFrameItem = SyncedDisplayFields & Pick<BoardObject, 'x' | 'y' | 'w' | 'h' | 'points'
  | 'lineRoute' | 'lineAnchors' | 'linePattern' | 'lineStartArrow' | 'lineEndArrow' | 'handRoute' | 'startTip' | 'endTip' | 'dashGap' | 'bend'> & {
  type: SyncedPortableType | 'frame' | 'pen' | 'line' | 'arrow' | 'connector';
  fromIndex?: number;
  toIndex?: number;
};
export type SyncedFrameCellTextFormat = { row: number; column: number; format: BoardLabelTextFormat };
export interface SyncedFramePreview {
  width: number;
  height: number;
  objects?: readonly SyncedFrameItem[];
  idRanks?: readonly number[];
  textFormats?: readonly { index: number; format: BoardLabelTextFormat }[];
  stickySketches?: readonly { index: number; strokes: StickySketch }[];
  tableTextFormats?: readonly { index: number; cells: readonly SyncedFrameCellTextFormat[] }[];
}
export type SyncedCopyContent = SyncedDisplayFields & ({ type: SyncedPortableType; textFormat?: BoardLabelTextFormat;
  tableTextFormats?: readonly SyncedFrameCellTextFormat[]; stickySketch?: StickySketch; points?: Point[] }
  | { type: 'frame'; framePreview: SyncedFramePreview; linePattern?: LinePattern });
export interface SyncedCopySource { boardId: string; objectId: string }

export interface Presence extends Point {
  userId: string;
  name: string;
  color: string;
  active?: boolean;
  /** Présent pour une personne venue par le lien visiteur, sans compte. */
  animal?: import('../server/visitor-identity.mjs').VisitorAnimal;
}

export interface CursorOverlay {
  peers: readonly Presence[];
  repaint?: () => void;
  /** Place rejouée d’une personne à cette heure, et si elle avance encore. */
  shown?: (userId: string, now: number) => { place: Point; moving: boolean } | undefined;
  /** Appelé après chaque dessin des curseurs, avec l’heure de l’image. */
  drawn?: (now: number) => void;
}

/** Vue de la personne suivie, rejouée sans repasser par l’état de la page. `show` : faux si le canevas ne peut pas la montrer. */
export interface FollowedOverlay {
  show?: (view: BoardView, at: number | undefined) => boolean;
}

/** Un commentaire se pose sur un objet ou à un point libre du tableau. */
export type CommentPlace = { objectId: string } | { position: Point };

export interface Comment {
  id: string;
  boardId: string;
  objectId: string | null;
  /** Point libre ; `objectId` est alors vide. */
  position?: Point;
  parentId: string | null;
  userId: string;
  authorName: string;
  text: string;
  resolved: boolean;
  createdAt: string;
  version?: number;
  editedAt?: string | null;
  deletedAt?: string | null;
}

export type InboxNotification = {
  id: string;
  boardId: string;
  boardName: string;
  authorName: string;
  snippet: string;
  /** Une étape masquée le cache : le serveur n’en donne pas le texte. */
  concealed?: true;
  createdAt: string;
  read: boolean;
} & (
  | { kind: 'mention' | 'board-mention' | 'thread-reply' | 'board-comment'; commentId: string; objectId: string | null; position?: Point }
  | { kind: 'card-assignment'; commentId: null; objectId: string }
  | { kind: 'board-entered' | 'invitation-used' | 'facilitator'; commentId: null; objectId: null }
);

export interface ReceivedRequest { id: string; boardId: string; boardName: string; requestedRole: Exclude<Role, 'owner'>; requester: { name: string; email: string }; createdAt: string }
export interface AcceptedRequest { id: string; boardId: string; boardName: string; role: Role; decidedAt: string }
export interface AccessNotices { received: ReceivedRequest[]; accepted: AcceptedRequest[] }

/** Demandes à trancher dans un espace que l’on administre : un nombre, sans nom. */
export interface SpaceRequests { organizationId: string; organizationName: string; count: number }

export interface InboxPage {
  /** Absent sans demande, ou sans l’option des espaces à rejoindre. */
  spaceRequests?: SpaceRequests[];
  /** Absent sans demande, au-delà de la première page, ou d’un serveur plus ancien. */
  accessRequests?: AccessNotices;
  notifications: InboxNotification[];
  unreadCount: number;
  nextCursor: string | null;
}

export interface DiagramMoveGuard { frameId: string; observedRevision: number; x: number; y: number }

export interface FrameDropGuard {
  observedRevision: number;
  w: number;
  h: number;
  rotation: number;
  groupId?: string | null;
  frames: { id: string; x: number; y: number; w: number; h: number; parentId: string | null; locked: boolean }[];
}

export type BoardNoteTextStyle = Pick<BoardObject, 'fontSize' | 'textAlign' | 'fontWeight' | 'fontStyle' | 'textColor'>;
export type StickyTypographyField = 'fontWeight' | 'fontStyle' | 'textAlign';
export const stickyStyleFields = ['fill', 'stroke', 'strokeWidth', 'opacity', 'fontSize', 'fontWeight', 'fontStyle', 'textAlign', 'textColor'] as const;
export type StickyStyleField = typeof stickyStyleFields[number];
export type StickyStyleWitness = { [Field in StickyStyleField]?: NonNullable<BoardObject[Field]> | null };
export type MindMapStyleField = StickyTypographyField | 'fontSize' | 'textColor' | 'fill' | 'stroke';
export const connectionStyleFields = ['fontSize', 'fontWeight', 'fontStyle', 'textColor', 'opacity', 'stroke', 'strokeWidth',
  'lineRoute', 'linePattern', 'lineStartArrow', 'lineEndArrow', 'startTip', 'endTip', 'dashGap'] as const;
export type ConnectionStyleField = typeof connectionStyleFields[number];
export type ConnectionStyleWitness = { [Field in ConnectionStyleField]?: NonNullable<BoardObject[Field]> | null };
export type BoardNoteTextStylePatch = { [Field in keyof BoardNoteTextStyle]?: BoardNoteTextStyle[Field] | null };

type BoardObjectChanges = Partial<Omit<BoardObject, 'id' | 'type' | 'mindMapParentId' | 'attachmentId' | 'cardMirrorOf' | 'prototypeControl' | 'stickySketch'
  | keyof BoardNoteTextStyle | ConnectionStyleField | 'fromId' | 'toId' | 'color' | 'fill' | 'shape' | 'tags' | 'gridArea' | 'mindMapBranchStyle' | 'mindMapBranchLabel' | 'labelPosition' | 'bend' | 'handRoute' | 'figure'>>;
type BoardObjectPatch = BoardObjectChanges & BoardNoteTextStylePatch & ConnectionStyleWitness & {
  type?: 'text' | 'sticky' | 'rect' | 'ellipse'; // Authoritative conversion events only.
  fromId?: string | null; // Null détache l’extrémité.
  toId?: string | null;
  color?: string | null;
  fill?: string | null;
  shape?: ShapeKind | null;
  stroke?: string | null;
  strokeWidth?: number | null;
  gridArea?: BoardObject['gridArea'] | null; // Null rend sa disposition libre à la zone.
  tags?: string[] | null;
  tableFields?: TableFieldLayout;
  tableRowLayout?: TableRowLayout | null;
  stickySketch?: StickySketch | null;
  mindMapBranchStyle?: MindMapBranchStyle | null;
  mindMapParentId?: string | null; // Avec `expectedMindMapLink` seulement.
  mindMapBranchLabel?: BoardObject['mindMapBranchLabel'] | null;
  labelPosition?: number | null; // Null rend le libellé au milieu du trait.
  bend?: Point | null;
  handRoute?: HandRoute | null;
  figure?: Figure | null;
  startTip?: LineTip | null;
  endTip?: LineTip | null;
  dashGap?: 'wide' | null;
};

export type BoardOperation =
  | { id: string; kind: 'create'; object: BoardObject; prototypeBranchVersion?: 2; gridPlace?: GridPlace }
  | { id: string; kind: 'update'; objectId: string; patch: BoardObjectPatch; expectedGroupId?: string | null;
      expectedText?: string | null; expectedDocumentRevision?: number; expectedImageAlt?: string | null; /** Réglages du tableau dynamique sur lesquels ce style est calculé. */ expectedTableExtras?: string; expectedTags?: string[]; boardTags?: BoardTagsChange; expectedCardDates?: CardDates; expectedCardDetails?: CardDetails;
      expectedTextBackground?: { observedRevision: number; expectedColor: string | null; color: string | null };
      expectedImageSizing?: ImageSizeGuard;
      expectedConnectionStyle?: { observedRevision: number; type: 'line' | 'arrow' | 'connector'; fields: ConnectionStyleWitness; legacyColor?: string | null };
      expectedStickyStyle?: { observedRevision: number; fields: StickyStyleWitness; legacyColor?: string | null };
      expectedFrameLayout?: { x: number; y: number; parentId: string | null;
        textResize?: { observedRevision: number; w: number; h: number; fontSize: number | null; rotation: number; active: boolean };
        pictogramColor?: { observedRevision: number; w: number; h: number; url: string };
        shapeRotation?: { observedRevision: number; w: number; h: number; type: 'rect' | 'ellipse' | 'sticky' | 'text'; shape: ShapeKind | null;
          rotation: number; active: boolean };
        drop?: FrameDropGuard;
        stickyResize?: { w: number; h: number; observedRevision: number };
        stickyFill?: { observedRevision: number; fill: string | null; color: string | null };
        stickyTextSize?: { observedRevision: number; fontSize: number | null };
        stickyTypography?: { observedRevision: number; field: StickyTypographyField; value: Required<BoardNoteTextStyle>[StickyTypographyField] | null };
        stickyTags?: { observedRevision: number };
        mindMapStyle?: { observedRevision: number; w: number; h: number; mindMapParentId: string | null; groupId: string | null;
          field: MindMapStyleField; value: string | number | null; legacyColor?: string | null };
        mindMapBranchStyle?: { observedRevision: number; mindMapParentId: string; style: MindMapBranchStyle | null };
        stickyAppearance?: { w: number; h: number; shape: ShapeKind; strokeWidth: number; observedRevision: number };
        stickySketch?: { observedRevision: number; strokes: StickySketch | null };
        frameAppearance?: { observedRevision: number; style: Partial<FrameAppearance> } }; expectedDiagramMove?: DiagramMoveGuard;
      expectedMindMapLink?: { observedRevision: number; parentId: string | null; label?: BoardObject['mindMapBranchLabel'] | null };
      expectedPrototypeTargetId?: string | null; expectedPrototypeBranch?: PrototypeBranch | null; expectedPrototypeRevision?: number;
      prototypeBranchVersion?: 2; expectedTableFields?: TableFieldState; /** Mots mis en forme des cellules, avant et après ce contenu. */ cellFormats?: CellWordFormats }
  | { id: string; kind: 'delete'; objectId: string; expectedCreatedRevision?: number; expectedText?: string | null };

export type BoardRichTextOperation = {
  id: string;
  kind: 'update';
  objectId: string;
  observedRevision: number;
  expectedText: string | null;
  expectedTextFormat: BoardLabelTextFormat | null;
  patch: { text?: string };
  textFormat: BoardLabelTextFormat | null;
};

export type BoardRichCellOperation = {
  id: string;
  objectId: string;
  observedRevision: number;
  expectedTableFields: TableFieldState;
  rowId: string;
  columnId: string;
  expectedText: string;
  expectedTextFormat: BoardLabelTextFormat | null;
  text: string;
  textFormat: BoardLabelTextFormat | null;
};

type BoardRichTextSnapshot = {
  richText: { version: 1; labelTypes: BoardRichTextLabelType[]; lists?: boolean; links?: boolean; highlights?: boolean; createBatch?: boolean; deleteBatch?: boolean;
    cells?: boolean; cellLists?: boolean; cellLinks?: boolean };
  textFormats: { objectId: string; format: BoardLabelTextFormat }[];
  tableTextFormats?: { objectId: string; format: BoardCellTextFormat }[];
  /** Présent dès que le serveur garde les colonnes et les cellules des tableaux copiés avec d’autres objets. */
  tableLayouts?: Omit<NativeTable, 'format'>[];
};

export interface WorkshopTimerState {
  endsAt: number | null;
  durationSeconds: number;
  serverNow: number;
  pausedRemainingMs?: number;
  sound?: TimerSound;
}

export interface Snapshot {
  board: BoardSummary;
  /** Le serveur connaît les animateurs désignés, une case par outil, le son commun et le départ volontaire. */
  facilitation?: true;
  objects: BoardObject[];
  members: Member[];
  comments: Comment[];
  startView?: BoardView | null;
  boardTags?: BoardTagRegistry;
  revision: number;
  directGrants?: boolean;
  /** Le propriétaire a une page entière pour gérer les personnes. */
  peoplePage?: boolean;
  personPage?: boolean;
  memberInvitations?: boolean;
  memberRoleChanges?: true;
  /** Le serveur connaît l’accès général ; `generalAccessRaise` : il donnerait plus que le droit actuel. */
  generalAccess?: true;
  /** L’espace laisse les éditeurs inviter ; le réglage du tableau s’y ajoute. */
  editorsInvite?: true;
  boardSettings?: BoardSettings;
  generalAccessRaise?: true;
  /** Étapes du plan masquées sur le tableau ; absent d’un serveur qui ne sait pas les masquer. */
  outlineCovers?: { id: string; generation: number }[];
  visitorLinks?: boolean;
  visitorContribution?: true;
  visitorRefusals?: VisitorRefusals;
  visitorNoteComments?: true;
  noteEditorBadges?: boolean;
  nativeObjectEditors?: true;
  objectEditors?: true;
  nativeObjectInformation?: true;
  stickyInformation?: true;
  objectActivity?: true;
  imageCropActions?: true;
  pictogramColors?: true;
  iconLibrary?: true;
  croppedIcons?: true;
  fileTiles?: true;
  connectorAttachmentActions?: true;
  activityAudience?: boolean;
  audienceQuizRanking?: boolean;
  versionEmbeds?: boolean;
  liveBoardEmbeds?: boolean;
  boardNoteGrants?: boolean;
  recordingAvailable?: boolean;
  /** Fonctions d’IA offertes à cette personne sur ce tableau. */
  ai?: { features: string[]; labels?: Record<string, string> };
  draftScope?: string;
  privateRoundActive?: boolean;
  /** Manches sans auteurs commencées depuis toujours sur ce tableau ; absent d’un serveur plus ancien. */
  anonymousRounds?: number;
  workshopTimer?: WorkshopTimerState;
  tableFieldEdits?: boolean;
  /** Les colonnes typées et l’aspect du tableau partent dans la même écriture. */
  tableLookEdits?: boolean;
  tableRowFormulas?: boolean;
  tableRowRelations?: boolean;
  nativeTableFieldArchive?: boolean;
  nativeGridAreaArchive?: boolean;
  facilitatorLockShapes?: boolean;
  facilitatorLockV3Release?: true;
  facilitatorLockV3Placement?: true;
  connectedShapeActions?: boolean;
  connectorDropActions?: boolean;
  connectorDropLines?: boolean;
  lineEndRelease?: boolean;
  areaBatches?: boolean; groupBatches?: boolean; largeScenes?: boolean; areaRemovals?: boolean; areaGrids?: boolean; areaLayouts?: boolean; gridNoteEdits?: boolean; gridAreaRemovals?: boolean; planners?: boolean; tableViews?: boolean; dynamicTables?: boolean; tableColumns?: boolean; largeTables?: boolean; gridAreaOthers?: boolean; gridAreaBlocks?: boolean; areaLockedContent?: boolean; areaLockedPicks?: boolean; tableContents?: boolean; /** Une liaison peut viser une cellule d’un tableau. */ connectorCells?: boolean; pasteChanges?: boolean; strokeCuts?: boolean; objectHolds?: boolean; turnBatches?: boolean; /** Un lot de places peut porter la taille des lettres. */ scaleBatches?: boolean;
  connectorStepActions?: boolean;
  stickyResizeBatches?: boolean;
  stickyAppearance?: boolean;
  stickyFillBatches?: boolean;
  stickyTextSizeBatches?: boolean;
  stickyTypographyBatches?: boolean;
  stickyStyleBatches?: boolean;
  mindMapStyleBatches?: boolean;
  mindMapRichFontBatches?: boolean;
  stickyRichFontBatches?: boolean;
  objectRichFontBatches?: boolean;
  richMarkBatches?: boolean;
  connectionStyleBatches?: boolean;
  shapeRotation?: boolean;
  /** Place des libellés sur les liaisons ; étiquettes et rattachement des cartes mentales. */
  shapeLinkChoices?: boolean;
  labelRotation?: boolean;
  drawingChoices?: boolean; handRoutes?: boolean;
  textResize?: boolean;
  presentationOutline?: boolean;
  presentationOutlineOrder?: boolean;
  presentationOutlineParagraphs?: boolean;
  presentationOutlineFrames?: boolean;
  presentationOutlineObjects?: boolean;
  presentationOutlineSketches?: boolean;
  presentationOutlineFocus?: boolean;
  presentationOutlineParagraphFocus?: boolean;
  presentationOutlineFrameFocus?: boolean;
  presentationOutlineFrameVeil?: boolean;
  presentationPlan?: boolean;
  stickySketches?: boolean;
  stickySketchClipboard?: boolean;
  noteDragCopies?: boolean;
  objectDragCopies?: boolean;
  frameAppearance?: boolean;
  mindMapBranchStyles?: boolean;
  frameObjectDrops?: boolean;
  frameObjectDropBatches?: boolean;
  gridAreas?: boolean;
  gridAreaNoteCreation?: boolean;
  gridAreaRoundNotes?: boolean;
  gridAreaNoteAppearance?: boolean;
  gridAreaCopyBatches?: boolean;
  gridAreaCutBatches?: boolean;
  diagramMoves?: boolean;
  documentMerges?: boolean;
  prototypeBranchAnd?: boolean;
}

export interface CursorChatUpdate {
  id: string;
  userId: string;
  name: string;
  color: string;
  text: string;
  x: number;
  y: number;
  ttlMs: number;
}

export interface BoardCallStatus { type: 'call-status'; active: boolean; available: boolean; pending?: true }

export type BoardCallEvent = CallRoster | CallSignal
  | { type: 'call-group-media'; callId: string; url: string; token: string; expiresAt: number }
  | ({ type: 'call-group-screen-state' } & GroupScreenRequest)
  | { type: 'call-ended'; callId: string }
  | { type: 'call-lease'; callId: string; leaseStamp: number; turn?: CallTurnCredentials }
  | { type: 'call-error'; code: string; message: string; requestId?: string };

export type BoardCallAction = OutgoingCallSignal
  | { type: 'call-start' | 'call-join' }
  | { type: 'call-leave'; callId: string }
  | { type: 'call-screen'; callId: string; active: boolean }
  | ({ type: 'call-group-screen' } & GroupScreenRequest);

type CommittedOperation = { op: BoardOperation; revision: number; userId: string; tableFields?: TableFieldState; tableRowLayout?: TableRowLayout;
  textFormat?: BoardLabelTextFormat | null; tableTextFormat?: BoardCellTextFormat | null; richCellPreviousRevision?: number; textBackground?: string | null };

export type TableIndependentCopyCommand = { id: string; draftScope: string } & (
  | { action: 'copy'; sourceId: string; sourceGeneration: number; observedRevision: number; objectId: string }
  | { action: 'undo' | 'redo'; previousId: string; observedRevision?: number }
);

export type TableIndependentCopyGroupCommand = { id: string; draftScope: string } & (
  | { action: 'copy'; observedRevision: number; items: { sourceId: string; sourceGeneration: number; objectId: string }[] }
  | { action: 'undo' | 'redo'; previousId: string; observedRevision?: number }
);

export interface TableIndependentCopyGroupReceipt {
  id: string;
  action: TableIndependentCopyCommand['action'];
  objects: { objectId: string; generation: number; revision: number }[];
  revision: number;
}

export interface TableIndependentCopyReceipt {
  id: string;
  action: TableIndependentCopyCommand['action'];
  objectId: string;
  generation: number;
  revision: number;
}

export type ServerMessage = BoardCallStatus | BoardCallEvent | StickyReactionCountMessage
  | ({ type: 'snapshot'; organizationProofRemainingMs?: number; presentationIdle?: boolean; breakoutIdle?: boolean; stickyReactions?: true; stickyReactionNames?: true; typingPreviews?: true; objectMotions?: true; privateWrites?: true; seenWrites?: true; operationLists?: true; stickyReactionCounts?: true; stickyReactionCountsLimit?: number; stickyReactionToggle?: true;
    canvasBounds?: BoardCanvasBoundsState; canvasCenter?: true; boardSettings?: BoardSettings; workshopTools?: WorkshopToolsState; contentLibrary?: true; templates?: true; workshopShapeCopy?: true; workshopShapeBatch?: true; workshopShapeBatchMixed?: true; workshopShapePaste?: true;
    textBackgrounds?: { objectId: string; color: string }[]; textBackgroundEdits?: true; colorBatches?: true;
    stickyLockBatches?: true;
    selectionLockBatches?: true;
    facilitatorLockBatches?: true;
    parentAreas?: true;
    parentAreaObjects?: true;
    parentAreaOutline?: true;
    stickyUnlockAll?: true;
    imageSizeBatches?: true;
    layerStepBatches?: true;
    followControls?: true; reactionPolicy?: true; reactionBursts?: true;
    stickyClearBatches?: true;
    stickyClearLook?: true;
    stickyContentSwap?: true;
    stickyTagBatches?: true;
    commentPlaces?: true;
    boardTags?: BoardTagRegistry;
    stickyAppearanceBatches?: true;
    tableIndependentCopies?: true; tableIndependentCopyBatches?: true;
    objectTypeConversions?: true; objectShapeConversions?: true; objectShapeConversionTargets?: true; objectShapeParagraphs?: true; noteConversionReleases?: true; objectConversionLooks?: true; conversionTextSize?: true; conversionNoteFormats?: true; largeText?: true } & Snapshot & Partial<BoardRichTextSnapshot>)
  | ({ type: 'board-details' } & Pick<BoardSummary, 'name' | 'description' | 'status' | 'updatedAt'>)
  | { type: 'board-background'; background: BoardBackground }
  | { type: 'document-suggestions-cleared'; count: number }
  | { type: 'board-tags'; version: number; tags: BoardTag[] }
  | { type: 'board-canvas-bounds'; canvasBounds: BoardCanvasBoundsState }
  | { type: 'board-settings'; settings: BoardSettings }
  | { type: 'board-cover-changed'; tag: string | null }
  | { type: 'board-classification-changed'; label: ClassificationLabel | null }
  | { type: 'board-classification-invalidated'; label: ClassificationLabel | null }
  | { type: 'board-visitor-links-changed' }
  | { type: 'note-editor-badges-changed'; hasBadges: boolean }
  | { type: 'synced-copies-added' | 'synced-copies-invalidated' }
  | { type: 'presentation-outline-covers-changed'; covers: { id: string; generation: number }[] }
  | { type: 'presentation-sequence-changed' | 'presentation-outline-changed' | 'presentation-outline-instructions-changed'
    | 'presentation-outline-titles-changed' }
  | { type: 'document-suggestions-changed'; objectId: string }
  | ({ type: 'op'; textFormat?: BoardLabelTextFormat | null } & CommittedOperation)
  | { type: 'ops'; operations: CommittedOperation[] }
  | { type: 'ack'; opId: string; revision: number; richTextTargetCurrent?: boolean; richCellTargetCurrent?: boolean; richCellPreviousRevision?: number; textBackgroundTargetCurrent?: boolean }
  | { type: 'table-independent-copy-ack'; receipt: TableIndependentCopyReceipt }
  | { type: 'table-independent-copy-group-ack'; receipt: TableIndependentCopyGroupReceipt }
  | { type: 'presence'; peers: Presence[]; /** Heure de la liste, dite par un serveur récent. */ at?: number }
  | { type: 'cursors'; at: number; moves: CursorMove[] }
  | { type: 'cursor-chat-policy'; epoch: string | null }
  | { type: 'cursor-chat'; updates: CursorChatUpdate[]; removed: string[] }
  | ({ type: 'typing' } & TypingFrame)
  | ({ type: 'object-motions' } & MotionFrame)
  | { type: 'room-chat-changed' }
  | { type: 'comment'; comment: Comment }
  | ({ type: 'shared-presentation-comment-result'; requestId: string } & ({ accepted: true } | { accepted: false; code: string }))
  | { type: 'members'; members: Member[]; draftScope?: string }
  | { type: 'follow-view'; userId: string; view: BoardView; at?: number }
  | { type: 'follow-ended'; userId: string; reason?: 'left' | 'released' | 'paused' | 'replaced' | 'cycle' }
  | { type: 'focus-request'; userId: string; name: string; mode?: 'ask' | 'gather' }
  | FollowControlMessage
  | { type: 'reactions'; reactions: BoardReaction[] }
  | { type: 'private-workshop-changed'; active: boolean; anonymousRounds?: number }
  | { type: 'workshop-timer'; timer: WorkshopTimerState }
  | { type: 'voting-changed'; startedBy?: string }
  | { type: 'activities-changed' }
  | { type: 'workshop-tools'; workshopTools: WorkshopToolsState }
  | { type: 'notifications-changed' }
  | { type: 'account-renamed'; userId: string; name: string }
  | { type: 'comment-follows-changed' }
  | { type: 'attachments-changed' }
  | { type: 'timeline-milestones-changed'; version: number }
  | { type: 'board-space-changed'; spaceId?: string; organizationId?: string }
  | { type: 'shared-presentation'; presentation: SharedPresentation | null; interrupted?: true }
  | { type: 'breakout-state'; session: BreakoutSession | null }
  | { type: 'shared-presentation-offer'; offer: SharedPresentationOffer | null }
  | { type: 'shared-presentation-offer-status'; sessionId: string; pending: boolean }
  | { type: 'card-assignees'; assignments: { objectId: string; assigneeId: string }[] }
  | { type: 'versions-changed' }
  | { type: 'laser'; trails: LaserTrail[] }
  | { type: 'laser-clear'; ids: string[] }
  | { type: 'access-requests-changed' }
  | { type: 'organizations-changed' }
  | { type: 'batch-error'; id: string; code: string; message: string; objectIds?: string[] }
  | { type: 'error'; code: string; message: string; opId?: string; objectIds?: string[] };

export interface CameraCommand {
  action: 'in' | 'out' | 'fit' | 'selection' | 'reset' | 'zoom' | 'focus' | 'center' | 'follow' | 'start';
  token: number;
  animate?: boolean;
  /**
   * La vue se recadre quand la fenêtre change de taille. `fit` : si `true`, tant que personne ne l’a déplacée.
   * `focus` : sauf si `false`.
   */
  hold?: boolean;
  canApply?: () => boolean;
  bounds?: { x: number; y: number; w: number; h: number };
  selectionIds?: readonly string[];
  zoomScale?: number;
  view?: BoardView;
}

export interface BoardVersion {
  id: string;
  name: string;
  revision: number;
  createdAt: string;
  objectCount: number;
  kind?: 'automatic';
}

export type ScenePositionChanges = { before: BoardObject[]; after: BoardObject[]; indices: readonly number[] };

export type PrototypeCanvasLink = { source: BoardObject; frames: ReadonlyMap<string, BoardObject> };
export type CanvasContextRequest = {
  clientX: number; clientY: number; objectId?: string; point: Point; announceSelection?: () => void;
  enterContainer?: { kind: 'frame' | 'group'; run: () => void };
  leaveContainer?: () => void;
  /** Demandé à la souris ou au doigt : aucune ligne n’est choisie d’avance. */
  byPointer?: boolean;
};
export type CanvasRichTextResult = boolean | 'conflict';
export type CanvasNoteGeneration = number | { readonly operationId: string };
export type CanvasSelectionFocusRequest = { target: HTMLButtonElement; source: Element | null };
export type StickyContinuationSource = { generation: CanvasNoteGeneration; epoch: symbol };
export type CanvasTextLinkRange = { start: number; end: number; href: string };
export type LinkedCellLink = CanvasTextLinkRange & { row: number; column: number; frame?: number; label: string };
export type BoardRichTextLabelType = 'sticky' | 'text' | 'rect' | 'ellipse';
export type StickyGeometry = { w: number; h: number; shape?: 'ellipse' };

export interface ConnectorDropDraft {
  source: BoardObject;
  current: () => boolean;
  /** L’objet créé s’il est déjà posé, sinon si la commande est partie. Absent : le canevas crée lui-même l’objet et sa flèche. */
  commit?: (drop: ConnectorDrop) => boolean | BoardObject;
  /** Faux tant que l’objet de départ attend le serveur : `commit` devrait patienter, et la frappe irait dans le départ. */
  ready?: () => boolean;
}

/** Suite d’un objet depuis ses points de connexion : l’objet neuf et sa flèche partent et s’annulent ensemble. */
export interface LinkedObjects {
  /** Le même objet, vide, à côté de ce côté ; ou la raison pour laquelle il ne peut pas s’y poser. */
  beside: (source: BoardObject, side: 'n' | 'e' | 's' | 'w') => BoardObject | string;
  create: (objects: [BoardObject, BoardObject]) => boolean;
  /** Bulles, cylindre et nuage : le serveur les annonce. */
  figures: boolean;
}

/** Pastille d’un fil ouvert. */
export type CanvasCommentPin = {
  /** Premier commentaire du fil, ou `new` pour celui qui s’écrit. */
  id: string;
  place: CommentPlace;
  count: number;
  authorName: string;
  color: string;
  /** Premier message lisible : sa date et son début. */
  createdAt?: string;
  preview?: string;
  movable: boolean;
  /** Un message que cette personne n’a pas encore lu. */
  unread?: true;
};

/** Objet proposé par un panneau d’outil : cliqué, il arrive au centre ; glissé, à l’endroit du dépôt. */
export type CanvasPlacement = {
  w: number;
  h: number;
  /** L’objet entier doit tenir dans les limites du canevas, pas seulement son origine. */
  contained?: boolean;
  /** Les post-it qu’il recouvre y entrent : il ne les évite pas. */
  gathers?: boolean;
  /** Un ensemble plus grand que la vue se montre en entier quand il arrive sans être visé. */
  whole?: boolean;
  /** Un trait : il évite aussi les autres traits, qu’il cacherait. */
  line?: boolean;
  refusal: string;
  create: (origin: Point) => boolean;
};
type PlaceOnCanvas<Target> = (target: Target, position: { clientX: number; clientY: number } | undefined, commit: boolean) =>
  (Point & { width: number; height: number }) | undefined;
/** Dernier post-it et dernier texte choisis dans leur panneau. */
export type LastPaletteChoices = { sticky?: StickyGeometry & { color: string }; text?: 'heading' | 'paragraph' };
export type CanvasPlacementSurface = {
  place: PlaceOnCanvas<CanvasPlacement>;
  /** Un post-it ou un texte, sans passer par son panneau. */
  placeSticky: PlaceOnCanvas<NonNullable<LastPaletteChoices['sticky']>>;
  placeText: PlaceOnCanvas<NonNullable<LastPaletteChoices['text']>>;
  /** Pose un post-it au milieu d’une cellule de tableau et l’ouvre à la saisie. */
  noteInCell: (tableId: string, cell: { row: number; column: number }) => void;
  /** Téléphone : pose la note au centre, s’en approche et ouvre le clavier dans le geste même. */
  writeSticky: (choice: NonNullable<LastPaletteChoices['sticky']>) => void;
  /** Un éditeur de texte est ouvert sur le canevas. */
  writing: () => boolean;
  /** Le texte ouvert sur le tableau a changé et n’est pas enregistré. */
  unsaved: () => boolean;
  /** Ferme la saisie ouverte sur cet objet sans l’enregistrer, et rend son texte. */
  takeText: (id: string) => string | undefined;
  /**
   * Rouvre cet objet à la saisie avec un texte gardé d’une page fermée. Faux s’il ne peut pas s’y écrire ; rien tant que le tableau n’est pas prêt.
   */
  resumeText: (id: string, text: string, kept?: Pick<KeptText, 'format' | 'savedFormat'>) => boolean | undefined;
  /** Objets affichés à une place que le tableau ne connaît pas encore : le geste qui les y mène attend son tour. */
  moving: () => ReadonlySet<string>;
  /** Partie du tableau que l’on voit, sans ce que les panneaux couvrent. */
  shownArea: () => NonNullable<CameraCommand['bounds']>;
  /** Garde la vue telle quelle à l’arrivée du premier objet, que l’on vient de poser soi-même. */
  holdView: () => void;
  /** Fait glisser la vue, à la même échelle, si ce cadre n’y paraît presque pas, ou pas en entier avec `whole`. Rend vrai si elle bouge. */
  reveal: (box: NonNullable<CameraCommand['bounds']>, whole?: boolean) => boolean;
  makeRoom: (box: NonNullable<CameraCommand['bounds']>) => (() => void) | undefined;
  /** Point du tableau à cet endroit de la page. */
  pointAt: (clientX: number, clientY: number) => Point;
  /** « Tout sélectionner », demandé quand un bouton garde le clavier. */
  selectAll: (withLocked: boolean) => void;
  /** Tableaux dynamiques que la personne regarde en vue « Colonnes ». */
  shownLanes: () => ReadonlyMap<string, string>;
  /** Choix de la colonne de la vue « Colonnes » de ce tableau où tombe ce point. */
  laneAt: (id: string, point: Point) => string | undefined;
  /** Rectangle de l’objet sur le tableau, liaison comprise. */
  bounds: (id: string) => NonNullable<CameraCommand['bounds']> | undefined;
  /** Place où poser un commentaire à l’envoi : un point, là où est sa pastille, si son objet vient de disparaître. */
  commentPlace: (id: string, place: CommentPlace) => CommentPlace;
  /** Écrit cette touche dans l’objet sélectionné ; faux si elle n’est pas un caractère ou si rien ne peut la recevoir. */
  write: (event: KeyboardEvent) => boolean;
};

export interface CanvasProps {
  /** Droit retiré ou contribution suspendue. Une coupure n’en est pas une : le tracé attend alors son retour. */
  writingEnded?: boolean;
  /** Cellules ouvertes à la saisie dans un tableau. */
  /** Nom, vues et types des tableaux dynamiques ; sans lui, ils se montrent comme des tableaux simples. */
  /** Le serveur garde la cellule visée par une liaison. */
  connectorCells?: boolean;
  /** Mots mis en forme des cellules, par tableau. */
  tableWords?: ReadonlyMap<string, ReadonlyMap<string, BoardLabelTextFormat>>;
  dynamicTables?: { people: readonly string[]; /** Types, choix et vues de la 1.0.6, si le serveur les garde. */ extended?: boolean; expand?: (id: string) => void; /** Tableau caché par un rideau du plan. */ covered?: (table: BoardObject) => boolean };
  tableCells?: TableCellsControl;
  commentPins?: readonly CanvasCommentPin[];
  onOpenCommentPin?: (id: string) => void;
  onCommentPinMenu?: (id: string, anchor: HTMLButtonElement) => void;
  onMoveCommentPin?: (id: string, place: CommentPlace) => void;
  /** Fil en cours de lecture ou de saisie, et sa carte, que le canevas garde à côté de la pastille. */
  commentCard?: { id: string; place?: CommentPlace; element: HTMLElement | null };
  /** Pastille qui recevra le clavier dès qu’elle sera affichée. */
  commentPinFocus?: RefObject<string | null>;
  onPlaceComment?: (place: CommentPlace) => void;
  stickyReactionCounts?: StickyReactionCounts;
  /** Post-it dont le serveur suit les réactions à la fois. */
  stickyReactionLimit?: number;
  stickyReactionAction?: { observedRevision: number; activate: (objectId: string, kind: ReactionKind, observedRevision: number) => void };
  /** Bouton « Réagir » au coin du post-it survolé ; `openId` désigne celui dont la palette est ouverte. */
  noteReaction?: { openId?: string; open: (id: string, origin: HTMLButtonElement) => void; close: () => void };
  /** Reçoit la réaction survolée, puis `null` quand le pointeur la quitte. */
  stickyReactionNames?: { observedRevision: number; show: (target: StickyReactionHover | null) => void };
  reportStickyReactionViewport?: (objectIds: readonly string[]) => void;
  noteEditorLabels?: ReadonlyMap<string, string>;
  objects: BoardObject[];
  richTextFormats?: ReadonlyMap<string, BoardLabelTextFormat>;
  textBackgrounds?: ReadonlyMap<string, string>;
  tagColors?: ReadonlyMap<string, string>;
  richTextLists?: boolean;
  richTextLinks?: boolean;
  /** Le serveur garde les passages surlignés. */
  richTextHighlights?: boolean;
  richTextShapeLabels?: boolean;
  authorizeTextLink?: (objectId: string, range?: CanvasTextLinkRange) => boolean;
  linkedCellLinkWitness?: string;
  linkedCellLinkDestination?: (objectId: string, content: SyncedCopyContent, link: LinkedCellLink) => string | undefined;
  authorizeTextClipboardCopy?: () => boolean;
  textStyleClipboard?: {
    hasStyle: boolean;
    copy: (style: BoardRichTextStyleSample) => void;
    read: () => BoardRichTextStyleSample | undefined;
  };
  submitRichText?: (objectId: string, expectedText: string | null, expectedFormat: BoardLabelTextFormat | null,
    text: string, format: BoardLabelTextFormat | null, waitForCreation?: AbortSignal) => Promise<CanvasRichTextResult>;
  beginRichText?: (objectId: string) => NonNullable<CanvasProps['submitRichText']>;
  /** Sans liaison : garde ce texte et sa mise en forme jusqu’au retour. Faux s’il peut partir tout de suite. */
  holdRichText?: (objectId: string, before: { text: string | null; format: BoardLabelTextFormat | null },
    after: { text: string; format: BoardLabelTextFormat | null },
    /** Faux pour un texte simple : il n’attend ici que si une version précédente y attend déjà. */
    formatted: boolean, submit?: NonNullable<CanvasProps['submitRichText']>) => boolean;
  /** Sans liaison : le suivant se pose sur l’appareil. */
  appendStickyOffline?: (sourceId: string) => BoardObject | undefined;
  appendSticky?: (sourceId: string, savedText: string, signal: AbortSignal, observed?: StickyContinuationSource) =>
    BoardObject | undefined | Promise<BoardObject | undefined>;
  /** Tab a ouvert un post-it vide déjà là : une création restée sans réponse depuis cette note n’est plus à retrouver. */
  onBlankFollower?: (sourceId: string) => void;
  /** Une note suivante demandée à la grille, dont la réponse n’est jamais arrivée : Tab la retrouve avant tout. */
  awaitsGridFollower?: (sourceId: string) => boolean;
  prepareGridStickyFollower?: (sourceId: string, areaId: string, savedText: string, observedRevision: number) =>
    (signal: AbortSignal) => Promise<{ note: BoardObject; revision: number; consume: () => boolean } | undefined>;
  onRichTextDraftChange?: (dirty: boolean) => void;
  richTextScope?: string;
  richTextEditRequest?: { id: string };
  connectionLabelEditRequest?: { object: BoardObject };
  layoutObjects?: readonly BoardObject[];
  /** Nœuds repliés, hors de ceux que cache une étape du plan. */
  foldedNodes?: ReadonlySet<string>;
  positionChanges?: ScenePositionChanges;
  syncedCopies?: ReadonlyMap<string, SyncedCopyContent>;
  linkedCopyIds?: ReadonlySet<string>;
  /** Retrait envoyé au serveur, pas encore confirmé : cet objet ne reçoit plus la frappe. */
  awaitsRemoval?: (id: string) => boolean;
  selectedIds: string[];
  searchMatchIds?: ReadonlySet<string>;
  /** Personnes qui animent : une étoile accompagne leur curseur. */
  animators?: ReadonlySet<string>;
  selectAllIncludesLocked?: boolean;
  onIdleEscape?: () => void;
  /** Vote en cours : un clic désigne un objet, un glisser déplace la vue. `remove` pour Maj+clic et l’appui long. */
  voting?: { press: (objectId: string, remove: boolean) => void; refuse: () => void; accepts: (object: BoardObject) => boolean };
  /** Bulles de compte posées au coin haut droit des objets. */
  voteMarks?: ReadonlyMap<string, number>;
  /** Contenu personnel posé dans le repère du tableau, hors de la scène commune. */
  world?: ReactNode;
  /** Les calques de `world` en objets simples, pour la mini-carte. */
  worldObjects?: BoardObject[];
  /** Tous les objets du moment, ceux que la page n’a pas encore eu le temps de montrer compris : un ajout sans viser les évite aussi. */
  arriving?: () => readonly BoardObject[];
  /** Mode privé : un nouveau post-it reste hors de la scène commune. */
  placePrivateNote?: (note: BoardObject) => boolean;
  /** Commencé en privé, lâché après la fin de la manche : l’objet reste à son auteur, qui choisit de le poser. */
  keepDrawn?: (object: BoardObject) => void;
  /** Le mode privé commence pendant une saisie : elle quitte l’objet commun. Faux si l’objet n’est pas encore sur le tableau. */
  carryPrivateWriting?: (object: BoardObject, before: string, value: string) => boolean;
  selectionToolbar?: ReactNode;
  /** Petit bouton posé au coin bas droit de la sélection. */
  selectionCorner?: ReactNode;
  /** La barre met aussi en forme le texte en cours de saisie et reste affichée pendant celle-ci. */
  selectionToolbarEditsText?: boolean;
  /** Poignée de déplacement ; un clic sans glisser confie l’objet au pointeur, s’il s’y prête. */
  selectionToolbarMove?: { object: BoardObject; place?: () => void };
  selectionToolbarFocus?: RefObject<CanvasSelectionFocusRequest | null>;
  selectionToolbarTopBoundary?: RefObject<HTMLElement | null>;
  /** Colonne du volet flottant de droite, présente même quand elle est vide. */
  selectionToolbarRightBoundary?: RefObject<HTMLElement | null>;
  selectionToolbarBottomBoundary?: RefObject<HTMLElement | null>;
  /** Change lorsque l’une des barres mesurées est montée, remplacée ou retirée. */
  selectionToolbarBars?: object;
  selectionToolbarSideBoundary?: RefObject<HTMLElement | null>;
  tool: Tool;
  shape?: ShapeKind;
  peers?: readonly Presence[];
  cursorOverlay?: CursorOverlay;
  followedOverlay?: FollowedOverlay;
  /** Textes en cours de frappe : ceux des autres, peints sans toucher aux objets, et le sien, annoncé aux autres. */
  typing?: TypingControl;
  /** Objets en cours de déplacement : ceux des autres, peints sans toucher au tableau, et les siens, annoncés aux autres. */
  motions?: MotionControl;
  canEdit: boolean;
  workshopCreation?: { drawing: boolean; shapes: boolean; allows: (tool: Tool) => boolean };
  brushPresets: Pick<BrushPresets, 'pen' | 'highlight'>;
  /** Gomme du mode dessin : diamètre à l’écran, et touches ou trait entier. */
  eraser?: { mode: 'touch' | 'stroke'; size: number };
  assistedDrawing?: boolean;
  onSelection: (ids: string[]) => void;
  /** `write` : ouvre aussi son étiquette. */
  onMindMapBranchSelection?: (childId: string, write?: boolean) => void;
  selectedMindMapBranchId?: string;
  /** Une branche tirée se rattache au nœud où elle est lâchée. */
  onMindMapAttach?: (nodeId: string, parentId: string) => unknown;
  onContextMenu?: (request: CanvasContextRequest) => void;
  onToolChange: (tool: Tool) => void;
  onOperation: (operation: BoardOperation, localIntent?: 'sticky-resize' | { keyboardShapeResize: BoardObject }) => boolean | void;
  getStickySizeForDoubleClick?: () => StickyGeometry | undefined;
  canReuseStickyPaper?: () => boolean;
  /** Un invité pose ses post-it au-dessus d’une zone en grille, sans entrer dans son rangement. */
  freeNotesOverGrids?: boolean;
  stickyResizeRevision?: number;
  textResizeRevision?: number;
  textResizeBusy?: boolean;
  frameDropRevision?: number;
  frameDropBatches?: boolean;
  areaBatches?: boolean; groupBatches?: boolean; largeScenes?: boolean; areaRemovals?: boolean; areaGrids?: boolean | 'alone'; areaLayouts?: boolean;
  gridAreaControls?: { observedRevision: number; edit: (edit: GridAreaEdit) => boolean; busy: boolean; createNote: boolean; roundNotes: boolean; noteAppearance: boolean };
  gridAreaPreview?: GridAreaPreview;
  /** Une grille garde sous ses post-it les autres objets ; ils s’y manient comme dans une zone libre. */
  gridOthers?: boolean;
  gridBlocks?: boolean;
  areaLockedContent?: boolean;
  tableContents?: boolean; scaleBatches?: boolean;
  onInteractionError?: (message: string) => void;
  /** Un déplacement a laissé en place ces objets verrouillés de la sélection. */
  onLockedStayed?: (objectIds: string[]) => void;
  /** Un geste vise un objet verrouillé : rien ne bouge, et la page le dit. */
  onLockedGesture?: (objectId: string) => void;
  /** Ctrl+Maj+clic a choisi un objet verrouillé. */
  onLockedPick?: (objectIds: string[]) => void;
  /** Quelqu’un écrit sur un post-it qui porte un croquis : rien n’est écrit, la page le dit. */
  onWriteOverSketch?: (objectId: string) => void;
  /** `area` : un seul geste crée, déplace, agrandit ou vide une zone. */
  onOperations?: (operations: BoardOperation[], area?: boolean) => void;
  /** Absent chez un visiteur : ses gestes s’appliquent toujours tout de suite. */
  ownWrites?: OwnWrites;
  /** Opérations indépendantes d’un même geste : envoyées une à une, annulées ensemble. */
  onSeparateOperations?: (operations: BoardOperation[]) => void;
  /** Un pas au clavier va s’écrire, ou vient de l’être ; les pas d’une même flèche tenue portent le même numéro. */
  onNudge?: (press: number | undefined) => void;
  /** Un trait trop long pour un seul objet : ses morceaux forment un dessin, annulé d’un coup. */
  onLongStroke?: (pieces: BoardObject[]) => boolean;
  onMoveFinished?: () => void;
  /** Un texte saisi vient d’être accepté : la scène peut le montrer tout de suite. */
  onTextFinished?: () => void;
  /** L’écriture est fermée un instant et va se rouvrir : le champ ouvert reste ouvert, la frappe continue, rien ne part d’ici là. */
  writingReturns?: boolean;
  /** Un texte autonome vient de se refermer vide. */
  onEmptyText?: (objectId: string) => void;
  /** Faux sans liaison : ce qui se pose attend sur l’appareil. */
  online?: boolean;
  /** Un texte saisi ne peut plus être enregistré : le droit d’écrire ou le tableau s’est fermé pendant la frappe. */
  /** `replaces` : le début de ce texte, déjà rendu. */
  onDraftKept?: (text: string, object?: BoardObject, replaces?: string) => void;
  /** Textes dont le contenu reste fermé : leur champ s’ouvre pour lire, choisir et mettre en forme. */
  readOnlyTexts?: ReadonlySet<string>;
  prepareFrameShellDrag?: (frame: BoardObject) => ((point: Point) => void) | undefined;
  /** `objects` : tout ce que la copie emporte, à peindre pendant le geste. `at` : où le pointeur lâche. */
  prepareObjectDragCopy?: (ids: string[]) => { objects: BoardObject[]; current: () => boolean; place: (translation: Point, at: Point) => void } | undefined;
  /** Tourner un groupe, un croquis, une image ou une forme que `shapeRotationDrag` ne prend pas. */
  turnsSelection?: boolean;
  shapeRotationDrag?: { objectId: string; prepare: (source: BoardObject) => {
    current: () => boolean; place: (angle: number) => void;
  } | undefined };
  lineEndDrag?: string;
  /** Le libellé de cette ligne, ou de cette liaison de carte mentale, se glisse le long du trait. */
  lineLabelDrag?: LineLabelDrag;
  /** Liaison courbe dont le milieu se tire. */
  lineBend?: LineBend;
  /** Dit si les segments de ce connecteur se tirent ; choisi ou non. */
  shapesConnector?: (line: BoardObject) => boolean;
  /** Ouvre le croquis d’un post-it sans texte ; faux si la saisie de texte doit s’ouvrir à la place. */
  onEditStickySketch?: (note: BoardObject) => boolean;
  stickySketchMode?: {
    note: BoardObject;
    /** Le croquis remplacera le texte : il ne se montre plus dès l’ouverture. */
    replacesText?: boolean;
    saving: boolean;
    isCurrent: () => boolean;
    finish: (strokes?: StickySketch | null) => Promise<void>;
    /** Dernier état du croquis, trait en cours compris, quand il se referme. */
    left: (strokes: StickySketch) => void;
    /** Le croquis a changé depuis son ouverture. */
    touched: () => void;
    cancel: () => void;
  };
  notePlacement?: BoardObject;
  onNotePlacementDone?: (source: BoardObject) => boolean;
  prototypeLink?: PrototypeCanvasLink;
  onPrototypeLinkFinish?: (link: PrototypeCanvasLink, result?: BoardObject | 'changed') => void;
  /** `cuts` donne ce qui reste de chaque trait raccourci, dans ses coordonnées ; un trait absent disparaît entier. */
  onEraseStrokes?: (ids: string[], cuts?: ReadonlyMap<string, Point[][]>, from?: ReadonlyMap<string, BoardObject>) => void | boolean;
  canLaser?: boolean;
  keyboardLaser?: 'board' | 'presentation';
  onTemporaryLaser?: (active: boolean) => void;
  onTemporaryConnector?: (active: boolean) => void;
  /** Un appui sur C qui n’a rien tracé, pour une page qui a son propre outil Commentaire. */
  onCommentKey?: () => void;
  prepareConnectorDrop?: (source: BoardObject) => ConnectorDropDraft | undefined;
  linkedObjects?: LinkedObjects;
  toolBeforeConnector?: Tool;
  /** Trajet et extrémité choisis dans le panneau « Formes et connecteurs ». */
  connectorStyle?: Partial<Pick<BoardObject, 'lineRoute' | 'lineEndArrow'>>;
  /** Affiche les points de connexion autour de l'objet sélectionné. Vrai par défaut. */
  connectionPoints?: boolean;
  laserOverlay?: LaserOverlay;
  onLaser?: (points: Point[] | null) => void;
  nodeToEdit?: string | null;
  onMindMapBranch?: (nodeId: string, relation: MindMapRelation, side?: MindMapSide) => boolean;
  /** Boutons autour des nœuds de carte mentale. Absent : aucun. */
  mindMapTools?: MindMapToolsControl;
  onDeleteSelection?: () => void;
  /** Un bloc de texte quitté vide : la page le retire. `false` : elle ne le peut pas, il reste. */
  onTextEmptied?: (id: string, base: string | null, probe?: boolean) => boolean;
  onClearStickyContent?: () => void;
  onImageRequest?: (object: BoardObject) => void;
  /** Double-clic sur une image sans lien : elle s’ouvre en grand, en lecture aussi. */
  onOpenImage?: (object: BoardObject) => void;
  /** Crayon de la légende, au survol d’une image. */
  onEditCaption?: (id: string) => void;
  onDropLocalImage?: (file: File, point: Point) => void;
  onDropLocalImageBatch?: (files: readonly File[], point: Point) => void;
  /** Tout ce qui n’est pas une image seule ; chaque refus s’explique. */
  /** Sans `point`, ce n’est pas le moment ou l’endroit : il reste à le dire. */
  onDropLocalFiles?: (files: readonly File[], point?: Point) => void;
  fileUploads?: readonly FileUpload[];
  onRetryUpload?: (id: string) => void;
  onDismissUpload?: (id: string) => void;
  /** Change quand un fichier du tableau est mieux connu : nom, taille ou première page. */
  filesVersion?: number;
  /** Adresse glissée depuis un autre onglet, avec ou sans image. */
  onDropAddress?: (address: string, point: Point) => void;
  /** Boutons « Ouvrir », placés par le canevas sur l’objet que nomme leur `data-object-id`. */
  objectLinks?: import('react').ReactNode;
  /** Double-clic sur un objet qui porte un lien : vrai si le lien s’ouvre. */
  onOpenObjectLink?: (object: BoardObject) => boolean;
  /** Écriture demandée sur un objet : vrai pour une carte de lien, dont Entrée ouvre le titre. Un simple clic, sans `open`, n’y ouvre rien. */
  onEditLinkCard?: (object: BoardObject, open: boolean) => boolean;
  onCodeRequest?: (object: BoardObject, trigger: HTMLCanvasElement | null) => void;
  onDocumentRequest?: (object: BoardObject, trigger: HTMLCanvasElement | null) => void;
  onChartRequest?: (object: BoardObject, trigger: HTMLCanvasElement | null) => void;
  onVideoRequest?: (object: BoardObject, trigger: HTMLCanvasElement | null) => void;
  onPresence: (point: Point | null) => void;
  /** Neige devant les objets, pour soi seul. */
  snowing?: boolean;
  onViewCenter?: (point: Point, zoom: number) => void;
  /** Faux quand le tableau a des objets et que la vue n’en montre aucun. */
  onContentInView?: (shown: boolean) => void;
  onManualNavigate?: () => void;
  /** Une personne guide la vue : seules ses positions déplacent la caméra. */
  viewLocked?: boolean;
  onZoomChange?: (zoom: number) => void;
  cameraCommand?: CameraCommand;
  wheelMode?: CanvasWheelMode;
  /** Glisser sur le fond, à la souris puis au doigt, déplace la vue au lieu de tracer un cadre. */
  dragPans?: boolean;
  /** Au doigt, chaque toucher ajoute l’objet à la sélection ou l’en retire. */
  tapToggles?: boolean;
  touchPans?: boolean;
  keyboardPan?: boolean;
  keyboardCreation?: boolean;
  /** Vrai si l’objet est posé, ou son fichier demandé. */
  onCreationShortcut?: (action: CanvasCreationShortcut, point: Point) => boolean;
  onPlaceText?: (point: Point, variant: 'heading' | 'paragraph') => boolean | undefined;
  /** Panneau d’outil ouvert depuis la barre : le canevas garde l’outil Sélection. */
  toolPanel?: 'sticky' | 'text';
  toolPanelHost?: RefObject<HTMLElement | null>;
  toolPanelFooter?: ReactNode;
  onToolPanelClose?: (restoreFocus?: boolean) => void;
  placement?: Ref<CanvasPlacementSurface>;
  /** Le tableau est lu, et vide : son premier objet viendra de quelqu’un, pas du chargement. */
  knownEmpty?: boolean;
  onPaletteChoice?: (choice: LastPaletteChoices) => void;
  /** Annuler demandé dans un texte ouvert où rien n’a changé : revient sur le geste d’avant. */
  onUndo?: () => void;
  onRedo?: () => void;
  onToggleStickyLock?: () => void;
  onFacilitatorLock?: () => void;
  onNavigateToObject?: (objectId: string, scoped?: { announcement?: string }) => void | boolean;
  containerNavigationScope?: string;
  onKeyboardNavigationAnnouncement?: (announcement: string) => void;
  onSummarizeCanvas?: (objects: ReadonlyArray<BoardObject>) => void;
  /** `contents` : objets d’une zone. `rank` : place dans le parcours au clavier. */
  /** `ends` : ce que relie un connecteur ; `hidden` pour un bout que le parcours n’atteint pas. */
  onAnnounceObject?: (object?: BoardObject, spoken?: { ends?: Record<'from' | 'to', BoardObject | 'hidden' | undefined>; whole?: boolean; selection?: ReadonlyArray<BoardObject>; contents?: ReadonlyArray<BoardObject>; rank?: { at: number; of: number }; outside?: boolean }) => void;
  /** Type d’objet choisi avec Alt+↑ ou Alt+↓ ; aucun quand le parcours les prend tous. */
  keyboardKind?: WalkedKind;
  onKeyboardKind?: (kind?: WalkedKind) => void;
  navigationFrame?: Pick<BoardObject, 'id' | 'x' | 'y' | 'w' | 'h'>;
  canvasBounds?: NonNullable<CameraCommand['bounds']>;
  showOutsideCanvas?: boolean;
  background?: BoardBackground;
  gridStyle?: GridStyle;
  snapToGrid?: boolean;
  alignObjects?: boolean;
  showCursors?: boolean;
  showMinimap?: boolean;
}

export function applyBoardObjectPatch(object: BoardObject, patch: BoardObjectPatch): BoardObject {
  const { fontSize, textAlign, fontWeight, fontStyle, textColor, color, fill, shape, stroke, strokeWidth, stickySketch, tags,
    opacity, lineRoute, linePattern, lineStartArrow, lineEndArrow, mindMapBranchStyle, mindMapBranchLabel, labelPosition, fromId, toId, gridArea,
    startTip, endTip, dashGap, bend, handRoute, figure, ...fields } = patch;
  const updated = { ...object, ...fields, ...(gridArea != null && { gridArea }), ...(fontSize != null && { fontSize }),
    ...(fromId != null && { fromId }), ...(toId != null && { toId }),
    ...(textAlign != null && { textAlign }), ...(fontWeight != null && { fontWeight }),
    ...(fontStyle != null && { fontStyle }), ...(textColor != null && { textColor }),
    ...(color != null && { color }), ...(fill != null && { fill }), ...(shape != null && { shape }), ...(stroke != null && { stroke }),
    ...(strokeWidth != null && { strokeWidth }), ...(stickySketch != null && { stickySketch }), ...(tags != null && { tags }), ...(opacity != null && { opacity }),
    ...(lineRoute != null && { lineRoute }), ...(linePattern != null && { linePattern }),
    ...(lineStartArrow != null && { lineStartArrow }), ...(lineEndArrow != null && { lineEndArrow }),
    ...(mindMapBranchStyle != null && { mindMapBranchStyle }), ...(mindMapBranchLabel != null && { mindMapBranchLabel }),
    ...(labelPosition != null && { labelPosition }), ...(startTip != null && { startTip }), ...(endTip != null && { endTip }),
    ...(dashGap != null && { dashGap }), ...(bend != null && { bend }), ...(handRoute != null && { handRoute }), ...(figure != null && { figure }) };
  for (const field of drawingLookFields) if (patch[field] === null) delete updated[field];
  if (updated.rotationActive === false || patch.turned !== undefined) delete updated.rotationActive;
  if (updated.turned === false) delete updated.turned;
  if (gridArea === null) delete updated.gridArea;
  const mindMapNode = object.type === 'rect' && object.mindMapParentId !== undefined;
  if (fontSize === null && (object.type === 'sticky' || object.type === 'text' || object.type === 'rect' || object.type === 'ellipse' || patch.type !== undefined || mindMapNode)) delete updated.fontSize;
  if (object.type === 'sticky' || patch.type !== undefined) {
    if (textAlign === null) delete updated.textAlign;
    if (fontWeight === null) delete updated.fontWeight;
    if (fontStyle === null) delete updated.fontStyle;
    if (textColor === null) delete updated.textColor;
    if (color === null) delete updated.color;
    if (fill === null) delete updated.fill;
    if (shape === null) delete updated.shape;
    if (patch.type !== undefined && stroke === null) delete updated.stroke;
    if (strokeWidth === null) delete updated.strokeWidth;
    if (stickySketch === null) delete updated.stickySketch;
    if (tags === null) delete updated.tags;
    if (patch.type !== undefined && patch.type !== 'sticky' && patch.tags?.length === 0) delete updated.tags;
  }
  if (object.type === 'sticky') {
    for (const field of stickyStyleFields) if (patch[field] === null) delete updated[field];
  }
  if (mindMapNode) {
    if (mindMapBranchStyle === null) delete updated.mindMapBranchStyle;
    if (mindMapBranchLabel === null) delete updated.mindMapBranchLabel;
    omitRootMindMapBranchStyle(updated);
    if (textAlign === null) delete updated.textAlign;
    if (fontWeight === null) delete updated.fontWeight;
    if (fontStyle === null) delete updated.fontStyle;
    if (textColor === null) delete updated.textColor;
    if (fill === null) delete updated.fill;
    if (stroke === null) delete updated.stroke;
  }
  if (object.type === 'line' || object.type === 'arrow' || object.type === 'connector') {
    for (const field of connectionStyleFields) if (patch[field] === null) delete updated[field];
    if (labelPosition === null) delete updated.labelPosition;
    if (fromId === null) delete updated.fromId;
    if (toId === null) delete updated.toId;
  }
  omitDefaultFrameAppearance(updated);
  return updated;
}

export function applyOperation(objects: BoardObject[], operation: BoardOperation): BoardObject[] {
  if (operation.kind === 'create') {
    return objects.some((object) => object.id === operation.object.id) ? objects : [...objects, operation.object];
  }
  if (operation.kind === 'delete') {
    return objects.filter((object) => object.id !== operation.objectId);
  }
  return objects.map((object) => object.id === operation.objectId ? applyBoardObjectPatch(object, operation.patch) : object);
}

export function getApiError(body: unknown, fallback: string): string {
  return serverText(body) ?? fallback;
}
