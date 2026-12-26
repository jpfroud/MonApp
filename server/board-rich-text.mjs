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
const runStyleKeys = ['family', 'bold', 'italic', 'underline', 'strikethrough', 'color', 'link', 'highlight'];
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
    } else if (key === 'highlight') {
      if (typeof field !== 'string' || !color.test(field)) throw invalid('La couleur de surlignage est invalide.');
      style.highlight = field.toLowerCase();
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
    if (hasRichTextHighlights({ label: format })) throw invalid('Une cellule n’accepte pas de surlignage.');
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

export function hasRichTextHighlights(format) {
  return Boolean(format?.label?.runs?.some(run => run.highlight !== undefined));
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

export function normalizeEditableLabelFormat(input, text, { lists = false, links = false, highlights = false } = {}) {
  if (text !== null && (typeof text !== 'string' || /\p{Cs}/u.test(text))) throw invalid('Texte invalide.');
  const format = normalizeBoardTextFormat(input, { kind: 'label', text: text ?? '' });
  if ((!lists && format?.label.list) || (!links && hasRichTextLinks(format)) || (!highlights && hasRichTextHighlights(format))) {
    throw invalid('Ce format n’est pas disponible avec cette version du texte enrichi.');
  }
  return format;
}

/** Sans `highlights: true`, le surlignage est retiré : une page ou un serveur d’avant refuserait tout le format. */
export function projectEditableLabelFormat(format, { lists = true, links = true, highlights = false } = {}) {
  if (!format) return null;
  const { basis, defaults, runs, list } = format.label;
  const stripList = !lists && Boolean(list);
  const stripLinks = !links && hasRichTextLinks(format);
  const stripHighlights = !highlights && hasRichTextHighlights(format);
  if (!stripList && !stripLinks && !stripHighlights) return format;
  const projectedRuns = stripLinks || stripHighlights ? runs.flatMap(({ link, highlight, ...style }) => {
    const run = { ...style, ...(!stripLinks && link !== undefined && { link }), ...(!stripHighlights && highlight !== undefined && { highlight }) };
    return Object.keys(run).length > 2 ? [run] : [];
  }) : runs;
  const projectedList = stripList ? undefined : list;
  if (!defaults && !projectedRuns?.length && !projectedList?.length) return null;
  // Retirer le seul surlignage d’un format déjà validé ne demande que de réunir les plages redevenues identiques, sans relire le texte.
  if (!stripList && !stripLinks) {
    return { version: format.version, label: { basis, ...(defaults && { defaults }),
      ...(projectedRuns.length && { runs: withMarks([], projectedRuns, 'highlight') }), ...(list && { list }) } };
  }
  return normalizeBoardTextFormat({ version: format.version, label: {
    basis, ...(defaults && { defaults }), ...(projectedRuns?.length && { runs: projectedRuns }),
    ...(projectedList?.length && { list: projectedList }),
  } }, { kind: 'label', text: basis });
}

/** Pose sur des plages de style celles d’un seul réglage, `key` : liens ou surlignage. */
function withMarks(marks, styles, key) {
  const boundary = [...new Set([...marks, ...styles].flatMap(({ start, end }) => [start, end]))].sort((a, b) => a - b);
  const runs = [];
  let markIndex = 0;
  let styleIndex = 0;
  for (let index = 1; index < boundary.length; index++) {
    const start = boundary[index - 1];
    const end = boundary[index];
    while (marks[markIndex]?.end <= start) markIndex++;
    while (styles[styleIndex]?.end <= start) styleIndex++;
    const mark = marks[markIndex]?.start <= start ? marks[markIndex][key] : undefined;
    const style = styles[styleIndex]?.start <= start ? styles[styleIndex] : null;
    if (!style && !mark) continue;
    const next = { ...style, start, end, ...(mark && { [key]: mark }) };
    const previous = runs.at(-1);
    if (previous?.end === start && runStyleKeys.every(name => previous[name] === next[name])) previous.end = end;
    else runs.push(next);
  }
  return runs;
}

export function restoreEditableLabelLinks(canonical, projection, text) {
  if (!hasRichTextLinks(canonical)) return projection;
  const runs = withMarks(canonical.label.runs.filter(run => run.link !== undefined), projection?.label.runs ?? [], 'link');
  const { defaults, list } = projection?.label ?? {};
  return normalizeEditableLabelFormat({ version: 1, label: { basis: canonical.label.basis, runs,
    ...(defaults && { defaults }), ...(list && { list }) } }, text, { lists: true, links: true, highlights: true });
}

/** Plages surlignées seules, contiguës et de même couleur réunies. */
export function richTextHighlights(format) {
  const marks = [];
  for (const { start, end, highlight } of format?.label?.runs ?? []) {
    if (highlight === undefined) continue;
    const previous = marks.at(-1);
    if (previous?.end === start && previous.highlight === highlight) previous.end = end;
    else marks.push({ start, end, highlight });
  }
  return marks;
}

/** Format et surlignage réunis ; les plages posées l’emportent sur celles que le format porterait déjà. */
export function withRichTextHighlights(format, marks, text) {
  if (!marks.length) return format;
  const { defaults, list, runs = [] } = format?.label ?? {};
  return normalizeEditableLabelFormat({ version: 1, label: { basis: (text ?? '').replace(/\r\n?/gu, '\n'), runs: withMarks(marks, runs, 'highlight'),
    ...(defaults && { defaults }), ...(list && { list }) } }, text, { lists: true, links: true, highlights: true });
}

/**
 * Même réunion pour une lecture : le format et les plages ont été validés à l’écriture sur ce même texte. Le découper de nouveau à chaque
 * lecture coûterait cher sur un tableau très surligné ; seules les limites, que le format a pu approcher depuis, sont revues.
 */
export function joinSavedHighlights(format, marks, text) {
  const { defaults, list, runs = [] } = format?.label ?? {};
  const merged = withMarks(marks, runs, 'highlight').map(run => ({ start: run.start, end: run.end,
    ...Object.fromEntries(runStyleKeys.flatMap(key => run[key] === undefined ? [] : [[key, run[key]]])) }));
  if (merged.length > boardRichTextLimits.runs) return format;
  const joined = { version: 1, label: { basis: text, ...(defaults && { defaults }), runs: merged, ...(list && { list }) } };
  checkSize(encoder.encode(JSON.stringify(joined)).byteLength);
  return joined;
}

/** Plages reportées d’un texte au suivant : hors de la partie réécrite, elles restent ; à l’intérieur, seule celle qui la contient s’étend. */
function movedHighlights(marks, before, after) {
  if (before === after) return marks;
  const old = [...graphemes.segment(before)], next = [...graphemes.segment(after)];
  let head = 0;
  while (head < old.length && head < next.length && old[head].segment === next[head].segment) head++;
  let oldTail = old.length, nextTail = next.length;
  while (oldTail > head && nextTail > head && old[oldTail - 1].segment === next[nextTail - 1].segment) { oldTail--; nextTail--; }
  const start = old[head]?.index ?? before.length;
  const oldEnd = old[oldTail]?.index ?? before.length;
  const newEnd = next[nextTail]?.index ?? after.length;
  return marks.flatMap(mark => {
    if (mark.start < start && mark.end > oldEnd || mark.start <= start && mark.end >= oldEnd && mark.start < oldEnd) {
      const end = mark.end - oldEnd + newEnd;
      return end > mark.start ? [{ ...mark, end }] : [];
    }
    return [
      ...(mark.start < start ? [{ ...mark, end: Math.min(mark.end, start) }] : []),
      ...(mark.end > oldEnd ? [{ ...mark, start: Math.max(mark.start, oldEnd) - oldEnd + newEnd, end: mark.end - oldEnd + newEnd }] : []),
    ];
  });
}

/** Garde à `next` le surlignage de `current`, reporté sur le nouveau texte. Ce que `next` surligne lui-même passe avant. */
export function carryHighlights(current, next, text) {
  if (!hasRichTextHighlights(current)) return next;
  return addHighlights(next, movedHighlights(richTextHighlights(current), current.label.basis, (text ?? '').replace(/\r\n?/gu, '\n')), text);
}

/** Pose des plages sous celles que `format` porte déjà. L’auteur ne les voit pas : si elles dépassent les limites du format, son texte passe sans elles. */
export function addHighlights(format, marks, text) {
  try { return withRichTextHighlights(withRichTextHighlights(format, marks, text), richTextHighlights(format), text); }
  catch { return format; }
}

const sameFormat = (left, right) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);

/** L’auteur voyait-il cet état ? Oui aussi si seul le surlignage lui manquait : page d’avant, ou passage surligné entre-temps. */
export function seesFormat(current, seen) {
  return sameFormat(current, seen) || hasRichTextHighlights(current) && sameFormat(projectEditableLabelFormat(current), seen);
}

/** Format à écrire : un surlignage que l’auteur ne voyait pas n’a pas été retiré par lui. */
export function keepUnseenHighlights(current, seen, next, text) {
  return sameFormat(current, seen) ? next : carryHighlights(current, next, text);
}
