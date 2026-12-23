import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { visitorCreationFields, visitorRemovalLimit } from '../../server/visitor-edit-fields.mjs';
import { boardAreaScene } from '../board-areas';
import { copyObjects } from '../clipboard';
import { connectionEndpoints, isConnectionLine } from '../connection-line';
import { areaMemberLimit, areaUpdates, createArea, frameContentSelection, joinAreas, releaseAreas } from '../frame-layout';
import { isGridArea } from '../grid-area';
import { lineEndPatch } from '../line-end';
import { mindMapBranchIds } from '../mind-map-tools/branch-layout';
import { applyBoardObjectPatch, type BoardObject, type Point } from '../model';
import { growText } from '../text-resize';
import { visitorEditLimit, visitorRefusal, type VisitorEdit, type VisitorPatch } from './edits';

type Formats = ReadonlyMap<string, BoardLabelTextFormat>;
export type VisitorGesture = { edits: VisitorEdit[]; notice?: string } | { refusal: string };
export type VisitorRemoval = VisitorGesture | { ask: { title: string; count: number; mixed: boolean } };

const update = (objectId: string, patch: VisitorPatch): VisitorEdit => ({ id: crypto.randomUUID(), kind: 'update', objectId, patch });
const remove = ({ id }: BoardObject): VisitorEdit => ({ id: crypto.randomUUID(), kind: 'delete', objectId: id });
const areas = (objects: readonly BoardObject[]) => boardAreaScene(objects, object => Boolean(object.locked));

// Un objet garde la même identité d’une lecture à l’autre tant qu’il ne change pas : le canevas s’y fie.
const closedViews = new WeakMap<BoardObject, BoardObject>();
/** Un objet fermé à l’invité se comporte comme un objet verrouillé : visible, sélectionnable, jamais déplacé ni modifié. */
export function visitorView(objects: readonly BoardObject[], editable: { has: (id: string) => boolean }) {
  return objects.map(object => {
    if (object.locked || editable.has(object.id)) return object;
    let view = closedViews.get(object);
    if (!view) closedViews.set(object, view = { ...object, locked: true });
    return view;
  });
}

/** Un objet nouveau appartient à la zone où il est posé ; une zone nouvelle prend ce qu’elle entoure. */
export function creationGesture(objects: readonly BoardObject[], created: readonly BoardObject[], formats?: Formats): VisitorGesture {
  const create = (object: BoardObject): VisitorEdit => {
    const format = formats?.get(object.id);
    return { id: crypto.randomUUID(), kind: 'create', object, ...(format && { format }) };
  };
  const [area] = created;
  if (created.length !== 1 || area.type !== 'frame' || area.gridArea) {
    return { edits: joinAreas(areas([...objects, ...created]), created).map(create) };
  }
  const { parentId, parents, crowded } = createArea(areas(objects), area);
  const content = areaUpdates(new Map(objects.map(object => [object.id, object])), parents);
  if (!content.ok) return { refusal: content.error.message };
  return { ...(crowded && { notice: `Une zone et son contenu réunissent jusqu’à ${areaMemberLimit} objets. Les autres restent sur le tableau.` }), edits: [create({ ...area, ...(parentId && { frameParentId: parentId }) }),
    ...content.operations.map(({ objectId, patch }) => update(objectId, patch))] };
}

/** Suppression d’une sélection. Une zone garnie demande quoi faire de son contenu ; un connecteur reste, détaché, là où il se trouve. */
export function removalGesture(objects: readonly BoardObject[], ids: readonly string[], content?: 'keep' | 'remove'): VisitorRemoval {
  const chosen = new Set(ids);
  let removed = objects.filter(object => chosen.has(object.id) && !object.locked);
  if (!removed.length) return { refusal: visitorRefusal('visitor_edit_protected') };
  // Un nœud de carte mentale part avec tous ses descendants.
  const branch = mindMapBranchIds(objects, removed.map(({ id }) => id));
  if (branch.size > removed.length) {
    removed = objects.filter(({ id }) => branch.has(id));
    if (removed.some(object => object.locked)) return { refusal: 'Cette branche contient un nœud verrouillé ou protégé.' };
  }
  const frames = new Set(removed.filter(({ type }) => type === 'frame').map(({ id }) => id));
  const released: VisitorEdit[] = [];
  if (objects.some(object => object.frameParentId && frames.has(object.frameParentId) && !removed.includes(object))) {
    if (!content) return { ask: { count: frames.size, mixed: removed.length > frames.size,
      title: frames.size === 1 ? objects.find(({ id }) => frames.has(id))?.text?.trim() ?? '' : '' } };
    if (content === 'keep') {
      const kept = releaseAreas(objects, frames);
      if (!kept.ok) return { refusal: kept.error.message };
      released.push(...kept.operations.map(({ objectId, patch }) => update(objectId, patch)));
      removed = removed.filter(({ id }) => frames.has(id));
    } else {
      removed = frameContentSelection(objects, removed.map(({ id }) => id));
      if (removed.some(object => object.locked)) return { refusal: 'Cette zone contient un objet verrouillé ou protégé.' };
    }
  }
  const gone = new Set(removed.map(({ id }) => id));
  const byId = new Map(objects.map(object => [object.id, object]));
  const detached: VisitorEdit[] = [];
  for (const line of objects) {
    if (gone.has(line.id) || !isConnectionLine(line)) continue;
    const loose = (['from', 'to'] as const).filter(edge => gone.has((edge === 'from' ? line.fromId : line.toId) ?? ''));
    if (!loose.length) continue;
    if (line.locked) return { refusal: visitorRefusal('visitor_edit_referenced') };
    const [from, to] = connectionEndpoints(line, byId);
    const patch: VisitorPatch = {};
    for (const edge of loose) {
      Object.assign(patch, lineEndPatch(applyBoardObjectPatch(line, patch), { edge, end: edge === 'from' ? from : to, fixed: edge === 'from' ? to : from }));
    }
    detached.push(update(line.id, patch));
  }
  const edits = [...released, ...detached, ...removed.map(remove)];
  return removed.length > visitorRemovalLimit || edits.length > visitorEditLimit
    ? { refusal: `Supprimez au plus ${visitorRemovalLimit} objets à la fois : au-delà, la suppression ne pourrait pas être annulée.` } : { edits };
}

const creatable = (object: BoardObject) => visitorCreationFields.has(object.type) && !isGridArea(object);

/** Copies prêtes à poser : une zone emporte son contenu, une fonction réservée aux membres reste sur l’original. */
export function copyGesture(objects: readonly BoardObject[], source: readonly BoardObject[], formats: Formats, point?: Point): VisitorGesture & { ids?: string[] } {
  if (!source.length) return { edits: [] };
  if (!source.every(creatable)) return { refusal: 'Cette sélection contient un objet que les visiteurs ne peuvent pas copier.' };
  if (source.length > visitorEditLimit) return { refusal: `Copiez au plus ${visitorEditLimit} objets à la fois.` };
  const plain = source.map(object => Object.fromEntries(Object.entries(object)
    .filter(([field, value]) => value != null && visitorCreationFields.get(object.type)?.has(field) || field === 'mindMapParentId')) as unknown as BoardObject);
  const copies = copyObjects(plain, point);
  // `copyObjects` réordonne les objets : l’original de chacun se retrouve par sa place dans la liste triée.
  const copiedIds = copies.map(({ id }) => id).sort();
  const originals = new Map(source.map(({ id }) => id).sort().map((id, index) => [copiedIds[index], id]));
  const copiedFormats = new Map(copies.flatMap(({ id }) => {
    const format = formats.get(originals.get(id) ?? '');
    return format ? [[id, format] as const] : [];
  }));
  const created = copies.map(({ locked, ...object }) => {
    void locked;
    return object as BoardObject;
  });
  const placed = creationGesture(objects, created, copiedFormats);
  return 'refusal' in placed ? placed : { ...placed, ids: created.map(({ id }) => id) };
}

/** La hauteur d’une zone de texte suit son contenu dans le geste qui le change, pour que tous la voient à la bonne taille. */
export function fittedEdits(edits: readonly VisitorEdit[], objects: readonly BoardObject[], formats: Formats,
  height: (object: BoardObject, format?: BoardLabelTextFormat | null) => number): VisitorEdit[] {
  const byId = new Map(objects.map(object => [object.id, object]));
  return edits.map(edit => {
    if (edit.kind === 'create') {
      const { object } = edit;
      if (object.type !== 'text' || !object.text) return edit;
      const h = height(object, edit.format);
      return Math.abs(h - object.h) > 1 ? { ...edit, object: { ...object, ...growText(object, h) } } : edit;
    }
    const object = edit.kind === 'delete' ? undefined : byId.get(edit.objectId);
    if (object?.type !== 'text' || edit.kind === 'delete') return edit;
    if (edit.kind === 'text') {
      const { text, format } = edit.after;
      if (!text || object.rotation) return edit;
      const h = height({ ...object, text }, format);
      return Math.abs(h - object.h) > 1 ? { ...edit, before: { ...edit.before, h: object.h }, after: { ...edit.after, h } } : edit;
    }
    const { patch } = edit;
    if (patch.h !== undefined || !(['text', 'fontSize', 'fontWeight', 'fontStyle', 'w'] as const).some(field => patch[field] !== undefined)) return edit;
    const next = applyBoardObjectPatch(object, patch);
    if (!next.text) return edit;
    const h = height(next, formats.get(object.id));
    return Math.abs(h - next.h) > 1 ? { ...edit, patch: { ...patch, ...growText(next, h) } } : edit;
  });
}
