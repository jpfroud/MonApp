import { createHash } from 'node:crypto';
import { normalizeNativeRichTextFormats } from './board-native-rich-text.mjs';
import { atomicLifecycleOperations, boardObjectInput, invalid, requireRecord, signature } from './validation.mjs';

const createKeys = ['id', 'kind', 'object', 'prototypeBranchVersion'];
const deleteKeys = ['id', 'kind', 'objectId', 'expectedCreatedRevision'];

export function richCopyBatchInput(input, id, kind) {
  const field = kind === 'create' ? 'textFormats' : 'expectedScene';
  if (Object.keys(input).length !== 5 || !Object.hasOwn(input, field)) throw invalid('Copie enrichie invalide.');
  const operations = atomicLifecycleOperations(input.operations, kind, { requireDeleteGeneration: false });
  const allowed = kind === 'create' ? createKeys : deleteKeys;
  if (input.operations.some(operation => Object.keys(operation).some(key => !allowed.includes(key)))) {
    throw invalid('Opération de copie enrichie invalide.');
  }
  if (kind === 'create') {
    const textFormats = normalizeNativeRichTextFormats(input.textFormats, operations.map(({ object }) => object));
    return { operations, textFormats, digest: fingerprint(id, kind, operations, textFormats) };
  }
  const scene = requireRecord(input.expectedScene);
  const { observedRevision } = scene;
  if (Object.keys(scene).length !== 3 || !Number.isSafeInteger(observedRevision) || observedRevision < 0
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
  return { operations, textFormats, expected: { observedRevision, objects },
    digest: fingerprint(id, kind, operations, { observedRevision, objects, textFormats }) };
}

function fingerprint(id, kind, operations, scene) {
  return createHash('sha256').update(signature([id, kind, operations, scene])).digest('hex');
}
