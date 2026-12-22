export type ParticipantToolId = 'sticky' | 'text' | 'shapes' | 'icons' | 'images' | 'mindMaps' | 'tables' | 'drawing' | 'content' | 'import';
type ToolObject = { type: string; url?: string | null; attachmentId?: string | null; mindMapParentId?: string | null };
export const participantTools: readonly ParticipantToolId[];
export function creationTool(object: ToolObject, isIcon?: (url: unknown) => unknown): ParticipantToolId | undefined;
export function isHiddenToolList(value: unknown): value is ParticipantToolId[];
export function orderedTools(tools: readonly ParticipantToolId[]): ParticipantToolId[];
export function repeatsObject(object: ToolObject, source: ToolObject): boolean;
export function copyOperationId(sourceId: string, id: string): string;
export function copySourceId(operationId: string): string | undefined;
