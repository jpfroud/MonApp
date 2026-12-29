import { carriedTagColors, type BoardTag } from '../../server/board-tag-rules.mjs';
import { clipboardSelectionCenter } from '../../server/shape-rotation.mjs';
import type { BoardCellTextFormat, BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { largeSceneLimits, objectsApart } from '../../server/large-scene.mjs';
import { portableTableFields, type PortableTableFieldArchive, type TableFieldState } from '../../server/table-field-data.mjs';
import { parseTableText } from '../../server/table-text.mjs';
import { copySceneWithIds, detachExternalLinks, portableClipboardScene, type ClipboardScene } from '../clipboard.ts';
import { isConnectionLine } from '../connection-line.ts';
import { areaContentSelection } from '../frame-layout.ts';
import { isMindMapNode } from '../mind-map.ts';
import type { BoardObject, Point } from '../model';
import { t } from '../i18n/text.ts';

/** Les bornes du serveur, vérifiées ici pour répondre avant l’envoi. */
export const librarySceneLimits = { objects: 200, bytes: 6 * 1024 * 1024, name: 80 };

/** Un contenu détaché de son tableau : ce que transporte le presse-papiers, les colonnes et cellules des tableaux, les couleurs d’étiquettes et de fond. */
export type LibraryScene = ClipboardScene & PortableTableFieldArchive & {
  tableTextFormats?: { objectId: string; format: BoardCellTextFormat }[]; stickyTags?: BoardTag[]; textBackgrounds?: { objectId: string; color: string }[];
};

/** Le contenu des zones et les branches repliées suivent l’objet choisi. */
export function librarySelection(objects: BoardObject[], ids: readonly string[], hidden: ReadonlySet<string>): BoardObject[] {
  const byId = new Map(objects.map(object => [object.id, object]));
  const chosen = new Set(ids);
  const folded = new Set<string>();
  for (const id of hidden) {
    let node = byId.get(id);
    if (!isMindMapNode(node)) continue;
    while (isMindMapNode(node) && hidden.has(node.id) && node.mindMapParentId) node = byId.get(node.mindMapParentId);
    if (node && chosen.has(node.id)) folded.add(id);
  }
  const whole = new Set([...chosen, ...folded]);
  for (const id of hidden) {
    const line = byId.get(id);
    if (line && isConnectionLine(line) && [line.fromId, line.toId].every(end => !end || whole.has(end))) folded.add(id);
  }
  return areaContentSelection(objects, [...chosen, ...folded]);
}

function readableText(object: BoardObject) {
  if (object.type === 'table') return parseTableText(object.text).flat().find(cell => cell.trim()) ?? '';
  if (object.type === 'image') return object.imageAlt ?? '';
  return object.type === 'chart' ? '' : object.text ?? '';
}

/** Nom proposé : le premier texte, une zone ou le centre d’une carte mentale avant ce qui en dépend. */
export function suggestedName(objects: readonly BoardObject[]) {
  const depends = (object: BoardObject) => Number(!(object.type === 'frame' && !object.frameParentId || isMindMapNode(object) && !object.mindMapParentId));
  const [first] = objects.map(object => ({ object, text: readableText(object).replace(/\s+/gu, ' ').trim() })).filter(({ text }) => text)
    .sort(({ object: a }, { object: b }) => depends(a) - depends(b) || a.y - b.y || a.x - b.x);
  return (first?.text ?? '').slice(0, librarySceneLimits.name).replace(/[\uD800-\uDBFF]$/u, '').trim();
}

/** Relève des objets avec leurs textes, colonnes et cellules mis en forme, tels que le serveur les a confirmés. */
export async function captureScene(read: () => BoardObject[], board: {
  settled: (id: string) => Promise<boolean>;
  object: (id: string) => BoardObject | undefined;
  tableFields: (id: string) => Promise<TableFieldState>;
  formats: () => { texts: ReadonlyMap<string, BoardLabelTextFormat>; cells: ReadonlyMap<string, BoardCellTextFormat>; tags: readonly BoardTag[];
    backgrounds: ReadonlyMap<string, string> };
}): Promise<LibraryScene> {
  for (let left = 3; left > 0; left -= 1) {
    const chosen = read();
    if (!chosen.length) throw new Error(t('Ce contenu n’est plus sur le tableau.'));
    if (chosen.length > librarySceneLimits.objects) {
      throw new Error(t('La sélection réunit {count} objets. Un contenu de la bibliothèque en garde jusqu’à {objects}.', { count: chosen.length, objects: librarySceneLimits.objects }));
    }
    const settled = await Promise.all(chosen.map(({ id }) => board.settled(id)));
    if (settled.includes(false)) break;
    const tables = new Map(read().filter(({ type }) => type === 'table').map(table => [table.id, table]));
    const layouts = await Promise.all([...tables.keys()].map(async objectId => ({ objectId, ...await board.tableFields(objectId) })));
    const objects = read();
    // Un tableau modifié pendant la lecture de ses colonnes ne leur correspond peut-être plus.
    if (objects.some(object => object.type === 'table' && tables.get(object.id) !== object)) continue;
    const { texts, cells, tags, backgrounds } = board.formats();
    const formats = <Format>(source: ReadonlyMap<string, Format>) => objects.flatMap(({ id }) => {
      const format = source.get(id);
      return format ? [{ objectId: id, format }] : [];
    });
    const kept = new Set(objects.map(({ id }) => id));
    const tableTextFormats = formats(cells);
    const stickyTags = carriedTagColors(tags, objects);
    const textBackgrounds = objects.flatMap(({ id, type }) => type === 'text' && backgrounds.has(id) ? [{ objectId: id, color: backgrounds.get(id)! }] : []);
    const scene: LibraryScene = {
      ...portableClipboardScene({ objects: detachExternalLinks(objects, board.object), textFormats: formats(texts) }, { shapeLabels: true }),
      ...portableTableFields(layouts.flatMap(({ objectId, fields, rowLayout }) => fields && kept.has(objectId) ? [{ objectId, fields, rowLayout }] : [])),
      ...(tableTextFormats.length && { tableTextFormats }),
      ...(stickyTags.length && { stickyTags }),
      ...(textBackgrounds.length && { textBackgrounds }),
    };
    if (new Blob([JSON.stringify(scene)]).size > librarySceneLimits.bytes) throw new Error(t('Un contenu de la bibliothèque ne peut pas dépasser 6 Mo.'));
    return scene;
  }
  throw new Error(t('Ce contenu change encore. Réessayez dans un instant.'));
}

/** Une copie trop grande pour un seul lot, telle que la pose de contenu la reçoit. `backgrounds` : la couleur de fond de chaque texte. */
export function largeCopyScene({ objects, textFormats, tables = [], gridAreas }: ClipboardScene, tags: readonly BoardTag[], backgrounds: (id: string) => string | undefined): LibraryScene {
  const tableTextFormats = tables.flatMap(({ objectId, format }) => format ? [{ objectId, format }] : []);
  const stickyTags = carriedTagColors(tags, objects);
  const textBackgrounds = objects.flatMap(({ id, type }) => { const color = type === 'text' && backgrounds(id); return color ? [{ objectId: id, color }] : []; });
  const scene: LibraryScene = {
    ...portableClipboardScene({ objects, textFormats, ...(gridAreas && { gridAreas }) }, { shapeLabels: true }),
    ...portableTableFields(tables.map(({ objectId, fields, rowLayout }) => ({ objectId, fields, rowLayout }))),
    ...(tableTextFormats.length && { tableTextFormats }), ...(stickyTags.length && { stickyTags }), ...(textBackgrounds.length && { textBackgrounds }),
  };
  if (objects.some(({ type }) => type === 'video')) {
    throw new Error(t('Au-delà de {ordinary} objets, une copie avec une grille, un tableau ou une mise en forme ne reprend pas les fichiers du tableau.', { ordinary: largeSceneLimits.ordinary }));
  }
  if (objectsApart(objects, textFormats) > largeSceneLimits.apart) {
    throw new Error(t('Au-delà de {ordinary} objets, un contenu réunit jusqu’à {apart} zones, tableaux, cartes, images et autres objets particuliers.', largeSceneLimits));
  }
  if (new Blob([JSON.stringify(scene)]).size > librarySceneLimits.bytes) throw new Error(t('Cette copie dépasse 6 Mo. Réduisez la sélection.'));
  return scene;
}

type CopyPlacement = {
  /** Objets déjà présents, sous lesquels la copie ne doit pas disparaître. */
  above?: readonly BoardObject[]; restoreExternalFrameParents?: boolean;
};

function copyWithIds(scene: LibraryScene, center: Point, { above, restoreExternalFrameParents }: CopyPlacement = {}): { scene: LibraryScene; copies: ReadonlyMap<string, string> } {
  const { scene: copy, ids } = copySceneWithIds({ objects: scene.objects, textFormats: scene.textFormats ?? [], ...(scene.gridAreas?.length && { gridAreas: scene.gridAreas }) },
    center, { shapeLabels: true, restoreExternalFrameParents, large: true });
  const top = above?.reduce((highest, { layer = 0 }) => Math.max(highest, layer), 0) ?? -Infinity;
  const rise = Math.max(0, top - copy.objects.reduce((lowest, { layer = 0 }) => Math.min(lowest, layer), Infinity));
  const follow = <Entry extends { objectId: string }>(entries: Entry[] | undefined) =>
    entries?.map(entry => ({ ...entry, objectId: ids.get(entry.objectId)! }));
  return { copies: ids, scene: { ...copy, ...(rise && { objects: copy.objects.map(object => ({ ...object, layer: (object.layer ?? 0) + rise })) }),
    tableFields: follow(scene.tableFields), tableFormulas: follow(scene.tableFormulas),
    tableRowLayouts: follow(scene.tableRowLayouts), tableTextFormats: follow(scene.tableTextFormats),
    textBackgrounds: follow(scene.textBackgrounds), stickyTags: scene.stickyTags } };
}

/** Copie prête à poser autour d’un point : nouveaux identifiants, même disposition, mêmes colonnes. */
export const copyLibraryScene = (scene: LibraryScene, center: Point, placement?: CopyPlacement) => copyWithIds(scene, center, placement).scene;

/**
 * Rétablir reprend les mêmes identifiants : les gestes suivants de l’historique les désignent encore. Une dépendance ou un
 * double de carte ne naît qu’une fois sous le sien ; le contenu entier en reçoit alors de nouveaux, rendus dans `copies`.
 */
export function repeatedLibraryScene(scene: LibraryScene): { scene: LibraryScene; copies?: ReadonlyMap<string, string> } {
  if (!scene.objects.some(object => object.cardDependency || object.cardMirrorOf)) return { scene };
  return copyWithIds(scene, clipboardSelectionCenter(scene.objects), { restoreExternalFrameParents: true });
}

/**
 * Réglages absents à la pose, dont la valeur est l’une de celles qu’un geste annulé laisse en clair : couche 0, couleur par défaut…
 * Le serveur ne connaît pas ces valeurs ; il vérifie seulement que le tableau les porte encore avant de retirer le contenu.
 */
export function restoredDefaults(placed: readonly BoardObject[], current: (id: string) => BoardObject | undefined,
  undone: (object: BoardObject, field: string) => unknown[]) {
  return placed.flatMap(object => {
    const fields = Object.entries(current(object.id) ?? {}).filter(([field, value]) => value != null && value !== false
      && object[field as keyof BoardObject] === undefined && undone(object, field).some(left => JSON.stringify(value) === JSON.stringify(left)));
    return fields.length ? [{ objectId: object.id, fields: Object.fromEntries(fields) }] : [];
  });
}
