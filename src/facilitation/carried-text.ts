import type { BoardObject, BoardOperation } from '../model.ts';
import { boardDocumentText, decodeBoardDocument } from '../../server/board-document.mjs';
import { parseTableText } from '../../server/table-text.mjs';

/** Contenus trop longs ou codés pour un post-it privé : leur texte refusé revient à copier. */
export const copiedTextTypes = new Set<BoardObject['type']>(['table', 'chart', 'document', 'code']);

/** Modification qui change un texte commun. */
export const writesText = (body: Pick<BoardOperation, 'kind'> & { patch?: { text?: string | null } }) => body.kind === 'update' && typeof body.patch?.text === 'string';

/** Suite ajoutée à un texte que les autres ont déjà lu ; le texte entier s’il a été repris au milieu. */
export function addedText(before: string, value: string) {
  return value.startsWith(before) ? value.slice(before.length).trimStart() : value;
}

/** Des mots retirés d’un seul tenant, et rien d’écrit : une annulation, par exemple. */
export function onlyRemoves(before: string, value: string) {
  let start = 0, end = 0;
  while (start < value.length && value[start] === before[start]) start++;
  while (end < value.length - start && value.at(-1 - end) === before.at(-1 - end)) end++;
  return value.length < before.length && start + end === value.length;
}

/** Ce qu’un texte refusé contenait de plus, lisible par une personne : les cellules changées d’un tableau, une par ligne. */
export function refusedWriting(type: BoardObject['type'], before: string, value: string) {
  const written = type === 'document' && decodeBoardDocument(value);
  if (written) return boardDocumentText(written);
  if (type === 'chart' || type === 'document') return '';
  if (type !== 'table') return addedText(before, value);
  const known = parseTableText(before);
  return parseTableText(value).flatMap((row, y) => row.filter((cell, x) => cell.trim() && cell !== known[y]?.[x])).join('\n');
}
