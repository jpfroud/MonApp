import { bpmnObjectGeometry } from './bpmn-shape.ts';
import type { BoardObject } from './model.ts';
import { keepSigns } from './french-signs.ts';
import { normalizeBoardRichTextLines } from './board-rich-text-layout.ts';
import { graphemes, visibleLines } from './plain-text-lines.ts';
import { centersShapeLabel, shapeLabelArea, shapeLabelInset } from './shape-geometry.ts';

/** Taille du texte d’une forme tant que personne n’en a choisi une et qu’il y tient. */
export const shapeTextSize = 17;
export const smallestShapeTextSize = 5;
/** Au-dessus de cette taille, réduire le texte vaut mieux que couper un mot. */
const smallestWholeWordSize = 10;
const leading = 1.35;

/** Sans taille choisie, le texte d’une forme rétrécit pour se voir en entier. Un nœud de carte mentale grandit, lui. */
export const fitsShapeText = (object: BoardObject) => object.fontSize === undefined && takesAutomaticSize(object);

/** Une forme dont la taille « Auto » suit la place ; un libellé écrit hors de sa forme n’en a pas besoin. */
export const takesAutomaticSize = (object: BoardObject) => (object.type === 'rect' || object.type === 'ellipse')
  && object.mindMapParentId === undefined && centersShapeLabel(object);

type Word = { text: string; width: number; letters?: number[] };
type Context = Pick<CanvasRenderingContext2D, 'font' | 'measureText'> | null;

let context: Context | undefined;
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
  for (const words of paragraphs) {
    let used = 0;
    lines += 1;
    for (const word of keepSigns(words, ({ text }) => text, (...parts) => joined(parts, width))) {
      const space = !word.text.trim();
      if (used + word.width <= width) { used += word.width; continue; }
      if (used > 0) { lines += 1; used = 0; }
      if (space) continue;
      if (word.width <= width) { used = word.width; continue; }
      breaksWord = true;
      word.letters ??= Array.from(graphemes.segment(word.text), ({ segment }) => measureText(segment));
      for (const letter of word.letters) {
        if (used > 0 && used + letter > width) { lines += 1; used = 0; }
        used += letter;
      }
    }
    if (lines > limit) return { complete: false, breaksWord };
  }
  return { complete: true, breaksWord };
}

function fit(object: BoardObject, text: string, width: number, height: number) {
  if (context === undefined && typeof document !== 'undefined') context = document.createElement('canvas').getContext('2d');
  if (context) context.font = `${object.fontStyle ?? 'normal'} ${object.fontWeight === 'bold' ? 700 : 550} ${shapeTextSize}px Inter, Segoe UI, sans-serif`;
  const paragraphs = text.split('\n').map(line => (line.match(/[ \t]+|[^ \t]+/gu) ?? [])
    .map(word => ({ text: word, width: measureText(word.replaceAll('\t', '    ')) })));
  let broken: number | undefined;
  for (let size = shapeTextSize; size >= smallestShapeTextSize; size -= 1) {
    // Un demi pour cent de marge : une largeur déduite n’est pas tout à fait celle qui sera peinte.
    const room = width * (size === shapeTextSize ? 1 : 0.995) * shapeTextSize / size;
    const { complete, breaksWord } = wrap(paragraphs, room, visibleLines(height, size * leading));
    if (complete && !breaksWord) return size;
    if (complete) broken ??= size;
    if (broken !== undefined && size <= smallestWholeWordSize) return broken;
  }
  return broken ?? smallestShapeTextSize;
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
