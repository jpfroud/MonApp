import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import type { BoardBackground } from './board-background';
import type { BoardNoteTextStyle, BoardObject, BoardView } from './model';

export interface VisitorNotePermission {
  id: string;
  createdRevision: number;
  textEditable: boolean;
  richTextWritable?: boolean;
}

export type VisitorNoteHistoryAction = 'undo' | 'redo';
export type VisitorBasicShapeType = 'rect' | 'ellipse';
export type VisitorShapeColor = 'fill' | 'stroke';
export type VisitorObjectType = 'text' | VisitorBasicShapeType;
export type VisitorNoteTextStyleChange = {
  [Field in keyof BoardNoteTextStyle]-?: { field: Field; before: NonNullable<BoardNoteTextStyle[Field]> | null;
    after: NonNullable<BoardNoteTextStyle[Field]> | (Field extends 'fontSize' ? null : never) };
}[keyof BoardNoteTextStyle];
export type VisitorSnapshotRead = { scope: string | undefined; connectionEpoch?: symbol; sequence: number };

export interface VisitorSnapshot {
  version: string;
  linkId: string;
  expiresAt: string;
  board: { id: string; name: string; background?: BoardBackground };
  startView: BoardView | null;
  revision: number;
  objects: BoardObject[];
  textFormats?: { objectId: string; format: BoardLabelTextFormat }[];
  role?: 'contribute';
  contribution?: {
    writable: boolean;
    notes: VisitorNotePermission[];
    history?: Record<VisitorNoteHistoryAction, string | null>;
    noteColor?: true;
    noteResize?: true;
    noteTextStyle?: true;
    noteRichText?: true;
    freeText?: {
      objects: VisitorNotePermission[];
      history: Record<VisitorNoteHistoryAction, boolean>;
    };
    basicShapes?: {
      objects: { id: string; type: VisitorBasicShapeType; createdRevision: number }[];
      history: Record<VisitorNoteHistoryAction, VisitorBasicShapeType | null>;
    };
    shapeColors?: { history: Record<VisitorNoteHistoryAction, VisitorShapeColor | null> };
  };
}

export interface UnchangedVisitorSnapshot { unchanged: true; version: string; expiresAt: string; linkId: string }
export const passphraseRequiredCode = 'visitor_passphrase_required';

export class VisitorRequestError extends Error {
  constructor(readonly status: number, readonly code?: string) { super(`Visitor request ${status}`); }
}

export async function visitorRequest<T>(path: string, method = 'GET', body?: object, signal?: AbortSignal,
  linkId?: string, scope?: string): Promise<T> {
  const negotiateEditing = method === 'POST' && path === '/notes'
    || method === 'GET' && (path === '/board' || path.startsWith('/board?'));
  const response = await fetch(`/api/visitors${path}`, {
    method, signal, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(linkId && { 'X-MonApp-Visit': linkId }),
      ...(scope && { 'X-MonApp-Visit-Scope': scope }),
      ...(negotiateEditing && {
        'X-MonApp-Visitor-Free-Text': '1', 'X-MonApp-Visitor-Basic-Shapes': '1', 'X-MonApp-Visitor-Shape-Colors': '1',
      }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const error: { code?: unknown } | null = await response.json().catch(() => null);
    throw new VisitorRequestError(response.status, typeof error?.code === 'string' ? error.code : undefined);
  }
  return response.json() as Promise<T>;
}
