import type { BoardLabelTextFormat } from './board-rich-text.mjs';
import type { BoardObject } from '../src/model';

export type ConversionObject = BoardObject & { type: 'text' | 'sticky' };
export type BoardObjectConversionInput = {
  requestId: string; draftScope: string; observedRevision: number; currentObject: ConversionObject;
  currentFormat: BoardLabelTextFormat | null; target: ConversionObject['type']; previousId?: string;
};
export type BoardObjectConversionReceipt = { requestId: string; objectId: string; revision: number; type: ConversionObject['type'] };
export function isConvertibleTextObject(object: BoardObject | undefined): object is ConversionObject;
