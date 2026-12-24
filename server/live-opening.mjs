import { originCanvasBounds } from './board-canvas-bounds.mjs';
import { encodeLiveScene } from './live-snapshot.mjs';
import { workshopToolsProjection } from './workshop-tools.mjs';

export const copiesTables = ({ richCopy, richTextFeatures }) => Boolean(richCopy && richTextFeatures.cellLists && richTextFeatures.cellLinks);

/** Tout ce qu’un contenu complet demande encore à la base, selon ce que la page sait lire. `client` : une connexion, ou ce qu’elle demande. */
export function openingExtras(store, boardId, client, { revision, objects }) {
  const bounds = () => { const read = store.boardCanvasBounds.read(boardId); return client.canvasCenter ? read : originCanvasBounds(read); };
  return {
    ...(client.canvasBounds && { canvasBounds: bounds() }),
    ...(client.boardSettings && { boardSettings: store.boardSettings.read(boardId) }),
    ...(client.textBackgrounds && { textBackgrounds: store.textBackgroundsForSnapshot(boardId, revision, objects) }),
    ...(client.outlineCovers && { outlineCovers: store.presentationOutline.covers(boardId) }),
    ...(client.workshopTools && { workshopTools: workshopToolsProjection(store.workshopTools.read(boardId), client.workshopShapeTools, client.participantTools) }),
    ...(client.noteEditors && { noteEditorBadges: store.hasNoteLastEditorBadges(boardId) }),
    ...(client.richTextSupported && { textFormats: store.boardTextFormatsForSnapshot(boardId, objects, client.richTextFeatures) }),
    ...(client.richTextFeatures.cells && { tableTextFormats: store.boardTableTextFormatsForSnapshot(boardId, objects) }),
    // Les colonnes de tous les tableaux, et non du seul tableau choisi : une copie doit pouvoir les emporter sans attendre.
    ...(copiesTables(client) && { tableLayouts: store.boardTableLayoutsForSnapshot(boardId, objects) }),
  };
}

const opened = ['canvasBounds', 'canvasCenter', 'boardSettings', 'textBackgrounds', 'outlineCovers', 'workshopTools', 'workshopShapeTools', 'participantTools',
  'noteEditors', 'richTextSupported', 'richTextFeatures', 'richCopy'];
/** Ce qu’un poste doit savoir de la connexion qui s’ouvre. */
export const openingRequest = client => Object.fromEntries(opened.map(name => [name, client[name]]));

/**
 * L’arrivée d’une personne, lue d’un trait : sa session, son accès, le tableau et ses suppléments. Rien ne s’y écrit entre deux lectures
 * (board-desks.mjs). `known` : révision dont le fil principal garde déjà les objets.
 */
export function readOpening(store, boardId, { userId, sessionHash, principal, request, known }) {
  if (store.sessionInfo(sessionHash)?.user.id !== userId) return { ended: true };
  const { snapshot, ssoLease } = store.organizationSsoActive ? store.liveAdmission(boardId, principal)
    : { snapshot: store.snapshot(boardId, userId, { includeWorkshopTimer: true }) };
  const extras = openingExtras(store, boardId, request, snapshot);
  const animator = store.canFacilitate(boardId, userId);
  const { objects, ...metadata } = snapshot;
  return { snapshot: metadata, scene: known === snapshot.revision ? undefined : encodeLiveScene(objects), extras, ssoLease, animator };
}
