import { createHash } from 'node:crypto';
import { boardWord } from './board-words.mjs';
import { compareClusterKeys, placeClusterFrames } from './note-cluster-geometry.mjs';
import { maximumClusterNotes } from './note-cluster-layout.mjs';
import { boardObjectInput, identifier, invalid, RequestError, requireRecord, requiredText } from './validation.mjs';
import { phrase } from './phrase.mjs';

const maximumOperations = 200;
const anonymousTitle = 'Contributions anonymes';

function nameKey(name) {
  return name.toLowerCase().normalize('NFC');
}

function collectAuthors(notes, attributions) {
  if (!Array.isArray(notes) || notes.length < 2 || notes.length > maximumClusterNotes) {
    throw invalid(phrase('Sélectionnez entre 2 et {max} notes.', { max: maximumClusterNotes }));
  }
  if (!(attributions instanceof Map)) throw invalid('Les attributions des notes sont invalides.');
  const ids = new Set();
  const active = new Map();
  const anonymous = { kind: 'anonymous', title: anonymousTitle, members: [] };
  const unknown = { kind: 'unknown', title: boardWord('unknownAuthor'), members: [] };
  for (const candidate of notes) {
    const note = requireRecord(candidate);
    if (note.type !== 'sticky' || note.groupId != null) {
      throw invalid('Sélectionnez des notes hors des groupes existants.');
    }
    const { id, x, y, w, h, locked } = boardObjectInput({ id: note.id, type: 'sticky', x: note.x, y: note.y, w: note.w, h: note.h,
      ...(note.locked !== undefined && { locked: note.locked }) });
    if (locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
    if (ids.has(id)) throw invalid('Les identifiants des notes doivent être distincts.');
    ids.add(id);
    const member = { id, x, y, w, h, parentId: note.frameParentId ?? null };
    const attribution = attributions.get(id);
    switch (attribution?.kind ?? 'unknown') {
      case 'active': {
        const key = identifier(attribution.key);
        const name = requiredText(attribution.name, 'Le nom de l’auteur', 100);
        const sortedName = nameKey(name);
        if (!active.has(key)) active.set(key, { kind: 'active', key, name, sortedName, members: [] });
        const group = active.get(key);
        if ((compareClusterKeys(sortedName, group.sortedName) || compareClusterKeys(name, group.name)) < 0) {
          group.name = name;
          group.sortedName = sortedName;
        }
        group.members.push(member);
        break;
      }
      case 'anonymous': anonymous.members.push(member); break;
      case 'unknown': unknown.members.push(member); break;
      default: throw invalid('L’attribution d’une note est invalide.');
    }
  }
  const groups = [...active.values()].sort((a, b) => compareClusterKeys(a.sortedName, b.sortedName) || compareClusterKeys(a.key, b.key));
  if (anonymous.members.length) groups.push(anonymous);
  if (unknown.members.length) groups.push(unknown);
  if (notes.length + groups.length > maximumOperations) {
    throw invalid(phrase('Le regroupement dépasse {max} opérations. Réduisez la sélection.', { max: maximumOperations }));
  }
  return { groups, ids };
}

function nameGroups(groups, publishNames) {
  const counts = new Map();
  const used = new Set();
  const suffixes = new Map();
  for (const group of groups) {
    if (group.kind === 'active') counts.set(group.sortedName, (counts.get(group.sortedName) ?? 0) + 1);
    else used.add(nameKey(group.title));
  }
  return groups.map((group, ordinal) => {
    if (group.kind !== 'active') return { ...group, ordinal };
    if (!publishNames) return { ...group, ordinal, title: boardWord('authorTitle', { number: ordinal + 1 }) };
    const { name, sortedName } = group;
    let title = name;
    if (counts.get(sortedName) > 1 || used.has(sortedName)) {
      let suffix = suffixes.get(sortedName) ?? 0;
      // Generated titles must not shadow another member's name or a special group.
      do { title = `${name} · ${++suffix}`; }
      while (counts.has(nameKey(title)) || used.has(nameKey(title)));
      suffixes.set(sortedName, suffix);
    }
    used.add(nameKey(title));
    return { ...group, ordinal, title };
  });
}

export function planNoteAuthorClusters(notes, attributions, options) {
  const { requestId: inputId, publishNames = false } = requireRecord(options);
  const requestId = identifier(inputId);
  if (typeof publishNames !== 'boolean') throw invalid('Indiquez explicitement si les noms doivent figurer dans les zones.');
  const classified = collectAuthors(notes, attributions);
  const groups = [];
  const placed = [];
  const layouts = placeClusterFrames(nameGroups(classified.groups, publishNames), ({ ordinal }) => {
    const identity = createHash('sha256').update(JSON.stringify([requestId, ordinal])).digest('hex');
    const id = `author-cluster-${identity}`;
    if (classified.ids.has(id)) throw invalid('La zone et les notes doivent avoir des identifiants distincts.');
    return id;
  }, ({ title }) => title);
  for (const { frame, group, placements } of layouts) {
    groups.push({ kind: group.kind, ...(group.kind === 'active' && { displayName: group.name }), noteCount: placements.length, frame });
    for (const { note, x, y } of placements) {
      placed.push({ id: note.id, x, y, parentId: frame.id, before: { x: note.x, y: note.y, parentId: note.parentId } });
    }
  }
  return { groups, notes: placed, copies: [] };
}
