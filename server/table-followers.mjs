import { rotatedShapeBounds, rotateShapePoint } from './shape-rotation.mjs';

/** Champs d’un tableau qu’un lot de zone peut écrire avec la place des objets posés dessus. */
export const tableWriteFields = new Set(['text', 'points', 'tableFields', 'tableRowLayout', 'fontSize', 'fontWeight', 'fontStyle', 'textColor', 'textAlign',
  'x', 'y', 'w', 'h']);
const placeFields = new Set(['x', 'y', 'frameParentId']);
const slack = 1e-3;

const holds = (area, box) => area.x <= box.x && area.y <= box.y && area.x + area.w >= box.x + box.w && area.y + area.h >= box.y + box.h;
const onTable = (table, { x, y, w, h }) => {
  const point = rotateShapePoint(table, { x: x + w / 2, y: y + h / 2 }, true);
  return point.x >= table.x - slack && point.x <= table.x + table.w + slack && point.y >= table.y - slack && point.y <= table.y + table.h + slack;
};

const lines = new Set(['line', 'arrow', 'connector']);
/** Vrai si cette liaison, attachée au tableau écrit par le lot, change seulement de cellule : ses bouts et ses côtés restent. */
export function relinksTo(object, patch, tableId) {
  if (!lines.has(object.type) || tableId === undefined || object.fromId !== tableId && object.toId !== tableId) return false;
  // Les bouts et les côtés, puis la cellule d’un autre tableau : seul le bout attaché à celui-ci suit ses rangs.
  const fixed = [0, 1, 2, 3, ...(object.fromId === tableId ? [] : [4]), ...(object.toId === tableId ? [] : [5])];
  const kept = points => JSON.stringify(fixed.map(index => [points?.[index]?.x ?? 0, points?.[index]?.y ?? 0]));
  return kept(patch.points) === kept(object.points);
}

/**
 * Un objet verrouillé garde sa place dans le tableau qui le porte, comme dans une zone : il ne bouge qu’avec lui. Le tableau glisse, et lui du
 * même pas ; ou ses rangs changent, et l’objet reste dessus. Il ne prend que la zone où il tombe alors.
 */
export function followsTable(object, patch, batch, readObject) {
  if (Object.hasOwn(patch, 'points')) {
    const { points, ...place } = patch;
    // Le tableau écrit est le seul du lot à changer sans dire sa place d’avant.
    if (![...batch.values()].some(operation => {
      const table = !operation.expectedFrameLayout && readObject(operation.objectId);
      // Verrouillée, elle ne change de cellule que si ce tableau change vraiment.
      return table && relinksTo(object, { points }, operation.objectId)
        && ['text', 'points'].some(field => Object.hasOwn(operation.patch, field) && JSON.stringify(operation.patch[field] ?? null) !== JSON.stringify(table[field] ?? null));
    })) return false;
    if (Object.keys(place).every(field => place[field] === (object[field] ?? null))) return true;
    patch = place;
  }
  if (Object.keys(patch).some(field => !placeFields.has(field))) return false;
  const after = item => ({ ...item, ...batch.get(item.id)?.patch });
  const next = after(object);
  if (Object.hasOwn(patch, 'frameParentId') && patch.frameParentId !== (object.frameParentId ?? null)) {
    if (object.frameParentId && readObject(object.frameParentId)?.locked) return false;
    const parent = patch.frameParentId === null ? undefined : readObject(patch.frameParentId);
    if (patch.frameParentId !== null && (parent?.type !== 'frame' || parent.gridArea || !holds(after(parent), rotatedShapeBounds(next)))) return false;
  }
  for (const operation of batch.values()) {
    if (operation.objectId === object.id) continue;
    const table = readObject(operation.objectId);
    if (table?.type !== 'table' || table.locked) continue;
    const moved = after(table);
    const changed = field => Object.hasOwn(operation.patch, field) && JSON.stringify(operation.patch[field] ?? null) !== JSON.stringify(table[field] ?? null);
    if (['text', 'points', 'w', 'h'].some(changed)) {
      // Seule une ligne ou une colonne retirée, ou rendue, fait sortir ou rentrer un objet.
      const [before, now] = [onTable(table, object), onTable(moved, next)];
      if (before && now || changed('text') && (before || now)) return true;
      continue;
    }
    if (onTable(table, object) && Math.abs(next.x - object.x - (moved.x - table.x)) <= slack && Math.abs(next.y - object.y - (moved.y - table.y)) <= slack) return true;
  }
  return false;
}
