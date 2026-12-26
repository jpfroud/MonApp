import type { BoardObject } from './model';
import { parseTableText } from '../server/table-text.mjs';
import { readBoardChart } from './board-chart-view';
import { boardDocumentPreview } from './board-document-preview';
import { chosenTableName } from './dynamic-table/dynamic-table';

function ownText(object: BoardObject) {
  switch (object.type) {
    case 'table': return chosenTableName(object) || parseTableText(object.text).flat().filter(cell => cell.trim()).join(' · ');
    case 'document': return boardDocumentPreview(object).title;
    case 'chart': return readBoardChart(object)?.title ?? '';
    case 'image': return object.imageAlt ?? '';
    default: return object.text ?? '';
  }
}

/** Texte lisible d’un objet, sur une ligne. Grille, document et graphique gardent le leur sous une forme technique. */
export function readableText(object: BoardObject) {
  return ownText(object).trim().replace(/\s+/gu, ' ');
}
