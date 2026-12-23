import { parseTableText, serializeTableText, isLargeTableText, ordinaryTable } from './table-text.mjs';
import { normalizeTableRowLayout, sameTableRowLayout } from './table-row-layout.mjs';
import { applyTableFormulas, normalizeTableFormulas } from './table-formula.mjs';

export const tableFieldKinds = Object.freeze(['text', 'decimal', 'date']);

const fieldIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const decimalPattern = /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/u;
const datePattern = /^(?!0000)\d{4}-\d{2}-\d{2}$/u;

function hasFields(value, names) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));
}

export function normalizeTableFieldLayout(value) {
  if (value === null) return null;
  if (!Array.isArray(value) || value.length === 0 || value.length > ordinaryTable.columns) {
    throw new Error(`Définissez entre 1 et ${ordinaryTable.columns} colonnes.`);
  }
  const identifiers = new Set();
  const fields = Array.from(value, field => {
    const formula = hasFields(field, ['id', 'kind', 'formula']);
    if (!formula && !hasFields(field, ['id', 'kind'])) throw new Error('Chaque colonne doit contenir un identifiant et un type.');
    if (typeof field.id !== 'string' || !fieldIdPattern.test(field.id)) {
      throw new Error('L’identifiant de colonne doit être un UUID canonique en minuscules.');
    }
    if (identifiers.has(field.id)) throw new Error('Les identifiants de colonnes doivent être distincts.');
    if (!tableFieldKinds.includes(field.kind)) throw new Error('Le type de colonne doit être texte, décimal ou date.');
    identifiers.add(field.id);
    return { id: field.id, kind: field.kind, ...(formula && { formula: field.formula }) };
  });
  return fields.some(field => Object.hasOwn(field, 'formula')) ? normalizeTableFormulas(fields) : fields;
}

export function tableFieldLayoutWithoutFormulas(fields) {
  return fields?.map(({ id, kind }) => ({ id, kind })) ?? null;
}

export function tableFormulaDefinitions(fields) {
  return fields?.flatMap(({ id, formula }) => formula ? [{ id, formula }] : []) ?? [];
}

export function withTableFormulaDefinitions(fields, definitions) {
  if (!Array.isArray(definitions) || !fields || !definitions.length || definitions.length > fields.length) {
    throw new Error('Les formules de la grille sont invalides.');
  }
  const fieldIds = new Set(fields.map(({ id }) => id));
  const formulas = new Map();
  for (const entry of definitions) {
    if (!hasFields(entry, ['id', 'formula']) || !fieldIds.has(entry.id) || !Array.isArray(entry.formula) || formulas.has(entry.id)) {
      throw new Error('Chaque formule doit identifier une colonne distincte de la grille.');
    }
    formulas.set(entry.id, entry.formula);
  }
  return normalizeTableFieldLayout(fields.map(field => formulas.has(field.id) ? { ...field, formula: formulas.get(field.id) } : field));
}

export function normalizeTableFieldState(value) {
  const hasRows = hasFields(value, ['generation', 'fields', 'rowLayout']);
  if ((!hasRows && !hasFields(value, ['generation', 'fields'])) || !Number.isSafeInteger(value.generation)) {
    throw new Error('La version d’origine de la grille est invalide.');
  }
  const fields = normalizeTableFieldLayout(value.fields);
  if (hasRows && !fields) throw new Error('Un profil de colonnes est nécessaire aux dépendances de lignes.');
  return { generation: value.generation, fields, ...(hasRows && { rowLayout: normalizeTableRowLayout(value.rowLayout) }) };
}

export function normalizeTableFieldArchive(value, objects, formulaBoards, rowBoards) {
  if (value === undefined && formulaBoards === undefined && rowBoards === undefined) return undefined;
  if (!Array.isArray(value) || value.length > objects.length) throw new Error('Les champs de grille de l’archive sont invalides.');
  const formulas = new Map();
  if (formulaBoards !== undefined) {
    if (!Array.isArray(formulaBoards) || formulaBoards.length > value.length) throw new Error('Les formules de l’archive sont invalides.');
    for (const entry of formulaBoards) {
      if (!hasFields(entry, ['objectId', 'formulaFields']) || typeof entry.objectId !== 'string' || formulas.has(entry.objectId)) {
        throw new Error('Chaque groupe de formules doit désigner une grille distincte.');
      }
      formulas.set(entry.objectId, entry.formulaFields);
    }
  }
  const rowLayouts = new Map();
  if (rowBoards !== undefined) {
    if (!Array.isArray(rowBoards) || rowBoards.length > value.length) throw new Error('Les dépendances de lignes de l’archive sont invalides.');
    for (const entry of rowBoards) {
      if (!hasFields(entry, ['objectId', 'rowLayout']) || typeof entry.objectId !== 'string' || rowLayouts.has(entry.objectId)) {
        throw new Error('Chaque groupe de dépendances doit désigner une grille distincte.');
      }
      rowLayouts.set(entry.objectId, entry.rowLayout);
    }
  }
  if (!value.length) return undefined;
  const tables = new Map(objects.filter(object => object.type === 'table').map(object => [object.id, object]));
  const matched = new Set();
  const normalized = value.map(entry => {
    if (!hasFields(entry, ['objectId', 'fields']) || typeof entry.objectId !== 'string' || matched.has(entry.objectId)) {
      throw new Error('Chaque grille de l’archive doit avoir une seule liste de champs.');
    }
    const object = tables.get(entry.objectId);
    if (!object) throw new Error('Les champs de l’archive doivent désigner une grille du tableau.');
    const base = normalizeTableFieldLayout(entry.fields);
    if (!base) throw new Error('Une liste de champs d’archive ne peut pas être vide.');
    if (formulas.has(entry.objectId) && tableFormulaDefinitions(base).length) throw new Error('Une grille ne peut pas déclarer ses formules deux fois.');
    const fields = formulas.has(entry.objectId) ? withTableFormulaDefinitions(base, formulas.get(entry.objectId)) : base;
    validateTableFieldCells(object.text, fields);
    matched.add(entry.objectId);
    return { objectId: entry.objectId, fields,
      ...(rowLayouts.has(entry.objectId) && { rowLayout: normalizeTableRowLayout(rowLayouts.get(entry.objectId), object.text) }) };
  }).sort((left, right) => left.objectId < right.objectId ? -1 : left.objectId > right.objectId ? 1 : 0);
  if (Array.from(formulas.keys()).some(objectId => !matched.has(objectId))) throw new Error('Les formules doivent désigner une grille typée de l’archive.');
  if (Array.from(rowLayouts.keys()).some(objectId => !matched.has(objectId))) {
    throw new Error('Les dépendances de lignes doivent désigner une grille typée de l’archive.');
  }
  return normalized;
}

export function portableTableFields(layouts) {
  const tableFields = [];
  const tableFormulas = [];
  const tableRowLayouts = [];
  for (const { objectId, fields, rowLayout } of layouts) {
    tableFields.push({ objectId, fields: tableFieldLayoutWithoutFormulas(fields) });
    const formulaFields = tableFormulaDefinitions(fields);
    if (formulaFields.length) tableFormulas.push({ objectId, formulaFields });
    if (rowLayout) tableRowLayouts.push({ objectId, rowLayout });
  }
  return { ...(tableFields.length && { tableFields }), ...(tableFormulas.length && { tableFormulas }),
    ...(tableRowLayouts.length && { tableRowLayouts }) };
}

export function sameTableFieldLayout(left, right) {
  if (left === right) return true;
  return left !== null && right !== null && left.length === right.length
    && left.every((field, index) => field.id === right[index].id && field.kind === right[index].kind
      && (field.formula === right[index].formula || JSON.stringify(field.formula) === JSON.stringify(right[index].formula)));
}

export function sameTableFieldState(left, right) {
  return left === right || !!left && !!right && left.generation === right.generation
    && sameTableFieldLayout(left.fields, right.fields) && sameTableRowLayout(left.rowLayout, right.rowLayout);
}

export function isCalendarDate(value) {
  if (!datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateTableFieldCells(text, fields) {
  if (fields === null) return;
  if (typeof text !== 'string') throw new Error('Enregistrez les cellules au format de grille Canevif avant de choisir leurs types.');
  // Une version plus ancienne relit ces colonnes à l’ouverture du tableau : une grille qu’elle ne sait pas lire l’en empêcherait.
  if (isLargeTableText(text)) throw new Error(`Les colonnes typées de la fenêtre de données s’arrêtent à ${ordinaryTable.rows} lignes, ${ordinaryTable.columns} colonnes et 8 192 caractères.`);
  const rows = parseTableText(text);
  if (serializeTableText(rows) !== text) throw new Error('Enregistrez les cellules au format de grille Canevif avant de choisir leurs types.');
  if (rows[0].length !== fields.length) throw new Error('Le nombre de types doit correspondre au nombre de colonnes de la grille.');
  if (fields.some(field => field.formula) && serializeTableText(applyTableFormulas(rows, fields)) !== text) {
    throw new Error('Les cellules calculées doivent correspondre à leur formule et aux valeurs saisies.');
  }

  for (const [column, field] of fields.entries()) {
    if (field.kind === 'text') continue;
    const decimal = field.kind === 'decimal';
    for (let row = 1; row < rows.length; row++) {
      const value = rows[row][column].trim();
      if (!value || (decimal ? decimalPattern.test(value) : isCalendarDate(value))) continue;
      const address = `${String.fromCharCode(65 + column)}${row + 1}`;
      throw new Error(decimal ? `La cellule ${address} doit contenir un nombre décimal.`
        : `La cellule ${address} doit contenir une date au format AAAA-MM-JJ.`);
    }
  }
}
