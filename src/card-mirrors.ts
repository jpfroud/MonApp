import type { BoardObject } from './model';

type MirrorCandidate = { type: string; readonly cardMirrorOf?: string };
type MirrorReference = { type: 'card'; readonly cardMirrorOf: string };
type CanonicalCard = { type: 'card'; readonly cardMirrorOf?: never };

export type CardMirror = BoardObject & MirrorReference;
export type PlanningCard = BoardObject & CanonicalCard;

export const mirroredCardFields = ['text', 'cardDescription', 'cardEstimate', 'cardStatus', 'cardPriority', 'cardStartDate', 'cardDueDate', 'cardAssigneeId'] as const;
type CardLookup = Pick<ReadonlyMap<string, BoardObject>, 'get'>;
const materialized = new WeakMap<CardMirror, { source: PlanningCard | undefined; object: CardMirror }>();

export function isCardMirror<T extends MirrorCandidate>(object: T | null | undefined): object is T & MirrorReference {
  return object?.type === 'card' && typeof object.cardMirrorOf === 'string';
}

export function isPlanningCard<T extends MirrorCandidate>(object: T | null | undefined): object is T & CanonicalCard {
  return object?.type === 'card' && object.cardMirrorOf === undefined;
}

export function cardMirrorSource(mirror: CardMirror, objects: CardLookup): PlanningCard | undefined {
  const source = objects.get(mirror.cardMirrorOf);
  return isPlanningCard(source) ? source : undefined;
}

function copyField<K extends typeof mirroredCardFields[number]>(object: BoardObject, source: PlanningCard | undefined, key: K) {
  const value = source?.[key];
  if (value === undefined) delete object[key];
  else object[key] = value;
}

/** Resolves display content against the current board. Persist and send the unprojected object. */
export function resolveCardMirror(object: BoardObject, objects: CardLookup): BoardObject {
  if (!isCardMirror(object)) return object;
  const source = cardMirrorSource(object, objects);
  const cached = materialized.get(object);
  if (cached) {
    if (cached.source === source) return cached.object;
    if (cached.source && source && !cardMirrorContentChanged(cached.source, source)) {
      cached.source = source;
      return cached.object;
    }
  }
  const projection = { ...object };
  for (const key of mirroredCardFields) copyField(projection, source, key);
  materialized.set(object, { source, object: projection });
  return projection;
}

export function detachCardMirror(object: BoardObject, objects: CardLookup): BoardObject | null {
  if (!isCardMirror(object)) return object;
  const source = cardMirrorSource(object, objects);
  if (!source) return null;
  const { cardMirrorOf, cardAssigneeId, ...independent } = object;
  for (const key of mirroredCardFields) if (key !== 'cardAssigneeId') copyField(independent, source, key);
  return independent;
}

export function cardMirrorContentChanged(before: BoardObject, after: BoardObject): boolean {
  return mirroredCardFields.some(field => before[field] !== after[field]);
}
