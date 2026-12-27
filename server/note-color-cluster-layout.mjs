import { createHash } from 'node:crypto';
import { compareClusterKeys, placeClusterFrames } from './note-cluster-geometry.mjs';
import { maximumClusterNotes } from './note-cluster-layout.mjs';
import { boardObjectInput, identifier, invalid, RequestError, requireRecord, requiredText } from './validation.mjs';
import { phrase } from './phrase.mjs';

const maximumColors = 8;
const maximumOperations = 200;
const defaultFill = '#fff1a5';

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function colorKey(fill) {
  const value = fill.trim();
  if (!/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.test(value)) return `imported-${digest(value)}`;
  const hex = value.slice(1).toLowerCase();
  const expanded = hex.length <= 4 ? Array.from(hex, digit => digit + digit).join('') : hex;
  return `#${expanded.length === 8 && expanded.endsWith('ff') ? expanded.slice(0, 6) : expanded}`;
}

function classifyNotes(notes) {
  if (!Array.isArray(notes) || notes.length < 2 || notes.length > maximumClusterNotes) {
    throw invalid(phrase('Sélectionnez entre 2 et {max} post-it.', { max: maximumClusterNotes }));
  }
  const byColor = new Map();
  const ids = new Set();
  for (const candidate of notes) {
    const note = requireRecord(candidate);
    if (note.type !== 'sticky' || note.groupId != null) {
      throw invalid('Sélectionnez des post-it hors des groupes existants.');
    }
    const { id, x, y, w, h, locked, fill } = boardObjectInput({ id: note.id, type: 'sticky', x: note.x, y: note.y, w: note.w, h: note.h,
      ...(note.locked !== undefined && { locked: note.locked }), fill: note.fill ?? note.color ?? defaultFill });
    if (locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
    if (ids.has(id)) throw invalid('Les identifiants des post-it doivent être distincts.');
    ids.add(id);
    const key = colorKey(fill);
    if (!byColor.has(key)) byColor.set(key, []);
    byColor.get(key).push({ id, x, y, w, h, parentId: note.frameParentId ?? null });
  }
  if (byColor.size < 2 || byColor.size > maximumColors) {
    throw invalid(phrase('Sélectionnez des post-it de 2 à {max} couleurs.', { max: maximumColors }));
  }
  if (notes.length + byColor.size > maximumOperations) {
    throw invalid(phrase('Le regroupement dépasse {max} opérations. Réduisez la sélection.', { max: maximumOperations }));
  }
  return { ids, groups: [...byColor].sort(([left], [right]) => compareClusterKeys(left, right)) };
}

export function colorClusterGroups(notes) {
  return classifyNotes(notes).groups.map(([color, members]) => ({ color, noteCount: members.length }));
}

function titlesByColor(value, groups) {
  const invalidTitles = () => invalid('Indiquez un titre pour chacune des couleurs de la sélection.');
  if (!Array.isArray(value) || value.length !== groups.length) throw invalidTitles();
  const titles = new Map();
  for (const candidate of value) {
    const entry = requireRecord(candidate);
    if (Object.keys(entry).length !== 2 || !Object.hasOwn(entry, 'color') || !Object.hasOwn(entry, 'title')
      || typeof entry.color !== 'string' || titles.has(entry.color)) throw invalidTitles();
    titles.set(entry.color, requiredText(entry.title, 'Le titre de la zone', 120));
  }
  if (groups.some(([color]) => !titles.has(color))) throw invalidTitles();
  return titles;
}

export function planNoteColorClusters(notes, options) {
  const input = requireRecord(options);
  const requestId = identifier(input.requestId);
  const classified = classifyNotes(notes);
  const titles = titlesByColor(input.titles, classified.groups);
  const placements = placeClusterFrames(classified.groups.map(([color, members]) => ({ color, members })), ({ color }) => {
    const id = `color-cluster-${digest([requestId, color])}`;
    if (classified.ids.has(id)) throw invalid('La zone et les post-it doivent avoir des identifiants distincts.');
    return id;
  }, ({ color }) => titles.get(color));
  const groups = [];
  const groupedNotes = [];
  for (const { group: { color }, frame, placements: members } of placements) {
    groups.push({ color, frame, noteCount: members.length });
    for (const { note, x, y } of members) {
      groupedNotes.push({ id: note.id, x, y, parentId: frame.id, color, before: { x: note.x, y: note.y, parentId: note.parentId } });
    }
  }
  return { groups, notes: groupedNotes };
}
