import { createHash } from 'node:crypto';
import { normalizeNativeRichTextFormats } from './board-native-rich-text.mjs';
import { atomicLifecycleOperations, boardObjectInput, identifier, invalid, requireRecord, signature } from './validation.mjs';

const createKeys = ['id', 'kind', 'object', 'prototypeBranchVersion'];
const deleteKeys = ['id', 'kind', 'objectId', 'expectedCreatedRevision'];

export function richCopyBatchInput(input, id, kind) {
  const field = kind === 'create' ? 'textFormats' : 'expectedScene';
  const restores = kind === 'create' && Object.hasOwn(input, 'expectedDeletions');
  if (Object.keys(input).length !== (restores ? 6 : 5) || !Object.hasOwn(input, field)) throw invalid('Copie enrichie invalide.');
  const operations = atomicLifecycleOperations(input.operations, kind, { requireDeleteGeneration: false });
  if (operations[0].id !== id) throw invalid('L’identifiant du lot doit être celui de sa première opération.');
  const allowed = kind === 'create' ? createKeys : deleteKeys;
  if (input.operations.some(operation => Object.keys(operation).some(key => !allowed.includes(key)))) {
    throw invalid('Opération de copie enrichie invalide.');
  }
  if (kind === 'create') {
    const textFormats = normalizeNativeRichTextFormats(input.textFormats, operations.map(({ object }) => object));
    const deletions = restores ? expectedDeletions(input.expectedDeletions, operations) : undefined;
    return { operations, textFormats, deletions,
      digest: fingerprint(id, kind, operations, restores ? { textFormats, deletions } : textFormats) };
  }
  const scene = requireRecord(input.expectedScene);
  const { observedRevision } = scene;
  const requireRecovery = Object.hasOwn(scene, 'requireRecovery');
  if (Object.keys(scene).length !== (requireRecovery ? 4 : 3) || (requireRecovery && scene.requireRecovery !== true)
    || !Number.isSafeInteger(observedRevision) || observedRevision < 0
    || !Array.isArray(scene.objects) || scene.objects.length !== operations.length) {
    throw invalid('Scène attendue de la coupe enrichie invalide.');
  }
  const received = new Map(Array.from(scene.objects, raw => {
    const object = boardObjectInput(raw);
    return [object.id, object];
  }));
  const objects = operations.map(({ objectId }) => received.get(objectId));
  if (objects.some(object => !object)) throw invalid('Indiquez les objets exacts de la coupe enrichie.');
  const textFormats = normalizeNativeRichTextFormats(scene.textFormats, objects);
  const expected = { observedRevision, objects, ...(requireRecovery && { requireRecovery: true }) };
  return { operations, textFormats, expected, digest: fingerprint(id, kind, operations, { ...expected, textFormats }) };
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
