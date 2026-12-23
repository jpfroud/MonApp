import { getApiError, type BoardObject } from '../model';

export type PrivateNoteStyle = { w: number; h: number; color: string; round: boolean };
export type PrivateObjectType = 'text' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'pen';
/** Texte, forme ou trait : sa description, sans place ni taille. Les points se comptent depuis le coin de l’objet. */
export type PrivateObject = { type: PrivateObjectType } & Pick<BoardObject, 'points' | 'shape' | 'fill' | 'stroke' | 'color' | 'strokeWidth' | 'opacity' | 'fontSize' | 'fontWeight'
  | 'fontStyle' | 'textAlign' | 'textColor' | 'lineRoute' | 'linePattern' | 'lineStartArrow' | 'lineEndArrow'>;
/** Note de la personne connectée : elle seule en reçoit le texte et le style. Sans `object`, c’est un post-it. */
export type PrivateNote = PrivateNoteStyle & { id: string; x: number; y: number; text: string; object?: PrivateObject };
/** Note d’une autre personne : une place et une taille, rien d’autre. */
export type PrivateOutline = { x: number; y: number; w: number; h: number };
export type PrivateRoundOptions = { anonymous: boolean; allowOthersToClose: boolean; allowSelfReveal: boolean };
export type PrivateRound = PrivateRoundOptions & { id: string; initiatorId: string; startedAt: string };
export type PrivatePermissions = { canStart: boolean; canSubmit: boolean; canConfigure: boolean; canRevealOwn: boolean; canClose: boolean };
export type PrivateState = { round: PrivateRound | null; notes: PrivateNote[]; outlines: PrivateOutline[]; permissions: PrivatePermissions;
  /** Ce serveur garde aussi textes, formes et traits. */
  objects: boolean };
export type PrivateAction =
  | ({ action: 'start' } & PrivateRoundOptions)
  | { action: 'settings'; roundId: string; allowSelfReveal: boolean }
  | { action: 'save-note'; roundId: string; noteId: string; text: string; x: number; y: number;
    style?: PrivateNoteStyle; object?: PrivateObject & { w: number; h: number } }
  | { action: 'delete-note'; roundId: string; noteId: string }
  | { action: 'reveal-own' | 'close'; roundId: string };

export const privateNoteLimits = { text: 1_000, perPerson: 200, points: 700, minSide: 16, maxSide: 2_000 };
const plainStyle: PrivateNoteStyle = { w: 160, h: 160, color: '#fff1a5', round: false };

/** Ce qui part au serveur pour cette note. */
const hundredth = (value: number) => Math.round(value * 100) / 100;
export const writtenNote = ({ id, text, x, y, w, h, color, round, object }: PrivateNote) => ({ noteId: id, text, x, y,
  ...(object ? { object: { ...object, w, h, ...(object.points && { points: object.points.map(point => ({ x: hundredth(point.x), y: hundredth(point.y) })) }) } } : { style: { w, h, color, round } }) });

export class PrivateRequestError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message); }
}

export async function requestPrivateMode(boardId: string, accountId: string, signal: AbortSignal, action?: PrivateAction): Promise<PrivateState> {
  const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}/private-workshop`, {
    credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    headers: { 'X-MonApp-Account': accountId, ...(action && { 'Content-Type': 'application/json' }) },
    ...(action && { method: 'POST', body: JSON.stringify(action) }),
  });
  const data = await response.json().catch(() => null) as (Omit<PrivateState, 'notes' | 'outlines' | 'objects'>
    & { notes: (Omit<PrivateNote, keyof PrivateNoteStyle | 'object'> & { style?: PrivateNoteStyle; object?: PrivateObject & { w: number; h: number } })[]; objects?: boolean; outlines?: PrivateOutline[] }) | null;
  if (!response.ok) throw new PrivateRequestError(response.status, getApiError(data, 'L’action n’a pas pu être effectuée.'), (data as { code?: string } | null)?.code);
  if (!data?.permissions || !Array.isArray(data.notes)) throw new Error('Réponse du mode privé indisponible.');
  // Un serveur plus ancien ne décrit ni style ni contours.
  return { ...data, outlines: data.outlines ?? [], objects: Boolean(data.objects), notes: data.notes.map(({ style, object, ...note }) => {
    if (!object) return { ...plainStyle, ...style, ...note };
    const { w, h, ...kept } = object;
    return { ...plainStyle, ...note, w, h, object: kept };
  }) };
}
