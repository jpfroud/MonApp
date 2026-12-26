import type { BoardOperation } from './model';

// Les changements locaux successifs d’une même image partagent la dernière révision confirmée.
export type PictogramSeries = { draftScope: string; revision: number };

interface ColorHistory {
  revision: number;
  draftScope?: string;
  pending: ReadonlyMap<string, BoardOperation>;
  pictogramSeries: Map<string, PictogramSeries>;
}

const geometry = ['x', 'y', 'w', 'h'] as const;

export function observePictogramCommit(state: ColorHistory, operation: BoardOperation, revision: number, own: boolean) {
  const { pictogramSeries } = state;
  if (!pictogramSeries.size || revision <= state.revision) return;
  if (revision !== state.revision + 1) return pictogramSeries.clear();
  const id = operation.kind === 'create' ? operation.object.id : operation.objectId;
  const series = pictogramSeries.get(id);
  if (!series) return;

  // Toute écriture d’URL interrompt la série, même à octets égaux. Seule notre confirmation de couleur la reprend.
  if (operation.kind !== 'update' || Object.hasOwn(operation.patch, 'url')) {
    pictogramSeries.delete(id);
    return;
  }
  const fields = geometry.filter(key => Object.hasOwn(operation.patch, key));
  if (!fields.length) return;
  const local = state.pending.get(operation.id);
  if (own && local?.kind === 'update' && local.objectId === id && state.draftScope === series.draftScope
    && Object.keys(operation.patch).length === fields.length && Object.keys(local.patch).length === fields.length
    && fields.every(key => local.patch[key] === operation.patch[key])) {
    series.revision = revision;
  } else pictogramSeries.delete(id);
}
