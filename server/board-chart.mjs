import { prefixOf, writtenPrefix } from './former-name.mjs';
import { named, phrase, spokenError } from './phrase.mjs';

const kinds = new Set(['bar', 'line', 'pie']);
const chartKeys = ['kind', 'title', 'series', 'unit', 'rows'];
const rowKeys = ['label', 'value'];
const decimal = /^[+-]?(?:\d+(?:[.,]\d{1,6})?|[.,]\d{1,6})$/u;
const nonPortableText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff\ufffe\uffff]/u;
const spreadsheetFormula = /^[\s\u0000-\u001f\u007f\u200b\ufeff]*[=+\-@＝＋－＠]|^[\t\r\n]/u;

export const boardChartLimits = Object.freeze({ title: 160, series: 80, unit: 24, label: 80, rows: 23, encoded: 8192 });

export function blankBoardChart() {
  return { kind: 'bar', title: '', series: '', unit: '', rows: [] };
}

function hasExactKeys(value, keys) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function boundedText(value, limit, label) {
  if (typeof value !== 'string' || nonPortableText.test(value)) throw spokenError(phrase('{label} contient du texte invalide.', { label: named(label) }), TypeError);
  const text = value.replace(/\r\n?/gu, '\n');
  if (text.length > limit) throw spokenError(phrase('{label} accepte jusqu’à {max} caractères.', { label: named(label), max: limit }), RangeError);
  return text;
}

function validValue(value) {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e9 && Number(value.toFixed(6)) === value;
}

export function parseChartNumber(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!decimal.test(text)) return null;
  const value = Number(text.replace(',', '.'));
  return validValue(value) ? (value === 0 ? 0 : value) : null;
}

function normalizeChart(chart) {
  if (!hasExactKeys(chart, chartKeys) || !kinds.has(chart.kind) || !Array.isArray(chart.rows)) {
    throw spokenError('Le format du graphique est invalide.', TypeError);
  }
  if (chart.rows.length > boardChartLimits.rows) throw spokenError(phrase('Le graphique accepte jusqu’à {rows} lignes.', { rows: boardChartLimits.rows }), RangeError);
  const { kind } = chart;
  const title = boundedText(chart.title, boardChartLimits.title, 'Le titre du graphique');
  const series = boundedText(chart.series, boardChartLimits.series, 'Le nom de la série');
  const unit = boundedText(chart.unit, boardChartLimits.unit, 'L’unité');
  const rows = [];
  for (const row of chart.rows) {
    if (!hasExactKeys(row, rowKeys)) throw spokenError('Une ligne du graphique est invalide.', TypeError);
    const label = boundedText(row.label, boardChartLimits.label, 'Un libellé');
    if (!/[^\s\p{Cf}]/u.test(label)) throw spokenError('Chaque ligne du graphique doit avoir un libellé.', TypeError);
    if (!validValue(row.value)) throw spokenError('Saisissez un nombre entre −1 000 000 000 et 1 000 000 000 avec six décimales au maximum.', RangeError);
    if (kind === 'pie' && row.value < 0) throw spokenError('Les secteurs exigent des valeurs positives ou nulles.', RangeError);
    const value = row.value === 0 ? 0 : row.value;
    rows.push({ label, value });
  }
  return { kind, title, series, unit, rows };
}

export function encodeBoardChart(chart) {
  const encoded = writtenPrefix('chart') + JSON.stringify(normalizeChart(chart));
  if (encoded.length > boardChartLimits.encoded) throw spokenError('Les données du graphique dépassent la taille disponible. Raccourcissez quelques libellés.', RangeError);
  return encoded;
}

export function decodeBoardChart(value) {
  const prefix = prefixOf('chart', value);
  if (!prefix || value.length > boardChartLimits.encoded) return null;
  try {
    const written = value.slice(prefix.length);
    const chart = JSON.parse(written);
    return JSON.stringify(normalizeChart(chart)) === written ? chart : null;
  } catch {
    return null;
  }
}

export function boardChartText(chart) {
  return [chart.title, chart.series, chart.unit, ...chart.rows.map(row => row.label)].filter(Boolean).join('\n');
}

function csvText(value) {
  const literal = spreadsheetFormula.test(value) ? `'${value}` : value;
  return `"${literal.replaceAll('"', '""')}"`;
}

export function boardChartCsv(chart, { category = 'Catégorie', value = 'Valeur' } = {}) {
  const { series, unit, rows } = normalizeChart(chart);
  const seriesLabel = series.trim() ? series : value;
  const valueHeading = unit.trim() ? `${seriesLabel} (${unit})` : seriesLabel;
  const lines = [`${csvText(category)},${csvText(valueHeading)}`, ...rows.map(row => `${csvText(row.label)},${row.value}`)];
  return `\ufeff${lines.join('\r\n')}\r\n`;
}
