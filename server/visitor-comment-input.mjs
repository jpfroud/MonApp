import { identifier, invalid } from './validation.mjs';

export function visitorCommentQuery(params, { resolveGeneration = false } = {}) {
  const allowed = new Set(['objectId', 'createdRevision', 'cursor']);
  const names = [...params.keys()];
  if (new Set(names).size !== names.length || names.some(name => !allowed.has(name))) throw invalid();
  const objectId = identifier(params.get('objectId'));
  const rawGeneration = params.get('createdRevision');
  const cursor = params.get('cursor');
  if (cursor !== null && !/^[a-zA-Z0-9._-]{1,512}$/u.test(cursor)) throw invalid('Repère de lecture invalide.');
  if (rawGeneration === null && resolveGeneration && cursor === null) return { objectId };
  if (rawGeneration === null || !/^(?:0|-?[1-9]\d*)$/u.test(rawGeneration)) throw invalid('Version de la note invalide.');
  const createdRevision = Number(rawGeneration);
  if (!Number.isSafeInteger(createdRevision)) throw invalid('Version de la note invalide.');
  return { objectId, createdRevision, ...(cursor !== null && { cursor }) };
}
