import type { BoardObject } from '../src/model';

export function connectorAttachmentShape(shape: BoardObject | undefined): shape is BoardObject;
export function connectorAttachmentEligible(connector: BoardObject, from: BoardObject | undefined, to: BoardObject | undefined): boolean;
export function connectorAttachmentPatch(connector: BoardObject, from: BoardObject, to: BoardObject, destination: BoardObject,
  end: 'from' | 'to'): { before: Partial<BoardObject>; after: Partial<BoardObject> };
export function connectorAttachmentAnchor(connector: BoardObject, from: BoardObject, to: BoardObject, destination: BoardObject): string;
