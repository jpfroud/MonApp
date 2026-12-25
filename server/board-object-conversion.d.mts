import type { BoardLabelTextFormat } from './board-rich-text.mjs';
import type { BoardObject, Figure, ShapeKind } from '../src/model';

export type ConversionObject = BoardObject & { type: 'text' | 'sticky' | 'rect' | 'ellipse' };
export type ConversionLook = { shape: ShapeKind; figure?: Figure };
export type BoardObjectConversionInput = {
  requestId: string; draftScope: string; observedRevision: number; currentObject: ConversionObject;
  currentFormat: BoardLabelTextFormat | null; target: ConversionObject['type']; previousId?: string;
  /** Ce que le post-it peut perdre : ses étiquettes, rendues par l’annulation, et ses réactions, perdues. */
  releases?: ('tags' | 'reactions')[];
  textSize?: number;
  /** Format du post-it d’arrivée ; sans lui, il garde les dimensions de l’objet. */
  noteFormat?: 'square' | 'rectangle' | 'round';
  /** Forme d’arrivée, ou `null` ; présent, il ouvre la conversion à toutes les formes. */
  look?: ConversionLook | null;
};
export type BoardObjectConversionReceipt = { requestId: string; objectId: string; revision: number; type: ConversionObject['type'] };
export function isConversionShapeType(type: unknown): type is 'rect' | 'ellipse';
export function isPlainShape(object: BoardObject): boolean;
export function isConvertibleBoardObject(object: BoardObject | undefined, looks?: boolean): object is ConversionObject;
export function isShapeConversionSource(object: BoardObject | undefined): object is BoardObject & { type: 'text' | 'sticky' };
export function isReshapableBoardObject(object: BoardObject | undefined): object is BoardObject & { type: 'rect' | 'ellipse' };
