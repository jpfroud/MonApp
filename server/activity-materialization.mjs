import { boardNumber, boardWord } from './board-words.mjs';
import { ordinaryTable, serializeTableText, tableCellLimit } from './table-text.mjs';
import { coordinate, invalid, RequestError } from './validation.mjs';

const entryLimit = 100;
const objectLimit = entryLimit + 1;
const operationBytesLimit = 256 * 1024;
const coordinateLimit = 1e8;
const accountExportBudget = 400;
const installationExportBudget = 2_400;
const requestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const resultHeaders = {
  scale: ['rating', 'answers'],
  text: ['answer', 'occurrences'],
  words: ['word', 'occurrences'],
  rank: ['choice', 'points'],
  quiz: ['choice', 'answers', 'solution'],
  poll: ['choice', 'selections'],
};

const tooLarge = () => new RequestError(413, 'activity_materialization_too_large', 'Ces résultats dépassent la capacité maximale d’une insertion.');

export function createActivityExportBudget(now = () => performance.now()) {
  const byAccountAndBoard = new Map();
  let remaining = installationExportBudget;
  let expires = 0;
  return (boardId, userId, operationCount) => {
    const time = now();
    if (time >= expires) {
      byAccountAndBoard.clear();
      remaining = installationExportBudget;
      expires = time + 1_000;
    }
    const key = `${boardId}/${userId}`;
    const used = byAccountAndBoard.get(key) ?? 0;
    if (used + operationCount > accountExportBudget || operationCount > remaining) {
      throw new RequestError(429, 'activity_export_rate_limited', 'Plusieurs résultats sont en cours d’insertion. Réessayez dans un instant.');
    }
    byAccountAndBoard.set(key, used + operationCount);
    remaining -= operationCount;
  };
}

function summaryRows(activity) {
  const { kind, prompt, settings, results } = activity;
  const rows = [[boardWord('question'), prompt], [boardWord('answers'), String(results.responseCount)]];
  if (kind === 'scale') {
    rows.push([boardWord('average'), results.average === null ? '—' : `${boardNumber(results.average, { maximumFractionDigits: 2 })} / ${settings.steps}`],
      [boardWord('minimum'), settings.minLabel], [boardWord('maximum'), settings.maxLabel]);
  }
  if (kind === 'quiz') rows.push([boardWord('correctAnswers'), String(results.correctCount)]);
  if (kind === 'poll') rows.push([boardWord('totalSelections'), String(results.selectionCount)]);
  if (kind === 'text' || kind === 'words') {
    const omitted = results.omittedEntryCount;
    if (Number.isSafeInteger(omitted) && omitted > 0) {
      rows.push([boardWord('history'), omitted === 1 ? boardWord('oneOmitted') : boardWord('omitted', { count: omitted })]);
    } else if (results.entries.length === entryLimit) {
      rows.push([boardWord('history'), boardWord('historyLimited')]);
    }
  }
  return rows;
}

function resultRows(activity) {
  const { kind, settings, results } = activity;
  if (kind === 'matrix') {
    return { header: [boardWord('rowAndColumn'), ...settings.columns],
      rows: settings.rows.map((label, index) => [label, ...results.matrix[index].map(String)]) };
  }
  const header = resultHeaders[kind].map(name => boardWord(name));
  return { header, rows: results.entries.map(({ label, count }, index) => kind === 'quiz'
    ? [label, String(count), index + 1 === results.correctOption ? boardWord('correctAnswer') : '']
    : [label, String(count)]) };
}

function packTables(summary, header, rows) {
  const columns = header.length;
  if (columns > ordinaryTable.columns) throw tooLarge();
  const prefix = [...summary.map(row => [...row, ...Array(columns - row.length).fill('')]), header];
  const prefixLength = serializeTableText(prefix).length;
  const tables = [];
  let page = [...prefix];
  let units = prefixLength;

  // Des réponses libres sont longues : la grille s’élargit, et ses lignes suivent la plus haute, au lieu de couper le texte.
  const w = rows.some(row => row[0].length > 60) ? 960 : Math.max(640, 170 * columns);
  const rowHeight = cells => cells.reduce((height, cell) => Math.max(height,
    18 + 22 * Math.min(14, cell.split('\n').reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / (w / columns / 10))), 0))), 62);

  function finishPage() {
    tables.push({ type: 'table', w, h: page.length * Math.max(...page.map(rowHeight)), text: serializeTableText(page) });
    page = [...prefix];
    units = prefixLength;
  }

  for (const row of rows) {
    if (row.length !== columns || row.some(cell => cell.length > tableCellLimit)) throw tooLarge();
    // The codec joins the JSON rows with one comma inside the same array.
    const rowUnits = JSON.stringify(row).length + 1;
    if (prefixLength + rowUnits > ordinaryTable.text) throw tooLarge();
    if (page.length === ordinaryTable.rows || units + rowUnits > ordinaryTable.text) finishPage();
    page.push(row);
    units += rowUnits;
  }
  finishPage();
  return tables;
}

function note(text, fill = '#fff1a5') {
  const lines = text.split('\n').reduce((length, line) => length + Math.max(1, Math.ceil(line.length / 28)), 0);
  return { type: 'sticky', w: 380, h: Math.min(1_000, Math.max(130, 38 + lines * 25)), fontSize: 16, fill, text };
}

function resultNotes(activity, summary) {
  const { kind, settings, results } = activity;
  const [question, ...details] = summary;
  const notes = [note([question[1], ...details.map(([label, value]) => `${label} · ${value}`)].join('\n'), '#c7eee5')];
  if (kind === 'matrix') {
    for (const [rowIndex, row] of settings.rows.entries()) {
      for (const [columnIndex, column] of settings.columns.entries()) {
        notes.push(note(boardWord('matrixCell', { row, column, count: results.matrix[rowIndex][columnIndex] })));
      }
    }
  } else {
    const countLabel = boardWord(resultHeaders[kind][1]);
    for (const [index, { label, count }] of results.entries.entries()) {
      const correct = kind === 'quiz' && index + 1 === results.correctOption;
      notes.push(note(`${label}\n${countLabel} · ${count}${correct ? `\n${boardWord('correctAnswer')}` : ''}`));
    }
  }
  return notes;
}

function position(items, columns, requestedX, requestedY) {
  const gap = 24;
  let rowTop = 0;
  let right = 0;
  const placements = [];
  for (let index = 0; index < items.length; index += columns) {
    const row = items.slice(index, index + columns);
    let left = 0;
    let rowHeight = 0;
    for (const item of row) {
      placements.push({ left, top: rowTop });
      right = Math.max(right, left + item.w);
      left += item.w + gap;
      rowHeight = Math.max(rowHeight, item.h);
    }
    rowTop += rowHeight + gap;
  }
  const x = Math.min(coordinate(requestedX), coordinateLimit - right);
  const y = Math.min(coordinate(requestedY), coordinateLimit - (rowTop - gap));
  return placements.map(({ left, top }) => ({ x: x + left, y: y + top }));
}

export function materializeActivity(activity, { format, x, y, requestId }) {
  if (activity?.active || !activity?.results) throw new RequestError(409, 'activity_open', 'Clôturez l’activité avant d’insérer ses résultats.');
  if (format !== 'table' && format !== 'notes') throw invalid('Choisissez une insertion en grille ou en post-it.');
  if (typeof requestId !== 'string' || !requestIdPattern.test(requestId)) throw invalid('Identifiant d’insertion invalide.');
  if (activity.kind !== 'matrix' && !Object.hasOwn(resultHeaders, activity.kind)) throw invalid('Type d’activité inconnu.');
  if (activity.results.entries.length > entryLimit) throw tooLarge();

  const summary = summaryRows(activity);
  let items;
  if (format === 'table') {
    const { header, rows } = resultRows(activity);
    items = packTables(summary, header, rows);
  } else {
    items = resultNotes(activity, summary);
  }
  if (items.length > objectLimit) throw tooLarge();
  const placements = position(items, format === 'table' ? 2 : 4, x, y);
  const operations = items.map((item, index) => ({ kind: 'create', id: `activity-op-${requestId}-${index}`,
    object: { ...item, ...placements[index], id: `activity-item-${requestId}-${index}` } }));
  if (Buffer.byteLength(JSON.stringify(operations)) > operationBytesLimit) throw tooLarge();
  return operations;
}
export const activityMaterializationsSchema = `
  CREATE TABLE IF NOT EXISTS board_activity_materializations (
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id),
    request_id TEXT NOT NULL,
    request_digest TEXT NOT NULL CHECK (length(request_digest) = 64),
    receipt TEXT NOT NULL CHECK (json_valid(receipt)),
    PRIMARY KEY (board_id, user_id, request_id)
  ) STRICT, WITHOUT ROWID;
`;
