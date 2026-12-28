import { createTextMeasure } from './text-measure.ts';
import { bpmnObjectGeometry } from './bpmn-shape.ts';
import type { BoardObject } from './model.ts';
import { keepSigns, signShrink } from './french-signs.ts';
import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';
import { graphemes, wholeLines } from './plain-text-lines.ts';
import { isCommonWord, lineTokens, paintedText, wrapsBetweenCharacters } from './word-breaks.ts';
import { centersShapeLabel, shapeLabelArea, shapeLabelInset } from './shape-geometry.ts';

/** Taille du texte d’une forme tant que personne n’en a choisi une et qu’il y tient. */
export const shapeTextSize = 17;
export const smallestShapeTextSize = 5;
/** Au-dessus de cette taille, réduire le texte vaut mieux que couper un mot. */
const smallestWholeWordSize = 10;
/** Même règle pour un mot courant, qui se lit encore un peu plus petit. */
export const smallestCommonWordSize = 7;
const leading = 1.35;

/** Sans taille choisie, le texte d’une forme rétrécit pour se voir en entier. Un nœud de carte mentale grandit, lui. */
export const fitsShapeText = (object: BoardObject) => object.fontSize === undefined && takesAutomaticSize(object);

/** Une forme dont la taille « Auto » suit la place ; un libellé écrit hors de sa forme n’en a pas besoin. */
export const takesAutomaticSize = (object: BoardObject) => (object.type === 'rect' || object.type === 'ellipse')
  && object.mindMapParentId === undefined && centersShapeLabel(object);

type Word = { text: string; width: number; letters?: number[] };
type Context = Pick<CanvasRenderingContext2D, 'font' | 'measureText'> | null;

const textMeasure = createTextMeasure();
let context: CanvasRenderingContext2D | null = null;
const sizes = new WeakMap<BoardObject, number>();
const recent = new Map<string, number>();

function measureText(text: string) {
  return context?.measureText(text).width ?? [...text].length * shapeTextSize * 0.55;
}

function joined(parts: Word[], width: number): Word | undefined {
  const total = parts.reduce((sum, part) => sum + part.width, 0);
  return total <= width ? { text: parts.map(({ text }) => text).join(''), width: total } : undefined;
}

/** Une ligne par retour choisi ; largeurs à la taille de base, les autres s’en déduisent. */
function wrap(paragraphs: Word[][], width: number, limit: number) {
  let lines = 0;
  let breaksWord = false;
  let breaksCommon = false;
  let strandsSign = false;
  for (const words of paragraphs) {
    let used = 0;
    lines += 1;
    const kept = keepSigns(words, ({ text }) => text, (...parts) => {
      const whole = joined(parts, width);
      strandsSign ||= !whole;
      return whole;
    });
    for (const word of kept) {
      const space = !word.text.trim();
      if (used + word.width <= width) { used += word.width; continue; }
      if (used > 0) { lines += 1; used = 0; }
      if (space) continue;
      if (word.width <= width) { used = word.width; continue; }
      const splits = !wrapsBetweenCharacters(word.text);
      breaksWord ||= splits;
      breaksCommon ||= splits && isCommonWord(word.text);
      word.letters ??= Array.from(graphemes.segment(word.text), ({ segment }) => measureText(segment));
      for (const letter of word.letters) {
        if (used > 0 && used + letter > width) { lines += 1; used = 0; }
        used += letter;
      }
    }
    if (lines > limit) return { complete: false, breaksWord, breaksCommon, strandsSign };
  }
  return { complete: true, breaksWord, breaksCommon, strandsSign };
}

function fit(object: BoardObject, text: string, width: number, height: number) {
  context = textMeasure();
  if (context) context.font = `${object.fontStyle ?? 'normal'} ${object.fontWeight === 'bold' ? 700 : 550} ${shapeTextSize}px Inter, Segoe UI, sans-serif`;
  const paragraphs = text.split('\n').map(line => lineTokens(line)
    .map(word => ({ text: word, width: measureText(paintedText(word)) })));
  let broken: number | undefined;
  let brokenLong: number | undefined;
  let stranded: number | undefined;
  for (let size = shapeTextSize; size >= smallestShapeTextSize; size -= 1) {
    // Un demi pour cent de marge : une largeur déduite n’est pas tout à fait celle qui sera peinte.
    const room = width * (size === shapeTextSize ? 1 : 0.995) * shapeTextSize / size;
    const { complete, breaksWord, breaksCommon, strandsSign } = wrap(paragraphs, room, wholeLines(height, size * leading));
    if (complete && !breaksWord) {
      if (!strandsSign) return size;
      stranded ??= size;
    }
    // Un signe resté seul : une taille à peine plus petite le garde souvent avec son mot.
    if (stranded !== undefined) {
      if (size - 1 < stranded * signShrink) return stranded;
      continue;
    }
    if (complete) broken ??= size;
    if (complete && !breaksCommon) brokenLong ??= size;
    if (brokenLong !== undefined && size <= smallestWholeWordSize) return brokenLong;
    if (broken !== undefined && size <= smallestCommonWordSize) return broken;
  }
  return stranded ?? broken ?? smallestShapeTextSize;
}

/** Taille qui montre tout le texte de la forme. `padding` : retrait que `textStyle` donne à la même forme. */
export function fittedShapeTextSize(object: BoardObject, padding: number) {
  const source = object.text;
  if (!source?.trim()) return shapeTextSize;
  let size = sizes.get(object);
  if (size !== undefined) return size;
  const area = shapeLabelArea(object, bpmnObjectGeometry(object)?.label);
  const inset = shapeLabelInset(area, padding) * 2;
  const width = area.box.w - inset, height = area.box.h - inset;
  // Déplacer un objet en crée un neuf : la taille se retrouve sans rien mesurer.
  const key = `${width.toFixed(2)} ${height.toFixed(2)} ${object.fontWeight ?? ''} ${object.fontStyle ?? ''} ${source}`;
  size = recent.get(key);
  if (size === undefined) {
    size = width > 0 && height > 0 ? fit(object, normalizeBoardRichTextLines(source), width, height) : shapeTextSize;
    if (recent.size >= 4096) recent.clear();
    if (source.length <= 2000) recent.set(key, size);
  }
  sizes.set(object, size);
  return size;
}
