import { boardTagColors, boardTagLimit, boardTagList, changeBoardTags, type BoardTag, type BoardTagsChange } from '../server/board-tag-rules.mjs';
import type { BoardObject, BoardOperation } from './model';
import { stickyTagKey } from './sticky-tags.ts';
import { locale } from './i18n/text.ts';

export { boardTagLimit, boardTagList, type BoardTag, type BoardTagsChange };

/** Étiquettes par post-it pour un serveur qui ne tient pas encore la liste des étiquettes. */
export const historicalNoteTagLimit = 8;

/** Longueur d’un nom nouveau, icône en plus. Un nom plus long, d’avant cette limite, reste entier. */
export const newTagLength = 25;

/** Étiquettes du tableau confirmées par le serveur. */
export type BoardTagRegistry = { version: number; tags: readonly BoardTag[] };
export type TagColors = ReadonlyMap<string, string>;

const noTags: readonly BoardTag[] = [];
const noColors: TagColors = new Map();

/** Registre reçu du serveur ; `undefined` si cette version du serveur n’en tient pas. */
export function readBoardTags(value: unknown): BoardTagRegistry | undefined {
  if (!value || typeof value !== 'object' || !('version' in value) || !('tags' in value)) return;
  const tags = boardTagList(value.tags);
  return tags && typeof value.version === 'number' && Number.isSafeInteger(value.version) ? { version: value.version, tags } : undefined;
}

/** Couleurs reçues seules, par un visiteur ou une intégration. */
export function readTagColors(value: unknown): TagColors {
  const tags = value === undefined ? null : boardTagList(value);
  return tags?.length ? boardTagColors(tags) : noColors;
}

const carries = (object: BoardObject, key: string) => object.tags?.some(tag => stickyTagKey(tag) === key) ?? false;

/** Registre tel qu’il sera une fois les modifications en attente acceptées. */
export function projectBoardTags(registry: BoardTagRegistry | undefined, pending: Iterable<BoardOperation>, objects: () => readonly BoardObject[]) {
  let tags = registry?.tags ?? noTags;
  if (!registry) return tags;
  for (const operation of pending) {
    if (operation.kind !== 'update' || !operation.boardTags) continue;
    const change = changeBoardTags(tags, operation.boardTags, key => objects().some(object => carries(object, key)));
    if ('tags' in change) tags = change.tags;
  }
  return tags;
}

const colorTables = new WeakMap<readonly BoardTag[], TagColors>();
/** Couleurs par clé d’étiquette, la même table tant que le registre ne change pas. */
export function tagColorsOf(tags: readonly BoardTag[] = noTags): TagColors {
  if (!tags.length) return noColors;
  let colors = colorTables.get(tags);
  if (!colors) colorTables.set(tags, colors = boardTagColors(tags));
  return colors;
}

/** Étiquettes à proposer : celles du registre, puis celles qui ne figurent encore que sur des post-it. */
export function boardTagChoices(tags: readonly BoardTag[], objects: Iterable<BoardObject>): BoardTag[] {
  const choices = new Map(tags.map(tag => [stickyTagKey(tag.label), tag]));
  for (const object of objects) for (const label of object.tags ?? []) {
    const key = stickyTagKey(label);
    if (!choices.has(key)) choices.set(key, { label });
  }
  const { compare } = new Intl.Collator(locale);
  return [...choices.values()].sort((left, right) => compare(left.label, right.label));
}

/**
 * Inscrit au registre une étiquette posée ou retirée d’un post-it, pour qu’elle reste proposée ensuite.
 * Rien à écrire si elle y figure déjà, ni pour une étiquette ancienne lorsque le registre est plein.
 */
export function registersTag(tags: readonly BoardTag[], tag: BoardTag, created: boolean): BoardTagsChange | undefined {
  const key = stickyTagKey(tag.label);
  const held = tags.find(({ label }) => stickyTagKey(label) === key);
  // La couleur choisie en retapant un nom connu vaut pour l’étiquette du tableau.
  if (held) return tag.color && tag.color !== held.color ? { expected: [held], next: [{ ...held, color: tag.color }] } : undefined;
  if (!created && tags.length >= boardTagLimit) return;
  return { expected: [], next: [tag] };
}

/** Un collage n’apporte que les étiquettes colorées que ce tableau ignore, par quatre au plus, chacune sur un post-it qui la porte. */
export function pastedTagChanges(tags: readonly BoardTag[], pasted: readonly BoardTag[], notes: readonly BoardObject[]) {
  const known = new Set(tags.map(({ label }) => stickyTagKey(label)));
  const missing = new Map(pasted.filter(({ label, color }) => color && !known.has(stickyTagKey(label)))
    .slice(0, Math.max(0, boardTagLimit - tags.length)).map(tag => [stickyTagKey(tag.label), tag]));
  const changes: { note: BoardObject & { tags: string[] }; change: BoardTagsChange }[] = [];
  for (const note of notes) {
    if (note.type !== 'sticky' || !note.tags?.length) continue;
    const next = note.tags.flatMap(label => {
      const tag = missing.get(stickyTagKey(label));
      missing.delete(stickyTagKey(label));
      return tag ?? [];
    });
    for (let index = 0; index < next.length; index += 4) {
      changes.push({ note: { ...note, tags: note.tags }, change: { expected: [], next: next.slice(index, index + 4) } });
    }
  }
  return changes;
}

/** Vrai pour une opération qu’une version antérieure ne sait pas relire : un post-it y porte plus d’étiquettes qu’elle n’en accepte. */
export function crowdsNote(operation: BoardOperation) {
  const crowded = (tags: readonly string[] | null | undefined) => (tags?.length ?? 0) > historicalNoteTagLimit;
  if (operation.kind === 'create') return crowded(operation.object.tags);
  return operation.kind === 'update' && (crowded(operation.patch.tags) || crowded(operation.expectedTags));
}

/** Vrai si la modification choisit ou retire une couleur, qu’un serveur sans liste d’étiquettes perdrait. Un nom seul s’y enregistre comme avant. */
export function choosesTagColor({ expected, next }: BoardTagsChange) {
  const seen = boardTagColors(expected);
  return next.some(({ label, color }) => color !== seen.get(stickyTagKey(label)));
}

/**
 * Renomme, recolore ou supprime `tag`, telle que son auteur l’a vue. Si quelqu’un l’a modifiée entre-temps, le serveur refuse
 * un nouveau nom ou une nouvelle couleur ; une suppression retire le nom des post-it et laisse l’étiquette dans la liste.
 * Un nouveau nom déjà pris réunit les deux étiquettes ; celle qui reste garde son nom et sa couleur, sauf si l’auteur
 * vient de choisir une autre couleur. `choices` réunit le registre et les étiquettes qui n’y figurent pas encore.
 */
export function editsTag(choices: readonly BoardTag[], tag: BoardTag, next: BoardTag | null): BoardTagsChange {
  if (!next) return { expected: [tag], next: [] };
  const key = stickyTagKey(next.label);
  const target = key === stickyTagKey(tag.label) ? undefined : choices.find(({ label }) => stickyTagKey(label) === key);
  if (!target) return { expected: [tag], next: [next] };
  return { expected: [tag, target], next: [next.color === tag.color ? target : { ...next, label: target.label }] };
}

/** Le serveur lit la modification du registre sur la première opération d’un lot, dans un sens comme dans l’autre. */
export function leadWithBoardTags(operations: BoardOperation[]): BoardOperation[] {
  const carrier = operations.findIndex(operation => operation.kind === 'update' && operation.boardTags);
  if (carrier <= 0) return operations;
  const { boardTags, ...rest } = operations[carrier] as Extract<BoardOperation, { kind: 'update' }>;
  return operations.map((operation, index) => index === carrier ? rest : index === 0 && operation.kind === 'update' ? { ...operation, boardTags } : operation);
}
