import { boardObjectInput, detachVideoAttachment, stripCardAssignee } from '../server/validation.mjs';
import { normalizeMindMapArchive } from '../server/mind-map.mjs';
import { validateFrameHierarchyArchive } from '../server/frame-hierarchy.mjs';
import { validateCardDependencyArchive } from '../server/card-dependencies.mjs';
import { canBePrototypeHotspot } from '../server/prototype-targets.mjs';
import { detachCardMirror, isCardMirror, isPlanningCard } from './card-mirrors.ts';
import type { BoardObject, Point } from './model';

const format = 'application/x-monapp-selection';
const prefix = 'MonApp/1\n';
const windowsPrefix = 'MonApp/1\r\n';
const lengthLimit = 8 * 1024 * 1024;
const objectLimit = 200;

function objectCenter(object: BoardObject): Point {
  return { x: object.x + object.w / 2, y: object.y + object.h / 2 };
}

function detachUncopiedTargets(object: BoardObject, selected: ReadonlySet<string>, frames: ReadonlySet<string>): BoardObject {
  if (object.prototypeTargetId != null && !canBePrototypeHotspot(object)) throw new Error('Interaction de prototype invalide dans la sélection.');
  const parentOutside = object.frameParentId != null && !selected.has(object.frameParentId);
  const targetOutside = object.prototypeTargetId != null && !frames.has(object.prototypeTargetId);
  if (!parentOutside && !targetOutside) return object;
  return { ...object, ...(parentOutside && { frameParentId: null }), ...(targetOutside && { prototypeTargetId: null }) };
}

export function detachExternalLinks(selection: BoardObject[], byId: (id: string) => BoardObject | undefined) {
  const selected = new Set(selection.map(object => object.id));
  const frames = new Set(selection.filter(object => object.type === 'frame').map(object => object.id));
  return selection.map(original => {
    const object = detachUncopiedTargets(original, selected, frames);
    if (isCardMirror(object) && !selected.has(object.cardMirrorOf)) {
      const independent = detachCardMirror(object, { get: byId });
      if (!independent) throw new Error('La carte source de cette sélection est introuvable.');
      return independent;
    }
    if (object.mindMapParentId && !selected.has(object.mindMapParentId)) return { ...object, mindMapParentId: null };
    const { fromId, toId, cardDependency, ...fields } = object;
    if ((!fromId && !toId) || !['line', 'arrow', 'connector'].includes(object.type)) return object;
    const from = fromId && byId(fromId);
    const to = toId && byId(toId);
    const [first, second] = object.points ?? [];
    const start = from ? objectCenter(from) : { x: object.x + (first?.x ?? 0), y: object.y + (first?.y ?? 0) };
    const end = to ? objectCenter(to) : { x: object.x + (second?.x ?? object.w), y: object.y + (second?.y ?? object.h) };
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    return {
      ...fields, x, y, w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y),
      points: [{ x: start.x - x, y: start.y - y }, { x: end.x - x, y: end.y - y }],
      ...(fromId && selected.has(fromId) ? { fromId } : {}),
      ...(toId && selected.has(toId) ? { toId } : {}),
      ...(cardDependency && from && to && isPlanningCard(from) && isPlanningCard(to) && selected.has(from.id) && selected.has(to.id) ? { cardDependency } : {}),
    };
  });
}

function withinObjectLimit(count: number) {
  if (count > objectLimit) throw new Error(`Sélectionnez au maximum ${objectLimit} objets à la fois.`);
}

function normalizeSelectionLinks(objects: BoardObject[]): BoardObject[] {
  const selected = new Set(objects.map(object => object.id));
  if (selected.size !== objects.length) throw new Error('La sélection contient des identifiants en double.');
  if (objects.some(isCardMirror)) {
    const sources = new Set(objects.filter(isPlanningCard).map(object => object.id));
    if (objects.some(object => isCardMirror(object) && !sources.has(object.cardMirrorOf))) {
      throw new Error('La sélection doit contenir les cartes sources de ses représentations synchronisées.');
    }
  }
  if (!objects.some(object => object.frameParentId != null || object.prototypeTargetId != null || isCardMirror(object))) return objects;
  const frames = new Set(objects.filter(object => object.type === 'frame').map(object => object.id));
  const detached = objects.map(object => detachUncopiedTargets(object, selected, frames));
  validateFrameHierarchyArchive(detached);
  return detached;
}

function orderClipboardParents(objects: BoardObject[]): BoardObject[] {
  if (!objects.some(object => object.frameParentId != null || object.prototypeTargetId != null || isCardMirror(object))) return objects;
  const byId = new Map(objects.map(object => [object.id, object]));
  const emitted = new Set<string>();
  const ordered: BoardObject[] = [];
  function place(object: BoardObject) {
    if (emitted.has(object.id)) return;
    emitted.add(object.id);
    // Prototype targets and frame parents may be different screens; both must already exist.
    for (const id of [object.frameParentId, object.mindMapParentId, object.prototypeTargetId, object.cardMirrorOf]) {
      const parent = id != null ? byId.get(id) : undefined;
      if (parent) place(parent);
    }
    ordered.push(object);
  }
  for (const object of objects) place(object);
  return ordered;
}

export function writeSelection(data: DataTransfer, selection: BoardObject[]) {
  withinObjectLimit(selection.length);
  const objects = normalizeSelectionLinks(selection.map(object => detachVideoAttachment(boardObjectInput(stripCardAssignee(object)))));
  const encoded = prefix + JSON.stringify(objects);
  if (encoded.length > lengthLimit) throw new Error('La sélection dépasse la taille disponible dans le presse-papiers.');
  // The text representation allows browser engines to pass the selection between tabs.
  data.setData('text/plain', encoded);
  data.setData(format, encoded);
}

export function readSelection(data: DataTransfer, text: string): BoardObject[] | undefined {
  const encoded = data.getData(format) || text;
  const header = encoded.startsWith(windowsPrefix) ? windowsPrefix : prefix;
  if (!encoded.startsWith(header)) return undefined;
  if (encoded.length > lengthLimit) throw new Error('Le contenu du presse-papiers est trop volumineux.');
  let input: unknown;
  try { input = JSON.parse(encoded.slice(header.length)); }
  catch { throw new Error('Sélection Canevif illisible.'); }
  if (!Array.isArray(input) || !input.length) throw new Error('Sélection Canevif vide ou invalide.');
  withinObjectLimit(input.length);
  return normalizeSelectionLinks(input.map(object => detachVideoAttachment(boardObjectInput(stripCardAssignee(object)))));
}

export function copyObjects(selection: BoardObject[], point?: Point, { restoreExternalFrameParents = false } = {}): BoardObject[] {
  withinObjectLimit(selection.length);
  if (!selection.length) return [];
  const ranked = [...normalizeMindMapArchive(normalizeSelectionLinks(selection), { parentsFirst: true })]
    .sort((left, right) => Number(Boolean(left.cardDependency)) - Number(Boolean(right.cardDependency)));
  const ordered = orderClipboardParents(ranked);
  // Parallel connector lanes use the relative order of both connector and anchor IDs.
  const originalIds = selection.map(object => object.id).sort();
  const replacementIds = originalIds.map(() => crypto.randomUUID()).sort();
  const ids = new Map(originalIds.map((id, index) => [id, replacementIds[index]]));
  const originalFrameParents = restoreExternalFrameParents
    ? new Map(selection.map(object => [object.id, object.frameParentId])) : undefined;
  const cards = new Set(selection.filter(isPlanningCard).map(object => object.id));
  const groups = new Map<string, string>();
  const left = Math.min(...selection.map(object => object.x));
  const right = Math.max(...selection.map(object => object.x + object.w));
  const top = Math.min(...selection.map(object => object.y));
  const bottom = Math.max(...selection.map(object => object.y + object.h));
  const dx = point ? point.x - (left + right) / 2 : 28;
  const dy = point ? point.y - (top + bottom) / 2 : 28;
  const copies = ordered.map(({ fromId, toId, cardDependency, cardMirrorOf, groupId, mindMapParentId, frameParentId, prototypeTargetId, ...object }) => {
    const from = fromId ? ids.get(fromId) : undefined;
    const to = toId ? ids.get(toId) : undefined;
    const originalParent = originalFrameParents?.get(object.id);
    const parent = frameParentId ? ids.get(frameParentId) ?? null : originalParent ?? frameParentId;
    if (groupId && !groups.has(groupId)) groups.set(groupId, crypto.randomUUID());
    return boardObjectInput({
      ...stripCardAssignee(object), id: ids.get(object.id), x: object.x + dx, y: object.y + dy, locked: false,
      ...(from ? { fromId: from } : {}), ...(to ? { toId: to } : {}),
      ...(cardDependency && from && to && fromId && toId && cards.has(fromId) && cards.has(toId) ? { cardDependency } : {}),
      ...(cardMirrorOf ? { cardMirrorOf: ids.get(cardMirrorOf) } : {}),
      ...(groupId ? { groupId: groups.get(groupId) } : {}),
      ...(mindMapParentId !== undefined ? { mindMapParentId: mindMapParentId ? ids.get(mindMapParentId) ?? null : null } : {}),
      ...(parent !== undefined ? { frameParentId: parent } : {}),
      ...(prototypeTargetId !== undefined ? { prototypeTargetId: prototypeTargetId ? ids.get(prototypeTargetId) ?? null : null } : {}),
    });
  });
  validateCardDependencyArchive(copies);
  return copies;
}
