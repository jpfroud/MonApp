import type { BoardObject } from './model';

/** Une garde de place seule, avec ou sans dépôt dans une zone. */
const bare = new Set(['x', 'y', 'parentId', 'drop']);
const guardedPlace = new Set(['x', 'y', 'frameParentId']);

type Body = { kind: 'create'; object: BoardObject } | { kind: 'update'; objectId: string; patch: object; expectedText?: string | null; expectedFrameLayout?: object } | { kind: 'delete'; objectId: string };

const plain = (value: unknown) => value === undefined || value === null || value === false || value === '' ? null : value;
const same = (left: unknown, right: unknown) => plain(left) === plain(right) || JSON.stringify(plain(left)) === JSON.stringify(plain(right));
/** Le rang se redonne au retour d’un objet ; il ne dit pas que quelqu’un l’a changé. Un verrou se juge à part. */
const ranked = new Set(['id', 'layer', 'locked']);

/** La place qu’une grille ou une zone donne d’elle-même, au nom de qui vient d’y ranger autre chose. */
const placed = new Set(['x', 'y', 'w', 'h', 'frameParentId']);
/** La place d’une liaison. */
const linePlace = new Set(['x', 'y', 'w', 'h', 'points']);
export const changesContent = (patch: object) => Object.keys(patch).some(key => !ranked.has(key) && !placed.has(key));

/** Vrai si un champ diffère. Un champ vide et un champ absent disent la même chose. `content` : sans compter la place. */
export const changedObject = (before: BoardObject, now: BoardObject, content = false, ignored: (key: string) => boolean = () => false) => [...new Set([...Object.keys(before), ...Object.keys(now)])].some(key => !ranked.has(key) && !(content && placed.has(key)) && !ignored(key)
  && !same(before[key as keyof BoardObject], now[key as keyof BoardObject]));

/**
 * « changed » si rejouer cette étape effacerait ce qu’une autre personne a fait depuis. `next` : ce que l’étape va écrire ; `last` : ce qu’elle avait
 * laissé. Seuls comptent les objets que quelqu’un d’autre a touchés : seul sur un tableau, tout s’annule comme avant.
 * Ce qu’une étape annonce au serveur est jugé par lui, avec un message plus précis : le texte par `expectedText`, la place par `expectedFrameLayout`.
 * Sans autre précision, celui-ci ne dit rien de la taille ; avec une (couleur, taille du texte…), il couvre tout le changement.
 * `arranged` : cet objet se range avec d’autres, qui le déplacent en entrant ou en sortant ; sa place ne compte pas.
 * « locked » : un verrou posé par quelqu’un d’autre arrête un changement ; l’étape reste, pour après. Le serveur refuse lui-même de retirer un objet verrouillé.
 */
export function overtakenStep(next: readonly Body[], last: readonly Body[], current: (id: string) => BoardObject | undefined, foreign: (id: string) => boolean, dressed: (id: string) => boolean = () => false,
  arranged: (object: BoardObject) => boolean = () => false): 'changed' | 'locked' | undefined {
  // Ses points suivent alors la suppression de l’objet (released-lines.ts) : personne n’a changé la liaison elle-même.
  const settled = (object: BoardObject, key: string) => linePlace.has(key) && [object.fromId, object.toId].some(id => id && !current(id));
  const left = new Map(last.map(body => [body.kind === 'create' ? body.object.id : body.objectId, body]));
  let locked = false;
  const changed = next.some(body => {
    const id = body.kind === 'create' ? body.object.id : body.objectId;
    const object = current(id);
    if (body.kind === 'create' || !object || !foreign(id)) return false;
    const before = left.get(id);
    if (body.kind === 'delete') {
      // L’objet que cette page a créé, ou remis, tel qu’elle l’a laissé.
      if (before?.kind !== 'create') return false;
      return dressed(id) || changedObject(before.object, object, arranged(object)
        && same(before.object.frameParentId, object.frameParentId) && same(before.object.mindMapParentId, object.mindMapParentId), key => settled(object, key));
    }
    const layout = body.expectedFrameLayout;
    if (layout && Object.keys(layout).some(key => !bare.has(key))) return false;
    const patch = body.patch as Partial<BoardObject>;
    if (object.locked && !layout && !Object.hasOwn(patch, 'locked')) locked = true;
    if (before?.kind !== 'update') return false;
    const written = before.patch as Partial<BoardObject>;
    return Object.keys(written).some(key => !ranked.has(key) && !settled(object, key) && !(key === 'text' && body.expectedText !== undefined) && !(layout && guardedPlace.has(key)) && Object.hasOwn(patch, key) && !same(written[key as keyof BoardObject], object[key as keyof BoardObject]));
  });
  return changed ? 'changed' : locked ? 'locked' : undefined;
}

/**
 * D’une étape qui ne fait que retirer plusieurs objets, ceux qu’il faut laisser parce qu’une autre personne les a changés, avec ce qui les
 * porte ou qu’ils relient. Vide s’il n’y en a pas, ou s’il ne resterait rien à retirer : l’étape entière se juge alors comme avant.
 */
export function keptFromRemoval(next: readonly Body[], last: readonly Body[], ...[current, foreign, dressed, arranged]: Tail): ReadonlySet<string> {
  const ids = new Set(next.flatMap(body => body.kind === 'delete' ? [body.objectId] : []));
  if (ids.size < 2 || ids.size !== next.length) return new Set();
  const left = new Map(last.map(body => [body.kind === 'create' ? body.object.id : body.objectId, body]));
  const kept = new Set([...ids].filter(id => foreign(id) && overtakenStep([{ kind: 'delete', objectId: id }], left.has(id) ? [left.get(id)!] : [], current, foreign, dressed, arranged)));
  for (const id of kept) {
    const { frameParentId, mindMapParentId, fromId, toId, cardMirrorOf, prototypeTargetId, prototypeBranch: branch } = current(id) ?? {};
    for (const other of [frameParentId, mindMapParentId, fromId, toId, cardMirrorOf, prototypeTargetId, branch?.checkboxId, branch?.andCheckboxId, branch?.checkedTargetId, branch?.uncheckedTargetId]) if (other && ids.has(other)) kept.add(other);
  }
  return kept.size < ids.size ? kept : new Set();
}
type Tail = Parameters<typeof overtakenStep> extends [unknown, unknown, ...infer Rest] ? Rest : never;
