import type { BoardObject } from './model';
import { parseTableText } from '../server/table-text.mjs';

/** Texte lisible d’un objet, sur une ligne. Une grille garde ses cellules sous une forme technique : seules les remplies comptent. */
export function readableText(object: Pick<BoardObject, 'type' | 'text'>) {
  const text = object.type === 'table' ? parseTableText(object.text).flat().filter(cell => cell.trim()).join(' · ') : object.text ?? '';
  return text.trim().replace(/\s+/gu, ' ');
}
