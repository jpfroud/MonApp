import { gridAreaLimit } from './grid-area-store.mjs';
import { stickyTagLabel, stickyTagLimit } from './sticky-tags.mjs';
import { boardObjectInput, coordinate, identifier, invalid, requireRecord } from './validation.mjs';

export const gridAreaRequestLimit = 256 * 1024;

const gridNoteAppearanceFields = [
  'color', 'fill', 'stroke', 'strokeWidth', 'shape', 'textColor', 'fontWeight', 'fontStyle', 'textAlign', 'fontSize',
];

export function gridNoteAppearance(object) {
  return Object.fromEntries(gridNoteAppearanceFields.flatMap(key => {
    const value = object[key];
    return value !== undefined && (key !== 'shape' || value === 'ellipse' || value === 'rounded-rectangle')
      ? [[key, value]] : [];
  }));
}

export function needsGridNoteAppearance(object) {
  return Object.keys(gridNoteAppearance(object)).some(key => key !== 'color' && (key !== 'shape' || object.shape !== 'ellipse' || object.w !== object.h));
}

function record(value, required, optional = []) {
  const values = requireRecord(value);
  if (!required.every(key => Object.hasOwn(values, key)) || Object.keys(values).some(key => !required.includes(key) && !optional.includes(key))) {
    throw invalid('Modifications de la zone en grille invalides.');
  }
  return values;
}

function revision(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw invalid('Révision de zone invalide.');
  return value;
}

function requestId(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(value)) {
    throw invalid('Identifiant d’action de zone invalide.');
  }
  return value;
}

function size(value) {
  const result = coordinate(value, 1e6);
  if (result < 0) throw invalid('Dimension de zone invalide.');
  return result;
}

function tagList(value) {
  if (!Array.isArray(value) || value.length > stickyTagLimit) throw invalid('Étiquettes du post-it invalides.');
  return value.map(tag => {
    const label = stickyTagLabel(tag, true);
    if (!label) throw invalid('Étiquettes du post-it invalides.');
    return label;
  });
}

const parentId = value => value === null ? null : identifier(value);

function areaState(raw, expected) {
  if (raw === null) return null;
  const { x, y, w, h, text, noteIds } = record(raw, expected ? ['x', 'y', 'w', 'h', 'text', 'noteIds'] : ['x', 'y', 'w', 'text', 'noteIds']);
  if (typeof text !== 'string' || text.length > 8192 || !Array.isArray(noteIds) || noteIds.length > gridAreaLimit) {
    throw invalid('Titre ou contenu de zone invalide.');
  }
  const ids = noteIds.map(identifier);
  if (new Set(ids).size !== ids.length) throw invalid('Un post-it apparaît plusieurs fois dans la zone.');
  return { x: coordinate(x), y: coordinate(y), w: size(w), ...(expected && { h: size(h) }), text, noteIds: ids };
}

export function gridAreaPlanInput(input) {
  const { id, draftScope, observedRevision, areas, notes } = record(input, ['id', 'draftScope', 'observedRevision', 'areas', 'notes']);
  if (!Array.isArray(areas) || areas.length < 1 || areas.length > 2
    || !Array.isArray(notes) || notes.length > 2 * gridAreaLimit) {
    throw invalid('Action de zone en grille invalide.');
  }
  const areaIds = new Set();
  const priorNotes = new Map();
  const nextNotes = new Map();
  const normalizedAreas = areas.map(raw => {
    const { id: value, expected, next, deletedRevision } = record(raw, ['id', 'expected', 'next'], ['deletedRevision']);
    const areaId = identifier(value);
    if (areaIds.has(areaId) || expected === null && next === null || deletedRevision !== undefined && expected !== null) {
      throw invalid('Zone répétée ou absente.');
    }
    areaIds.add(areaId);
    const before = areaState(expected, true);
    const after = areaState(next, false);
    for (const [area, map] of [[before, priorNotes], [after, nextNotes]]) {
      for (const noteId of area?.noteIds ?? []) {
        if (map.has(noteId)) throw invalid('Un post-it ne peut appartenir à deux zones.');
        map.set(noteId, areaId);
      }
    }
    return { id: areaId, expected: before, next: after, ...(deletedRevision !== undefined && { deletedRevision: revision(deletedRevision) }) };
  });
  const expectedIds = new Set([...priorNotes.keys(), ...nextNotes.keys()]);
  if (notes.length !== expectedIds.size) throw invalid('Le plan doit inclure tous les post-it concernés.');
  let noteChangeId;
  const normalizedNotes = notes.map(raw => {
    const { id: value, expected, outside, create, remove, deletedRevision, expectedCreatedRevision, tags } = record(raw, ['id', 'expected'],
      ['outside', 'create', 'remove', 'deletedRevision', 'expectedCreatedRevision', 'tags']);
    const noteId = identifier(value);
    const inNext = nextNotes.has(noteId);
    if (!expectedIds.delete(noteId) || areaIds.has(noteId)
      || (remove === undefined ? inNext !== (outside === undefined) : inNext || outside !== undefined)) {
      throw invalid('Post-it ou destination de zone invalide.');
    }
    if (expected === null || remove !== undefined) {
      const [area] = normalizedAreas;
      if (noteChangeId !== undefined || normalizedAreas.length !== 1 || area.expected === null || area.next === null
        || expectedCreatedRevision !== undefined) {
        throw invalid('L’ajout ou l’annulation de création vise un seul post-it et une zone existante.');
      }
      noteChangeId = noteId;
    }
    if (expected === null) {
      if (tags !== undefined || priorNotes.has(noteId) || !inNext || remove !== undefined) throw invalid('Création de post-it invalide.');
      const fields = record(create, ['w', 'h', 'text'], gridNoteAppearanceFields);
      if (Object.hasOwn(fields, 'shape') && fields.shape !== 'ellipse' && fields.shape !== 'rounded-rectangle') {
        throw invalid('Contour du post-it invalide.');
      }
      const normalized = boardObjectInput({ id: noteId, type: 'sticky', x: 0, y: 0, ...fields });
      const { w, h, text } = normalized;
      if (w === 0 || h === 0) throw invalid('Dimensions de post-it invalides.');
      return { id: noteId, expected: null, create: { w, h, text, ...gridNoteAppearance(normalized) },
        ...(deletedRevision !== undefined && { deletedRevision: revision(deletedRevision) }) };
    }
    if (tags !== undefined && remove !== undefined || create !== undefined || deletedRevision !== undefined || remove !== undefined && !priorNotes.has(noteId)) {
      throw invalid('Modification de post-it invalide.');
    }
    const before = record(expected, ['x', 'y', 'w', 'h', 'parentId']);
    const from = parentId(before.parentId);
    if ((priorNotes.has(noteId) || areaIds.has(from)) && priorNotes.get(noteId) !== from) {
      throw invalid('Parent de départ incompatible avec le plan de zone.');
    }
    let destination;
    if (outside !== undefined) {
      const after = record(outside, ['x', 'y', 'parentId'], ['frame']);
      const parent = parentId(after.parentId);
      if (areaIds.has(parent) || parent === null && after.frame !== undefined) {
        throw invalid('Le parent extérieur est incompatible avec le plan.');
      }
      const frame = after.frame === undefined ? undefined : record(after.frame, ['x', 'y', 'w', 'h', 'parentId']);
      destination = { x: coordinate(after.x), y: coordinate(after.y), parentId: parent,
        ...(frame && { frame: { x: coordinate(frame.x), y: coordinate(frame.y), w: size(frame.w), h: size(frame.h),
          parentId: parentId(frame.parentId) } }) };
    }
    // Une annulation rend les étiquettes qu’une colonne de planificateur avait remplacées.
    const labels = tags === undefined ? undefined : record(tags, ['expected', 'next']);
    const removal = remove === undefined ? undefined : record(remove, ['createdRevision', 'requestId']);
    return { id: noteId, expected: { x: coordinate(before.x), y: coordinate(before.y), w: size(before.w), h: size(before.h), parentId: from },
      ...(expectedCreatedRevision !== undefined && { expectedCreatedRevision: revision(expectedCreatedRevision) }),
      ...(removal && { remove: { createdRevision: revision(removal.createdRevision), requestId: requestId(removal.requestId) } }),
      ...(labels && { tags: { expected: tagList(labels.expected), next: tagList(labels.next) } }),
      ...(destination && { outside: destination }) };
  });
  if (noteChangeId !== undefined) {
    const [{ expected, next }] = normalizedAreas;
    const before = expected.noteIds.filter(noteId => noteId !== noteChangeId);
    const after = next.noteIds.filter(noteId => noteId !== noteChangeId);
    if (expected.x !== next.x || expected.y !== next.y || expected.text !== next.text
      || before.length !== after.length || before.some((noteId, index) => noteId !== after[index])) {
      throw invalid('L’ajout ou l’annulation de création conserve l’ordre des autres post-it.');
    }
  }
  return { id: requestId(id), draftScope: identifier(draftScope), observedRevision: revision(observedRevision), areas: normalizedAreas, notes: normalizedNotes };
}
