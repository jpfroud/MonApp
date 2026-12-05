export type WorkshopToolsSelection = { active: boolean; images: boolean; drawing: boolean; shapes?: boolean };
export type WorkshopToolsState = WorkshopToolsSelection & { version: number };
export function isWorkshopShapeTool(type: unknown): boolean;
export function isWorkshopToolsState(value: unknown): value is WorkshopToolsState;
