import { carriedTagColors } from '../server/board-tag-rules.mjs';
import type { BoardObject } from './model';
import type { VisitorSnapshot } from './visitor-board-api';

type History<Value> = { undo: Value; redo: Value };

export interface VisitorProjectionDelta {
  fromRevision: number;
  revision: number;
  version: string;
  objects: BoardObject[];
  history: History<string | null>;
  editsHistory?: History<string | null>;
  ack: string;
}

/**
 * Mise à jour étendue : chaque objet touché y est tel que la lecture complète le donnerait, avec son format, son surlignage et son droit.
 * Ce qu’elle ne dit pas d’un objet touché n’existe plus : un format retiré, un droit perdu.
 */
interface WideProjectionDelta extends VisitorProjectionDelta {
  wide: true;
  created: string[];
  removed: string[];
  textFormats: NonNullable<VisitorSnapshot['textFormats']>;
  textHighlights: NonNullable<VisitorSnapshot['textHighlights']>;
  notes?: NonNullable<VisitorSnapshot['contribution']>['notes'];
  editable?: [id: string, createdRevision: number][];
  linkedTexts?: string[];
}
const wideLimit = 512;

export function projectionToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function revision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function pair(value: unknown, valid: (entry: unknown) => boolean) {
  return record(value) && Object.keys(value).length === 2 && valid(value.undo) && valid(value.redo);
}

const historyHead = (value: unknown) => value === null || typeof value === 'string' && value.length > 0;

export function visitorProjectionDelta(input: unknown): input is VisitorProjectionDelta {
  if (!record(input)) return false;
  const { fromRevision, revision: to, version, objects, history, editsHistory, ack } = input;
  if (input.wide === true) return wideProjectionDelta(input);
  return revision(fromRevision) && revision(to) && to > fromRevision && to - fromRevision <= 128
    && projectionToken(version) && projectionToken(ack) && Array.isArray(objects) && objects.length > 0 && objects.length <= 128
    && objects.every(object => record(object) && typeof object.id === 'string' && ['sticky', 'text', 'rect', 'ellipse'].includes(String(object.type))
      && [object.x, object.y, object.w, object.h].every(value => typeof value === 'number' && Number.isFinite(value)))
    && pair(history, historyHead) && (editsHistory === undefined || pair(editsHistory, historyHead));
}

const identifiers = (value: unknown): value is string[] => Array.isArray(value) && value.length <= wideLimit && value.every(id => typeof id === 'string');
const labelled = (value: unknown, field: string) => Array.isArray(value) && value.length <= wideLimit
  && value.every(entry => record(entry) && typeof entry.objectId === 'string' && Boolean(entry[field]));

function wideProjectionDelta(input: Record<string, unknown>) {
  const { fromRevision, revision: to, version, objects, history, editsHistory, ack, created, removed, textFormats, textHighlights, notes, editable, linkedTexts } = input;
  return revision(fromRevision) && revision(to) && to > fromRevision && to - fromRevision <= wideLimit
    && projectionToken(version) && projectionToken(ack) && Array.isArray(objects) && objects.length <= wideLimit
    && objects.every(object => record(object) && typeof object.id === 'string' && typeof object.type === 'string'
      && [object.x, object.y, object.w, object.h].every(value => typeof value === 'number' && Number.isFinite(value)))
    && pair(history, historyHead) && (editsHistory === undefined || pair(editsHistory, historyHead))
    && identifiers(created) && identifiers(removed) && labelled(textFormats, 'format') && labelled(textHighlights, 'marks')
    && (notes === undefined || Array.isArray(notes) && notes.length <= wideLimit
      && notes.every(note => record(note) && typeof note.id === 'string' && Number.isSafeInteger(note.createdRevision) && typeof note.textEditable === 'boolean'))
    && (editable === undefined || Array.isArray(editable) && editable.every(entry => Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && Number.isSafeInteger(entry[1])))
    && (linkedTexts === undefined || identifiers(linkedTexts));
}

function applyWideProjection(snapshot: VisitorSnapshot, delta: WideProjectionDelta): VisitorSnapshot | undefined {
  const { contribution } = snapshot;
  const replacements = new Map(delta.objects.map(object => [object.id, object]));
  if (replacements.size !== delta.objects.length) return;
  // Un objet recréé sous le même identifiant quitte son ancienne place et se range parmi les derniers.
  const [created, gone] = [new Set(delta.created), new Set([...delta.removed, ...delta.created])];
  const objects = snapshot.objects.flatMap(object => {
    if (gone.has(object.id)) return [];
    const replacement = replacements.get(object.id);
    replacements.delete(object.id);
    return [replacement ?? object];
  });
  const arrivals = [...replacements.values()];
  // Un objet ancien que la page ne connaît pas : elle a manqué quelque chose.
  if (arrivals.some(({ id }) => !created.has(id))) return;
  const touched = new Set([...delta.removed, ...delta.objects.map(({ id }) => id)]);
  const kept = <Entry extends { objectId: string }>(before: Entry[] | undefined, next: Entry[]) => {
    const entries = [...(before ?? []).filter(({ objectId }) => !touched.has(objectId)), ...next];
    return entries.length ? entries : undefined;
  };
  const { textFormats: formats, textHighlights: highlights, tagColors: colors, ...scene } = snapshot;
  const [textFormats, textHighlights] = [kept(formats, delta.textFormats), kept(highlights, delta.textHighlights)];
  if (arrivals.length) objects.push(...arrivals);
  // La couleur d’une étiquette part avec le dernier post-it qui la porte.
  const carried = colors && carriedTagColors(colors, objects);
  const tagColors = carried?.length === colors?.length ? colors : carried;
  const next: VisitorSnapshot = { ...scene, version: delta.version, revision: delta.revision, objects, ...(tagColors?.length && { tagColors }),
    ...(textFormats && { textFormats }), ...(textHighlights && { textHighlights }) };
  if (!contribution) return next;
  const { edits } = contribution;
  if (!edits || !delta.editsHistory || !delta.notes || !delta.editable || !delta.linkedTexts) return;
  const { linkedTexts: linked, ...permission } = edits;
  const before = new Map(edits.objects);
  const same = delta.editable.length === [...touched].filter(id => before.has(id)).length && delta.editable.every(([id, generation]) => before.get(id) === generation);
  const linkedTexts = [...(linked ?? []).filter(id => !touched.has(id)), ...delta.linkedTexts];
  return { ...next, contribution: { ...contribution, history: delta.history,
    notes: [...contribution.notes.filter(({ id }) => !touched.has(id)), ...delta.notes], edits: { ...permission, history: delta.editsHistory,
    // La même liste tant qu’aucun droit ne change : la page ne refait pas ses calculs à chaque déplacement.
    objects: same ? edits.objects : [...edits.objects.filter(([id]) => !touched.has(id)), ...delta.editable],
    ...(linkedTexts.length && { linkedTexts: linked && linked.length === linkedTexts.length && linkedTexts.every((id, index) => id === linked[index]) ? linked : linkedTexts }) } } };
}

export function applyVisitorProjection(snapshot: VisitorSnapshot, delta: VisitorProjectionDelta | WideProjectionDelta): VisitorSnapshot | undefined {
  const { contribution } = snapshot;
  if (snapshot.revision !== delta.fromRevision || Boolean(contribution?.edits) !== Boolean(delta.editsHistory)) return;
  if ('wide' in delta) return applyWideProjection(snapshot, delta);
  const replacements = new Map(delta.objects.map(object => [object.id, object]));
  if (replacements.size !== delta.objects.length) return;
  let valid = true;
  const objects = snapshot.objects.map(object => {
    const replacement = replacements.get(object.id);
    if (!replacement) return object;
    replacements.delete(object.id);
    if (replacement.type !== object.type) valid = false;
    return replacement;
  });
  if (!valid || replacements.size) return;
  return { ...snapshot, version: delta.version, revision: delta.revision, objects, ...(contribution && { contribution: { ...contribution, history: delta.history,
    ...(contribution.edits && delta.editsHistory && { edits: { ...contribution.edits, history: delta.editsHistory } }) } }) };
}
