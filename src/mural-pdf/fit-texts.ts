import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { fittedTextHeight, labelIsWhole, shapeLabelFontSize, stickyLabelFontSize, textBaseline } from '../board-rich-text-canvas';
import type { BoardObject } from '../model';
import { growText } from '../text-resize';

/** Une police d’un autre appareil peut être un peu plus large que celle qui mesure ici. */
const spare = 1.04;
const leading = 1.35;

/** Taille peinte du texte d’une forme ou d’un post-it, « Auto » comprise. */
const painted = (object: BoardObject, format?: BoardLabelTextFormat) => object.fontSize ?? (object.type === 'sticky' ? stickyLabelFontSize(object, format) : shapeLabelFontSize(object, format));

/**
 * Le texte d’une forme ou d’un post-it, visible en entier dans son cadre d’origine : la police et la marge du tableau prennent plus de place
 * que celles du PDF. Il garde sa taille si elle tient, sinon la plus grande qui tient sans couper un mot. La taille « Auto », qui plafonne
 * selon l’objet, ne sert que si elle montre tout et n’est pas plus petite. `cut` : même minuscule, le texte ne tient pas.
 */
export function fitLabel(object: BoardObject, format?: BoardLabelTextFormat): { object: BoardObject; cut?: boolean } {
  const { fontSize, ...automatic } = object;
  if (!object.text?.trim() || fontSize === undefined) return { object };
  const sized = (size: number): BoardObject => ({ ...object, fontSize: size }), holds = (size: number) => labelIsWhole(sized(size * spare), format);
  if (holds(fontSize)) return { object };
  // Par moitiés, puis quelques pas vers le haut : une largeur un peu plus grande évite parfois un mot brisé.
  let low = 0, high = fontSize;
  for (let step = 0; step < 9 && high - low > 0.02 * high; step += 1) {
    const middle = low ? Math.sqrt(low * high) : high / 2;
    if (middle < 1) break;
    if (holds(middle)) low = middle; else high = middle;
  }
  for (const more of [1.12, 1.08, 1.05, 1.025]) if (low && low * more < fontSize && holds(low * more)) { low *= more; break; }
  if (painted(automatic, format) >= low && labelIsWhole(automatic, format)) return { object: automatic };
  return low ? { object: sized(Math.floor(low * 10) / 10 || low) } : { object: sized(1), cut: true };
}

/**
 * La police du tableau n’a pas la largeur de celle du PDF : une ligne entière passerait à la ligne, et sa fin sortirait du cadre.
 * Chaque texte libre reçoit la largeur qui garde ses lignes, puis la hauteur qui montre tout. `pause` rend la main à la page.
 */
export async function fitTexts(objects: readonly BoardObject[], formats: readonly { objectId: string; format: BoardLabelTextFormat }[], unwrapped: ReadonlySet<string>,
  /** Distance du haut de chaque texte libre à sa première ligne d’écriture, dans le PDF. */ baselines: ReadonlyMap<string, number>, pause: () => Promise<void> | undefined,
  /** Textes qui s’arrêtent quelque part dans le PDF : part de leur boîte où finit leur plus longue ligne. */ bounded: ReadonlyMap<string, number> = new Map()) {
  const formatOf = new Map(formats.map(({ objectId, format }) => [objectId, format])), fitted: BoardObject[] = [];
  let smaller = 0, cut = 0;
  for (const object of objects) {
    await pause();
    const format = formatOf.get(object.id);
    if (object.type === 'sticky' || object.type === 'rect' || object.type === 'ellipse') {
      const label = fitLabel(object, format);
      if (label.cut) cut += 1;
      else if (label.object !== object && painted(label.object, format) < object.fontSize! * 0.98) smaller += 1;
      fitted.push(label.object);
    } else if (object.type === 'text') {
      const free = fitFree(object, format, unwrapped.has(object.id), baselines.get(object.id), bounded.get(object.id));
      if (free.fontSize! < object.fontSize! * 0.98) smaller += 1;
      fitted.push(free);
    } else fitted.push(object);
  }
  smaller += await apart(fitted, formatOf, pause);
  return { objects: fitted, /** Textes écrits plus petit que dans le PDF. */ smaller, cut };
}

function fitFree(object: BoardObject, format: BoardLabelTextFormat | undefined, whole: boolean, baseline = Number.NaN, bounded?: number): BoardObject {
  // Sans boîte dans le PDF, la sienne est un peu large : des lignes qui se suivent s’arrêtent où elles s’arrêtaient.
  if (bounded && bounded < 1 && !whole) object = widened(object, object.w * bounded);
  let fitted = object;
  if (whole) {
    // Un peu plus petit, comme dans une forme, il reste dans sa boîte ; au-delà, elle s’élargit.
    const room = { ...object, w: object.w * (bounded ?? 1) / spare };
    let held = false;
    for (const less of object.fontSize && bounded ? [1, 0.97, 0.94, 0.91, 0.88, 0.85, 0.82, 0.8] : []) {
      const size = Math.floor(object.fontSize! * less * 10) / 10, flat = fittedTextHeight({ ...object, fontSize: size, w: 1e6 }, format);
      if (size >= 1 && fittedTextHeight({ ...room, fontSize: size }, format) <= flat) { held = true; if (less < 1) fitted = { ...object, fontSize: size }; break; }
    }
    // Encore trop long au plus serré : il garde cette taille, et la boîte s’élargit du peu qui manque.
    const tight = !held && bounded && object.fontSize && object.fontSize >= 2 ? { ...object, fontSize: Math.floor(object.fontSize * 8) / 10 } : object;
    if (!held) for (let step = 0, flat = fittedTextHeight({ ...tight, w: 1e6 }, format); step < (bounded ? 30 : 15); step += 1) {
      fitted = step ? widened(tight, object.w * (bounded ? 1.05 : 1.1) ** step) : tight;
      if (fittedTextHeight(bounded ? { ...fitted, w: fitted.w / spare } : fitted, format) <= flat) break;
    }
  }
  // Un signe seul sur la dernière ligne, ou un mot brisé : un peu plus de largeur l’évite.
  const narrow = (text: BoardObject) => ({ ...text, w: text.w / spare }), steady = (text: BoardObject) => labelIsWhole(text, format) && labelIsWhole(narrow(text), format);
  // Des lignes qui passent à la ligne : un peu plus petites plutôt qu’une boîte qui dépasse de son cadre.
  if (bounded && !whole && object.fontSize && !steady(fitted)) for (const less of [0.97, 0.94, 0.91, 0.88, 0.85, 0.82, 0.8]) {
    const smaller = { ...object, fontSize: Math.floor(object.fontSize * less * 10) / 10 };
    if (smaller.fontSize >= 1 && steady(smaller)) { fitted = smaller; break; }
  }
  if (!steady(fitted)) for (let step = 1; step <= 10; step += 1) {
    const wider = widened(fitted, fitted.w * (1 + step * 0.04));
    if (steady(wider)) { fitted = wider; break; }
  }
  // Une police un peu plus large ailleurs ajouterait une ligne : la boîte lui garde sa place.
  fitted = { ...fitted, ...growText(fitted, Math.max(fittedTextHeight(fitted, format), fittedTextHeight(narrow(fitted), format))) };
  // Sur la même ligne d’écriture que dans le PDF : le haut d’une ligne ne tombe pas à la même place d’une police à l’autre.
  const drop = baseline - textBaseline(fitted, format);
  return Number.isFinite(drop) && !fitted.rotationActive ? { ...fitted, y: object.y + drop } : fitted;
}

/** Deux textes l’un sous l’autre dans le PDF le restent : l’interligne du tableau, plus grand, ferait descendre le premier sur le second. */
async function apart(objects: BoardObject[], formatOf: ReadonlyMap<string, BoardLabelTextFormat>, pause: () => Promise<void> | undefined) {
  const texts = objects.flatMap((object, index) => {
    if (object.type !== 'text' || object.rotationActive || !object.fontSize || !object.text?.trim()) return [];
    const base = object.y + textBaseline(object, formatOf.get(object.id));
    return [{ index, base, top: base - object.fontSize * 0.75, x0: object.x, x1: object.x + object.w }];
  }).sort((a, b) => a.top - b.top);
  let smaller = 0;
  for (const [rank, text] of texts.entries()) {
    await pause();
    const format = formatOf.get(objects[text.index].id), first = objects[text.index], ink = (object: BoardObject) => {
      const lines = Math.max(1, Math.round((fittedTextHeight(object, format) - 4) / (object.fontSize! * leading)));
      return text.base + ((lines - 1) * leading + 0.25) * object.fontSize!;
    };
    let bottom = ink(first);
    for (let at = rank + 1; at < texts.length && texts[at].top < bottom && objects[text.index].fontSize! > 1; at += 1) {
      const below = texts[at];
      // Déjà l’un sur l’autre dans le PDF, ou côte à côte : rien à défendre.
      if (below.top < text.base + first.fontSize! * 0.25 || below.x0 >= text.x1 || below.x1 <= text.x0) continue;
      await pause();
      let next = objects[text.index];
      for (let step = 0; step < 24 && ink(next) > below.top; step += 1) next = { ...next, fontSize: Math.max(1, next.fontSize! * 0.96) };
      next = { ...next, fontSize: Math.floor(next.fontSize! * 10) / 10 || 1, h: fittedTextHeight(next, format) };
      objects[text.index] = { ...next, y: text.base - textBaseline(next, format) };
      bottom = ink(objects[text.index]);
    }
    if (objects[text.index].fontSize! < first.fontSize! * 0.98) smaller += 1;
  }
  return smaller;
}

/** Le bord où le texte s’aligne reste en place, même incliné. */
function widened(object: BoardObject, w: number): BoardObject {
  const extra = w - object.w, along = object.textAlign === 'center' ? 0 : object.textAlign === 'right' ? -extra / 2 : extra / 2;
  const turn = (object.rotationActive ? object.rotation ?? 0 : 0) * Math.PI / 180;
  return { ...object, w, x: object.x - extra / 2 + along * Math.cos(turn), y: object.y + along * Math.sin(turn) };
}
