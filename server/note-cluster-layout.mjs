import { boardObjectInput, coordinate, identifier, invalid, RequestError, requireRecord, requiredText } from './validation.mjs';
import { frameHierarchyLimits } from './frame-hierarchy.mjs';

export const maximumClusterNotes = frameHierarchyLimits.members - 1;
const frameMargin = 32;
const parentAreaTypes = new Set(['sticky', 'text', 'rect', 'ellipse', 'image', 'frame']);

export function planNoteCluster(notes, options) {
  if (!Array.isArray(notes) || notes.length < 2 || notes.length > maximumClusterNotes) {
    throw invalid(`Sélectionnez entre 2 et ${maximumClusterNotes} notes.`);
  }
  const { frameId, title, parentArea } = requireRecord(options);
  const id = identifier(frameId);
  const text = requiredText(title, 'Le titre du cadre', 120);
  const ids = new Set([id]);
  const positions = [];
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  for (const candidate of notes) {
    const note = requireRecord(candidate);
    if (parentArea) {
      if (!parentAreaTypes.has(note.type) || note.frameParentId != null || note.groupId != null
        || note.fromId || note.toId || Object.hasOwn(note, 'mindMapParentId') || note.rotationActive || note.gridArea
        || note.opacity === 0 || note.w <= 0 || note.h <= 0) {
        throw invalid('Sélectionnez des objets visibles et autonomes ou des cadres libres.');
      }
    } else if (note.type !== 'sticky' || note.frameParentId != null || note.groupId != null) {
      throw invalid('Sélectionnez des notes à la racine du tableau et hors des groupes existants.');
    }
    const { id: noteId, x, y, w, h, locked } = boardObjectInput({
      id: note.id, type: note.type, x: note.x, y: note.y, w: note.w, h: note.h,
      ...(note.locked !== undefined && { locked: note.locked }),
    });
    if (locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
    if (ids.has(noteId)) throw invalid('Le cadre et les notes doivent avoir des identifiants distincts.');
    ids.add(noteId);
    positions.push({ id: noteId, x, y, parentId: null });

    // Notes are rendered as axis-aligned rectangles even when a stored rotation is present.
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + w);
    bottom = Math.max(bottom, y + h);
  }

  const x = coordinate(left - frameMargin);
  const y = coordinate(top - frameMargin);
  const w = coordinate(right + frameMargin) - x;
  const h = coordinate(bottom + frameMargin) - y;
  const frame = boardObjectInput({ id, type: 'frame', x, y, w, h, text });
  return { frame, notes: positions };
}
