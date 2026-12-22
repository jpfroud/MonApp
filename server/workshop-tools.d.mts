import type { ParticipantToolId } from './participant-tools.mjs';

type WorkshopToolBoxes = { images: boolean; drawing: boolean; shapes?: boolean };
/** `hidden` ne vient que d’un serveur qui distingue les dix outils ; les trois cases restent celles des versions précédentes. */
export type WorkshopToolsSelection = WorkshopToolBoxes & { active: boolean; hidden?: ParticipantToolId[] };
export type WorkshopToolsState = WorkshopToolsSelection & { version: number };
export function hiddenByBoxes(boxes: WorkshopToolBoxes): ParticipantToolId[];
export type WorkshopShapeCopyInput = { requestId: string; draftScope: string; sourceId: string; observedRevision: number; objectId: string; previousId?: string };
export type WorkshopShapeCopyReceipt = { requestId: string; objectId: string; revision: number };
export type WorkshopShapeCopyItem = Pick<WorkshopShapeCopyInput, 'requestId' | 'sourceId' | 'objectId'>;
export type WorkshopShapePaste = { x: number; y: number; proof: string };
export type WorkshopShapeBatchInput = { draftScope: string; observedRevision: number; workshopVersion: number; items: WorkshopShapeCopyItem[]; previousId?: string; mixed?: true; paste?: WorkshopShapePaste | true };
export type WorkshopShapeBatchReceipt = { requestId: string; objectIds: string[]; firstRevision: number };
export const workshopShapeBatchLimit: number;
export function isWorkshopCopySource(object: unknown, allowGroup?: boolean): boolean;
export function isWorkshopMixedCopySource(object: unknown): boolean;
export function hasWorkshopMixedTypes(objects: { type: string }[]): boolean;
export function isWorkshopShapeTool(type: unknown): boolean;
export function isWorkshopToolsState(value: unknown): value is WorkshopToolsState;
