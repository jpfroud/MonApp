import { createHash } from 'node:crypto';
import { aiObjectId } from './ai/object-mark.mjs';
import { placeClusterFrames } from './note-cluster-geometry.mjs';
import { selectableNotes } from './note-keyword-cluster-layout.mjs';
import { identifier, invalid, requireRecord } from './validation.mjs';
import { phrase } from './phrase.mjs';

const maximumOperations = 200;

/** Zones d’un tri par thème accepté. Aucune copie, aucun texte changé : les notes ne font que se déplacer, à l’écart du reste. */
export function planNoteThemeClusters(notes, options, obstacles) {
  const { requestId, groups } = requireRecord(options);
  identifier(requestId);
  const { selected, ids } = selectableNotes(notes);
  const byId = new Map(selected.map(note => [note.id, note]));
  if (selected.length + groups.length > maximumOperations) throw invalid(phrase('Le regroupement dépasse {max} opérations. Réduisez la sélection.', { max: maximumOperations }));
  const partition = groups.map(({ title, noteIds }, ordinal) => ({ title, ordinal, members: noteIds.map(id => byId.get(id)) }));
  const layouts = placeClusterFrames(partition, ({ ordinal }) => {
    const id = aiObjectId(createHash('sha256').update(JSON.stringify([requestId, ordinal])).digest('hex'));
    if (ids.has(id)) throw invalid('La zone et les post-it doivent avoir des identifiants distincts.');
    return id;
  }, ({ title }) => title, obstacles);
  return {
    groups: layouts.map(({ frame, group: { title }, placements }) => ({ title, noteCount: placements.length, frame })),
    notes: layouts.flatMap(({ frame, placements }) => placements.map(({ note, x, y }) => ({ id: note.id, x, y, parentId: frame.id,
      before: { x: note.x, y: note.y, parentId: note.parentId } }))),
    copies: [],
  };
}
