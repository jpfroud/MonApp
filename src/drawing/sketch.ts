import type { BoardObject } from '../model';

/** Un groupe se déplace, s’agrandit et se copie jusqu’à 200 objets : au-delà, la suite forme un second croquis. */
export const sketchLimit = 200;

/** Traits tracés depuis l’ouverture de l’outil Dessiner. Ils forment un seul groupe dès le deuxième. */
export interface Sketch { groupId: string; ids: Set<string> }

export const newSketch = (): Sketch => ({ groupId: crypto.randomUUID(), ids: new Set() });

/**
 * Range un trait neuf dans le croquis en cours. `joined` nomme les traits déjà posés qui entrent dans le groupe avec lui :
 * tout part dans la même étape, qui s’annule d’un coup. Un trait seul reste un objet ordinaire.
 * `busy` désigne ceux dont une écriture attend sa réponse : ils entreront avec un trait suivant, sans retenir celui-ci.
 */
export function joinSketch(sketch: Sketch, stroke: BoardObject, find: (id: string) => BoardObject | undefined,
  busy: (id: string) => boolean = () => false) {
  const live = () => [...sketch.ids].flatMap(id => find(id) ?? []).filter(object => !object.groupId || object.groupId === sketch.groupId);
  let members = live();
  // Verrouillé ou plein, le croquis reste tel quel et un autre commence.
  if (members.some(object => object.locked) || members.length >= sketchLimit) {
    Object.assign(sketch, newSketch());
    members = live();
  }
  sketch.ids.add(stroke.id);
  return { stroke: members.length ? { ...stroke, groupId: sketch.groupId } : stroke,
    joined: members.filter(object => !object.groupId && !busy(object.id)).map(({ id }) => id), groupId: sketch.groupId };
}
