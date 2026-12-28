import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { visitorCreationFields, visitorRemovalLimit } from '../../server/visitor-edit-fields.mjs';
import { boardAreaScene } from '../board-areas';
import { copyObjects } from '../clipboard';
import { connectionGeometry, isConnectionLine } from '../connection-line';
import { areaMemberLimit, areaUpdates, createArea, areaContentSelection, joinAreas, releaseAreas } from '../frame-layout';
import { isGridArea } from '../grid-area';
import { lineEndPatch } from '../line-end';
import { isMindMapNode, mindMapNodeSize, type MindMapNode, type MindMapRelation } from '../mind-map';
import { createMindMapBranch, mindMapBranchIds, placeMindMapBranch, resizeMindMapNode, sizedByText } from '../mind-map-tools/branch-layout';
import { applyBoardObjectPatch, type BoardObject, type Point } from '../model';
import { growText } from '../text-resize';
import { visitorEditLimit, visitorRefusal, type VisitorEdit, type VisitorPatch } from './edits';
import { t } from '../i18n/text.ts';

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

/** Un objet nouveau appartient à la zone où il est posé ; une zone nouvelle prend ce qu’elle entoure, sauf une zone doublée (`beside`), posée sans viser. */
export function creationGesture(objects: readonly BoardObject[], created: readonly BoardObject[], formats?: Formats, beside = false): VisitorGesture {
  const create = (object: BoardObject): VisitorEdit => {
    const format = formats?.get(object.id);
    return { id: crypto.randomUUID(), kind: 'create', object, ...(format && { format }) };
  };
  const [area] = created;
  if (beside || created.length !== 1 || area.type !== 'frame' || area.gridArea) {
    return { edits: joinAreas(areas([...objects, ...created]), created).map(create) };
  }
  const { parentId, parents, crowded } = createArea(areas(objects), area);
  const content = areaUpdates(new Map(objects.map(object => [object.id, object])), parents);
  if (!content.ok) return { refusal: content.error.message };
  return { ...(crowded && { notice: t('Une zone et son contenu réunissent jusqu’à {areaMemberLimit} objets. Les autres restent sur le tableau.', { areaMemberLimit }) }), edits: [create({ ...area, ...(parentId && { frameParentId: parentId }) }),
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
    if (removed.some(object => object.locked)) return { refusal: t('Cette branche contient un nœud verrouillé ou protégé.') };
  }
  const frames = new Set(removed.filter(({ type }) => type === 'frame').map(({ id }) => id));
  const released: VisitorEdit[] = [];
  // Une grille posée dans la zone, comme une colonne de planificateur, compte dans son contenu.
  const whole = frames.size ? areaContentSelection(objects, removed.map(({ id }) => id)) : removed;
  if (whole.length > removed.length) {
    if (!content) return { ask: { count: frames.size, mixed: removed.length > frames.size,
      title: frames.size === 1 ? objects.find(({ id }) => frames.has(id))?.text?.trim() ?? '' : '' } };
    if (content === 'keep') {
      const kept = releaseAreas(objects, frames);
      if (!kept.ok) return { refusal: kept.error.message };
      released.push(...kept.operations.map(({ objectId, patch }) => update(objectId, patch)));
      removed = removed.filter(({ id }) => frames.has(id));
    } else {
      removed = whole;
      if (removed.some(object => object.locked)) return { refusal: t('Cette zone contient un objet verrouillé ou protégé.') };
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
    const { start: from, end: to } = connectionGeometry(line, byId);
    const patch: VisitorPatch = {};
    for (const edge of loose) {
      Object.assign(patch, lineEndPatch(applyBoardObjectPatch(line, patch), { edge, end: edge === 'from' ? from : to, fixed: edge === 'from' ? to : from }));
    }
    detached.push(update(line.id, patch));
  }
  const edits = [...released, ...detached, ...removed.map(remove)];
  return removed.length > visitorRemovalLimit || edits.length > visitorEditLimit
    ? { refusal: t('Supprimez au plus {visitorRemovalLimit} objets à la fois : au-delà, la suppression ne pourrait pas être annulée.', { visitorRemovalLimit }) } : { edits };
}

export const creatable = (object: BoardObject) => visitorCreationFields.has(object.type) && !isGridArea(object);

/** Un objet réduit aux champs qu’un invité peut donner. */
export const visitorCopy = (object: BoardObject) => Object.fromEntries(Object.entries(object)
  .filter(([field, value]) => value != null && visitorCreationFields.get(object.type)?.has(field) || field === 'mindMapParentId')) as unknown as BoardObject;

/** Copies prêtes à poser : une zone emporte son contenu, une fonction réservée aux membres reste sur l’original. */
export function copyGesture(objects: readonly BoardObject[], source: readonly BoardObject[], formats: Formats, point?: Point, shift?: Point): VisitorGesture & { ids?: string[] } {
  if (!source.length) return { edits: [] };
  if (!source.every(creatable)) return { refusal: t('Cette sélection contient un objet que les visiteurs ne peuvent pas copier.') };
  if (source.length > visitorEditLimit) return { refusal: t('Copiez au plus {visitorEditLimit} objets à la fois.', { visitorEditLimit }) };
  const plain = source.map(visitorCopy);
  const copies = copyObjects(plain, point, { shift });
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
  const placed = creationGesture(objects, created, copiedFormats, Boolean(shift));
  return 'refusal' in placed ? placed : { ...placed, ids: created.map(({ id }) => id) };
}

const held = (node: MindMapNode) => Boolean(node.locked || node.groupId);

/** Un nœud neuf et, dans le même geste, les branches qu’il écarte. Si elles ne peuvent pas bouger, il prend la première place libre. */
export function branchGesture(objects: readonly BoardObject[], nodeId: string, relation: MindMapRelation,
  allowed: (edits: readonly VisitorEdit[]) => boolean): { id: string; gesture: VisitorGesture } | undefined {
  const id = crypto.randomUUID();
  // Une grille n’accepte rien d’un visiteur : le nœud resterait sur le tableau quand la carte glisse avec elle.
  const home = objects.find(object => object.id === nodeId)?.frameParentId;
  if (home && objects.some(object => object.id === home && isGridArea(object))) return { id, gesture: { refusal: visitorRefusal('visitor_edit_protected') } };
  const placed = placeMindMapBranch(id, objects, nodeId, relation, { fixed: held });
  if (!placed) return;
  const gesture = creationGesture(objects, [placed.node]);
  if ('refusal' in gesture || !placed.moves.size) return { id, gesture };
  const edits = [...gesture.edits, ...[...placed.moves].map(([moved, place]) => update(moved, place))];
  if (edits.length <= visitorEditLimit && allowed(edits)) return { id, gesture: { edits } };
  const alone = createMindMapBranch(id, objects, nodeId, relation);
  return alone ? { id, gesture: creationGesture(objects, [alone]) } : undefined;
}

type MeasureNode = (node: BoardObject, format: BoardLabelTextFormat | null | undefined, least: Pick<BoardObject, 'w' | 'h'>) => Pick<BoardObject, 'w' | 'h'>;

/** Le texte simple qu’un geste écrit seul dans un objet, avec celui qu’il remplace. */
function writtenText(edit: VisitorEdit, formats: Formats) {
  if (edit.kind === 'text') return edit.before.format || edit.after.format || edit.before.text === edit.after.text ? undefined
    : { before: edit.before.text, after: edit.after.text ?? '' };
  if (edit.kind !== 'update' || typeof edit.patch.text !== 'string' || Object.keys(edit.patch).length > 1 || formats.has(edit.objectId)) return;
  return { before: edit.expectedText, after: edit.patch.text };
}

/**
 * Le texte d’un nœud de carte mentale part avec la taille qu’il demande et les branches qu’elle écarte. Un texte mis en forme garde sa
 * propre commande, qui n’enregistre pas de taille.
 */
function fittedNodeText(edit: VisitorEdit, node: MindMapNode, objects: readonly BoardObject[], formats: Formats, measure: MeasureNode): VisitorEdit[] {
  const text = writtenText(edit, formats);
  if (!text || held(node)) return [edit];
  const least = sizedByText(node, measure(node, null, mindMapNodeSize)) ? mindMapNodeSize : node;
  const size = measure({ ...node, text: text.after }, null, least);
  const next = sizedByText(node, size) ? undefined : resizeMindMapNode(objects, node.id, size, held);
  if (!next || next.moves.size >= visitorEditLimit) return [edit];
  const written = { ...update(node.id, { ...next.box, text: text.after }), ...(text.before !== undefined && { expectedText: text.before }) } as VisitorEdit;
  return [written, ...[...next.moves].map(([moved, place]) => update(moved, place))];
}

/** La taille d’un texte ou d’un nœud suit son contenu dans le geste qui le change, pour que tous le voient à la bonne taille. */
export function fittedEdits(edits: readonly VisitorEdit[], objects: readonly BoardObject[], formats: Formats,
  height: (object: BoardObject, format?: BoardLabelTextFormat | null) => number, measureNode?: MeasureNode): VisitorEdit[] {
  const byId = new Map(objects.map(object => [object.id, object]));
  const [only] = edits;
  if (edits.length === 1 && only.kind !== 'create' && measureNode) {
    const node = byId.get(only.objectId);
    if (isMindMapNode(node)) return fittedNodeText(only, node, objects, formats, measureNode);
  }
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
