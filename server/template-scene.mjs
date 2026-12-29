import { normalizeNativeGridAreas } from './board-native-grid-areas.mjs';
import { tableRichCellPosition } from './board-rich-table-cells.mjs';
import { detachUnavailablePrototypeBranch } from './prototype-targets.mjs';
import { extrasWithoutColumns } from './table-extras.mjs';
import { parseTableText, serializeTableText } from './table-text.mjs';

// Ce qu’un tableau devient en modèle : ses objets et leur mise en forme, sans rien qui désigne une personne ni qui soit masqué.

/** Colonne « Personne » d’un tableau dynamique : adresse 9510 + colonne, type 4 (src/dynamic-table/dynamic-table-style.ts). */
const columnAddress = 9510;
const columnEnd = 9536;
const personKind = 4;

function personColumns({ type, points }) {
  if (type !== 'table' || !Array.isArray(points)) return new Set();
  return new Set(points.flatMap(({ x, y }) => {
    const address = (x - 1) / 256;
    return Number.isInteger(address) && address >= columnAddress && address < columnEnd && y % 16 === personKind ? [address - columnAddress] : [];
  }));
}

/** La colonne et son titre restent, les noms choisis dans ses cases partent. */
export function withoutPeople(object) {
  const people = personColumns(object);
  if (!people.size) return object;
  const rows = parseTableText(object.text).map((row, index) => index ? row.map((cell, column) => people.has(column) ? '' : cell) : row);
  return { ...object, text: serializeTableText(rows), points: extrasWithoutColumns(object.points, people) };
}

function cellsWithoutPeople({ objectId, format }, table, layout) {
  const people = personColumns(table);
  if (!people.size) return [{ objectId, format }];
  const cells = format.cells.filter(({ rowId, columnId }) => {
    const position = tableRichCellPosition(layout.fields, layout.rowLayout, rowId, columnId);
    return position && !(position.row > 0 && people.has(position.column));
  });
  return cells.length ? [{ objectId, format: { ...format, cells } }] : [];
}

/**
 * Les objets sans ceux que `left(id)` retient, ni ce qui en dépend : une liaison sans son bout, une carte synchronisée sans la sienne. Aucun renvoi
 * ne reste vers eux.
 */
export function withoutObjects(all, left) {
  const known = new Set(all.map(({ id }) => id));
  const dependents = new Map();
  const gone = new Set(all.filter(left).map(({ id }) => id));
  for (const { id, fromId, toId, cardMirrorOf } of all) {
    for (const need of [fromId, toId, cardMirrorOf]) {
      if (need == null) continue;
      if (!known.has(need)) gone.add(id);
      else if (dependents.has(need)) dependents.get(need).push(id);
      else dependents.set(need, [id]);
    }
  }
  // Un `Set` se parcourt avec ce qu’on y ajoute en chemin : une longue chaîne se suit en un seul passage.
  for (const id of gone) for (const dependent of dependents.get(id) ?? []) gone.add(dependent);
  const kept = all.filter(({ id }) => !gone.has(id));
  const hiddenGroups = new Set(all.filter(({ id, groupId }) => groupId && gone.has(id)).map(({ groupId }) => groupId));
  const byId = new Map(kept.map(object => [object.id, object]));
  return kept.map(source => {
    const object = { ...detachUnavailablePrototypeBranch(source, id => byId.get(id)) };
    // Partager un groupe avec un objet laissé en dirait l’existence.
    if (hiddenGroups.has(object.groupId)) delete object.groupId;
    if (object.frameParentId != null && !byId.has(object.frameParentId)) delete object.frameParentId;
    if (object.prototypeTargetId != null && !byId.has(object.prototypeTargetId)) delete object.prototypeTargetId;
    // Privé de son parent, un nœud de carte mentale devient une racine, sans l’allure de sa branche.
    if (object.mindMapParentId != null && !byId.has(object.mindMapParentId)) {
      object.mindMapParentId = null;
      delete object.mindMapBranchStyle;
      delete object.mindMapBranchLabel;
    }
    return object;
  });
}

/**
 * `board` : le tableau tel que le serveur le garde ; `left(id)` : vrai pour ce qui reste sur le tableau.
 */
export function templateScene({ objects: all, textFormats, layouts, tableTextFormats, stickyTags, textBackgrounds }, left) {
  const kept = withoutObjects(all, left);
  const byId = new Map(kept.map(object => [object.id, object]));
  const grids = [];
  const objects = kept.map(source => {
    const { gridArea, locked, cardAssigneeId, ...object } = source;
    if (gridArea) grids.push({ objectId: object.id, noteIds: gridArea.noteIds });
    return withoutPeople(object);
  });
  const carried = entries => entries.filter(({ objectId }) => byId.has(objectId));
  const tableLayouts = carried(layouts);
  const layoutOf = new Map(tableLayouts.map(layout => [layout.objectId, layout]));
  return {
    omitted: all.length - objects.length,
    scene: {
      objects, layouts: tableLayouts,
      textFormats: carried(textFormats),
      tableTextFormats: carried(tableTextFormats).flatMap(entry => cellsWithoutPeople(entry, byId.get(entry.objectId), layoutOf.get(entry.objectId))),
      // Une grille à laquelle il manque un post-it devient une zone libre.
      gridAreas: grids.flatMap(grid => { try { return normalizeNativeGridAreas([grid], objects); } catch { return []; } }),
      stickyTags, textBackgrounds: carried(textBackgrounds),
    },
  };
}
