import { applyTableFormulas } from '../server/table-formula.mjs';
import { prefixOf } from '../server/former-name.mjs';
import { parseTableText, serializeTableText } from '../server/table-text.mjs';
import type { BoardObject, BoardOperation, Point } from './model';
import { settleTable } from './table-size.ts';
import { followCell, writeTableStyle } from './table-style.ts';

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
const lookBesidesSizes = (points: readonly Point[] | null | undefined) => JSON.stringify((points ?? []).filter(point => !sizeAddress(point)).map(({ x, y }) => [x, y]));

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
  const fields = body.expectedTableFields?.fields;
  for (const [row, cells] of target.entries()) for (const [column, value] of cells.entries()) {
    if (value === written[row][column] || row && fields?.[column]?.formula) continue;
    const place = followCell(written, now, { row, column });
    if (!place || now[place.row][place.column] !== written[row][column]) return 'lost';
    next[place.row][place.column] = value;
  }
  const settled = settleTable(table, { rows: fields ? applyTableFormulas(next, fields) : next });
  const { tableFields, tableRowLayout } = body.patch;
  return { ...body, expectedText: table.text ?? null, patch: { text: serializeTableText(settled.rows!), ...settled.box, ...(settled.style && { points: writeTableStyle(settled.style) }),
    ...(tableFields !== undefined && { tableFields }), ...(tableRowLayout !== undefined && { tableRowLayout }) } };
}
