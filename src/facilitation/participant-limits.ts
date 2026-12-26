import { copySourceId, creationTool, creationTools, repeatsObject, type ParticipantToolId } from '../../server/participant-tools.mjs';
import { hiddenByBoxes, type WorkshopToolsState } from '../../server/workshop-tools.mjs';
import { boardDocumentPreview } from '../board-document-preview';
import type { ExternalBoardPaste, ExternalPasteKind } from '../external-board-paste';
import type { BoardObject, BoardOperation, Tool } from '../model';
import { parseTableText } from '../table';
import { t } from '../i18n/text.ts';

export type HiddenTools = readonly ParticipantToolId[];
export const workshopToolUnavailable = t('L’animateur a retiré cet outil pendant l’atelier.');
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

/** Vrai si chaque outil que demande cet objet reste proposé. */
export function creationAllowed(hidden: HiddenTools, object: Parameters<typeof creationTools>[0]) {
  return !creationTools(object).some(id => hidden.includes(id));
}

const pastedTypes: Record<ExternalPasteKind, BoardObject['type']> = { 'link-cards': 'rect', table: 'table', 'cell-notes': 'sticky', 'row-notes': 'sticky', paragraphs: 'text', block: 'text' };

/** Une forme de collage dont l’outil est retiré garde sa place et dit pourquoi, comme celles que le texte dépasse. */
export function offeredPaste(hidden: HiddenTools, plan: ExternalBoardPaste): ExternalBoardPaste {
  const allowed = ({ kind }: { kind: ExternalPasteKind }) => creationAllowed(hidden, { type: pastedTypes[kind] });
  const removed = plan.modes.filter(mode => !allowed(mode)).map(({ kind }) => ({ kind, reason: t('Outil retiré par l’animateur') }));
  return removed.length ? { ...plan, modes: plan.modes.filter(allowed), refused: [...plan.refused, ...removed] } : plan;
}

// hors traduction : titres de départ, écrits dans la langue de la personne qui crée l’objet
const startingTitles: Partial<Record<BoardObject['type'], string[]>> = { frame: ['Zone', 'Area'], card: ['Carte', 'Card'] };

/** Ce que la personne a écrit dans un objet refusé, pour le lui rendre : ni l’étiquette de départ, ni un contenu encodé. */
export function writtenText(object: BoardObject) {
  const { type, text = '' } = object;
  if (type === 'document') return boardDocumentPreview(object).text;
  if (type === 'table') return parseTableText(text).map(row => row.join('\t')).join('\n').trim();
  return type === 'chart' || startingTitles[type]?.includes(text) ? '' : text;
}

/** Même réponse que le serveur, qui tranche toujours : ce contrôle évite d’afficher un objet pour le retirer aussitôt. */
export function operationAllowed(hidden: HiddenTools, operation: BoardOperation, read: (id: string) => BoardObject | undefined) {
  if (!hidden.length) return true;
  if (operation.kind === 'create') {
    if (creationAllowed(hidden, operation.object)) return true;
    const sourceId = copySourceId(operation.id);
    if (!sourceId) return false;
    // Un objet coupé n’est plus là : le serveur garde de quoi comparer.
    const source = read(sourceId);
    return !source || repeatsObject(operation.object, source);
  }
  if (operation.kind !== 'update') return true;
  const { type, url, stickySketch } = operation.patch;
  if (type !== undefined) return creationAllowed(hidden, { type });
  if (stickySketch?.length) return creationAllowed(hidden, { type: 'pen' });
  return url === undefined || read(operation.objectId)?.type !== 'image' || creationAllowed(hidden, { type: 'image', url });
}
