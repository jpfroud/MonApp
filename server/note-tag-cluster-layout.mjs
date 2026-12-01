import { createHash } from 'node:crypto';
import { compareClusterKeys, placeClusterFrames } from './note-cluster-geometry.mjs';
import { maximumClusterNotes } from './note-cluster-layout.mjs';
import { stickyTagKey, stickyTagLabel, stickyTagLimit } from './sticky-tags.mjs';
import { boardObjectInput, identifier, invalid, RequestError, requireRecord } from './validation.mjs';

const maximumTags = 8;
const maximumOperations = 200;
const untaggedTitle = 'Sans étiquette';

function canonicalTags(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > stickyTagLimit) throw invalid(`Une note accepte au maximum ${stickyTagLimit} étiquettes.`);
  const tags = new Map();
  for (const rawLabel of value) {
    // Some older notes have a valid icon-only label. Keep those labels when organizing existing notes.
    const label = stickyTagLabel(rawLabel, true);
    if (label === null) throw invalid('Une étiquette de la sélection est invalide.');
    const key = stickyTagKey(label);
    if (!tags.has(key) || compareClusterKeys(label, tags.get(key)) < 0) tags.set(key, label);
  }
  return [...tags].sort(([left], [right]) => compareClusterKeys(left, right));
}

function groupByTag(notes) {
  if (!Array.isArray(notes) || notes.length < 2 || notes.length > maximumClusterNotes) {
    throw invalid(`Sélectionnez entre 2 et ${maximumClusterNotes} notes.`);
  }
  const groups = new Map();
  const ids = new Set();
  let memberships = 0;
  for (const candidate of notes) {
    const note = requireRecord(candidate);
    if (note.type !== 'sticky' || note.frameParentId != null || note.groupId != null) {
      throw invalid('Sélectionnez des notes à la racine du tableau et hors des groupes existants.');
    }
    const { id, x, y, w, h, locked } = boardObjectInput({ id: note.id, type: 'sticky', x: note.x, y: note.y, w: note.w, h: note.h,
      ...(note.locked !== undefined && { locked: note.locked }) });
    if (locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
    if (ids.has(id)) throw invalid('Les identifiants des notes doivent être distincts.');
    ids.add(id);
    const tags = canonicalTags(note.tags);
    const entries = tags.length ? tags : [[null, untaggedTitle]];
    const originalTag = entries[0][0];
    for (const [tag, label] of entries) {
      if (!groups.has(tag)) groups.set(tag, { tag, title: label, members: [] });
      const group = groups.get(tag);
      if (compareClusterKeys(label, group.title) < 0) group.title = label;
      group.members.push({ id, x, y, w, h, copy: tag !== originalTag });
      memberships += 1;
    }
  }
  if (groups.size - Number(groups.has(null)) > maximumTags) {
    throw invalid(`Sélectionnez des notes portant au maximum ${maximumTags} étiquettes distinctes.`);
  }
  if (memberships + groups.size > maximumOperations) {
    throw invalid(`Le regroupement dépasse ${maximumOperations} opérations. Réduisez la sélection.`);
  }
  const sorted = [...groups.values()].sort(({ tag: left }, { tag: right }) => {
    if (left === right) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return compareClusterKeys(left, right);
  });
  return { groups: sorted, ids };
}

export function planNoteTagClusters(notes, options) {
  const requestId = identifier(requireRecord(options).requestId);
  const grouped = groupByTag(notes);
  function reserve(prefix, key) {
    const id = `${prefix}-${createHash('sha256').update(JSON.stringify(key)).digest('hex')}`;
    if (grouped.ids.has(id)) throw invalid('Les cadres, les notes et les copies doivent avoir des identifiants distincts.');
    grouped.ids.add(id);
    return id;
  }

  const layouts = placeClusterFrames(grouped.groups, ({ tag }) => reserve('tag-cluster', [requestId, tag]), ({ title }) => title);
  const groups = [];
  const originals = [];
  const copies = [];
  for (const { group: { tag }, frame, placements } of layouts) {
    let copyCount = 0;
    for (const { note, x, y } of placements) {
      if (note.copy) {
        copies.push({ id: reserve('tag-cluster-copy', [requestId, note.id, tag]), sourceId: note.id, x, y, parentId: frame.id });
        copyCount += 1;
      } else {
        originals.push({ id: note.id, x, y, parentId: frame.id, before: { x: note.x, y: note.y, parentId: null } });
      }
    }
    groups.push({ tag, frame, originalCount: placements.length - copyCount, copyCount });
  }
  return { groups, notes: originals, copies };
}
