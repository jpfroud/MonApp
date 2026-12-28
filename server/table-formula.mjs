import { spokenError } from './phrase.mjs';

const scale = 100_000_000n;
const maximum = 10n ** 20n - 1n;
const decimal = /^([+-]?)(\d{0,12})(?:[.,](\d{1,8}))?$/u;
const tokenLimit = 32;
const arithmetic = new Set(['+', '-', '*', '/', '(', ')']);
const formulaError = message => spokenError(message);

function decimalValue(value) {
  const match = decimal.exec(value.trim());
  if (!match || !match[2] && !match[3]) return null;
  const fraction = (match[3] ?? '').padEnd(8, '0');
  return (match[1] === '-' ? -1n : 1n) * (BigInt(match[2]) * scale + BigInt(fraction));
}

function decimalText(value) {
  const absolute = value < 0n ? -value : value;
  const fraction = (absolute % scale).toString().padStart(8, '0').replace(/0+$/u, '');
  return `${value < 0n ? '-' : ''}${absolute / scale}${fraction ? '.' + fraction : ''}`;
}

function roundedQuotient(left, right) {
  if (right === 0n) return null;
  const absoluteLeft = left < 0n ? -left : left;
  const absoluteRight = right < 0n ? -right : right;
  const result = (absoluteLeft * 2n + absoluteRight) / (absoluteRight * 2n);
  return (left < 0n) !== (right < 0n) ? -result : result;
}

function apply(operator, left, right) {
  if (left === null || right === null) return null;
  const value = operator === '+' ? left + right
    : operator === '-' ? left - right
    : operator === '*' ? roundedQuotient(left * right, scale)
    : roundedQuotient(left * scale, right);
  return value !== null && value >= -maximum && value <= maximum ? value : null;
}

function parse(tokens, columns) {
  let index = 0;
  function primary() {
    const token = tokens[index++];
    if (token === '(') {
      const expression = sum();
      if (tokens[index++] !== ')') throw formulaError('Fermez toutes les parenthèses de la formule.');
      return expression;
    }
    if (token === '+' || token === '-') return { operator: token, left: 0n, right: primary() };
    if (token?.fieldId) return { column: columns.get(token.fieldId) };
    if (token?.constant !== undefined) return decimalValue(token.constant);
    throw formulaError('Indiquez un nombre ou une colonne décimale.');
  }
  function expression(next, operations) {
    let left = next();
    while (operations.includes(tokens[index])) {
      const operator = tokens[index++];
      left = { operator, left, right: next() };
    }
    return left;
  }
  const product = () => expression(primary, ['*', '/']);
  const sum = () => expression(product, ['+', '-']);
  const result = sum();
  if (index !== tokens.length) throw formulaError('Vérifiez les opérateurs et parenthèses de la formule.');
  return result;
}

function evaluate(node, row) {
  if (typeof node === 'bigint') return node;
  if (node.column !== undefined) return decimalValue(row[node.column]);
  return apply(node.operator, evaluate(node.left, row), evaluate(node.right, row));
}

export function normalizeTableFormulas(fields) {
  const sourceColumns = new Map(fields.flatMap((field, index) => field.kind === 'decimal' && field.formula === undefined ? [[field.id, index]] : []));
  return fields.map(field => {
    if (field.formula === undefined) return field;
    if (field.kind !== 'decimal' || !Array.isArray(field.formula) || !field.formula.length || field.formula.length > tokenLimit) {
      throw formulaError('Une formule décimale doit contenir au plus 32 éléments.');
    }
    const formula = Array.from(field.formula, token => {
      if (arithmetic.has(token)) return token;
      if (!token || typeof token !== 'object' || Array.isArray(token) || Object.keys(token).length !== 1) {
        throw formulaError('Les éléments de la formule sont invalides.');
      }
      if (typeof token.fieldId === 'string') {
        if (!sourceColumns.has(token.fieldId)) throw formulaError('La formule doit utiliser des colonnes décimales saisies.');
        return { fieldId: token.fieldId };
      }
      const value = typeof token.constant === 'string' && token.constant.length <= 22 ? decimalValue(token.constant) : null;
      if (value === null || value < 0n) throw formulaError('Saisissez un nombre de 12 chiffres et 8 décimales au maximum.');
      return { constant: decimalText(value) };
    });
    parse(formula, sourceColumns);
    return { ...field, formula };
  });
}

export function parseTableFormula(text, fields, columnIndex) {
  if (typeof text !== 'string' || text.length > 240) throw formulaError('Raccourcissez la formule.');
  const expression = text.replaceAll('−', '-').replaceAll('×', '*').replaceAll('÷', '/');
  const pieces = /\s+|[A-Ja-j]|[()+\-*/]|\d+(?:[.,]\d+)?|[.,]\d+/gyu;
  const tokens = [];
  let offset = 0;
  for (const [value] of expression.matchAll(pieces)) {
    offset += value.length;
    if (value.trim() === '') continue;
    if (arithmetic.has(value)) tokens.push(value);
    else if (/^[A-J]$/u.test(value.toUpperCase())) tokens.push({ fieldId: fields[value.toUpperCase().charCodeAt(0) - 65]?.id });
    else tokens.push({ constant: value });
  }
  if (offset !== text.length) throw formulaError('Utilisez des colonnes, des nombres, +, −, ×, ÷ et des parenthèses.');
  const next = fields.map((field, index) => index === columnIndex ? { ...field, kind: 'decimal', formula: tokens } : field);
  return normalizeTableFormulas(next)[columnIndex].formula;
}

export function formatTableFormula(formula, fields) {
  return formula?.map(token => typeof token === 'string' ? token : token.constant !== undefined ? token.constant
    : String.fromCharCode(65 + fields.findIndex(field => field.id === token.fieldId))).join(' ') ?? '';
}

/** Rang d’une colonne calculée dont une colonne source n’est plus là. */
export function brokenFormula(fields) {
  const known = new Set(fields.map(({ id }) => id));
  const index = fields.findIndex(({ formula }) => formula?.some(token => token.fieldId && !known.has(token.fieldId)));
  return index < 0 ? undefined : index;
}

export function applyTableFormulas(rows, fields) {
  if (!fields?.some(field => field.formula)) return rows;
  const columns = new Map(fields.map(({ id }, index) => [id, index]));
  const formulas = fields.flatMap(({ formula }, column) => formula ? [{ column, expression: parse(formula, columns) }] : []);
  return rows.map((row, index) => {
    if (index === 0) return row;
    const projected = row.slice();
    for (const { column, expression } of formulas) {
      const value = evaluate(expression, row);
      projected[column] = value === null ? '' : decimalText(value);
    }
    return projected;
  });
}
