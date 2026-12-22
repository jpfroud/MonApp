import { stickyTagKey, stickyTagLabel } from './sticky-tags.mjs';

/**
 * Registre des étiquettes d’un tableau : une liste `{ label, color? }`, une seule entrée par clé.
 * Le serveur et l’interface appliquent les mêmes règles à une modification `{ expected, next }`.
 */
export const boardTagLimit = 200;

const colorPattern = /^#[0-9a-f]{6}$/i;
const changeLimit = 4;

/** Étiquette valide, ou null. Un libellé ancien, sans lettre ni chiffre, reste accepté. */
export function boardTag(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { label: input, color, ...rest } = value;
  const label = stickyTagLabel(input, true);
  if (label === null || Object.keys(rest).length || color !== undefined && !(typeof color === 'string' && colorPattern.test(color))) return null;
  return { label, ...(color !== undefined && { color: color.toLowerCase() }) };
}

/** Liste d’étiquettes de clés distinctes, ou null. */
export function boardTagList(value, limit = boardTagLimit) {
  if (!Array.isArray(value) || value.length > limit) return null;
  const tags = value.map(boardTag);
  return tags.includes(null) || byKey(tags).size !== tags.length ? null : tags;
}

/** Modification `{ expected, next }` portée par une opération d’étiquettes, ou null. */
export function boardTagsChange(value) {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 2) return null;
  const expected = boardTagList(value.expected, changeLimit);
  const next = boardTagList(value.next, changeLimit);
  return expected && next && expected.length + next.length ? { expected, next } : null;
}

const byKey = tags => new Map(tags.map(tag => [stickyTagKey(tag.label), tag]));
const same = (left, right) => left.label === right.label && left.color === right.color;

/** Couleurs du tableau par clé d’étiquette ; une étiquette absente garde l’aspect ordinaire. */
export const boardTagColors = tags => new Map(tags.flatMap(({ label, color }) => color ? [[stickyTagKey(label), color]] : []));

/** Étiquettes colorées portées par ces objets : la seule part du registre qui sort du cercle des membres. */
export function carriedTagColors(tags, objects) {
  const colored = byKey(tags.filter(({ color }) => color));
  if (!colored.size) return [];
  const carried = new Set(objects.flatMap(object => object.tags ?? []).map(stickyTagKey));
  return [...colored].flatMap(([key, tag]) => carried.has(key) ? [tag] : []);
}

/** Une étiquette d’avant le registre n’y figure pas : elle vaut une étiquette sans couleur. */
const asSeen = (held, seen) => held ? same(held, seen) : seen.color === undefined;

/**
 * Applique une modification, sans toucher à la liste reçue.
 * - des deux côtés et changée : `expected` doit décrire l’étiquette en place, sinon `conflict` ;
 * - seulement dans `next` : ajoutée, ou laissée telle quelle si quelqu’un vient de la créer ;
 * - seulement dans `expected` : retirée, sauf si un post-it la porte encore. Si quelqu’un vient de la modifier,
 *   un renommage est un `conflict` ; une suppression ou une annulation lui laisse son étiquette.
 * `inUse` n’est interrogé que pour un retrait. Rend `{ tags }`, la liste d’origine si rien ne change.
 */
export function changeBoardTags(tags, { expected, next }, inUse) {
  const current = byKey(tags);
  const before = byKey(expected);
  const after = byKey(next);
  for (const [key, seen] of before) {
    const tag = after.get(key);
    const replaced = tag ? !same(seen, tag) : next.length > 0;
    if (replaced && !asSeen(current.get(key), seen)) return { conflict: true };
  }
  let changed = false;
  for (const [key, tag] of after) {
    const seen = before.get(key);
    if (seen ? same(seen, tag) : current.has(key)) continue;
    current.set(key, tag);
    changed = true;
  }
  for (const [key, seen] of before) {
    const held = current.get(key);
    if (after.has(key) || !held || !same(held, seen) || inUse(key)) continue;
    current.delete(key);
    changed = true;
  }
  if (current.size > boardTagLimit && current.size > tags.length) return { limit: true };
  return { tags: changed ? [...current.values()] : tags };
}
