import { isConnectionLine } from './connection-line';
import { isMindMapNode } from './mind-map';
import type { BoardObject } from './model';
import { t, tc } from './i18n/text.ts';

/** Familles d’objets présentées aux personnes : filtre d’une sélection, verrouillage par type. */
export const objectKindLabels = {
  sticky: tc('pluriel', 'Post-it'), text: t('Textes'), shape: t('Formes'), connector: t('Lignes et connecteurs'), mindMap: t('Cartes mentales'), frame: t('Zones'),
  table: tc('à cases', 'Tableaux'), image: t('Images et icônes'), pen: t('Dessins'), card: t('Cartes'), other: t('Documents et fichiers'),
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
