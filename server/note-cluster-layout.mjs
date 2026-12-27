import { newFrameStyle, newFrameTitleRoom, titledFrameBox } from './frame-appearance.mjs';
import { outlineObjectKinds } from './outline-step-kinds.mjs';
import { boardObjectInput, coordinate, identifier, invalid, RequestError, requireRecord, requiredText } from './validation.mjs';
import { phrase } from './phrase.mjs';

export const maximumClusterNotes = 199;
const frameMargin = 32;
const parentAreaTypes = new Set(['sticky', 'text', 'frame', ...outlineObjectKinds]);

export function planNoteCluster(notes, options) {
  if (!Array.isArray(notes) || notes.length < 2 || notes.length > maximumClusterNotes) {
    throw invalid(phrase('Sélectionnez entre 2 et {max} post-it.', { max: maximumClusterNotes }));
  }
  const { frameId, title, parentArea } = requireRecord(options);
  const id = identifier(frameId);
  const text = requiredText(title, 'Le titre de la zone', 120);
  const ids = new Set([id]);
  const positions = [];
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;

  for (const candidate of notes) {
    const note = requireRecord(candidate);
    if (parentArea) {
      if (!parentAreaTypes.has(note.type) || note.fromId || note.toId || Object.hasOwn(note, 'mindMapParentId') || note.rotationActive || note.turned || note.gridArea
        || note.opacity === 0 || note.w <= 0 || note.h <= 0) {
        throw invalid('Sélectionnez des objets visibles et autonomes ou des zones libres.');
      }
    } else if (note.type !== 'sticky' || note.groupId != null) {
      throw invalid('Sélectionnez des post-it hors des groupes existants.');
    }
    const { id: noteId, x, y, w, h, locked } = boardObjectInput({
      id: note.id, type: note.type, x: note.x, y: note.y, w: note.w, h: note.h,
      ...(note.locked !== undefined && { locked: note.locked }),
    });
    if (locked) throw new RequestError(409, 'object_locked', 'Un objet de la sélection est verrouillé.');
    if (ids.has(noteId)) throw invalid('La zone et les post-it doivent avoir des identifiants distincts.');
    ids.add(noteId);
    positions.push({ id: noteId, x, y, parentId: note.frameParentId ?? null });

    // Notes are rendered as axis-aligned rectangles even when a stored rotation is present.
    left = Math.min(left, x);
    top = Math.min(top, note.type === 'frame' ? titledFrameBox({ ...note, x, y, w, h }).y : y);
    right = Math.max(right, x + w);
    bottom = Math.max(bottom, y + h);
  }

  const x = coordinate(left - frameMargin);
  const y = coordinate(top - newFrameTitleRoom);
  const w = coordinate(right + frameMargin) - x;
  const h = coordinate(bottom + frameMargin) - y;
  const frame = boardObjectInput({ id, type: 'frame', x, y, w, h, text, ...newFrameStyle });
  return { frame, notes: positions };
}
