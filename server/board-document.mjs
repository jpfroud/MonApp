import { prefixOf, writtenPrefix } from './former-name.mjs';
import { named, phrase, spokenError } from './phrase.mjs';

const blockId = /^[A-Za-z0-9_-]{1,64}$/u;
const blockKinds = new Set(['paragraph', 'heading', 'bullet', 'checklist']);
const blockKeys = ['id', 'kind', 'text'];
const checklistKeys = [...blockKeys, 'checked'];
const markdownPunctuation = /[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/gu;

export const boardDocumentLimits = Object.freeze({ title: 160, block: 2000, blocks: 64, encoded: 8192 });

export function blankBoardDocument() {
  return { title: '', blocks: [] };
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasExactKeys(value, keys) {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function normalizeLines(text) {
  return text.replace(/\r\n?/gu, '\n');
}

function boundedText(value, limit, label) {
  if (typeof value !== 'string') throw spokenError(phrase('{label} doit être du texte.', { label: named(label) }), TypeError);
  const text = normalizeLines(value);
  if (text.length > limit) throw spokenError(phrase('{label} accepte jusqu’à {max} caractères.', { label: named(label), max: limit }), RangeError);
  return text;
}

function normalizeDocument(document) {
  if (!isRecord(document) || !hasExactKeys(document, ['title', 'blocks']) || !Array.isArray(document.blocks)) {
    throw spokenError('Le format du document est invalide.', TypeError);
  }
  const title = boundedText(document.title, boardDocumentLimits.title, 'Le titre du document');
  if (document.blocks.length > boardDocumentLimits.blocks) {
    throw spokenError(phrase('Le document accepte jusqu’à {max} blocs.', { max: boardDocumentLimits.blocks }), RangeError);
  }
  const blocks = [];
  const ids = new Set();
  for (const block of document.blocks) {
    if (!isRecord(block) || !blockKinds.has(block.kind) || typeof block.id !== 'string' || !blockId.test(block.id)) {
      throw spokenError('Un bloc du document est invalide.', TypeError);
    }
    const { id, kind } = block;
    const isChecklist = kind === 'checklist';
    if (!hasExactKeys(block, isChecklist ? checklistKeys : blockKeys) || (isChecklist && typeof block.checked !== 'boolean')) {
      throw spokenError('Les propriétés d’un bloc du document sont invalides.', TypeError);
    }
    if (ids.has(id)) throw spokenError('Deux blocs du document utilisent le même identifiant.', TypeError);
    ids.add(id);
    const text = boundedText(block.text, boardDocumentLimits.block, 'Le texte d’un bloc');
    blocks.push(isChecklist ? { id, kind, text, checked: block.checked } : { id, kind, text });
  }
  return { title, blocks };
}

export function encodeBoardDocument(document) {
  const encoded = writtenPrefix('document') + JSON.stringify(normalizeDocument(document));
  if (encoded.length > boardDocumentLimits.encoded) {
    throw spokenError('Le contenu total du document dépasse la taille disponible. Raccourcissez quelques blocs.', RangeError);
  }
  return encoded;
}

export function decodeBoardDocument(value) {
  const prefix = prefixOf('document', value);
  if (!prefix || value.length > boardDocumentLimits.encoded) return null;
  try {
    const written = value.slice(prefix.length);
    const document = JSON.parse(written);
    return JSON.stringify(normalizeDocument(document)) === written ? document : null;
  } catch {
    return null;
  }
}

export function boardDocumentText(document) {
  return [document.title, ...document.blocks.map(block => block.text)].filter(Boolean).map(normalizeLines).join('\n');
}

function markdownLines(text) {
  return normalizeLines(text).split('\n').map(line => line.replace(markdownPunctuation, '\\$&')
    .replace(/^[ \t]+|[ \t]+$/gu, whitespace => Array.from(whitespace, char => char === '\t' ? '&#9;' : '&#32;').join('')));
}

function markdownHeading(lines, marker) {
  const [first, ...rest] = lines;
  return `${marker}${first ? ` ${first}` : ''}${rest.length ? `\n\n${rest.join('  \n')}` : ''}`;
}

export function boardDocumentMarkdown(document) {
  let markdown = document.title ? markdownHeading(markdownLines(document.title), '#') : '';
  let previousList = false;
  for (const block of document.blocks) {
    const list = block.kind === 'bullet' || block.kind === 'checklist';
    const lines = markdownLines(block.text);
    let content;
    if (list) {
      const taskMarker = block.kind === 'checklist' ? `[${block.checked ? 'x' : ' '}] ` : '';
      const [first, ...rest] = lines;
      content = [`- ${taskMarker}${first}`, ...rest.map(line => `  ${line}`)].join('  \n');
    } else if (block.kind === 'heading') {
      content = markdownHeading(lines, '##');
    } else {
      content = lines.join('  \n');
    }
    if (markdown) markdown += list && previousList ? '\n' : '\n\n';
    markdown += content;
    previousList = list;
  }
  return markdown ? `${markdown}\n` : '';
}
