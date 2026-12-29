import { formerClipboard } from '../server/former-name.mjs';
import { nativeGridAreasFromObjects, normalizeNativeGridAreas, type NativeGridArea } from '../server/board-native-grid-areas.mjs';
import { normalizeNativeRichTextFormats } from '../server/board-native-rich-text.mjs';
import { normalizeNativeTables, type NativeTable } from '../server/board-native-tables.mjs';
import { boardChartText, decodeBoardChart } from '../server/board-chart.mjs';
import { boardDocumentText, decodeBoardDocument } from '../server/board-document.mjs';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { layoutGridArea } from '../server/grid-area-layout.mjs';
import { clipboardSelectionCenter } from '../server/shape-rotation.mjs';
import { boardObjectInput, detachVideoAttachment, isPrototypeBranch, stripCardAssignee } from '../server/validation.mjs';
import { normalizeMindMapArchive } from '../server/mind-map.mjs';
import { omitRootMindMapBranchStyle } from '../server/mind-map-branch-style.mjs';
import { validateFrameHierarchyArchive } from '../server/frame-hierarchy.mjs';
import { validateCardDependencyArchive } from '../server/card-dependencies.mjs';
import { canBePrototypeHotspot, detachUnavailablePrototypeBranch } from '../server/prototype-targets.mjs';
import { detachCardMirror, isCardMirror, isPlanningCard } from './card-mirrors.ts';
import { besideSelection } from './copy-place.ts';
import { imageCaptionHidden } from './image-caption.ts';
import { freedGridArea, staticGridArea } from './grid-area.ts';
import { parseTableText, requiresCsvFormulaEscape } from './table.ts';
import { connectionGeometry } from './connection-line.ts';
import { handRouteTurnLimit } from '../server/drawing-looks.mjs';
import { routePlaces, routeTurns } from './hand-route.ts';
import type { BoardObject, Point } from './model';
import { largeSceneLimits } from '../server/large-scene.mjs';
import { t } from './i18n/text.ts';

const format = 'application/x-canevif-selection';
const prefix = 'Canevif/1\n';
/** Le début d’une sélection codée, d’ici ou d’un onglet de l’ancienne version, avec les fins de ligne de Windows ou non. */
const headers = [prefix, 'Canevif/1\r\n', `${formerClipboard.prefix}\n`, `${formerClipboard.prefix}\r\n`];
const headerOf = (text: string) => headers.find(header => text.startsWith(header));
const selectionOf = (data: DataTransfer) => data.getData(format) || data.getData(formerClipboard.selection);
const lengthLimit = 8 * 1024 * 1024;
export { selectionOf as clipboardSelection, lengthLimit as clipboardCodeLimit };
/** Une sélection simple part objet par objet, en une seule annulation. */
const objectLimit = 2000;
/** Zones en grille, tableaux, croquis et textes mis en forme partent en un seul lot, que le serveur borne ; au-delà, en une pose de contenu, s’il l’annonce. */
const enrichedLimit = largeSceneLimits.ordinary;

export type ClipboardScene = {
  objects: BoardObject[];
  textFormats: { objectId: string; format: BoardLabelTextFormat }[];
  /** Colonnes, lignes et cellules mises en forme ; absent quand aucun tableau n’en a. */
  tables?: NativeTable[];
  gridAreas?: NativeGridArea[];
};

function objectCenter(object: BoardObject): Point {
  return { x: object.x + object.w / 2, y: object.y + object.h / 2 };
}

function detachUncopiedTargets(object: BoardObject, selected: ReadonlyMap<string, BoardObject>): BoardObject {
  if (object.prototypeTargetId != null && !canBePrototypeHotspot(object)) throw new Error(t('Interaction de prototype invalide dans la sélection.'));
  if (object.prototypeBranch != null && (!isPrototypeBranch(object.prototypeBranch) || object.prototypeTargetId != null
    || object.prototypeControl !== undefined || !canBePrototypeHotspot(object))) {
    throw new Error(t('Interaction de prototype invalide dans la sélection.'));
  }
  const portable = detachUnavailablePrototypeBranch(object, id => selected.get(id));
  const parentOutside = portable.frameParentId != null && !selected.has(portable.frameParentId);
  const targetOutside = portable.prototypeTargetId != null && selected.get(portable.prototypeTargetId)?.type !== 'frame';
  if (!parentOutside && !targetOutside) return portable;
  return { ...portable, ...(parentOutside && { frameParentId: null }), ...(targetOutside && { prototypeTargetId: null }) };
}

/** Bouts et tracé d’une liaison tels qu’on les voit, pour une copie qui part sans les objets qu’elle relie. */
function shownLink(object: BoardObject, from: BoardObject | undefined, to: BoardObject | undefined, scene?: ReadonlyMap<string, BoardObject>) {
  const { start, end, base } = connectionGeometry(object, scene ?? new Map([object, from, to].flatMap(item => item ? [[item.id, item]] : [])));
  if (base.kind !== 'polyline' || base.points.length < 3 || base.points.length - 2 > handRouteTurnLimit) return { start, end };
  const places = routePlaces(base.points);
  return { start, end, route: places && { axis: places.axis, turns: routeTurns(places.axis, places.places, start, end) } };
}

/** `scene` : tout le tableau, pour garder aussi l’écart entre liaisons jumelles et le détour devant un obstacle. */
export function detachExternalLinks(selection: BoardObject[], byId: (id: string) => BoardObject | undefined, scene?: () => readonly BoardObject[]) {
  const selected = new Map(selection.map(object => [object.id, object]));
  let whole: Map<string, BoardObject> | undefined;
  return selection.map(original => {
    const object = detachUncopiedTargets(original, selected);
    if (isCardMirror(object) && !selected.has(object.cardMirrorOf)) {
      const independent = detachCardMirror(object, { get: byId });
      if (!independent) throw new Error(t('La carte source de cette sélection est introuvable.'));
      return independent;
    }
    if (object.mindMapParentId && !selected.has(object.mindMapParentId)) return omitRootMindMapBranchStyle({ ...object, mindMapParentId: null });
    const { fromId, toId, cardDependency, ...fields } = object;
    if ((!fromId && !toId) || !['line', 'arrow', 'connector'].includes(object.type)) return object;
    const from = fromId && byId(fromId);
    const to = toId && byId(toId);
    const [first, second] = object.points ?? [];
    const shown = (!fromId || from) && (!toId || to) ? shownLink(object, from || undefined, to || undefined,
      scene && (whole ??= new Map(scene().map(item => [item.id, item])))) : undefined;
    const start = shown?.start ?? (from ? objectCenter(from) : { x: object.x + (first?.x ?? 0), y: object.y + (first?.y ?? 0) });
    const end = shown?.end ?? (to ? objectCenter(to) : { x: object.x + (second?.x ?? object.w), y: object.y + (second?.y ?? object.h) });
    // Sans objet à contourner, un coude se recalculerait autrement ; une boucle n’aurait plus aucun détour.
    const free = !(fromId && selected.has(fromId)) && !(toId && selected.has(toId));
    const route = free && shown?.route && (object.lineRoute === 'elbow' || fromId === toId) ? { lineRoute: 'elbow' as const, handRoute: shown.route } : undefined;
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    return {
      ...fields, x, y, w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y),
      points: [{ x: start.x - x, y: start.y - y }, { x: end.x - x, y: end.y - y }, ...(object.points?.slice(2) ?? [])],
      ...route,
      ...(fromId && selected.has(fromId) ? { fromId } : {}),
      ...(toId && selected.has(toId) ? { toId } : {}),
      ...(cardDependency && from && to && isPlanningCard(from) && isPlanningCard(to) && selected.has(from.id) && selected.has(to.id) ? { cardDependency } : {}),
    };
  });
}

function withinObjectLimit(count: number) {
  if (count > objectLimit) throw new Error(t('Sélectionnez au maximum {objectLimit} objets à la fois.', { objectLimit }));
}

/** `large` : le serveur accepte une grande copie. Couper garde l’ancienne borne : retirer et reposer sont deux gestes. */
export function withinEnrichedLimit(count: number, enriched: boolean, large = false) {
  if (enriched && large && count > largeSceneLimits.objects) {
    throw new Error(t('Une sélection avec une zone en grille, un tableau, un croquis ou un texte mis en forme réunit jusqu’à {objects} objets.', { objects: largeSceneLimits.objects }));
  }
  if (enriched && !large && count > enrichedLimit) {
    throw new Error(t('Au-delà de {enrichedLimit} objets, une sélection se copie sans zone en grille, tableau, croquis, ni texte mis en forme ou sur fond coloré.', { enrichedLimit }));
  }
}

const labelTypes = new Set(['sticky', 'text', 'rect', 'ellipse', 'card', 'frame', 'table']);

export function canCopyPlainText(objects: readonly BoardObject[]) {
  return objects.every(object => labelTypes.has(object.type) && object.opacity !== 0) && objects.some(object => object.text?.trim());
}

/** Une seule cellule de tableur par libellé, sans formule, même quand un guillemet ouvrirait un champ de plusieurs lignes. */
function spreadsheetSafe(text: string) {
  const line = text.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ');
  const visible = line.replace(/^[\s\p{Cf}]+/u, '');
  return requiresCsvFormulaEscape(visible) || visible.startsWith('"') ? "'" + line : line;
}

/** Les mots de l’objet, sans son encodage. Les libellés tiennent sur une ligne ; un code, un document et un graphique gardent les leurs. */
function writtenLines(object: BoardObject): string[] {
  const { type, text = '' } = object;
  if (type === 'code') return text.split('\n');
  if (type === 'document' || type === 'chart') {
    const document = type === 'document' && decodeBoardDocument(text);
    const chart = type === 'chart' && decodeBoardChart(text);
    return (document ? boardDocumentText(document) : chart ? boardChartText(chart) : '').split('\n').filter(line => line.trim());
  }
  return labelTypes.has(type) || text.trim() && !(type === 'image' && imageCaptionHidden(object)) ? [text] : [];
}

/** Objets du tableau collés dans un texte ouvert : leurs mots tels qu’ils sont écrits, sans la prudence due à un tableur. */
export function clipboardWriting(data: DataTransfer): string | undefined {
  let objects: readonly BoardObject[] | undefined;
  try { objects = readClipboardScene(data, selectionOf(data) || data.getData('text/plain'), { shapeLabels: true, large: true })?.objects; } catch { return undefined; }
  if (!objects?.length || objects.some(({ type }) => type === 'table')) return undefined;
  const text = [...objects].filter(object => object.opacity !== 0).sort((a, b) => a.y - b.y || a.x - b.x).flatMap(writtenLines).join('\n');
  return text.trim() ? text : undefined;
}

/** Texte de chaque objet, dans l’ordre de lecture : ses lignes, ou celles d’un tableau. Un objet sans texte possible est omis. */
export function selectionRows(objects: readonly BoardObject[]): { rows: string[][]; table: boolean }[] {
  return [...objects].filter(object => object.opacity !== 0).sort((a, b) => a.y - b.y || a.x - b.x)
    .map(object => object.type === 'table' ? { rows: parseTableText(object.text).map(row => row.map(spreadsheetSafe)), table: true }
      : { rows: writtenLines(object).map(line => [spreadsheetSafe(line)]), table: false })
    .filter(({ rows }) => rows.length);
}

/** Le texte de ce qui en a un ; vide si rien n’en a. */
export function readableSelectionText(objects: readonly BoardObject[]): string {
  // Un bloc de code copié seul se colle tel quel dans un éditeur, retraits et tabulations compris.
  const [code] = objects;
  if (objects.length === 1 && code.type === 'code' && code.opacity !== 0 && code.text?.trim() && !headerOf(code.text)) return code.text;
  const items = selectionRows(objects);
  if (!items.some(({ rows }) => rows.some(row => row.some(cell => cell.trim())))) return '';
  // A pair of labels can otherwise look like the native object clipboard payload.
  const plain = items.flatMap(({ rows }) => rows.map(row => row.join('\t'))).join('\n');
  const text = headerOf(plain) ? "'" + plain : plain;
  if (text.length > lengthLimit) throw new Error(t('La sélection dépasse la taille disponible dans le presse-papiers.'));
  return text;
}

export function selectionPlainText(objects: readonly BoardObject[]): string {
  withinObjectLimit(objects.length);
  if (!canCopyPlainText(objects)) throw new Error(t('Sélectionnez des post-it, textes, formes, cartes, zones ou tableaux avec un texte.'));
  return readableSelectionText(objects);
}

function normalizeSelectionLinks(objects: BoardObject[]): BoardObject[] {
  const selected = new Map(objects.map(object => [object.id, object]));
  if (selected.size !== objects.length) throw new Error(t('La sélection contient des identifiants en double.'));
  if (objects.some(isCardMirror)) {
    const sources = new Set(objects.filter(isPlanningCard).map(object => object.id));
    if (objects.some(object => isCardMirror(object) && !sources.has(object.cardMirrorOf))) {
      throw new Error(t('La sélection doit contenir les cartes sources de ses représentations synchronisées.'));
    }
  }
  if (!objects.some(hasClipboardRelationships)) return objects;
  const detached = objects.map(object => detachUncopiedTargets(object, selected));
  validateFrameHierarchyArchive(detached);
  return detached;
}

function hasClipboardRelationships(object: BoardObject) {
  return object.frameParentId != null || object.prototypeTargetId != null || object.prototypeBranch != null || isCardMirror(object);
}

function orderClipboardParents(objects: BoardObject[]): BoardObject[] {
  if (!objects.some(hasClipboardRelationships)) return objects;
  const byId = new Map(objects.map(object => [object.id, object]));
  const emitted = new Set<string>();
  const ordered: BoardObject[] = [];
  function place(object: BoardObject) {
    if (emitted.has(object.id)) return;
    emitted.add(object.id);
    // Prototype targets and frame parents may be different screens; both must already exist.
    const condition = object.prototypeBranch;
    for (const id of [object.frameParentId, object.mindMapParentId, object.prototypeTargetId, object.cardMirrorOf,
      condition?.checkboxId, condition?.andCheckboxId, condition?.checkedTargetId, condition?.uncheckedTargetId]) {
      const parent = id != null ? byId.get(id) : undefined;
      if (parent) place(parent);
    }
    ordered.push(object);
  }
  // Les zones se peignent entre elles dans leur ordre : aucune ne passe devant parce que son contenu vient plus tôt.
  for (const object of objects) if (object.type === 'frame') place(object);
  for (const object of objects) place(object);
  return ordered;
}

function portableSelectionObjects(input: unknown[]) {
  withinObjectLimit(input.length);
  return normalizeSelectionLinks(input.map(object => detachVideoAttachment(boardObjectInput(stripCardAssignee(object)))));
}

function writeSelectionPayload(data: DataTransfer, payload: BoardObject[]
  | (ClipboardScene & { version: 2 }) | (ClipboardScene & { version: 3; gridAreas: NativeGridArea[] })
  | (ClipboardScene & { version: 4; tables: NativeTable[] })) {
  const encoded = prefix + JSON.stringify(payload);
  if (encoded.length > lengthLimit) throw new Error(t('La sélection dépasse la taille disponible dans le presse-papiers.'));
  // The text representation allows browser engines to pass the selection between tabs.
  data.setData('text/plain', encoded);
  data.setData(format, encoded);
  return encoded;
}

export function writeSelection(data: DataTransfer, selection: BoardObject[]) {
  writeSelectionPayload(data, portableSelectionObjects(selection.map(freedGridArea)));
}

function requireClipboardGridAreas(input: unknown, objects: BoardObject[]) {
  const areas = normalizeNativeGridAreas(input, objects);
  if (!areas.length) throw new Error(t('La sélection doit contenir au moins une zone en grille complète.'));
  return areas;
}

function clipboardGridAreas(scene: ClipboardScene, objects = scene.objects) {
  const embedded = scene.objects.some(object => object.gridArea !== undefined);
  if (embedded && scene.gridAreas !== undefined) throw new Error(t('Les zones en grille de la sélection sont décrites deux fois.'));
  if (scene.gridAreas !== undefined) return requireClipboardGridAreas(scene.gridAreas, objects);
  if (!embedded) return undefined;
  const areas = nativeGridAreasFromObjects(scene.objects);
  return objects === scene.objects ? areas : requireClipboardGridAreas(areas, objects);
}

/** Les grilles décrites à part, comme une copie les demande. Une grille incomplète devient une zone libre et garde ses objets. */
export function describedGrids(objects: readonly BoardObject[]): { objects: BoardObject[]; gridAreas?: NativeGridArea[] } {
  const gridAreas = nativeGridAreasFromObjects(objects);
  const described = new Set(gridAreas.map(({ objectId }) => objectId));
  return { objects: objects.map(object => described.has(object.id) ? staticGridArea(object) : freedGridArea(object)), ...(gridAreas.length && { gridAreas }) };
}

type ClipboardFormatOptions = { shapeLabels?: boolean; large?: boolean };

export function containsStickySketch(objects: readonly BoardObject[]) {
  return objects.some(object => object.stickySketch !== undefined);
}

/** La sélection sans rien qui la rattache à son tableau. */
export function portableClipboardScene(scene: ClipboardScene, options?: ClipboardFormatOptions): ClipboardScene {
  const objects = portableSelectionObjects(scene.objects.map(staticGridArea));
  const textFormats = normalizeNativeRichTextFormats(scene.textFormats, objects, options);
  const tables = scene.tables && normalizeNativeTables(scene.tables, objects);
  const gridAreas = clipboardGridAreas(scene, objects);
  return { objects, textFormats, ...(tables && { tables }), ...(gridAreas && { gridAreas }) };
}

export function writeClipboardScene(data: DataTransfer, scene: ClipboardScene, options?: ClipboardFormatOptions) {
  const { objects, textFormats, tables, gridAreas } = portableClipboardScene(scene, options);
  withinEnrichedLimit(objects.length, Boolean(tables || gridAreas || textFormats.length || containsStickySketch(objects)), options?.large);
  // The legacy reader recognizes the header and rejects an object payload before its plain-text fallback.
  return writeSelectionPayload(data, tables
    ? { version: 4, objects, textFormats, tables, ...(gridAreas && { gridAreas }) }
    : gridAreas ? { version: 3, objects, textFormats, gridAreas }
    : textFormats.length || containsStickySketch(objects) ? { version: 2, objects, textFormats } : objects);
}

/** `code` est la sélection telle que le presse-papiers la porte ; un texte qui a la forme d’une sélection doit dire la même chose. */
export function matchesClipboardScene(data: DataTransfer, encoded: string, code = selectionOf(data) || data.getData('text/plain')) {
  const text = data.getData('text/plain');
  const coded = headerOf(text) !== undefined;
  const matches = (raw: string) => (raw === encoded || prefix + raw.slice(headerOf(raw)?.length ?? raw.length) === encoded);
  return Boolean(code) && matches(code) && (!coded || matches(text));
}

function readSelectionPayload(encoded: string): unknown {
  const header = headerOf(encoded);
  if (!header) return undefined;
  if (encoded.length > lengthLimit) throw new Error(t('Le contenu du presse-papiers est trop volumineux.'));
  try { return JSON.parse(encoded.slice(header.length)); }
  catch { throw new Error(t('Sélection Canevif illisible.')); }
}

function readPortableObjects(input: unknown, gridSelection = false, large = false) {
  if (!Array.isArray(input) || !input.length) throw new Error(t('Sélection Canevif vide ou invalide.'));
  withinObjectLimit(input.length);
  if (gridSelection) {
    withinEnrichedLimit(input.length, true, large);
    if (input.some(object => object && Object.hasOwn(object, 'gridArea'))) {
      throw new Error(t('Les zones en grille doivent figurer dans le champ gridAreas de la sélection.'));
    }
  }
  return portableSelectionObjects(input);
}

export function readSelection(data: DataTransfer, text: string): BoardObject[] | undefined {
  const input = readSelectionPayload(selectionOf(data) || text);
  return input === undefined ? undefined : readPortableObjects(input);
}

export function readClipboardScene(data: DataTransfer, text: string, options?: ClipboardFormatOptions): ClipboardScene | undefined {
  const selection = selectionOf(data);
  const input = readSelectionPayload(selection || text);
  if (input === undefined) {
    if (selection) throw new Error(t('Sélection Canevif illisible.'));
    return undefined;
  }
  if (Array.isArray(input)) return { objects: readPortableObjects(input), textFormats: [] };
  if (!input || typeof input !== 'object' || !('version' in input) || (input.version !== 2 && input.version !== 3 && input.version !== 4)
    || !('objects' in input) || !('textFormats' in input)) {
    throw new Error(t('Sélection Canevif enrichie invalide.'));
  }
  const gridSelection = 'gridAreas' in input;
  const tableSelection = 'tables' in input;
  if (Object.keys(input).length !== 3 + Number(gridSelection) + Number(tableSelection) || tableSelection !== (input.version === 4)
    || !tableSelection && gridSelection !== (input.version === 3)) {
    throw new Error(t('Sélection Canevif enrichie invalide.'));
  }
  if (Array.isArray(input.objects)) withinEnrichedLimit(input.objects.length, true, options?.large);
  const objects = readPortableObjects(input.objects, gridSelection, options?.large);
  const textFormats = normalizeNativeRichTextFormats(input.textFormats, objects, options);
  const gridAreas = gridSelection ? requireClipboardGridAreas(input.gridAreas, objects) : undefined;
  if (tableSelection) return { objects, textFormats, tables: normalizeNativeTables(input.tables, objects), ...(gridAreas && { gridAreas }) };
  if (gridAreas) return { objects, textFormats, gridAreas };
  if (!textFormats.length && !containsStickySketch(objects)) throw new Error(t('La sélection enrichie ne contient aucune mise en forme.'));
  return { objects, textFormats };
}

/** `exists` : objet hors de la copie auquel une liaison reste attachée. `shift` : trajet de la copie quand aucun point n’est visé ; à défaut, elle se pose à droite. */
type CopyOptions = { restoreExternalFrameParents?: boolean; exists?: (id: string) => boolean; shift?: Point };

export { clipboardSelectionCenter };

/** Pour chaque objet créé, celui qu’il double. */
export type CopySources = ReadonlyMap<string, string>;
const copySources = (ids: ReadonlyMap<string, string>): CopySources => new Map([...ids].map(([source, copy]) => [copy, source]));

export function copyObjects(selection: BoardObject[], point?: Point, options?: CopyOptions): BoardObject[] {
  withinObjectLimit(selection.length);
  return copySelectionObjects(selection, point, options).objects;
}

/** Refait à la même place une création annulée. `ids` donne la copie de chaque original, dont l’ordre peut changer. */
/** `exists` : objet encore sur le tableau, auquel une liaison rétablie se rattache. */
export function recreateObjects(selection: BoardObject[], exists?: (id: string) => boolean) {
  withinObjectLimit(selection.length);
  const { objects, ids } = copySelectionObjects(selection, clipboardSelectionCenter(selection), { restoreExternalFrameParents: true, exists });
  return { objects, ids, sources: copySources(ids) };
}

export function copyClipboardScene(scene: ClipboardScene, point?: Point, options?: CopyOptions & ClipboardFormatOptions): ClipboardScene & { sources: CopySources } {
  const { scene: copied, ids } = copySceneWithIds(scene, point, options);
  return { ...copied, sources: copySources(ids) };
}

/** La copie, avec l’identifiant donné à chaque objet d’origine : ce qui s’attache à l’objet hors de la scène peut le suivre. */
export function copySceneWithIds(scene: ClipboardScene, point?: Point, options?: CopyOptions & ClipboardFormatOptions):
  { scene: ClipboardScene; ids: ReadonlyMap<string, string> } {
  withinObjectLimit(scene.objects.length);
  const textFormats = normalizeNativeRichTextFormats(scene.textFormats, scene.objects, options);
  const gridAreas = clipboardGridAreas(scene);
  withinEnrichedLimit(scene.objects.length, Boolean(scene.tables || gridAreas || textFormats.length || containsStickySketch(scene.objects)), options?.large);
  const { objects, ids } = copySelectionObjects(scene.objects, point, options);
  const copied = { textFormats: textFormats.map(({ objectId, format }) => ({ objectId: ids.get(objectId)!, format })),
    ...(scene.tables && { tables: normalizeNativeTables(scene.tables, scene.objects).map(table => ({ ...table, objectId: ids.get(table.objectId)! })) }) };
  if (!gridAreas) return { scene: { objects, ...copied }, ids };
  const remapped = gridAreas.map(({ objectId, noteIds }) => ({ objectId: ids.get(objectId)!, noteIds: noteIds.map(id => ids.get(id)!) }));
  const laidOut = layoutClipboardGrids(objects, remapped);
  return { scene: { objects: laidOut, ...copied, gridAreas: requireClipboardGridAreas(remapped, laidOut) }, ids };
}

function layoutClipboardGrids(objects: BoardObject[], gridAreas: NativeGridArea[]) {
  const byId = new Map(objects.map(object => [object.id, object]));
  for (const { objectId, noteIds } of gridAreas) {
    const frame = byId.get(objectId)!;
    const notes = noteIds.map(id => byId.get(id)!);
    const others = objects.filter(object => object.frameParentId === objectId && object.type !== 'sticky');
    // Recompute slots from the translated frame so arithmetic rounding cannot invalidate the grid.
    const { w, h, placements } = layoutGridArea(frame, notes, others);
    byId.set(objectId, boardObjectInput({ ...frame, w, h }));
    for (const { id, x, y } of placements) byId.set(id, boardObjectInput({ ...byId.get(id)!, x, y }));
  }
  return objects.map(({ id }) => byId.get(id)!);
}

function copySelectionObjects(selection: BoardObject[], point?: Point, { restoreExternalFrameParents = false, exists, shift }: CopyOptions = {}) {
  if (!selection.length) return { objects: [], ids: new Map<string, string>() };
  const ranked = [...normalizeMindMapArchive(normalizeSelectionLinks(selection.map(staticGridArea)), { parentsFirst: true })]
    .sort((left, right) => Number(Boolean(left.cardDependency)) - Number(Boolean(right.cardDependency)));
  const ordered = orderClipboardParents(ranked);
  // Parallel connector lanes use the relative order of both connector and anchor IDs.
  const originalIds = selection.map(object => object.id).sort();
  const replacementIds = originalIds.map(() => crypto.randomUUID()).sort();
  const ids = new Map(originalIds.map((id, index) => [id, replacementIds[index]]));
  const originalFrameParents = restoreExternalFrameParents
    ? new Map(selection.map(object => [object.id, object.frameParentId])) : undefined;
  const cards = new Set(selection.filter(isPlanningCard).map(object => object.id));
  const groups = new Map<string, string>();
  const origin = point && clipboardSelectionCenter(selection);
  const { x: dx, y: dy } = point && origin ? { x: point.x - origin.x, y: point.y - origin.y } : shift ?? besideSelection(selection);
  const copies = ordered.map(({ fromId, toId, cardDependency, cardMirrorOf, groupId, mindMapParentId, frameParentId,
    prototypeTargetId, prototypeBranch, ...object }) => {
    const linked = (id?: string) => id ? ids.get(id) ?? (exists?.(id) ? id : undefined) : undefined;
    const from = linked(fromId);
    const to = linked(toId);
    const originalParent = originalFrameParents?.get(object.id);
    const parent = frameParentId ? ids.get(frameParentId) ?? null : originalParent ?? frameParentId;
    if (groupId && !groups.has(groupId)) groups.set(groupId, crypto.randomUUID());
    return boardObjectInput({
      ...stripCardAssignee(object), id: ids.get(object.id), x: object.x + dx, y: object.y + dy, locked: false,
      ...(from ? { fromId: from } : {}), ...(to ? { toId: to } : {}),
      ...(cardDependency && from && to && fromId && toId && cards.has(fromId) && cards.has(toId) ? { cardDependency } : {}),
      ...(cardMirrorOf ? { cardMirrorOf: ids.get(cardMirrorOf) } : {}),
      ...(groupId ? { groupId: groups.get(groupId) } : {}),
      ...(mindMapParentId !== undefined ? { mindMapParentId: mindMapParentId ? ids.get(mindMapParentId) ?? null : null } : {}),
      ...(parent !== undefined ? { frameParentId: parent } : {}),
      ...(prototypeTargetId !== undefined ? { prototypeTargetId: prototypeTargetId ? ids.get(prototypeTargetId) ?? null : null } : {}),
      ...(prototypeBranch != null && { prototypeBranch: { checkboxId: ids.get(prototypeBranch.checkboxId),
        checkedTargetId: ids.get(prototypeBranch.checkedTargetId), uncheckedTargetId: ids.get(prototypeBranch.uncheckedTargetId),
        ...(prototypeBranch.andCheckboxId !== undefined && { andCheckboxId: ids.get(prototypeBranch.andCheckboxId) }) } }),
    });
  });
  validateCardDependencyArchive(copies);
  return { objects: copies, ids };
}
