import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { fittedTextHeight } from '../board-rich-text-canvas';
import type { BoardObject } from '../model';
import { growText } from '../text-resize';

/**
 * La police du tableau n’a pas la largeur de celle du PDF : une ligne entière passerait à la ligne, et sa fin sortirait du cadre.
 * Chaque texte libre reçoit la largeur qui garde ses lignes, puis la hauteur qui montre tout.
 */
export function fitTexts(objects: readonly BoardObject[], formats: readonly { objectId: string; format: BoardLabelTextFormat }[], unwrapped: ReadonlySet<string>): BoardObject[] {
  const formatOf = new Map(formats.map(({ objectId, format }) => [objectId, format]));
  return objects.map(object => {
    if (object.type !== 'text') return object;
    const format = formatOf.get(object.id);
    let fitted = object;
    if (unwrapped.has(object.id)) {
      const single = fittedTextHeight({ ...object, w: 1e6 }, format);
      for (let step = 0; step < 14 && fittedTextHeight(fitted, format) > single; step += 1) fitted = widened(object, object.w * 1.1 ** (step + 1));
    }
    return { ...fitted, ...growText(fitted, fittedTextHeight(fitted, format)) };
  });
}

/** Le bord où le texte s’aligne reste en place, même incliné. */
function widened(object: BoardObject, w: number): BoardObject {
  const extra = w - object.w, along = object.textAlign === 'center' ? 0 : object.textAlign === 'right' ? -extra / 2 : extra / 2;
  const turn = (object.rotationActive ? object.rotation ?? 0 : 0) * Math.PI / 180;
  return { ...object, w, x: object.x - extra / 2 + along * Math.cos(turn), y: object.y + along * Math.sin(turn) };
}
