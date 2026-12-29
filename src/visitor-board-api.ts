import type { ParticipantToolId } from '../server/participant-tools.mjs';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import type { OutlineCover } from '../server/outline-covered-view.mjs';
import type { BoardBackground } from './board-background';
import type { VisitorTheme } from '../server/visitor-identity.mjs';
import type { BoardTag } from './board-tags';
import type { BoardNoteTextStyle, BoardObject, BoardView } from './model';

export interface VisitorNotePermission {
  id: string;
  createdRevision: number;
  textEditable: boolean;
  richTextWritable?: boolean;
  connectorAnchor?: true;
  removable?: true;
  tagsWritable?: true;
  strokeWritable?: true;
  strokeWidthWritable?: true;
  shapeWritable?: true;
}

export interface VisitorNoteComment {
  id: string;
  objectId: string;
  createdRevision: number;
  authorName: string;
  text: string;
  createdAt: string;
}

export interface VisitorNoteCommentPage {
  createdRevision: number;
  comments: VisitorNoteComment[];
  nextCursor: string | null;
}

export type VisitorNoteHistoryAction = 'undo' | 'redo';
export type VisitorBasicShapeType = 'rect' | 'ellipse';
export type VisitorShapeColor = 'fill' | 'stroke';
export type VisitorObjectType = 'text' | VisitorBasicShapeType | 'connector' | 'pen';
export interface VisitorConnectorAnchor { objectId: string; createdRevision: number }
export const visitorConnectorFields = ['text', 'lineRoute', 'linePattern', 'lineStartArrow', 'lineEndArrow', 'stroke', 'strokeWidth'] as const;
export type VisitorConnectorField = typeof visitorConnectorFields[number];
export type VisitorConnectorFieldValue = string | number | null;
export interface VisitorConnectorStyleTarget {
  id: string;
  scope: string;
  epoch: symbol;
  generation: number;
  from: VisitorConnectorAnchor;
  to: VisitorConnectorAnchor;
}
export type VisitorNoteTextStyleChange = {
  [Field in keyof BoardNoteTextStyle]-?: { field: Field; before: NonNullable<BoardNoteTextStyle[Field]> | null;
    after: NonNullable<BoardNoteTextStyle[Field]> | (Field extends 'fontSize' ? null : never) };
}[keyof BoardNoteTextStyle];
export type VisitorSnapshotRead = { scope: string | undefined; connectionEpoch?: symbol; sequence: number };

export interface VisitorSnapshot {
  version: string;
  linkId: string;
  expiresAt: string;
  projectionBasis?: string;
  board: { id: string; name: string; background?: BoardBackground; /** Absent : animaux. */ avatars?: VisitorTheme };
  startView: BoardView | null;
  revision: number;
  /** Étapes masquées, pour un lien de contribution. Un lien de lecture reçoit un tableau déjà privé de leur contenu. */
  outlineCovers?: OutlineCover[];
  objects: BoardObject[];
  textFormats?: { objectId: string; format: BoardLabelTextFormat }[];
  /** Passages surlignés par les membres, que l’invité voit sans pouvoir les changer. */
  textHighlights?: { objectId: string; marks: { start: number; end: number; highlight: string }[] }[];
  /** Étiquettes en couleur des post-it visibles. */
  tagColors?: BoardTag[];
  role?: 'contribute';
  /** Lecture seule suivie en direct ; absent d’un serveur antérieur. */
  live?: true;
  contribution?: {
    writable: boolean;
    /** Outils que l’animation a retirés ; absent, aucun. */
    hiddenTools?: ParticipantToolId[];
    notes: VisitorNotePermission[];
    history?: Record<VisitorNoteHistoryAction, string | null>;
    noteColor?: true;
    noteResize?: true;
    roundNotes?: true;
    noteTextStyle?: true;
    noteRichText?: true;
    noteComments?: true;
    /** Bouts variés, tirets espacés, courbure, bulles, cylindre et nuage. */
    drawingChoices?: true;
    /** Tracé d’un connecteur façonné à la main. */
    handRoutes?: true;
    /** Une zone libre emporte les grilles posées dedans. */
    areaGrids?: true;
    /** Une zone et un dessin changent de taille avec le reste d’une sélection. */
    scaleBatches?: true;
    /** Modification générale : objets ouverts à l’invité et tête de sa propre pile. */
    edits?: { writable: boolean; appearance: boolean;
      /** Bords du tableau blanc ; absents, il n’en a pas. */
      canvasBounds?: { width: number; height: number };
      objects: [id: string, createdRevision: number][]; linkedTexts?: string[]; history: Record<VisitorNoteHistoryAction, string | null> };
    noteRemoval?: { history: Record<VisitorNoteHistoryAction, boolean> };
    stickyTagsHistory?: { history: Record<VisitorNoteHistoryAction, boolean> };
    stickyStrokeHistory?: { history: Record<VisitorNoteHistoryAction, boolean> };
    stickyStrokeWidthHistory?: { history: Record<VisitorNoteHistoryAction, boolean> };
    stickyShapeHistory?: { history: Record<VisitorNoteHistoryAction, boolean> };
    stickyShape?: true;
    stickyStrokeWidth?: true;
    stickyStroke?: true;
    stickyTags?: true;
    pen?: { writable: boolean; history: Record<VisitorNoteHistoryAction, boolean> };
    freeText?: {
      objects: VisitorNotePermission[];
      history: Record<VisitorNoteHistoryAction, boolean>;
    };
    freeTextStyle?: { history: Record<VisitorNoteHistoryAction, boolean> };
    basicShapes?: {
      objects: { id: string; type: VisitorBasicShapeType; createdRevision: number; connectorAnchor?: true }[];
      history: Record<VisitorNoteHistoryAction, VisitorBasicShapeType | null>;
    };
    shapeColors?: { history: Record<VisitorNoteHistoryAction, VisitorShapeColor | null> };
    connectors?: { history: Record<VisitorNoteHistoryAction, boolean> };
    connectorStyles?: {
      objects: { id: string; createdRevision: number }[];
      history: Record<VisitorNoteHistoryAction, VisitorConnectorField | null>;
    };
  };
}

export interface UnchangedVisitorSnapshot { unchanged: true; version: string; expiresAt: string; linkId: string }
export const passphraseRequiredCode = 'visitor_passphrase_required';

export class VisitorRequestError extends Error {
  constructor(readonly status: number, readonly code?: string, readonly retryAt?: number) { super(`Visitor request ${status}`); } // hors traduction : message technique, jamais montré.
}

function retryAt(value: string | null) {
  if (!value) return undefined;
  const date = /^\d+$/u.test(value) ? Date.now() + Number(value) * 1000 : Date.parse(value);
  return Number.isSafeInteger(date) ? date : undefined;
}

export async function visitorRequest<T>(path: string, method = 'GET', body?: object, signal?: AbortSignal,
  linkId?: string, scope?: string, projectionChannel?: string, check?: boolean): Promise<T> {
  const negotiateEditing = method === 'POST' && path === '/notes'
    || method === 'GET' && (path === '/board' || path.startsWith('/board?'));
  const response = await fetch(`/api/visitors${path}`, {
    method, signal, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(linkId && { 'X-Canevif-Visit': linkId }),
      ...(scope && { 'X-Canevif-Visit-Scope': scope }),
      ...(projectionChannel && { 'X-Canevif-Visit-Projection-Channel': projectionChannel }),
      ...(check && { 'X-Canevif-Visit-Check': '1' }),
      ...(negotiateEditing && { 'X-Canevif-Visitor-Edits': '1' }),
      ...(projectionChannel && { 'X-Canevif-Visitor-Wide-Projection': '1' }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const error: { code?: unknown } | null = await response.json().catch(() => null);
    throw new VisitorRequestError(response.status, typeof error?.code === 'string' ? error.code : undefined,
      response.status === 429 ? retryAt(response.headers.get('Retry-After')) : undefined);
  }
  return response.json() as Promise<T>;
}
