import { applyTableFormulas } from '../server/table-formula.mjs';
import { prefixOf } from '../server/former-name.mjs';
import { parseTableText, serializeTableText } from '../server/table-text.mjs';
import type { BoardObject, BoardOperation, Point } from './model';
import { settleTable } from './table-size.ts';
import { isTableExtra, readTableExtras, tableExtrasMark } from '../server/table-extras.mjs';
import { cellKey, followCell, layoutTable, readTableStyle, writeTableStyle } from './table-style.ts';

type Step = { kind: string; objectId?: string; patch?: object };

/**
 * Vrai si un tableau n’a plus l’aspect que ce geste lui avait laissé. Fonds, tailles et mises en forme s’écrivent d’un bloc :
 * annuler effacerait ce que quelqu’un d’autre a changé depuis, sans que le texte le montre.
 */
export function restyledSince(left: readonly Step[], objectOf: (id: string) => BoardObject | undefined): boolean {
  const looks = new Map<string, readonly Point[]>();
  for (const { kind, objectId, patch } of left) {
    const points = (patch as { points?: Point[] | null } | undefined)?.points;
    if (kind === 'update' && objectId && points !== undefined) looks.set(objectId, points ?? []);
  }
  return [...looks].some(([id, points]) => {
    const table = objectOf(id);
    return table?.type === 'table' && JSON.stringify((table.points ?? []).map(({ x, y }) => [x, y])) !== JSON.stringify(points.map(({ x, y }) => [x, y]));
  });
}

type Bodies<Operation = BoardOperation> = Operation extends BoardOperation ? Omit<Operation, 'id'> : never;
type CellStep = Extract<Bodies, { kind: 'update' }>;
/** Tailles des lignes et des colonnes : elles suivent le texte, et se recalculent. */
const sizeAddress = ({ x }: Point) => x % 256 === 1 && x >= 9000 * 256 && x < 9200 * 256;
/** Les mots mis en forme bougent aussi avec le texte : ils se rendent avec leur cellule. */
const lookBesidesSizes = (points: readonly Point[] | null | undefined) => {
  const { extras: { c, v } = {}, newer } = readTableExtras(points ?? []);
  return JSON.stringify([(points ?? []).filter(point => !sizeAddress(point) && !isTableExtra(point)).map(({ x, y }) => [x, y]), c?.some(Boolean) ? c : [], v ?? [], newer ?? []]);
};

/** Vrai si cette étape n’est qu’une saisie dans les cellules d’un tableau, sans ligne ni colonne en plus ou en moins. */
export function replaysCells([body, ...more]: readonly Bodies[], [other]: readonly Bodies[]) {
  if (more.length || body?.kind !== 'update' || other?.kind !== 'update') return false;
  const { text, points } = body.patch, left = body.expectedText;
  // Des mots mis en forme se rendent avec le contenu exact qu’ils avaient.
  if (body.cellFormats || other.cellFormats) return false;
  if (typeof text !== 'string' || typeof left !== 'string' || text === left || ![text, left].every(value => prefixOf('table', value))
    || lookBesidesSizes(points) !== lookBesidesSizes(other.patch.points)) return false;
  const target = parseTableText(text), written = parseTableText(left);
  return target.length === written.length && target[0].length === written[0].length;
}

/**
 * Annule ou rétablit une saisie dans des cellules alors que le tableau a changé depuis : seules ces cellules bougent, à la place qu’elles ont
 * aujourd’hui. `lost` : quelqu’un a récrit l’une d’elles. Rien à rendre : l’étape se rejoue telle quelle, ou n’est pas une simple saisie.
 */
export function replayedCells(step: readonly Bodies[], opposite: readonly Bodies[], objectOf: (id: string) => BoardObject | undefined): CellStep | 'lost' | undefined {
  const [body] = step;
  if (body?.kind !== 'update' || opposite.length !== 1 || !replaysCells(step, opposite)) return;
  const table = objectOf(body.objectId);
  if (table?.type !== 'table' || table.text === body.expectedText && !restyledSince(opposite, objectOf)) return;
  const target = parseTableText(body.patch.text!), written = parseTableText(body.expectedText!), now = parseTableText(table.text);
  const next = now.map(cells => [...cells]);
  const fields = body.expectedTableFields?.fields, { style } = layoutTable(table, { x: 0, y: 0, width: table.w, height: table.h });
  const words = new Map(style.words), wordsOf = (points: readonly Point[] | null | undefined) => points ? readTableStyle(points).words : undefined;
  const [other] = opposite, given = wordsOf(body.patch.points), left = other.kind === 'update' ? wordsOf(other.patch.points) : undefined;
  for (const [row, cells] of target.entries()) for (const [column, value] of cells.entries()) {
    if (value === written[row][column] || row && fields?.[column]?.formula) continue;
    const place = followCell(written, now, { row, column });
    if (!place || now[place.row][place.column] !== written[row][column]) return 'lost';
    next[place.row][place.column] = value;
    // Quelqu’un a mis d’autres mots en forme ici depuis : les siens restent, et suivent le texte rendu.
    const from = cellKey(row, column), to = cellKey(place.row, place.column), entry = given?.get(from);
    if (JSON.stringify(left?.get(from)) !== JSON.stringify(style.words?.get(to))) continue;
    if (entry) words.set(to, entry);
    else words.delete(to);
  }
  const { words: _, ...plain } = style;
  const settled = settleTable(table, { rows: fields ? applyTableFormulas(next, fields) : next, ...((given || style.words) && { style: { ...plain, ...(words.size && { words }) } }) });
  const { tableFields, tableRowLayout } = body.patch;
  const { expectedTableExtras: _mark, ...rest } = body;
  return { ...rest, ...(settled.style && { expectedTableExtras: tableExtrasMark(table.points) }), expectedText: table.text ?? null, patch: { text: serializeTableText(settled.rows!), ...settled.box, ...(settled.style && { points: writeTableStyle(settled.style) }),
    ...(tableFields !== undefined && { tableFields }), ...(tableRowLayout !== undefined && { tableRowLayout }) } };
}
