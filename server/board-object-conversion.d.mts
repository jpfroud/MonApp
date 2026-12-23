import type { BoardLabelTextFormat } from './board-rich-text.mjs';
import type { BoardObject } from '../src/model';

export type ConversionObject = BoardObject & { type: 'text' | 'sticky' | 'rect' | 'ellipse' };
export type BoardObjectConversionInput = {
  requestId: string; draftScope: string; observedRevision: number; currentObject: ConversionObject;
  currentFormat: BoardLabelTextFormat | null; target: ConversionObject['type']; previousId?: string;
  /** Ce que le post-it peut perdre : ses étiquettes, rendues par l’annulation, et ses réactions, perdues. */
  releases?: ('tags' | 'reactions')[];
};
export type BoardObjectConversionReceipt = { requestId: string; objectId: string; revision: number; type: ConversionObject['type'] };
export function isConversionShapeType(type: unknown): type is 'rect' | 'ellipse';
export function isConvertibleBoardObject(object: BoardObject | undefined): object is ConversionObject;
export function isShapeConversionSource(object: BoardObject | undefined): object is BoardObject & { type: 'text' | 'sticky' };
