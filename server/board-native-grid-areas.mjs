import { fitsUnderGrid, gridAreaLimit, layoutGridArea, otherBox } from './grid-area-layout.mjs';
import { coordinate, identifier, invalid, requireRecord } from './validation.mjs';

// Déplacer une grille additionne des pas qui ne tombent pas juste : l’arrondi ne la dérange pas.
const near = (left, right) => Math.abs(left - right) <= 1e-6;

export function normalizeNativeGridAreas(input, objects) {
  if (!Array.isArray(input) || input.length > objects.length) throw invalid('Les zones en grille de l’archive sont invalides.');
  if (!input.length) return [];

  const objectsById = new Map(objects.map(object => [object.id, object]));
  if (objectsById.size !== objects.length) throw invalid('Un objet de l’archive est répété.');
  const described = new Set();
  const membersByFrame = Map.groupBy(objects.filter(object => object.frameParentId != null), object => object.frameParentId);
  const entries = input.map(value => {
    const entry = requireRecord(value);
    if (Object.keys(entry).length !== 2 || !Object.hasOwn(entry, 'objectId') || !Object.hasOwn(entry, 'noteIds')
      || !Array.isArray(entry.noteIds) || entry.noteIds.length > gridAreaLimit) {
      throw invalid('Une zone en grille de l’archive est invalide.');
    }
    const objectId = identifier(entry.objectId);
    const frame = objectsById.get(objectId);
    if (described.has(objectId) || frame?.type !== 'frame' || frame.frameParentId != null
      || frame.groupId != null || (frame.rotation ?? 0) !== 0) {
      throw invalid('Une zone en grille doit désigner une seule zone autonome de l’archive.');
    }
    const noteIds = entry.noteIds.map(identifier);
    const members = new Set(noteIds);
    if (members.size !== noteIds.length) throw invalid('Un post-it apparaît plusieurs fois dans la zone.');
    const notes = noteIds.map(id => {
      const note = objectsById.get(id);
      if (note?.type !== 'sticky' || note.frameParentId !== objectId || note.groupId != null || (note.rotation ?? 0) !== 0
        || note.fromId || note.toId || Object.hasOwn(note, 'mindMapParentId')) {
        throw invalid('Les membres de la zone doivent être des post-it rattachés à la zone correspondante.');
      }
      return note;
    });
    // Tout ce qui n’est pas un post-it se tient dessous, à la place que l’archive lui donne.
    const others = (membersByFrame.get(objectId) ?? []).filter(object => !members.has(object.id));
    if (!others.every(fitsUnderGrid)) throw invalid('Un objet rattaché à une zone manque dans son ordre.');
    const layout = layoutGridArea(frame, notes, others);
    if (layout.w !== frame.w || !near(layout.h, frame.h)
      || others.some(object => otherBox(object).y < layout.below - 1e-6)
      || layout.placements.some((point, index) => !near(notes[index].x, point.x) || !near(notes[index].y, point.y))) {
      throw invalid('Les positions de l’archive ne correspondent pas à l’ordre de la zone en grille.');
    }
    coordinate(frame.x + frame.w);
    coordinate(frame.y + frame.h);
    described.add(objectId);
    return { objectId, noteIds };
  });

  return entries.sort((first, second) => first.objectId < second.objectId ? -1 : 1);
}

/** Grilles d’un tableau enregistré. Une grille que ce format ne sait pas décrire devient une zone libre : elle n’empêche pas de copier ou de restaurer le reste. */
export function nativeGridAreasFromObjects(objects) {
  const entries = objects.flatMap(object => {
    if (object.gridArea === undefined) return [];
    if (object.gridArea?.version !== 1) throw invalid('Le mode de la zone en grille est inconnu.');
    return [{ objectId: object.id, noteIds: object.gridArea.noteIds }];
  });
  try { return normalizeNativeGridAreas(entries, objects); }
  catch {
    // Chaque grille se relit avec ses seuls membres : le tableau entier coûterait son carré.
    const byId = new Map(objects.map(object => [object.id, object]));
    const members = Map.groupBy(objects.filter(object => object.frameParentId != null), object => object.frameParentId);
    return entries.flatMap(entry => {
      try { return normalizeNativeGridAreas([entry], [byId.get(entry.objectId), ...(members.get(entry.objectId) ?? [])]); } catch { return []; }
    });
  }
}

/** Tout ce que l’écriture d’une grille touche : elle, ses post-it et les objets posés dessous. */
export function gridAreaIds(gridAreas, objects) {
  const grids = new Set(gridAreas.map(({ objectId }) => objectId));
  return objects.flatMap(({ id, frameParentId }) => grids.has(id) || grids.has(frameParentId) ? [id] : []);
}

export function attachNativeGridAreas(objects, gridAreas) {
  const noteIdsByFrame = new Map(gridAreas.map(({ objectId, noteIds }) => [objectId, noteIds]));
  return objects.map(object => {
    const noteIds = noteIdsByFrame.get(object.id);
    return noteIds ? { ...object, gridArea: { version: 1, noteIds } } : object;
  });
}
