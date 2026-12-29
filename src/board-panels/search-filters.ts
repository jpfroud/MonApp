import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { boardBackgrounds, type BoardBackground } from '../board-background';
import { chartSearchText } from '../board-chart-view';
import { boardDocumentPreview } from '../board-document-preview';
import { matchesObjectText, objectSearchColor, objectSearchInk, textSearchPattern, type SearchColorMode } from '../board-find';
import { canvasBoundsContainCenter } from '../canvas-bounds';
import { paintedAreas, paperUnder } from '../canvas-object-style';
import { colorGrid, gridColorName } from '../color-grid';
import type { BoardObject, SyncedCopyContent } from '../model';
import { countKinds, objectKind, objectKindLabels, type ObjectKind } from '../object-kinds';
import { stickyTagKey } from '../sticky-tags';
import { parseTableText } from '../table';
import { noteEditorName, type NoteEditorSnapshot } from '../use-note-last-editors';
import { foldSearch } from './fold-search';
import { locale, t } from '../i18n/text.ts';

/** Dernier auteur déjà nommé par le serveur ; `person` distingue une personne d’un auteur anonyme ou inconnu. */
export type ObjectEditor = { key: string; name: string; person: boolean };

/** Un choix par famille ; les familles et le texte se combinent. */
export type BoardSearch = {
  text: string;
  matchCase: boolean;
  wholeWord: boolean;
  kind?: ObjectKind;
  colorPart: SearchColorMode;
  color?: string;
  tag?: string;
  editor?: ObjectEditor;
};
/** Efface les filtres, options du texte comprises, et garde le texte. */
export const withoutFilters: Omit<BoardSearch, 'text'> = { matchCase: false, wholeWord: false, kind: undefined, colorPart: 'fill', color: undefined,
  tag: undefined, editor: undefined };
export const emptySearch: BoardSearch = { text: '', ...withoutFilters };

/** Vrai quand la recherche peut écarter des objets : respecter la casse sans texte n’écarte rien. */
export const isSearching = ({ text, kind, color, tag, editor }: BoardSearch) => Boolean(text.trim() || kind || color || tag || editor);

export const hasFilter = ({ matchCase, wholeWord, kind, color, tag, editor }: BoardSearch) =>
  Boolean(matchCase || wholeWord || kind || color || tag || editor);

export type SearchScene = {
  /** Les copies synchronisées portent le contenu de leur original. */
  objects: readonly BoardObject[];
  /** Copies dont l’original n’est pas lisible : rien n’en est compté ni nommé. */
  unavailable: ReadonlySet<string>;
  colors: (object: BoardObject, part: SearchColorMode) => readonly string[];
};

export function searchScene({ objects, linkedCopyIds, syncedCopies, textFormats, textBackgrounds, background }: {
  objects: readonly BoardObject[];
  linkedCopyIds: ReadonlySet<string>;
  syncedCopies: ReadonlyMap<string, SyncedCopyContent>;
  textFormats?: ReadonlyMap<string, BoardLabelTextFormat>;
  textBackgrounds?: ReadonlyMap<string, string>;
  background: BoardBackground;
}): SearchScene {
  const unavailable = new Set<string>();
  const shown = !linkedCopyIds.size ? objects : objects.map(object => {
    if (!linkedCopyIds.has(object.id)) return object;
    const source = syncedCopies.get(object.id);
    if (!source) {
      unavailable.add(object.id);
      return object;
    }
    const { type, text, shape, fill, color, stroke, strokeWidth, opacity, textColor } = source;
    return { ...object, type, text, shape, fill, color, stroke, strokeWidth, opacity, textColor };
  });
  let areas: BoardObject[] | undefined;
  const known = { fill: new Map<string, readonly string[]>(), ink: new Map<string, readonly string[]>(), stroke: new Map<string, readonly string[]>() };

  function readColors(object: BoardObject, part: SearchColorMode) {
    if (unavailable.has(object.id)) return [];
    if (part !== 'ink') {
      const color = objectSearchColor(object, part);
      return color ? [color] : [];
    }
    const source = syncedCopies.get(object.id);
    const format = !source ? textFormats?.get(object.id) : source.type === 'frame' ? undefined : source.textFormat;
    areas ??= paintedAreas(objects);
    return objectSearchInk(object, paperUnder(object, areas, boardBackgrounds[background]), format, source ? undefined : textBackgrounds?.get(object.id));
  }

  return { objects: shown, unavailable, colors(object, part) {
    let colors = known[part].get(object.id);
    if (!colors) known[part].set(object.id, colors = readColors(object, part));
    return colors;
  } };
}

/** La même scène, réduite aux objets à portée. */
export function sceneWithin(scene: SearchScene, reachable: (object: BoardObject) => boolean): SearchScene {
  const objects = scene.objects.filter(reachable);
  return { ...scene, objects, unavailable: new Set(objects.flatMap(({ id }) => scene.unavailable.has(id) ? [id] : [])) };
}

/** `hint` : valeur d’une couleur nommée. */
export type Choice<T extends string = string> = { key: T; label: string; count: number; hint?: string };

const kinds = Object.keys(objectKindLabels) as ObjectKind[];
const readable = ({ objects, unavailable }: SearchScene) => unavailable.size ? objects.filter(object => !unavailable.has(object.id)) : objects;
const ofKind = (scene: SearchScene, kind?: ObjectKind) => kind ? readable(scene).filter(object => objectKind(object) === kind) : readable(scene);

/** Familles présentes sur le tableau, comptées sans tenir compte des autres filtres. */
export function kindChoices(scene: SearchScene, active?: ObjectKind): Choice<ObjectKind>[] {
  const counts = countKinds(readable(scene));
  return kinds.flatMap(key => counts.has(key) || key === active ? [{ key, label: objectKindLabels[key], count: counts.get(key) ?? 0 }] : []);
}

const everyPart: readonly SearchColorMode[] = ['fill', 'ink', 'stroke'];
const kindParts: Partial<Record<ObjectKind, readonly SearchColorMode[]>> = {
  sticky: everyPart, text: ['ink'], shape: everyPart, connector: ['ink', 'stroke'], mindMap: everyPart, frame: everyPart, pen: ['stroke'],
};
const editorKinds: readonly ObjectKind[] = ['sticky', 'text', 'shape', 'mindMap'];

/** Changement à faire pour passer à une famille d’objets : les filtres qu’elle ne peut pas porter tombent. */
export function withKind({ colorPart, color }: Pick<BoardSearch, 'colorPart' | 'color'>, kind?: ObjectKind): Partial<BoardSearch> {
  const parts = kind ? kindParts[kind] : everyPart;
  return { kind,
    ...((!parts?.includes(colorPart) || !kind && !color) && { color: undefined, colorPart: 'fill' }),
    ...(kind && !editorKinds.includes(kind) && { editor: undefined }) };
}

const colorOrder = new Map(colorGrid.map(({ value }, index) => [value, index]));
const byColor = (first: string, second: string) =>
  (colorOrder.get(first) ?? colorGrid.length) - (colorOrder.get(second) ?? colorGrid.length) || (first < second ? -1 : 1);

/** Une couleur translucide garde le nom de sa teinte. */
export function colorName(value: string) {
  const name = gridColorName(value);
  if (name || !/^#[\da-f]{8}$/u.test(value)) return name ?? value;
  const opacity = Math.round(Number.parseInt(value.slice(7), 16) / 2.55);
  return opacity ? t('{color} à {opacity} %', { color: gridColorName(value.slice(0, 7)) ?? value.slice(0, 7), opacity }) : t('Transparent');
}

/** Parties colorées à proposer, et couleurs de celle qui est montrée. */
export function colorChoices(scene: SearchScene, { kind, colorPart, color }: Pick<BoardSearch, 'kind' | 'colorPart' | 'color'>) {
  const objects = ofKind(scene, kind);
  const parts = everyPart.filter(part => part === colorPart && color || objects.some(object => scene.colors(object, part).length));
  const part = parts.includes(colorPart) ? colorPart : (['fill', 'stroke', 'ink'] as const).find(value => parts.includes(value));
  if (!part) return { parts, part: colorPart, choices: [] };
  const counts = new Map(color && part === colorPart ? [[color, 0]] : []);
  for (const object of objects) for (const value of scene.colors(object, part)) counts.set(value, (counts.get(value) ?? 0) + 1);
  return { parts, part, choices: [...counts].sort(([first], [second]) => byColor(first, second)).map(([key, count]): Choice => {
    const label = colorName(key);
    return { key, label, count, ...(label !== key && { hint: key }) };
  }) };
}

const collator = new Intl.Collator(locale, { numeric: true });

/** L’étiquette choisie garde les majuscules sous lesquelles elle l’a été. */
export function tagChoices(scene: SearchScene, { kind, tag }: Pick<BoardSearch, 'kind' | 'tag'>): Choice[] {
  const active = tag && stickyTagKey(tag);
  const choices = new Map<string, Choice>(active ? [[active, { key: active, label: tag, count: 0 }]] : []);
  for (const { tags } of ofKind(scene, kind)) {
    const counted = new Set<string>();
    for (const label of tags ?? []) {
      const key = stickyTagKey(label);
      if (!key || counted.has(key)) continue;
      counted.add(key);
      const known = choices.get(key);
      if (known) known.count++;
      else choices.set(key, { key, label, count: 1 });
    }
  }
  return [...choices.values()].sort((first, second) => collator.compare(first.label, second.label));
}

const nativeEditorTypes: readonly BoardObject['type'][] = ['text', 'rect', 'ellipse'];

/** Auteurs que le filtre peut montrer. Le serveur ne nomme personne sur une copie liée, un objet transparent ou hors du canevas. */
export function readObjectEditors(snapshot: NoteEditorSnapshot, objects: readonly BoardObject[], { linkedCopyIds, bounds }: {
  linkedCopyIds: ReadonlySet<string>;
  bounds?: { x: number; y: number; w: number; h: number };
}): ReadonlyMap<string, ObjectEditor> {
  const editors = new Map(snapshot.editors.map(editor => [editor.objectId, editor]));
  return new Map(objects.flatMap(object => {
    if (linkedCopyIds.has(object.id) || object.type !== 'sticky' && (!snapshot.allObjects && (!snapshot.nativeObjects || !nativeEditorTypes.includes(object.type))
      || object.opacity === 0 || bounds && !canvasBoundsContainCenter(bounds, object))) return [];
    const editor = editors.get(object.id);
    const person = editor !== undefined && 'key' in editor;
    return [[object.id, { key: person ? editor.key : editor?.kind ?? 'unknown', name: noteEditorName(editor), person }] as const];
  }));
}

/** Un nombre compte exactement les objets que le filtre montre. Sans aucun auteur connu, il n’y a rien à choisir. */
export function editorChoices(scene: SearchScene, editors: ReadonlyMap<string, ObjectEditor>,
  { kind, editor: active }: Pick<BoardSearch, 'kind' | 'editor'>): (Choice & { person: boolean })[] {
  const choices = new Map<string, Choice & { person: boolean }>();
  for (const { id } of ofKind(scene, kind)) {
    const editor = editors.get(id);
    if (!editor) continue;
    const known = choices.get(editor.key);
    if (known) known.count++;
    else choices.set(editor.key, { key: editor.key, label: editor.name, person: editor.person, count: 1 });
  }
  if (active && !choices.has(active.key)) choices.set(active.key, { key: active.key, label: active.name, person: active.person, count: 0 });
  if (!active && choices.size === 1 && choices.has('unknown')) return [];
  return [...choices.values()].sort((first, second) => Number(second.person) - Number(first.person) || collator.compare(first.label, second.label));
}

/** Les choix les plus fournis, dans leur ordre d’affichage. Le choix actif reste visible, pour pouvoir l’enlever. */
export function leadingChoices<T extends Choice>(choices: readonly T[], limit: number, active?: string): readonly T[] {
  if (choices.length <= limit) return choices;
  const ranked = [...choices].sort((first, second) => Number(second.key === active) - Number(first.key === active) || second.count - first.count);
  const leading = new Set(ranked.slice(0, limit));
  return choices.filter(choice => leading.has(choice));
}

export const catalogueLimit = 200;

/** Choix d’un long catalogue, retrouvés par leur nom ou leur valeur. */
export function catalogueChoices<T extends Choice>(choices: readonly T[], query: string, active?: string): readonly T[] {
  const text = foldSearch(query.trim());
  const found = choices.filter(({ key, label, hint }) => key === active || foldSearch(`${label} ${hint ?? ''}`).includes(text));
  if (found.length <= catalogueLimit) return found;
  const index = found.findIndex(({ key }) => key === active);
  return index < catalogueLimit ? found.slice(0, catalogueLimit) : [...found.slice(0, catalogueLimit - 1), found[index]];
}

export type TextQuery = { pattern: RegExp | null; folded: string; exact: boolean };

/** `exact` cherche le texte tel qu’il sera remplacé ; sinon la recherche ignore les accents et lit aussi les noms et les étiquettes. */
export function textQuery({ text, matchCase, wholeWord }: BoardSearch, exact: boolean): TextQuery {
  const query = text.trim();
  return exact || matchCase || wholeWord ? { pattern: textSearchPattern(query, matchCase, wholeWord, exact), folded: '', exact }
    : { pattern: null, folded: foldSearch(query), exact };
}

function readText(object: BoardObject, type: string) {
  const text = object.type === 'document' ? boardDocumentPreview(object).text : object.type === 'chart' ? chartSearchText(object)
    : object.type === 'table' ? parseTableText(object.text).flat().join('\n') : object.text ?? '';
  return foldSearch(`${text} ${object.imageAlt ?? ''} ${object.cardDescription ?? ''} ${object.mindMapBranchLabel?.text ?? ''} ${type} ${object.tags?.join(' ') ?? ''}`);
}

// Un objet modifié est un nouvel objet : d’une lettre tapée à l’autre, le texte déjà lu reste valable.
const knownTexts = new WeakMap<BoardObject, string>();

function readableText(object: BoardObject, describe: (object: BoardObject) => string) {
  let text = knownTexts.get(object);
  if (text === undefined) knownTexts.set(object, text = readText(object, describe(object)));
  return text;
}

/** Tant que les auteurs ne sont pas lus, un auteur choisi n’écarte rien. */
export function findObjects(scene: SearchScene, { kind, colorPart, color, tag, editor: chosen }: BoardSearch, { pattern, folded, exact }: TextQuery,
  editors: ReadonlyMap<string, ObjectEditor> | undefined, describe: (object: BoardObject) => string): readonly BoardObject[] {
  const tagKey = tag && stickyTagKey(tag);
  const editor = editors && chosen;
  if (!pattern && !folded && !kind && !color && !tagKey && !editor) return scene.objects;
  return scene.objects.filter(object => {
    const unavailable = scene.unavailable.has(object.id);
    if (unavailable && (kind || tagKey || color || editor)) return false;
    if (kind && objectKind(object) !== kind) return false;
    if (tagKey && !object.tags?.some(label => stickyTagKey(label) === tagKey)) return false;
    if (color && !scene.colors(object, colorPart).includes(color)) return false;
    if (editor && editors?.get(object.id)?.key !== editor.key) return false;
    if (pattern) return matchesObjectText(object, pattern, exact);
    return !folded || (unavailable ? readText(object, '') : readableText(object, describe)).includes(folded);
  });
}

const unreplaceableTypes: readonly BoardObject['type'][] = ['document', 'chart', 'image', 'pen', 'table'];

/** Résultats dont le texte peut être réécrit sans toucher une copie, une mise en forme ou un verrou. */
export const replaceableObjects = (objects: readonly BoardObject[], linkedCopyIds: ReadonlySet<string>, textFormats?: ReadonlyMap<string, unknown>) =>
  objects.filter(object => !linkedCopyIds.has(object.id) && !object.locked && !textFormats?.has(object.id) && !unreplaceableTypes.includes(object.type));

/** Résultat à réécrire après celui du rang donné ; la liste reprend au début, et -1 part du premier. */
export function nextReplaceable(results: readonly BoardObject[], replaceable: readonly BoardObject[], index: number) {
  const accepted = new Set(replaceable);
  return [...results.slice(index + 1), ...results.slice(0, index + 1)].find(object => accepted.has(object));
}
