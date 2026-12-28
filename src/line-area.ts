import { frameDropParent, isTiedLine } from './frame-layout.ts';
import type { BoardObject } from './model';

/**
 * Zone d’une ligne dont une extrémité vient de changer ; `undefined` quand elle garde la sienne.
 * Tenue aux deux bouts, elle suit ses objets et n’entre dans aucune zone : supprimer celle d’avant ne l’efface plus.
 */
export function relinkedLineArea(objects: readonly BoardObject[], line: BoardObject, limit?: number): string | null | undefined {
  // Dans un groupe ou une grille, c’est l’ensemble qui a une zone.
  if (line.groupId || objects.find(({ id }) => id === line.frameParentId)?.gridArea) return undefined;
  const parentId = isTiedLine(line) ? null : frameDropParent(objects, line, line, limit)?.id ?? null;
  return parentId === (line.frameParentId ?? null) ? undefined : parentId;
}
