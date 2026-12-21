import { maxObjectLinkLength, normalizeObjectLink } from './object-link.mjs';
import { invalid, isRecord } from './validation.mjs';

export const boardRichTextLimits = Object.freeze({ text: 8_192, encodedBytes: 32 * 1024,
  runs: 128, links: 32, linkLength: maxObjectLinkLength, list: 64, listDepth: 3, cells: 128 });
export const boardRichTextFamilies = Object.freeze(['sans', 'serif', 'mono']);
export const editableRichTextLabelTypes = Object.freeze(['sticky', 'text']);
export const richTextShapeLabelTypes = Object.freeze(['rect', 'ellipse']);

export function isEditableRichTextLabelType(type, shapeLabels = false) {
  return editableRichTextLabelTypes.includes(type) || (shapeLabels && richTextShapeLabelTypes.includes(type));
}

const defaultsKeys = ['family', 'underline', 'strikethrough'];
const runStyleKeys = ['family', 'bold', 'italic', 'underline', 'strikethrough', 'color', 'link'];
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;
const color = /^#[\da-f]{6}$/iu;
const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const encoder = new TextEncoder();

function hasKeys(value, required, optional = []) {
  return isRecord(value) && required.every(key => Object.hasOwn(value, key))
    && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}

function checkSize(bytes) {
  if (bytes > boardRichTextLimits.encodedBytes) throw invalid('La mise en forme dépasse 32 Kio.');
}

function normalizeStyle(value, keys, links) {
  const style = {};
  for (const key of keys) {
    if (!Object.hasOwn(value, key)) continue;
    const field = value[key];
    if (key === 'family') {
      if (!boardRichTextFamilies.includes(field)) throw invalid('La famille de caractères est inconnue.');
      style.family = field;
    } else if (key === 'color') {
      if (typeof field !== 'string' || !color.test(field)) throw invalid('La couleur de texte est invalide.');
      style.color = field.toLowerCase();
    } else if (key === 'link') {
      const link = normalizeObjectLink(field);
      if (!link) throw invalid('La destination du lien est invalide.');
      links.add(link);
      if (links.size > boardRichTextLimits.links) throw invalid('La mise en forme accepte au plus 32 destinations distinctes.');
      style.link = link;
    } else {
      if (typeof field !== 'boolean') throw invalid('Un style de texte est invalide.');
      style[key] = field;
    }
  }
  return style;
}

function normalizeRuns(value, basis, links) {
  if (!Array.isArray(value) || value.length > boardRichTextLimits.runs) {
    throw invalid('Le texte accepte au plus 128 plages mises en forme.');
  }
  if (!value.length) return [];
  const boundaries = new Set([basis.length]);
  for (const { index } of graphemes.segment(basis)) boundaries.add(index);
  const runs = [];
  for (const entry of value) {
    if (!hasKeys(entry, ['start', 'end'], runStyleKeys)) throw invalid('Une plage mise en forme est invalide.');
    const { start, end } = entry;
    const previous = runs.at(-1);
    if (!boundaries.has(start) || !boundaries.has(end) || start >= end || (previous && start < previous.end)) {
      throw invalid('Les plages doivent être ordonnées, distinctes et suivre les frontières du texte.');
    }
    const style = normalizeStyle(entry, runStyleKeys, links);
    if (!Object.keys(style).length) throw invalid('Une plage doit définir au moins un style.');
    if (previous?.end === start && runStyleKeys.every(key => previous[key] === style[key])) previous.end = end;
    else runs.push({ start, end, ...style });
  }
  return runs;
}

function normalizeList(value, basis) {
  if (!Array.isArray(value) || value.length > boardRichTextLimits.list) {
    throw invalid('Le texte accepte au plus 64 lignes structurées.');
  }
  const list = [];
  for (const entry of value) {
    if (!hasKeys(entry, ['start', 'kind', 'depth'], ['continuation'])) throw invalid('Une ligne de liste est invalide.');
    const { start, kind, depth, continuation } = entry;
    const previous = list.at(-1);
    if (!Number.isSafeInteger(start) || start < 0 || start > basis.length
        || (start > 0 && basis[start - 1] !== '\n') || (previous && start <= previous.start)
        || (kind !== 'bullet' && kind !== 'ordered') || !Number.isSafeInteger(depth) || depth < 1
        || depth > boardRichTextLimits.listDepth || (Object.hasOwn(entry, 'continuation') && continuation !== true)) {
      throw invalid('Une ligne de liste doit identifier un type, un début de ligne et un niveau valides.');
    }
    const adjacent = previous && basis.indexOf('\n', previous.start) + 1 === start;
    if ((!adjacent && depth !== 1) || (adjacent && depth > previous.depth + 1)
        || (continuation && (!adjacent || depth !== previous.depth || kind !== previous.kind))) {
      throw invalid('L’enchaînement des niveaux ou la continuation de liste est invalide.');
    }
    list.push({ start, kind, depth, ...(continuation && { continuation }) });
  }
  return list;
}

function normalizeLabel(value, text, links) {
  if (!hasKeys(value, ['basis'], ['defaults', 'runs', 'list'])) throw invalid('Le format du libellé est invalide.');
  const { basis } = value;
  if (typeof basis !== 'string' || basis.length > boardRichTextLimits.text || /[\r\p{Cs}]/u.test(basis)
      || typeof text !== 'string' || basis !== text.replace(/\r\n?/gu, '\n')) {
    throw invalid('La mise en forme doit correspondre au texte actuel.');
  }
  let defaults;
  if (Object.hasOwn(value, 'defaults')) {
    if (!hasKeys(value.defaults, [], defaultsKeys)) throw invalid('Le style de base du libellé est invalide.');
    defaults = normalizeStyle(value.defaults, defaultsKeys, links);
  }
  const runs = Object.hasOwn(value, 'runs') ? normalizeRuns(value.runs, basis, links) : [];
  const list = Object.hasOwn(value, 'list') ? normalizeList(value.list, basis) : [];
  const hasDefaults = defaults && Object.keys(defaults).length > 0;
  if (!hasDefaults && !runs.length && !list.length) throw invalid('Utilisez une valeur nulle pour retirer la mise en forme.');
  return { basis, ...(hasDefaults && { defaults }), ...(runs.length > 0 && { runs }), ...(list.length > 0 && { list }) };
}

function normalizeCells(value, cells, links) {
  if (!Array.isArray(value) || !value.length || value.length > boardRichTextLimits.cells || typeof cells?.get !== 'function') {
    throw invalid('La mise en forme accepte de 1 à 128 cellules textuelles.');
  }
  const entries = [];
  const seen = new Set();
  let bytes = 0;
  for (const entry of value) {
    if (!hasKeys(entry, ['rowId', 'columnId', 'format'])) throw invalid('Le format d’une cellule est invalide.');
    const { rowId, columnId } = entry;
    if (typeof rowId !== 'string' || typeof columnId !== 'string' || !uuid.test(rowId) || !uuid.test(columnId)) {
      throw invalid('La cellule doit avoir des identifiants de ligne et de colonne stables.');
    }
    const key = `${rowId}/${columnId}`;
    const text = cells.get(rowId)?.get(columnId);
    if (seen.has(key) || typeof text !== 'string') throw invalid('Une cellule textuelle est absente ou répétée.');
    seen.add(key);
    const format = normalizeLabel(entry.format, text, links);
    const cell = { rowId, columnId, format };
    bytes += encoder.encode(JSON.stringify(cell)).byteLength;
    checkSize(bytes);
    entries.push(cell);
  }
  return entries.sort((left, right) => left.rowId.localeCompare(right.rowId, 'en') || left.columnId.localeCompare(right.columnId, 'en'));
}

export function normalizeBoardTextFormat(input, source) {
  if (input === null) return null;
  const key = source?.kind;
  const field = key === 'label' ? 'label' : key === 'cells' ? 'cells' : undefined;
  if (!field || !hasKeys(input, ['version', field]) || input.version !== 1) {
    throw invalid('La version ou la portée de mise en forme est invalide.');
  }
  const links = new Set();
  const format = field === 'label'
    ? { version: 1, label: normalizeLabel(input.label, source.text, links) }
    : { version: 1, cells: normalizeCells(input.cells, source.cells, links) };
  checkSize(encoder.encode(JSON.stringify(format)).byteLength);
  return format;
}

export function hasRichTextLinks(format) {
  return Boolean(format?.label?.runs?.some(run => run.link !== undefined));
}

export function readBoardRichTextLinks(text, format) {
  const basis = text.replace(/\r\n?/gu, '\n');
  if (format?.label.basis !== basis) return [];
  const links = [];
  for (const { start, end, link } of format.label.runs ?? []) {
    const href = normalizeObjectLink(link);
    if (!href || start < 0 || end <= start || end > basis.length) continue;
    const previous = links.at(-1);
    if (previous?.href === href && previous.end === start) {
      previous.end = end;
      previous.label = basis.slice(previous.start, end);
    } else {
      links.push({ start, end, href, label: basis.slice(start, end) });
    }
  }
  return links;
}

export function normalizeEditableLabelFormat(input, text, { lists = false, links = false } = {}) {
  if (text !== null && (typeof text !== 'string' || /\p{Cs}/u.test(text))) throw invalid('Texte invalide.');
  const format = normalizeBoardTextFormat(input, { kind: 'label', text: text ?? '' });
  if ((!lists && format?.label.list) || (!links && hasRichTextLinks(format))) {
    throw invalid('Ce format n’est pas disponible avec cette version du texte enrichi.');
  }
  return format;
}

export function projectEditableLabelFormat(format, { lists = true, links = true } = {}) {
  if (!format) return null;
  const { basis, defaults, runs, list } = format.label;
  const stripList = !lists && Boolean(list);
  const stripLinks = !links && hasRichTextLinks(format);
  if (!stripList && !stripLinks) return format;
  const projectedRuns = stripLinks ? runs.flatMap(({ link, ...run }) => Object.keys(run).length > 2 ? [run] : []) : runs;
  const projectedList = stripList ? undefined : list;
  if (!defaults && !projectedRuns?.length && !projectedList?.length) return null;
  return normalizeBoardTextFormat({ version: format.version, label: {
    basis, ...(defaults && { defaults }), ...(projectedRuns?.length && { runs: projectedRuns }),
    ...(projectedList?.length && { list: projectedList }),
  } }, { kind: 'label', text: basis });
}

export function restoreEditableLabelLinks(canonical, projection, text) {
  if (!hasRichTextLinks(canonical)) return projection;
  const links = canonical.label.runs.filter(run => run.link !== undefined);
  const styles = projection?.label.runs ?? [];
  const boundary = [...new Set([...links, ...styles].flatMap(({ start, end }) => [start, end]))].sort((a, b) => a - b);
  const runs = [];
  let linkIndex = 0;
  let styleIndex = 0;
  for (let index = 1; index < boundary.length; index++) {
    const start = boundary[index - 1];
    const end = boundary[index];
    while (links[linkIndex]?.end <= start) linkIndex++;
    while (styles[styleIndex]?.end <= start) styleIndex++;
    const link = links[linkIndex]?.start <= start ? links[linkIndex].link : undefined;
    const style = styles[styleIndex]?.start <= start ? styles[styleIndex] : null;
    if (!style && !link) continue;
    const next = { ...style, start, end, ...(link && { link }) };
    const previous = runs.at(-1);
    if (previous?.end === start && runStyleKeys.every(key => previous[key] === next[key])) previous.end = end;
    else runs.push(next);
  }
  const { defaults, list } = projection?.label ?? {};
  return normalizeEditableLabelFormat({ version: 1, label: { basis: canonical.label.basis, runs,
    ...(defaults && { defaults }), ...(list && { list }) } }, text, { lists: true, links: true });
}
