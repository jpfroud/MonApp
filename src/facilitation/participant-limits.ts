import { copySourceId, creationTool, repeatsObject, type ParticipantToolId } from '../../server/participant-tools.mjs';
import { hiddenByBoxes, type WorkshopToolsState } from '../../server/workshop-tools.mjs';
import type { BoardObject, BoardOperation, Tool } from '../model';

export type HiddenTools = readonly ParticipantToolId[];
/** Aucun outil retiré : liste unique, pour qu’un rendu sans changement reste reconnu. */
export const noHiddenTool: HiddenTools = [];

/** Outils retirés aux participants. Un serveur plus ancien n’en distingue que trois groupes. */
export function hiddenTools(state?: WorkshopToolsState): HiddenTools {
  if (!state?.active) return noHiddenTool;
  return state.hidden ?? hiddenByBoxes(state);
}

/** Vrai si l’outil du canevas reste proposé ; la gomme, la main et la sélection le sont toujours. */
export function canvasToolAllowed(hidden: HiddenTools, tool: Tool | 'video') {
  const id = creationTool({ type: tool === 'highlight' ? 'pen' : tool });
  return !id || !hidden.includes(id);
}

/** Même réponse que le serveur, qui tranche toujours : ce contrôle évite d’afficher un objet pour le retirer aussitôt. */
export function operationAllowed(hidden: HiddenTools, operation: BoardOperation, read: (id: string) => BoardObject | undefined) {
  const allows = (object: Parameters<typeof creationTool>[0]) => {
    const id = creationTool(object);
    return !id || !hidden.includes(id);
  };
  if (!hidden.length) return true;
  if (operation.kind === 'create') {
    if (allows(operation.object)) return true;
    const sourceId = copySourceId(operation.id);
    if (!sourceId) return false;
    // Un objet coupé n’est plus là : le serveur garde de quoi comparer.
    const source = read(sourceId);
    return !source || repeatsObject(operation.object, source);
  }
  if (operation.kind !== 'update') return true;
  const { type, url } = operation.patch;
  if (type !== undefined) return allows({ type });
  return url === undefined || read(operation.objectId)?.type !== 'image' || allows({ type: 'image', url });
}
