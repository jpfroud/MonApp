import type { BoardObject, BoardOperation } from '../src/model';

export function boardObjectInput(input: unknown): BoardObject;
export function operationInput(input: unknown): BoardOperation;
export function normalizePrototypeLabel(text: unknown): string;
export function prototypeCheckboxLabel(object: Pick<BoardObject, 'type' | 'shape' | 'text' | 'prototypeControl' | 'prototypeTargetId' | 'mindMapParentId'>): string | null;
export const atomicUpdateMessageLimit: number;
export const atomicLifecycleMessageLimit: number;
export function atomicLifecycleOperations(input: unknown, kind: 'create' | 'delete'): BoardOperation[];
export function hasCardDates(fields: object): boolean;
export function stripCardAssignee<T>(input: T): Omit<T, 'cardAssigneeId'>;
export function detachVideoAttachment(input: BoardObject): BoardObject;
