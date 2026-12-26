import { createHash } from 'node:crypto';
import { atomicUpdateOperations, invalid, signature, textBackgroundOperationInput } from './validation.mjs';

/** Couleurs d’une sélection qui contient des textes : le fond des textes et celui des autres objets, en une seule écriture. */
export const colorBatchType = 'op-batch-colors';

export function colorBatchInput(input) {
  if (Object.keys(input).length !== 4 || !Array.isArray(input.operations) || input.operations.length < 1 || input.operations.length > 200) {
    throw invalid('Une action de couleurs accepte de 1 à 200 objets.');
  }
  const backgrounds = new Map();
  const fills = input.operations.filter(item => item?.expectedTextBackground === undefined);
  if (fills.some(item => Object.keys(item ?? {}).length !== 4 || Object.keys(item.patch ?? {}).join() !== 'fill')) {
    throw invalid('Une action de couleurs ne change que des fonds.');
  }
  const written = fills.length ? atomicUpdateOperations(fills) : [];
  const operations = input.operations.map(item => {
    if (item?.expectedTextBackground === undefined) return written.shift();
    const { expectedTextBackground, ...operation } = textBackgroundOperationInput(item);
    backgrounds.set(operation.id, expectedTextBackground);
    return operation;
  });
  if (!backgrounds.size || new Set(operations.map(({ id }) => id)).size !== operations.length
    || new Set(operations.map(({ objectId }) => objectId)).size !== operations.length) {
    throw invalid('Une action de couleurs vise au moins un texte, et chaque objet une seule fois.');
  }
  return { operations, backgrounds };
}

export const colorBatchHash = (id, scope, { operations, backgrounds }) =>
  createHash('sha256').update(signature(['colors', id, scope, operations, [...backgrounds]])).digest('hex');

/** Objets dont le fond s’écrit sur l’objet lui-même ; celui d’un texte se garde à part. */
export const isColorBatchTarget = object => ['sticky', 'rect', 'ellipse', 'frame'].includes(object.type);
