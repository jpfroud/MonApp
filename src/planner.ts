import { isPlanner, isPlannerColumn, newPlanner, nextColumn, plannerLimit, plannersOf } from '../server/planner.mjs';
import { gridAreaLimit } from '../server/grid-area-layout.mjs';
import { frameBox } from '../server/frame-appearance.mjs';
import type { BoardObject, Point } from './model';
import { t } from './i18n/text.ts';

/** Écart entre deux cartes d’une colonne. */
const cardGap = 24;

export { isPlanner, isPlannerColumn, gridAreaLimit };

/** Place que prend un planificateur neuf. */
export const plannerSize = (({ w, h }) => ({ w, h }))(newPlanner({ x: 0, y: 0 }, () => 'taille').zone);

/** Contenu à poser d’un bloc : une demande, une annulation. */
export function plannerScene(origin: Point) {
  const { zone, columns } = newPlanner(origin, () => crypto.randomUUID(), [t('À faire'), t('En cours'), t('Fait')], t('Planificateur'));
  return { objects: [zone, ...columns.map(({ gridArea, ...column }) => column)], textFormats: [],
    gridAreas: columns.map(({ id }) => ({ objectId: id, noteIds: [] })) };
}

/** Objets à choisir après une pose ou une copie : un planificateur seul, sans ses colonnes, se glisse et se règle aussitôt. */
export function wholePlanners(objects: readonly BoardObject[]) {
  const columns = new Set(plannersOf(objects.map(object => object.points && object.type === 'frame' && !isPlanner(object)
    ? { ...object, gridArea: { version: 1, noteIds: [] } } : object)).flatMap(planner => planner.columns.map(({ id }) => id)));
  return objects.flatMap(({ id, frameParentId }) => columns.has(id) || frameParentId && columns.has(frameParentId) ? [] : [id]);
}

/** Planificateur auquel tient cette zone, et le rang de la colonne choisie. */
export function plannerAround(objects: Iterable<BoardObject>, selected: BoardObject | undefined) {
  if (!isPlanner(selected) && !isPlannerColumn(selected)) return undefined;
  const planner = plannersOf([...objects]).find(({ zone, columns }) => zone.id === selected!.id || columns.some(({ id }) => id === selected!.id));
  return planner && { ...planner, index: planner.columns.findIndex(({ id }) => id === selected!.id) };
}
export type PlannerPlace = NonNullable<ReturnType<typeof plannerAround>>;

/** Ce que la barre d’une carte ne couvre pas : les titres du planificateur et de la colonne, qui les déplacent, et la place de la carte suivante. */
export function plannerObstacles(selected: ReadonlySet<string>, objects: ReadonlyMap<string, BoardObject>) {
  const card = selected.size === 1 ? objects.get([...selected][0]) : undefined;
  const column = card?.type === 'sticky' && card.frameParentId ? objects.get(card.frameParentId) : undefined;
  if (!card || !column || !isPlannerColumn(column)) return undefined;
  const { x, y, w } = frameBox(plannersOf([...objects.values()].filter(({ type }) => type === 'frame')).find(({ columns }) => columns.includes(column))?.zone ?? column);
  return [{ x, y, w, h: Math.max(0, card.y - y) }, { ...card, y: card.y + card.h, h: card.h + cardGap }];
}

/** Colonne à créer au bout du planificateur, avec un nom qu’aucune autre ne porte ; rien s’il est plein. */
export function addedColumn({ zone, columns }: PlannerPlace): BoardObject | undefined {
  if (columns.length >= plannerLimit) return undefined;
  const names = new Set(columns.map(({ text }) => text));
  let number = columns.length + 1;
  while (names.has(t('Colonne {number}', { number }))) number += 1;
  return { ...nextColumn(zone, columns, crypto.randomUUID(), t('Colonne {number}', { number })), gridArea: { version: 1, noteIds: [] } };
}

/** Abscisse qui fait passer la colonne choisie d’un rang vers la gauche ou la droite ; le serveur range les autres. */
export function steppedColumn({ columns, index }: PlannerPlace, step: -1 | 1) {
  return columns[index] && columns[index + step]?.x;
}
