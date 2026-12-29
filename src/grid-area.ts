import type { BoardObject, Point } from './model';
import { shownFrame } from '../server/frame-appearance.mjs';
import { gridNoteAppearance, type GridNoteAppearance } from '../server/grid-area-command.mjs';
import { carriedOthers, gridAreaLimit, gridColumns, layoutGridArea, widthOfOthers } from '../server/grid-area-layout.mjs';
import { contentOfArea, gridMembers } from '../server/grid-area-settle.mjs';
import { carriedOrder } from './grid-area-order.ts';
import { t } from './i18n/text.ts';

export type GridAreaMarker = { version: 1; noteIds: string[] };
type AreaPlacement = Point & { w: number; text: string; noteIds: string[] };
type AreaSnapshot = AreaPlacement & { h: number };
type NotePlacement = Point & { parentId: string | null };
type OutsidePlacement = NotePlacement & { frame?: Point & { w: number; h: number; parentId: string | null } };
type NoteSnapshot = NotePlacement & { w: number; h: number };
type GridNotePlan = { id: string } & (
  | { expected: NoteSnapshot; outside?: OutsidePlacement; remove?: { createdRevision: number; requestId: string };
      expectedCreatedRevision?: number; tags?: { expected: string[]; next: string[] }; create?: never }
  | { expected: null; create: { w: number; h: number; text: string } & GridNoteAppearance; deletedRevision?: number;
      outside?: never; remove?: never; expectedCreatedRevision?: never; tags?: never }
);
export type GridAreaPlan = {
  observedRevision: number;
  areas: { id: string; expected: AreaSnapshot | null; next: AreaPlacement | null; deletedRevision?: number }[];
  notes: GridNotePlan[];
};
export type GridAreaNoteChange = { id: string; kind: 'create' | 'delete'; createdRevision: number };
export type GridAreaReceipt<Plan = GridAreaPlan> = { id: string; firstRevision: number; lastRevision: number; inverse: Plan; noteChange?: GridAreaNoteChange };
export type GridAreaEdit =
  | { kind: 'create'; id: string; placement: AreaPlacement }
  | { kind: 'create-note'; source: GridAreaObject; note: BoardObject; index: number; /** Le post-it demandé ne viendra pas. */ failed?: () => void }
  /** `noteIds` : l’ordre voulu quand la grille prend des post-it à sa nouvelle place. */
  | { kind: 'geometry'; source: BoardObject; geometry: Pick<AreaPlacement, 'x' | 'y' | 'w'>; noteIds?: readonly string[] }
  | { kind: 'remove'; source: BoardObject }
  | { kind: 'note'; source: BoardObject; destination: { areaId: string; index: number; expectedArea?: AreaSnapshot } | { outside: OutsidePlacement } };
export type GridAreaPreview = ReadonlyMap<string, Partial<Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>>>;

export type GridAreaObject = BoardObject & { type: 'frame'; gridArea: GridAreaMarker };

export function isGridArea(object: BoardObject | undefined): object is GridAreaObject {
  return object?.type === 'frame' && object.gridArea?.version === 1;
}

/** La grille sans son ordre, qui voyage à part. Sa place enregistrée ne change pas. */
export function staticGridArea(object: BoardObject): BoardObject {
  if (!object.gridArea) return object;
  const { gridArea, ...frame } = object;
  return frame;
}

/** La grille devenue une zone libre pour de bon : elle prend la bande de son titre, qui couvrirait sinon les premiers post-it. */
export function freedGridArea(object: BoardObject): BoardObject {
  return staticGridArea(shownFrame(object));
}

export function canOrganizeGridNote(object: BoardObject) {
  return object.type === 'sticky' && !object.groupId && !object.locked && !object.rotation;
}

export function expectNote({ x, y, w, h, frameParentId }: BoardObject): NoteSnapshot {
  return { x, y, w, h, parentId: frameParentId ?? null };
}

export function gridAreaSnapshot({ x, y, w, h, text, gridArea }: GridAreaObject): AreaSnapshot {
  return { x, y, w, h, text: text ?? '', noteIds: gridArea.noteIds };
}

function nextArea(area: GridAreaObject, noteIds: string[]): AreaPlacement {
  const { x, y, w, text } = area;
  return { x, y, w, text: text ?? '', noteIds };
}

function readNote(objects: ReadonlyMap<string, BoardObject>, id: string) {
  const note = objects.get(id);
  if (!note || !canOrganizeGridNote(note)) throw new Error(t('Un post-it de la zone est indisponible ou verrouillé.'));
  return note;
}

function sameIds(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function currentSource(objects: ReadonlyMap<string, BoardObject>, before: BoardObject) {
  const source = objects.get(before.id);
  // Un post-it ajouté ou retiré par quelqu’un pendant le geste change la hauteur de la grille et la place des voisins, pas ce que ce geste désigne.
  const arranged = source?.frameParentId ? isGridArea(objects.get(source.frameParentId)) : false;
  if (!source || source.locked || source.type !== before.type || source.w !== before.w || (source.frameParentId ?? null) !== (before.frameParentId ?? null)
    || !arranged && (source.x !== before.x || source.y !== before.y) || !isGridArea(source) && source.h !== before.h) {
    throw new Error(t('L’objet a changé. Vérifiez sa position et réessayez.'));
  }
  return source;
}

export function gridAreaPlan(objects: ReadonlyMap<string, BoardObject>, observedRevision: number, edit: GridAreaEdit): GridAreaPlan | undefined {
  const areas: GridAreaPlan['areas'] = [];
  const leaving = new Map<string, OutsidePlacement>();
  if (edit.kind === 'create') {
    if (edit.placement.noteIds.length > gridAreaLimit) throw new Error(t('Une zone peut contenir jusqu’à {gridAreaLimit} post-it.', { gridAreaLimit }));
    for (const id of edit.placement.noteIds) {
      const { frameParentId } = readNote(objects, id);
      if (frameParentId && isGridArea(objects.get(frameParentId))) throw new Error(t('Choisissez des post-it libres pour créer cette zone.'));
    }
    areas.push({ id: edit.id, expected: null, next: edit.placement });
  } else {
    const source = currentSource(objects, edit.source);
    if (edit.kind === 'create-note') {
      if (!isGridArea(source)) throw new Error(t('La zone en grille n’est plus disponible.'));
      const expected = gridAreaSnapshot(source);
      if (expected.noteIds.length >= gridAreaLimit) throw new Error(t('Cette zone en grille est pleine.'));
      const wanted = [...edit.source.gridArea.noteIds];
      wanted.splice(edit.index, 0, edit.note.id);
      const noteIds = carriedOrder(edit.source.gridArea.noteIds, wanted, expected.noteIds, new Set([edit.note.id]));
      areas.push({ id: source.id, expected, next: nextArea(source, noteIds) });
    } else if (edit.kind === 'geometry' || edit.kind === 'remove') {
      if (!isGridArea(source)) throw new Error(t('La zone en grille n’est plus disponible.'));
      const expected = gridAreaSnapshot(source);
      if (edit.kind === 'geometry') {
        const { x, y, w } = edit.geometry;
        const seen = isGridArea(edit.source) ? edit.source.gridArea.noteIds : expected.noteIds;
        const taken = new Set(edit.noteIds?.filter(id => !seen.includes(id)));
        const noteIds = taken.size ? carriedOrder(seen, edit.noteIds!, expected.noteIds, taken) : expected.noteIds;
        if (noteIds.length > gridAreaLimit) throw new Error(t('Cette zone en grille est pleine.'));
        if (x === expected.x && y === expected.y && w === expected.w && sameIds(noteIds, expected.noteIds)) return undefined;
        areas.push({ id: source.id, expected, next: { ...nextArea(source, noteIds), x, y, w } });
      } else {
        for (const id of expected.noteIds) {
          const note = readNote(objects, id);
          leaving.set(id, { x: note.x, y: note.y, parentId: null });
        }
        areas.push({ id: source.id, expected, next: null });
      }
    } else {
      if (!canOrganizeGridNote(source)) throw new Error(t('Choisissez un post-it autonome et déverrouillé.'));
      const previousArea = source.frameParentId ? objects.get(source.frameParentId) : undefined;
      const destination = edit.destination;
      if ('outside' in destination) {
        if (!isGridArea(previousArea)) return undefined;
        leaving.set(source.id, destination.outside);
        areas.push({ id: previousArea.id, expected: gridAreaSnapshot(previousArea),
          next: nextArea(previousArea, previousArea.gridArea.noteIds.filter(id => id !== source.id)) });
      } else {
        const target = objects.get(destination.areaId);
        if (!isGridArea(target) || target.locked) throw new Error(t('La zone de destination est indisponible ou verrouillée.'));
        const expected = gridAreaSnapshot(target);
        const preview = destination.expectedArea;
        if (preview && (expected.x !== preview.x || expected.y !== preview.y || expected.w !== preview.w)) {
          throw new Error(t('La zone de destination a changé. Faites glisser le post-it de nouveau.'));
        }
        if (expected.noteIds.filter(id => id !== source.id).length >= gridAreaLimit) throw new Error(t('Cette zone en grille est pleine.'));
        const seen = (preview ?? expected).noteIds;
        const wanted = seen.filter(id => id !== source.id);
        wanted.splice(destination.index, 0, source.id);
        const noteIds = carriedOrder(seen, wanted, expected.noteIds, new Set([source.id]));
        if (target.id === previousArea?.id && sameIds(noteIds, target.gridArea.noteIds)) return undefined;
        if (isGridArea(previousArea) && previousArea.id !== target.id) {
          areas.push({ id: previousArea.id, expected: gridAreaSnapshot(previousArea),
            next: nextArea(previousArea, previousArea.gridArea.noteIds.filter(id => id !== source.id)) });
        }
        areas.push({ id: target.id, expected, next: nextArea(target, noteIds) });
      }
    }
  }

  const ids = new Set(areas.flatMap(({ expected, next }) => [...(expected?.noteIds ?? []), ...(next?.noteIds ?? [])]));
  const notes = [...ids].map<GridNotePlan>(id => {
    if (edit.kind === 'create-note' && id === edit.note.id) {
      const { w, h } = edit.note;
      return { id, expected: null, create: { w, h, text: '', ...gridNoteAppearance(edit.note) } };
    }
    const outside = leaving.get(id);
    return { id, expected: expectNote(readNote(objects, id)), ...(outside && { outside }) };
  });
  return { observedRevision, areas, notes };
}

export function gridAreaVisual(plan: GridAreaPlan, objects: ReadonlyMap<string, BoardObject>): GridAreaPreview {
  const preview = new Map<string, Partial<Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>>>();
  // A note's appearance or removal and the new layout arrive together in the confirmed scene.
  if (plan.notes.some(note => note.create || note.remove)) return preview;
  const steps = new Map<string, { x: number; y: number }>();
  for (const { id, expected, next } of plan.areas) {
    if (!expected || !next) continue;
    const read = (noteIds: string[]) => noteIds.flatMap(noteId => objects.get(noteId) ?? []);
    const notes = read(next.noteIds);
    const others = gridMembers(contentOfArea(objects.values(), id)).others.filter(object => !plan.notes.some(note => note.id === object.id));
    const frame = { ...next, points: objects.get(id)?.points, w: Math.max(next.w, Math.min(expected.w, widthOfOthers(expected, others))) };
    const carried = carriedOthers(others, { x: expected.x, below: layoutGridArea(expected, read(expected.noteIds)).below },
      { x: next.x, below: layoutGridArea(frame, notes).below });
    const { w, h, placements } = layoutGridArea(frame, notes, carried);
    preview.set(id, { x: next.x, y: next.y, w, h });
    for (const { id: objectId, x, y } of [...placements, ...carried]) preview.set(objectId, { x, y });
    for (const [index, { id: areaId, type, x, y }] of others.entries()) if (type === 'frame') steps.set(areaId, { x: carried[index].x - x, y: carried[index].y - y });
  }
  for (const { id, outside } of plan.notes) {
    if (!outside) continue;
    // Dans une zone que tient la grille, la place se lit par rapport à cette zone, qui glisse avec le rangement.
    const [step, area] = [outside.parentId ? steps.get(outside.parentId) : undefined, outside.parentId ? objects.get(outside.parentId) : undefined];
    const seen = outside.frame ?? area;
    preview.set(id, step && area && seen ? { x: outside.x + area.x - seen.x + step.x, y: outside.y + area.y - seen.y + step.y } : { x: outside.x, y: outside.y });
  }
  return preview;
}

export function flattenGridArea(object: BoardObject) {
  if (!object.gridArea) return object;
  const { gridArea, ...frame } = object;
  return frame;
}

/** `area` : sans elle, chaque rangée se lit de gauche à droite. Large d’un seul post-it, une grille se lit de haut en bas. */
export function gridAreaInsertionIndex(notes: readonly BoardObject[], point: Point, area?: Pick<BoardObject, 'x' | 'y' | 'w'>) {
  if (area && gridColumns(area, notes) === 1) {
    const below = notes.findIndex(note => point.y < note.y + note.h / 2);
    return below === -1 ? notes.length : below;
  }
  const rows: { top: number; bottom: number; first: number; notes: BoardObject[] }[] = [];
  for (const [index, note] of notes.entries()) {
    const row = rows.at(-1);
    if (row?.top === note.y) {
      row.notes.push(note);
      row.bottom = Math.max(row.bottom, note.y + note.h);
    } else {
      rows.push({ top: note.y, bottom: note.y + note.h, first: index, notes: [note] });
    }
  }
  const row = rows.find((row, index) => !rows[index + 1] || point.y < (row.bottom + rows[index + 1].top) / 2);
  if (!row) return 0;
  // Sous la dernière rangée, la place qui s’ouvre est celle d’après.
  if (row === rows.at(-1) && point.y > row.bottom + 12) return notes.length;
  const before = row.notes.findIndex(note => point.x < note.x + note.w / 2);
  return row.first + (before === -1 ? row.notes.length : before);
}
