import { createHash } from 'node:crypto';
import { orderGridCutObjects } from './board-grid-cut-order.mjs';
import { attachNativeGridAreas, normalizeNativeGridAreas } from './board-native-grid-areas.mjs';
import { normalizeNativeRichTextFormats } from './board-native-rich-text.mjs';
import { normalizeNativeTables } from './board-native-tables.mjs';
import { atomicLifecycleOperations, boardObjectInput, identifier, invalid, requireRecord, signature } from './validation.mjs';

const createKeys = ['id', 'kind', 'object', 'prototypeBranchVersion', 'gridPlace', 'gridOrder'];
const deleteKeys = ['id', 'kind', 'objectId', 'expectedCreatedRevision'];

export function richCopyBatchInput(input, id, kind, gridMode,
  { shapeLabels = false, localRemoval = false, sketchCut = false, dragNotes = false, includeSimpleDragObjects = false } = {}) {
  const gridCopy = gridMode !== undefined;
  const gridCut = gridMode === 'cut';
  const field = kind === 'create' ? 'textFormats' : 'expectedScene';
  const restores = kind === 'create' && Object.hasOwn(input, 'expectedDeletions');
  if (localRemoval && (gridCopy || (kind === 'create' && !restores))) {
    throw invalid('Indiquez les suppressions à annuler.');
  }
  const recoveryMode = sketchCut ? { mode: 'sketch-cut', scope: identifier(input.draftScope) } : { mode: 'local-removal' };
  const withTables = kind === 'create' && !dragNotes && Object.hasOwn(input, 'tables');
  if (Object.keys(input).length !== (restores ? 6 : 5) + Number(gridCopy && kind === 'create') + Number(dragNotes) + Number(withTables)
    || !Object.hasOwn(input, field)) throw invalid('Copie enrichie invalide.');
  const operations = atomicLifecycleOperations(input.operations, kind, { requireDeleteGeneration: gridCopy && !gridCut });
  if (operations[0].id !== id) throw invalid('L’identifiant du lot doit être celui de sa première opération.');
  const allowed = kind === 'create' ? createKeys : deleteKeys;
  if (input.operations.some(operation => Object.keys(operation).some(key => !allowed.includes(key)))) {
    throw invalid('Opération de copie enrichie invalide.');
  }
  if (kind === 'create') {
    const objects = operations.map(({ object }) => object);
    // Une grille retirée avec une mise en forme revient avec l’ordre de ses post-it ; une copie le donne dans `gridAreas`.
    if ((!restores || localRemoval || gridCopy) && objects.some(object => object.gridArea)) throw invalid('Opération de copie enrichie invalide.');
    if (sketchCut) requireSketch(objects);
    const textFormats = normalizeNativeRichTextFormats(input.textFormats, objects, { shapeLabels });
    const tables = withTables ? { tables: normalizeNativeTables(input.tables, objects) } : undefined;
    const deletions = restores ? expectedDeletions(input.expectedDeletions, operations) : undefined;
    if (dragNotes) {
      const { observedRevision, sources } = requireRecord(input.noteDrag);
      if (restores || Object.keys(input.noteDrag).length !== 2 || !Number.isSafeInteger(observedRevision) || observedRevision < 0
        || !Array.isArray(sources) || sources.length !== objects.length || new Set(sources).size !== sources.length
        || !includeSimpleDragObjects && objects.some(object => object.type !== 'sticky')) {
        throw invalid('La sélection à dupliquer est invalide.');
      }
      const noteDrag = { observedRevision, sources: sources.map(identifier) };
      return { operations, textFormats, noteDrag, includeSimpleDragObjects,
        digest: fingerprint(id, kind, operations, { noteDrag, textFormats, scope: identifier(input.draftScope) }) };
    }
    if (localRemoval) {
      return { operations, textFormats, ...tables, deletions, localRemoval, sketchCut,
        digest: fingerprint(id, kind, operations, { ...recoveryMode, textFormats, ...tables, deletions }) };
    }
    if (gridCopy) {
      const { gridIds, gridAreas } = checkedGridCopy(input.gridAreas, objects, kind);
      const attached = attachNativeGridAreas(objects, gridAreas);
      return { operations: operations.map((operation, index) => ({ ...operation, object: attached[index] })),
        textFormats, ...tables, deletions, gridIds, digest: fingerprint(id, kind, operations, { gridAreas, textFormats, ...tables, deletions,
          scope: identifier(input.draftScope) }) };
    }
    // Sans tableau, l’empreinte reste celle des versions précédentes : leurs commandes se confirment encore.
    return { operations, textFormats, ...tables, deletions,
      digest: fingerprint(id, kind, operations, restores || tables ? { textFormats, ...tables, ...(restores && { deletions }) } : textFormats) };
  }
  const scene = requireRecord(input.expectedScene);
  const { observedRevision } = scene;
  const requireRecovery = Object.hasOwn(scene, 'requireRecovery');
  const workshopCopyUndo = Object.hasOwn(scene, 'workshopCopyUndo') ? identifier(scene.workshopCopyUndo) : undefined;
  const describesTables = Object.hasOwn(scene, 'tables');
  if (Object.keys(scene).length !== (requireRecovery ? 4 : 3) + Number(gridCopy) + Number(Boolean(workshopCopyUndo)) + Number(describesTables)
    || (localRemoval && !requireRecovery)
    || (workshopCopyUndo && (!localRemoval || sketchCut))
    || (requireRecovery && (gridCopy || scene.requireRecovery !== true))
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || !Array.isArray(scene.objects) || scene.objects.length !== operations.length) {
    throw invalid(gridCopy ? 'Scène attendue pour retirer les zones invalide.' : 'Scène attendue de la coupe enrichie invalide.');
  }
  const received = new Map(Array.from(scene.objects, raw => {
    const object = boardObjectInput(raw);
    return [object.id, object];
  }));
  const objects = operations.map(({ objectId }) => received.get(objectId));
  if (objects.some(object => !object)) throw invalid(gridCopy ? 'Indiquez tous les objets du lot.' : 'Indiquez les objets exacts de la coupe enrichie.');
  if (sketchCut) requireSketch(objects);
  const textFormats = normalizeNativeRichTextFormats(scene.textFormats, objects, { shapeLabels });
  const tables = describesTables ? { tables: normalizeNativeTables(scene.tables, objects) } : undefined;
  const expected = { observedRevision, objects, ...(requireRecovery && { requireRecovery: true }),
    ...(workshopCopyUndo && { workshopCopyUndo }) };
  if (localRemoval) {
    const restoreOrder = objects.toReversed();
    if (orderGridCutObjects(restoreOrder, { allowExternalFrames: true }).some((object, index) => object !== restoreOrder[index])) {
      throw invalid('L’ordre de suppression ne permet pas de rétablir les objets et leurs dépendances.');
    }
    return { operations, textFormats, ...tables, expected, localRemoval, sketchCut,
      digest: fingerprint(id, kind, operations, { ...recoveryMode, ...expected, textFormats, ...tables }) };
  }
  if (gridCopy) {
    const { gridIds, gridAreas } = checkedGridCopy(scene.gridAreas, objects, kind);
    if (gridCut) {
      const restoreOrder = objects.toReversed();
      if (orderGridCutObjects(restoreOrder).some((object, index) => object !== restoreOrder[index])) {
        throw invalid('L’ordre de coupe ne permet pas de rétablir les objets et leurs dépendances.');
      }
    }
    return { operations, textFormats, ...tables, gridIds, gridCut, expected: { ...expected, objects: attachNativeGridAreas(objects, gridAreas) },
      digest: fingerprint(id, kind, operations, { ...expected, gridAreas, textFormats, ...tables, scope: identifier(input.draftScope),
        ...(gridCut && { mode: 'cut' }) }) };
  }
  return { operations, textFormats, ...tables, expected, digest: fingerprint(id, kind, operations, { ...expected, textFormats, ...tables }) };
}

function requireSketch(objects) {
  if (!objects.some(object => object.stickySketch !== undefined)) {
    throw invalid('La sélection doit contenir au moins un post-it avec un croquis.');
  }
}

function checkedGridCopy(input, objects, kind) {
  const gridAreas = normalizeNativeGridAreas(input, objects);
  if (!gridAreas.length) throw invalid('La sélection doit contenir au moins une zone en grille complète.');
  const indices = new Map(objects.map(({ id }, index) => [id, index]));
  for (const { id, frameParentId } of objects) {
    if (frameParentId == null) continue;
    const member = indices.get(id);
    const parent = indices.get(frameParentId);
    if (parent === undefined || (kind === 'create' ? member <= parent : member >= parent)) {
      throw invalid('Les zones et leurs objets doivent faire partie du même lot dans l’ordre prévu.');
    }
  }
  return { gridAreas, gridIds: new Set(gridAreas.flatMap(({ objectId, noteIds }) => [objectId, ...noteIds])) };
}

function expectedDeletions(input, operations) {
  if (!Array.isArray(input) || input.length !== operations.length) throw invalid('Indiquez toutes les suppressions à annuler.');
  const revisions = new Map(Array.from(input, raw => {
    const entry = requireRecord(raw);
    if (Object.keys(entry).length !== 2 || !Number.isSafeInteger(entry.revision) || entry.revision < 1) {
      throw invalid('Révision de suppression invalide.');
    }
    return [identifier(entry.objectId), entry.revision];
  }));
  const entries = operations.map(({ object }) => ({ objectId: object.id, revision: revisions.get(object.id) }));
  if (entries.some(({ revision }) => revision === undefined)) throw invalid('Indiquez les suppressions des objets à rétablir.');
  return entries;
}

function fingerprint(id, kind, operations, scene) {
  return createHash('sha256').update(signature([id, kind, operations, scene])).digest('hex');
}
