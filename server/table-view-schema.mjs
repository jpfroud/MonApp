import { isCalendarDate, tableFieldKinds } from './table-field-data.mjs';
import { ordinaryTable, tableCellLimit } from './table-text.mjs';

export const tableViewNameLimit = 60;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const filterOperators = new Set(['contains', 'equals', 'less', 'greater', 'empty', 'not-empty']);

export function tableViewName(input) {
  const name = input.normalize('NFC').trim();
  return name.length > 0 && name.length <= tableViewNameLimit && !/[\u0000-\u001f\u007f]/u.test(name) ? name : null;
}

function validReference(value) {
  return typeof value === 'string' ? uuid.test(value)
    : typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < ordinaryTable.columns;
}

export function validTableViewPresentation(presentation) {
  if (presentation === undefined) return true;
  if (!presentation || typeof presentation !== 'object') return false;
  const item = presentation;
  if (!validReference(item.title)) return false;
  if (item.mode === 'kanban') return validReference(item.group);
  return item.mode === 'timeline' && validReference(item.start) && (item.end === null || validReference(item.end))
    && item.start !== item.end && (item.scale === 'week' || item.scale === 'month' || item.scale === 'quarter')
    && typeof item.anchor === 'string' && isCalendarDate(item.anchor);
}

export function normalizeTypedTablePresentation(value) {
  if (!value || !validTableViewPresentation(value)) return null;
  const { mode, title, group, start, end, scale, anchor } = value;
  if (typeof title !== 'string') return null;
  if (mode === 'kanban') {
    if (Object.keys(value).length !== 3 || typeof group !== 'string') return null;
    return { mode, title, group };
  }
  if (Object.keys(value).length !== 6 || typeof start !== 'string' || (end !== null && typeof end !== 'string')) return null;
  return { mode, title, start, end, scale, anchor };
}

export function validSavedTableView(value) {
  if (!value || typeof value !== 'object') return false;
  const { version, name, basis, settings } = value;
  if (version !== 1 || typeof name !== 'string' || tableViewName(name) !== name || typeof basis !== 'string' ||
      (basis !== 'fields' && !/^[0-9a-f]{64}$/u.test(basis)) || !settings || typeof settings !== 'object') return false;
  if (typeof settings.query !== 'string' || settings.query.length > tableCellLimit ||
      ![settings.filterColumn, settings.sortColumn, settings.groupColumn].every(column => column === null || validReference(column)) ||
      (settings.sortDirection !== 'asc' && settings.sortDirection !== 'desc') ||
      (settings.filterMode !== 'all' && settings.filterMode !== 'any') || !validTableViewPresentation(settings.presentation)) return false;
  if (!Array.isArray(settings.order) || settings.order.length < 1 || settings.order.length > ordinaryTable.columns ||
      new Set(settings.order).size !== settings.order.length || !settings.order.every(validReference) ||
      !Array.isArray(settings.hidden) || settings.hidden.length >= settings.order.length ||
      new Set(settings.hidden).size !== settings.hidden.length || !settings.hidden.every(column => settings.order.includes(column))) return false;
  return Array.isArray(settings.rules) && settings.rules.length <= ordinaryTable.columns && settings.rules.every(rule =>
    !!rule && validReference(rule.column) && tableFieldKinds.includes(rule.kind) && filterOperators.has(rule.operator) &&
    typeof rule.value === 'string' && rule.value.length <= tableCellLimit);
}

export function tableViewPresentationFits(presentation, kindOf) {
  if (!presentation) return true;
  if (presentation.mode === 'kanban') return kindOf(presentation.group) === 'text';
  return kindOf(presentation.start) === 'date' && (presentation.end === null || kindOf(presentation.end) === 'date');
}
