import { frameHierarchyLimits } from './frame-hierarchy.mjs';
import { gridAreaLimit } from './grid-area-layout.mjs';
import { coordinate, identifier, invalid, requireRecord } from './validation.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

function record(value, keys) {
  const values = requireRecord(value);
  if (Object.keys(values).length !== keys.length || !keys.every(key => Object.hasOwn(values, key))) {
    throw invalid('Changement de disposition invalide.');
  }
  return values;
}

function size(value) {
  const result = coordinate(value, 1e6);
  if (result < 0) throw invalid('Dimension de zone invalide.');
  return result;
}

/**
 * `noteIds` donne l’ordre d’une grille ; il vaut `null` pour une zone libre. `notes` place tout le contenu : une grille garde sous
 * ses post-it les objets qu’elle ne range pas.
 */
function layoutState(raw) {
  const { x, y, w, h, parentId, noteIds, notes } = record(raw, ['x', 'y', 'w', 'h', 'parentId', 'noteIds', 'notes']);
  if (!Array.isArray(notes) || notes.length >= frameHierarchyLimits.members
    || noteIds !== null && (!Array.isArray(noteIds) || noteIds.length > gridAreaLimit)) {
    throw invalid('Contenu de zone invalide.');
  }
  const placements = notes.map(note => {
    const { id, x, y } = record(note, ['id', 'x', 'y']);
    return { id: identifier(id), x: coordinate(x), y: coordinate(y) };
  });
  const ids = new Set(placements.map(({ id }) => id));
  const order = noteIds?.map(identifier) ?? null;
  if (ids.size !== notes.length || order && (new Set(order).size !== order.length || order.some(id => !ids.has(id)))) {
    throw invalid('Contenu de zone invalide.');
  }
  if (order && parentId !== null) throw invalid('Une zone en grille n’appartient à aucune autre zone.');
  return { x: coordinate(x), y: coordinate(y), w: size(w), h: size(h), parentId: parentId === null ? null : identifier(parentId),
    noteIds: order, notes: placements };
}

/** Passage d’une zone libre en grille, ou l’inverse, sans changer son identité. */
export function areaLayoutInput(input) {
  const { id, draftScope, observedRevision, areaId, expected, next } =
    record(input, ['id', 'draftScope', 'observedRevision', 'areaId', 'expected', 'next']);
  if (typeof id !== 'string' || !uuid.test(id) || !Number.isSafeInteger(observedRevision) || observedRevision < 0) {
    throw invalid('Changement de disposition invalide.');
  }
  const before = layoutState(expected);
  const after = layoutState(next);
  const ids = new Set(before.notes.map(note => note.id));
  if ((before.noteIds === null) === (after.noteIds === null)
    || after.notes.length !== ids.size || after.notes.some(note => !ids.has(note.id))) {
    throw invalid('Changement de disposition invalide.');
  }
  return { id, draftScope: identifier(draftScope), observedRevision, areaId: identifier(areaId), expected: before, next: after };
}
