import { getApiError, type BoardObject } from '../model';
import { t } from '../i18n/text.ts';

export type PrivateNoteStyle = { w: number; h: number; color: string; round: boolean };
export type PrivateObjectType = 'text' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'pen' | 'image' | 'table';
/** Texte, forme ou trait : sa description, sans place ni taille. Les points se comptent depuis le coin de l’objet. */
export type PrivateObject = { type: PrivateObjectType } & Pick<BoardObject, 'points' | 'shape' | 'fill' | 'stroke' | 'color' | 'strokeWidth' | 'opacity' | 'fontSize' | 'fontWeight'
  | 'fontStyle' | 'textAlign' | 'textColor' | 'lineRoute' | 'linePattern' | 'lineStartArrow' | 'lineEndArrow' | 'url' | 'imageAlt' | 'text' | 'rotation' | 'turned'>
  /** Empreinte d’un contenu rangé à part par le serveur : image ou tableau. */
  & { content?: string };
/** Note de la personne connectée : elle seule en reçoit le texte et le style. Sans `object`, c’est un post-it. */
export type PrivateNote = PrivateNoteStyle & { id: string; x: number; y: number; text: string; object?: PrivateObject };
/** Note d’une autre personne : une place et une taille, rien d’autre. */
export type PrivateOutline = { x: number; y: number; w: number; h: number };
export type PrivateRoundOptions = { anonymous: boolean; allowOthersToClose: boolean; allowSelfReveal: boolean };
export type PrivateRound = PrivateRoundOptions & { id: string; initiatorId: string; startedAt: string };
export type PrivatePermissions = { canStart: boolean; canSubmit: boolean; canConfigure: boolean; canRevealOwn: boolean; canClose: boolean };
export type PrivateState = { round: PrivateRound | null; notes: PrivateNote[]; outlines: PrivateOutline[]; permissions: PrivatePermissions;
  /** Ce serveur garde aussi textes, formes et traits. */
  objects: boolean;
  /** Et images et tableaux. */
  contents: boolean;
  /** Objets qu’un même envoi peut porter ; un seul face à un serveur plus ancien. */
  batch: number };
type WrittenNote = { noteId: string; text: string; x: number; y: number; style?: PrivateNoteStyle; object?: PrivateObject & { w: number; h: number } };
export type PrivateAction =
  | ({ action: 'start' } & PrivateRoundOptions)
  | { action: 'settings'; roundId: string; allowSelfReveal: boolean }
  | { action: 'save-note'; roundId: string } & WrittenNote
  | { action: 'save-notes'; roundId: string; notes: WrittenNote[] }
  | { action: 'delete-note'; roundId: string; noteId: string }
  | { action: 'reveal-own' | 'close'; roundId: string };

export const privateNoteLimits = { text: 1_000, perPerson: 200, points: 700, minSide: 16, maxSide: 2_000 };
const plainStyle: PrivateNoteStyle = { w: 160, h: 160, color: '#fff1a5', round: false };

/** Ce qui part au serveur pour cette note. */
const hundredth = (value: number) => Math.round(value * 100) / 100;
/** Image ou tableau : le serveur en range le contenu à part, et ne le redonne qu’à la demande. */
export const holdsContent = (note: PrivateNote) => note.object?.type === 'image' || note.object?.type === 'table';
/** `known` : empreinte du contenu déjà rangé sous cette note. Une place ou une taille qui change ne le renvoie pas. */
function writtenContent({ id, x, y, w, h, object }: PrivateNote, known?: string) {
  const { type, content, ...fields } = object!;
  return { noteId: id, text: '', x, y, object: content !== undefined && content === known ? { type, w, h, content } : { type, ...fields, w, h } };
}
export const writtenNote = (note: PrivateNote, known?: string) => holdsContent(note) ? writtenContent(note, known) : writtenPlain(note);
const writtenPlain = ({ id, text, x, y, w, h, color, round, object }: PrivateNote) => ({ noteId: id, text, x, y,
  ...(object ? { object: { ...object, w, h, ...(object.points && { points: object.points.map(point => ({ x: hundredth(point.x), y: hundredth(point.y) })) }) } } : { style: { w, h, color, round } }) });

/** Une série tient dans un envoi ordinaire, sans passer par celui des images. */
const seriesBytes = 28_000;
/** Début de cette suite de notes qui part en un seul envoi. */
export function writtenSeries(notes: readonly PrivateNote[], limit: number) {
  const series: WrittenNote[] = [];
  let bytes = 0;
  for (const note of notes) {
    const written = writtenPlain(note);
    bytes += new TextEncoder().encode(JSON.stringify(written)).byteLength + 1;
    if (series.length === limit || series.length && bytes > seriesBytes) break;
    series.push(written);
  }
  return series;
}

export class PrivateRequestError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message); }
}

export async function requestPrivateMode(boardId: string, accountId: string, signal: AbortSignal, action?: PrivateAction): Promise<PrivateState> {
  const body = action && JSON.stringify(action);
  // Une image met plus de temps à partir qu’un post-it, et une manche pleine d’images à paraître.
  const patience = body && (body.length > 32_000 || ['close', 'reveal-own'].includes(action.action)) ? 60_000 : 8_000;
  const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}/private-workshop`, {
    credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(patience)]),
    headers: { 'X-Canevif-Account': accountId, ...(action && { 'Content-Type': 'application/json' }) },
    ...(action && { method: 'POST', body }),
  });
  const data = await response.json().catch(() => null) as (Omit<PrivateState, 'notes' | 'outlines' | 'objects' | 'contents' | 'batch'>
    & { notes: (Omit<PrivateNote, keyof PrivateNoteStyle | 'object'> & { style?: PrivateNoteStyle; object?: PrivateObject & { w: number; h: number } })[]; objects?: boolean; contents?: boolean; batch?: number; outlines?: PrivateOutline[] }) | null;
  if (!response.ok) throw new PrivateRequestError(response.status, getApiError(data, t('L’action n’a pas pu être effectuée.')), (data as { code?: string } | null)?.code);
  if (!data?.permissions || !Array.isArray(data.notes)) throw new Error(t('Réponse du mode privé indisponible.'));
  // Un serveur plus ancien ne décrit ni style ni contours.
  return { ...data, outlines: data.outlines ?? [], objects: Boolean(data.objects), contents: Boolean(data.contents), batch: data.batch ?? 1, notes: data.notes.map(({ style, object, ...note }) => {
    if (!object) return { ...plainStyle, ...style, ...note };
    const { w, h, ...kept } = object;
    return { ...plainStyle, ...note, w, h, object: kept };
  }) };
}

/** Contenu d’une image ou d’un tableau de cette personne, que l’état périodique ne redonne pas. */
export async function requestPrivateContent(boardId: string, accountId: string, noteId: string, signal: AbortSignal): Promise<{ content: string; object: PrivateObject }> {
  const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}/private-workshop/${encodeURIComponent(noteId)}`, {
    credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]), headers: { 'X-Canevif-Account': accountId } });
  const data = await response.json().catch(() => null) as { content: string; object: PrivateObject } | null;
  if (!response.ok || !data?.object) throw new PrivateRequestError(response.status, getApiError(data, t('Ce contenu privé n’a pas pu être relu.')), (data as { code?: string } | null)?.code);
  return data;
}
