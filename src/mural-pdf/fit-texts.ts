import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { fittedTextHeight, labelIsWhole, shapeLabelFontSize, stickyLabelFontSize, textBaseline } from '../board-rich-text-canvas';
import type { BoardObject } from '../model';
import { growText } from '../text-resize';

/** Une police d’un autre appareil peut être un peu plus large que celle qui mesure ici. */
const spare = 1.04;

/**
 * Le texte d’une forme ou d’un post-it, visible en entier dans son cadre d’origine : la police et la marge du tableau prennent plus de place
 * que celles du PDF. Il garde sa taille si elle tient, sinon la plus grande qui tient sans couper un mot. La taille « Auto », qui plafonne
 * selon l’objet, ne sert que si elle n’est pas plus petite.
 */
export function fitLabel(object: BoardObject, format?: BoardLabelTextFormat): BoardObject {
  const { fontSize, ...automatic } = object;
  if (!object.text?.trim() || fontSize === undefined) return object;
  const holds = (size: number) => labelIsWhole({ ...object, fontSize: size * spare }, format);
  if (holds(fontSize)) return object;
  const usual = object.type === 'sticky' ? stickyLabelFontSize(automatic, format) : shapeLabelFontSize(automatic, format);
  for (let size = fontSize * 0.98; size > usual; size *= 0.98) if (holds(size)) return { ...object, fontSize: Math.floor(size * 10) / 10 };
  return automatic;
}

/**
 * La police du tableau n’a pas la largeur de celle du PDF : une ligne entière passerait à la ligne, et sa fin sortirait du cadre.
 * Chaque texte libre reçoit la largeur qui garde ses lignes, puis la hauteur qui montre tout.
 */
export function fitTexts(objects: readonly BoardObject[], formats: readonly { objectId: string; format: BoardLabelTextFormat }[], unwrapped: ReadonlySet<string>,
  /** Distance du haut de chaque texte libre à sa première ligne d’écriture, dans le PDF. */ baselines: ReadonlyMap<string, number> = new Map()): { objects: BoardObject[]; /** Textes écrits plus petit que dans le PDF. */ smaller: number } {
  const formatOf = new Map(formats.map(({ objectId, format }) => [objectId, format]));
  let smaller = 0;
  const fittedObjects = objects.map(object => {
    const format = formatOf.get(object.id);
    if (object.type === 'sticky' || object.type === 'rect' || object.type === 'ellipse') {
      const label = fitLabel(object, format);
      if (label !== object) smaller += 1;
      return label;
    }
    if (object.type !== 'text') return object;
    let fitted = object;
    if (unwrapped.has(object.id)) {
      const single = fittedTextHeight({ ...object, w: 1e6 }, format);
      for (let step = 0; step < 14 && fittedTextHeight(fitted, format) > single; step += 1) fitted = widened(object, object.w * 1.1 ** (step + 1));
    }
    // Un signe seul sur la dernière ligne, ou un mot brisé : un peu plus de largeur l’évite.
    const narrow = (text: BoardObject) => ({ ...text, w: text.w / spare }), steady = (text: BoardObject) => labelIsWhole(text, format) && labelIsWhole(narrow(text), format);
    if (!steady(fitted)) for (let step = 1; step <= 10; step += 1) {
      const wider = widened(fitted, fitted.w * (1 + step * 0.04));
      if (steady(wider)) { fitted = wider; break; }
    }
    // Une police un peu plus large ailleurs ajouterait une ligne : la boîte lui garde sa place.
    fitted = { ...fitted, ...growText(fitted, Math.max(fittedTextHeight(fitted, format), fittedTextHeight(narrow(fitted), format))) };
    // Sur la même ligne d’écriture que dans le PDF : le haut d’une ligne ne tombe pas à la même place d’une police à l’autre.
    const drop = (baselines.get(object.id) ?? Number.NaN) - textBaseline(fitted, format);
    if (!Number.isFinite(drop)) return fitted;
    const turn = (fitted.rotationActive ? fitted.rotation ?? 0 : 0) * Math.PI / 180, moved = object.y - fitted.y;
    return turn ? fitted : { ...fitted, y: fitted.y + moved + drop };
  });
  return { objects: fittedObjects, smaller };
}

/** Le bord où le texte s’aligne reste en place, même incliné. */
function widened(object: BoardObject, w: number): BoardObject {
  const extra = w - object.w, along = object.textAlign === 'center' ? 0 : object.textAlign === 'right' ? -extra / 2 : extra / 2;
  const turn = (object.rotationActive ? object.rotation ?? 0 : 0) * Math.PI / 180;
  return { ...object, w, x: object.x - extra / 2 + along * Math.cos(turn), y: object.y + along * Math.sin(turn) };
}
