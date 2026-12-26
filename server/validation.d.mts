import type { BoardObject, BoardOperation, PrototypeBranch } from '../src/model';

export function boardObjectInput(input: unknown): BoardObject;
export function operationInput(input: unknown): BoardOperation;
export function normalizePrototypeLabel(text: unknown): string;
export function prototypeCheckboxLabel(object: Pick<BoardObject, 'type' | 'shape' | 'text' | 'prototypeControl' | 'prototypeTargetId' | 'prototypeBranch' | 'mindMapParentId'>): string | null;
export function isPrototypeBranch(value: unknown): value is PrototypeBranch;
export function prototypeBranchInput(value: unknown): PrototypeBranch | null;
export const atomicUpdateMessageLimit: number;
export const atomicLifecycleMessageLimit: number;
export function atomicLifecycleOperations(input: unknown, kind: 'create' | 'delete', options?: { requireDeleteGeneration?: boolean }): BoardOperation[];
export function hasCardDates(fields: object): boolean;
export function stripCardAssignee<T>(input: T): Omit<T, 'cardAssigneeId'>;
export function detachVideoAttachment(input: BoardObject): BoardObject;
