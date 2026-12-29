import { readsRightToLeft, withDirection, writesRightToLeft } from './bidi.ts';
/** En dessous, à l’écran, des lettres ne sont plus qu’une tache : chaque ligne devient un trait. */
const smallestText = 2.2;
const remembered = 8192;

export const writesText = (size: number, zoom: number) => size * zoom >= smallestText;

/** Oublie la plus ancienne entrée : un tableau de milliers d’objets se redessine à chaque image d’un zoom. */
export function remember<Value>(entries: Map<string, Value>, key: string, value: Value, limit = remembered) {
  if (!entries.has(key) && entries.size >= limit) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  entries.set(key, value);
  return value;
}

const widths = new Map<string, number>();
/** Largeur d’une ligne, mesurée une seule fois. La police du contexte peut changer. */
export function lineWidth(context: CanvasRenderingContext2D, font: string, text: string) {
  const key = `${font}\n${text}`;
  const known = widths.get(key);
  if (known !== undefined) return known;
  context.font = font;
  return remember(widths, key, context.measureText(text).width);
}
export const forgetLineWidths = () => widths.clear();

/** Le trait d’une ligne, à sa place et de sa largeur, aussi dense que ses lettres vues de loin. */
export function drawLineMark(context: CanvasRenderingContext2D, left: number, baseline: number, width: number, size: number) {
  drawLineMarks(context, [width], () => left, baseline, 0, size);
}

/** Les traits de lignes successives, dans l’encre courante. */
export function drawLineMarks(context: CanvasRenderingContext2D, widths: readonly number[], left: (width: number) => number, baseline: number, leading: number, size: number) {
  const opacity = context.globalAlpha;
  context.globalAlpha = opacity * 0.55;
  for (let index = 0; index < widths.length; index++) {
    const width = widths[index];
    if (width > 0) context.fillRect(left(width), baseline + index * leading - size * 0.46, width, size * 0.4);
  }
  context.globalAlpha = opacity;
}

export const alignedLeft = (x: number, width: number, align: CanvasTextAlign) =>
  align === 'center' ? x - width / 2 : align === 'right' ? x - width : x;

/** Écrit une ligne, ou la remplace par son trait quand elle serait trop petite. `limit` borne sa largeur. */
export function drawTextLine(context: CanvasRenderingContext2D, line: { text: string; x: number; y: number; font: string; size: number; align?: CanvasTextAlign; limit?: number }, zoom: number) {
  const { text, x, y, font, size, align = 'left', limit } = line;
  if (!text) return;
  if (writesText(size, zoom)) {
    context.font = font;
    context.textAlign = align;
    context.textBaseline = 'alphabetic';
    withDirection(context, writesRightToLeft(text) ? readsRightToLeft(text) : undefined, () => {
      if (limit === undefined) context.fillText(text, x, y);
      else context.fillText(text, x, y, limit);
    });
    return;
  }
  const width = Math.min(limit ?? Infinity, lineWidth(context, font, text));
  drawLineMark(context, alignedLeft(x, width, align), y, width, size);
}
