import { mergeTextEdits } from '../text-edit-merge.ts';
import { tableCellLimit } from '../../server/table-text.mjs';
import type { TableStyle } from '../table-style.ts';

/** Tous les mots de départ sont encore là, dans le même ordre. */
function keepsWords(before: string, after: string) {
  const words = after.split(/\s+/u);
  let next = 0;
  return before.trim().split(/\s+/u).every(word => { next = words.indexOf(word, next) + 1; return next > 0; });
}

/**
 * Deux personnes ont écrit dans la même cellule : leurs textes se réunissent, comme dans un post-it. Rend `null` quand l’une remplaçait la
 * valeur au lieu de la compléter, ou quand la colonne tient une valeur (date, nombre, choix, personne…) et non une phrase.
 */
export function mergeCellText({ dynamic }: Pick<TableStyle, 'dynamic'>, field: { kind?: unknown; formula?: unknown } | undefined, cell: { row: number; column: number },
  before: string, mine: string, saved: string): string | null {
  const kind = dynamic?.columns[cell.column]?.kind;
  if (!/\p{L}/u.test(before) || !keepsWords(before, mine) || !keepsWords(before, saved) || cell.row > 0 && (field?.formula || field?.kind !== undefined && field.kind !== 'text' || kind && kind !== 'text' && kind !== 'paragraph')) return null;
  const merged = mergeTextEdits(before, mine, saved);
  return merged !== null && merged.length <= tableCellLimit ? merged : null;
}
