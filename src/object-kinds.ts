import { isConnectionLine } from './connection-line';
import { isMindMapNode } from './mind-map';
import type { BoardObject } from './model';

/** Familles d’objets présentées aux personnes : filtre d’une sélection, verrouillage par type. */
export const objectKindLabels = {
  sticky: 'Post-it', text: 'Textes', shape: 'Formes', connector: 'Lignes et connecteurs', mindMap: 'Cartes mentales', frame: 'Zones',
  table: 'Tableaux', image: 'Images et icônes', pen: 'Dessins', card: 'Cartes', other: 'Documents et fichiers',
} as const;
export type ObjectKind = keyof typeof objectKindLabels;

export function objectKind(object: BoardObject): ObjectKind {
  if (isMindMapNode(object)) return 'mindMap';
  if (object.type === 'rect' || object.type === 'ellipse') return 'shape';
  if (isConnectionLine(object)) return 'connector';
  const { type } = object;
  return type === 'sticky' || type === 'text' || type === 'frame' || type === 'table' || type === 'image' || type === 'pen' || type === 'card' ? type : 'other';
}

/** Nombre d’objets par famille, dans l’ordre des libellés. */
export function countKinds(objects: readonly BoardObject[]) {
  const counts = new Map<ObjectKind, number>();
  for (const object of objects) {
    const kind = objectKind(object);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const order = Object.keys(objectKindLabels) as ObjectKind[];
  return new Map(order.flatMap(kind => counts.has(kind) ? [[kind, counts.get(kind)!] as const] : []));
}
