import { createHash } from 'node:crypto';
import { boardWord } from './board-words.mjs';
import { placeClusterFrames } from './note-cluster-geometry.mjs';
import { maximumClusterNotes } from './note-cluster-layout.mjs';
import { sharedNoteKeywords } from './note-keyword-terms.mjs';
import { boardObjectInput, identifier, invalid, RequestError, requireRecord } from './validation.mjs';
import { phrase } from './phrase.mjs';

const maximumOperations = 200;
/** Notes que l’on peut ranger ensemble : hors des groupes, sans verrou, toutes distinctes. */
export function selectableNotes(notes) {
  if (!Array.isArray(notes) || notes.length < 2 || notes.length > maximumClusterNotes) {
    throw invalid(phrase('Sélectionnez entre 2 et {max} post-it.', { max: maximumClusterNotes }));
  }
  const ids = new Set();
  const selected = notes.map(candidate => {
    const note = requireRecord(candidate);
    if (note.type !== 'sticky' || note.groupId != null) {
      throw invalid('Sélectionnez des post-it hors des groupes existants.');
    }
    const { id, x, y, w, h, locked, text } = boardObjectInput({ id: note.id, type: 'sticky', x: note.x, y: note.y, w: note.w, h: note.h,
      ...(note.locked !== undefined && { locked: note.locked }), ...(note.text !== undefined && { text: note.text }) });
    if (locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
    if (ids.has(id)) throw invalid('Les identifiants des post-it doivent être distincts.');
    ids.add(id);
    return { id, x, y, w, h, text, parentId: note.frameParentId ?? null };
  });
  return { selected, ids };
}

function keywordGroups(notes) {
  const assigned = new Uint8Array(notes.length);
  const groups = [];
  for (const [keyword, hits] of sharedNoteKeywords(notes)) {
    const free = hits.filter(index => !assigned[index]);
    if (free.length < 2) continue;
    for (const index of free) assigned[index] = 1;
    groups.push({ keyword, members: free.map(index => notes[index]) });
  }
  const unmatched = notes.filter((_, index) => !assigned[index]);
  if (unmatched.length) groups.push({ keyword: null, members: unmatched });
  if (notes.length + groups.length > maximumOperations) {
    throw invalid(phrase('Le regroupement dépasse {max} opérations. Réduisez la sélection.', { max: maximumOperations }));
  }
  return groups;
}

export function planNoteKeywordClusters(notes, options) {
  const requestId = identifier(requireRecord(options).requestId);
  const { selected, ids } = selectableNotes(notes);
  const groups = [];
  const placed = [];
  const partition = keywordGroups(selected).map((group, ordinal) => ({ ...group, ordinal }));
  const layouts = placeClusterFrames(partition, ({ ordinal }) => {
    const digest = createHash('sha256').update(JSON.stringify([requestId, ordinal])).digest('hex');
    const id = `keyword-cluster-${digest}`;
    if (ids.has(id)) throw invalid('La zone et les post-it doivent avoir des identifiants distincts.');
    return id;
  }, ({ keyword }) => keyword ?? boardWord('noKeyword'));
  for (const { frame, group: { keyword }, placements } of layouts) {
    groups.push({ keyword, noteCount: placements.length, frame });
    for (const { note, x, y } of placements) {
      placed.push({ id: note.id, x, y, parentId: frame.id, before: { x: note.x, y: note.y, parentId: note.parentId } });
    }
  }
  return { groups, notes: placed, copies: [] };
}
