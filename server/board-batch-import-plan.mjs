import { createHash } from 'node:crypto';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { identifier, invalid, operationInput, requiredText, requireRecord, signature, stripCardAssignee } from './validation.mjs';

export const boardBatchImportBodyLimit = 12 * 1024 * 1024;
const importedSceneByteLimit = 6 * 1024 * 1024;
const importedObjectLimit = 10_000;
const preparationChunkSize = 256;

function normalizeImportedObject(object, ids) {
  const record = operationInput({ id: 'import-object', kind: 'create', object: stripCardAssignee(object) }).object;
  if (ids.has(record.id)) throw invalid('L’archive contient un identifiant d’objet en double.');
  ids.add(record.id);
  return record;
}

export function normalizeImportedObjects(objects) {
  if (!Array.isArray(objects) || objects.length > importedObjectLimit) throw invalid('L’import accepte jusqu’à 10 000 objets.');
  const ids = new Set();
  return objects.map(object => normalizeImportedObject(object, ids));
}

export function boardBatchImportDigest(inputs, spaceId) {
  return createHash('sha256').update(signature({ inputs, spaceId })).digest('hex');
}

export async function prepareBoardBatchImport(bytes, { signal } = {}) {
  let body;
  // Match readJson's UTF-8 replacement and BOM behavior exactly.
  try { body = requireRecord(JSON.parse(Buffer.from(bytes).toString('utf8'))); }
  catch { throw invalid('Données JSON invalides.'); }
  const { boards, importId, spaceId: requestedSpace } = body;
  const requestId = identifier(importId);
  const spaceId = requestedSpace === undefined || requestedSpace === null ? undefined : identifier(requestedSpace);
  if (!Array.isArray(boards) || boards.length < 1 || boards.length > 8) throw invalid('Choisissez entre un et huit fichiers.');
  let objectCount = 0;
  let encodedBytes = 0;
  const inputs = [];
  const digest = createHash('sha256').update('{"inputs":[');
  for (const input of boards) {
    const { name, objects } = requireRecord(input);
    if (!Array.isArray(objects) || objects.length === 0) throw invalid('Chaque fichier doit contenir une scène.');
    objectCount += objects.length;
    if (objectCount > importedObjectLimit) throw invalid('Le lot accepte jusqu’à 10 000 objets.');
    const ids = new Set();
    const scene = [];
    let byteLength = objects.length + 1;
    for (let offset = 0; offset < objects.length; offset += preparationChunkSize) {
      await yieldTurn(undefined, { signal });
      for (const object of objects.slice(offset, offset + preparationChunkSize)) {
        const record = normalizeImportedObject(object, ids);
        scene.push(record);
        byteLength += Buffer.byteLength(JSON.stringify(record));
      }
    }
    if (byteLength > importedSceneByteLimit) throw invalid('Une scène est trop volumineuse.');
    encodedBytes += byteLength;
    const title = requiredText(name, 'Le nom du tableau', 120);
    // Keep the historical receipt digest over the canonical names and objects.
    if (inputs.length) digest.update(',');
    digest.update('{"name":').update(signature(title)).update(',"objects":[');
    for (let offset = 0; offset < scene.length; offset += preparationChunkSize) {
      await yieldTurn(undefined, { signal });
      if (offset) digest.update(',');
      digest.update(scene.slice(offset, offset + preparationChunkSize).map(signature).join(','));
    }
    digest.update(']}');
    inputs.push({ name: title, objects: scene });
  }
  digest.update('],"spaceId":').update(String(signature(spaceId))).update('}');
  return { requestId, spaceId, digest: digest.digest('hex'), inputs, encodedBytes };
}
