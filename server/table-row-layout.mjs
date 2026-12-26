import { ordinaryTable, parseTableText } from './table-text.mjs';
import { spokenError } from './phrase.mjs';

const layoutIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const maximumRows = ordinaryTable.rows - 1;

export function normalizeTableRowLayout(value, text) {
  const hasLegacyColumns = !!value && Object.hasOwn(value, 'legacyColumnIds');
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== (hasLegacyColumns ? 3 : 2)
    || !Object.hasOwn(value, 'ids') || !Object.hasOwn(value, 'edges')
    || !Array.isArray(value.ids) || value.ids.length > maximumRows || !Array.isArray(value.edges)) {
    throw spokenError('Les identifiants et les dépendances des lignes sont invalides.');
  }
  const ids = Array.from(value.ids);
  const known = new Set(ids);
  if (known.size !== ids.length || ids.some(id => typeof id !== 'string' || !layoutIdPattern.test(id))) {
    throw spokenError('Les lignes doivent avoir des identifiants UUID distincts.');
  }
  if (text !== undefined && parseTableText(text).length !== ids.length + 1) {
    throw spokenError('Les identifiants doivent correspondre aux lignes de la grille.');
  }
  if (value.edges.length > ids.length * (ids.length - 1) / 2) throw spokenError('Trop de dépendances entre les lignes.');
  const outgoing = new Map(ids.map(id => [id, new Set()]));
  const edges = Array.from(value.edges, edge => {
    if (!Array.isArray(edge) || edge.length !== 2 || !known.has(edge[0]) || !known.has(edge[1])
      || edge[0] === edge[1] || outgoing.get(edge[0]).has(edge[1])) {
      throw spokenError('Chaque dépendance doit relier deux lignes distinctes de cette grille.');
    }
    const [prerequisite, blocked] = edge;
    outgoing.get(prerequisite).add(blocked);
    return [prerequisite, blocked];
  });
  const active = new Set();
  const checked = new Set();
  function visit(id) {
    if (active.has(id)) throw spokenError('Les dépendances ne peuvent pas former de boucle.');
    if (checked.has(id)) return;
    active.add(id);
    for (const blocked of outgoing.get(id)) visit(blocked);
    active.delete(id);
    checked.add(id);
  }
  ids.forEach(visit);
  edges.sort(([first, second], [otherFirst, otherSecond]) =>
    first < otherFirst ? -1 : first > otherFirst ? 1 : second < otherSecond ? -1 : second > otherSecond ? 1 : 0);
  const legacyColumnIds = hasLegacyColumns && Array.isArray(value.legacyColumnIds) ? Array.from(value.legacyColumnIds) : undefined;
  if (hasLegacyColumns && (!legacyColumnIds || !legacyColumnIds.length || legacyColumnIds.length > ordinaryTable.columns
    || new Set(legacyColumnIds).size !== legacyColumnIds.length
    || legacyColumnIds.some(id => typeof id !== 'string' || !layoutIdPattern.test(id)))) {
    throw spokenError('Les identifiants historiques des colonnes sont invalides.');
  }
  return { ids, edges, ...(legacyColumnIds && { legacyColumnIds }) };
}

export function validateLegacyRowColumns(layout, expected, fields, beforeText, afterText) {
  const prior = expected.rowLayout?.legacyColumnIds;
  const ids = layout?.legacyColumnIds;
  if (!ids && (!prior || !layout)) return;
  if (prior) {
    if (!ids || ids.length !== prior.length || ids.some((id, index) => id !== prior[index])) {
      throw spokenError('La provenance des colonnes historiques doit rester inchangée.');
    }
    return;
  }
  const headers = parseTableText(typeof beforeText === 'string' ? beforeText : undefined)[0];
  const nextHeaders = parseTableText(afterText)[0];
  if (expected.fields !== null || !fields || headers.length !== ids.length || fields.length !== ids.length
    || fields.some((field, index) => field.id !== ids[index] || field.kind !== 'text' || field.formula
      || nextHeaders[index] !== headers[index])) {
    throw spokenError('La provenance des colonnes doit correspondre aux cellules avant leur premier typage.');
  }
}

export function projectTableRows(layout, previousIndices) {
  if (!layout) return undefined;
  const ids = previousIndices.map(index => index === null ? crypto.randomUUID() : layout.ids[index]);
  const retained = new Set(ids);
  return { ...layout, ids, edges: layout.edges.filter(([from, to]) => retained.has(from) && retained.has(to)) };
}

export function sameTableRowLayout(left, right) {
  return left === right || !!left && !!right && JSON.stringify(left) === JSON.stringify(right);
}
