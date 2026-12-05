export type WorkshopToolsSelection = { active: boolean; images: boolean; drawing: boolean; shapes?: boolean };
export type WorkshopToolsState = WorkshopToolsSelection & { version: number };
export type WorkshopShapeCopyInput = { requestId: string; draftScope: string; sourceId: string; observedRevision: number; objectId: string; previousId?: string };
export type WorkshopShapeCopyReceipt = { requestId: string; objectId: string; revision: number };
export function isWorkshopCopySource(object: unknown): boolean;
export function isWorkshopShapeTool(type: unknown): boolean;
export function isWorkshopToolsState(value: unknown): value is WorkshopToolsState;
