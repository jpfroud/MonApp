export type WorkshopToolsSelection = { active: boolean; images: boolean; drawing: boolean };
export type WorkshopToolsState = WorkshopToolsSelection & { version: number };
export function isWorkshopToolsState(value: unknown): value is WorkshopToolsState;
