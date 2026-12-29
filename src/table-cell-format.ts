import { readTableExtras } from '../server/table-extras.mjs';
import { readStyledWords } from './table-cells/table-words.ts';
import { isAutomaticInk } from './canvas-object-style.ts';
import { tableColumnLimit, tableRowLimit } from '../server/table-text.mjs';
import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import { boardRichTextFontFamily } from './board-rich-text-fonts.ts';
import type { BoardObject, Point } from './model';

// Mise en forme d’une cellule, rangée dans `points` avec les fonds (voir table-style.ts), à des adresses qu’une version plus ancienne ignore.
// Encre : x = (10000 + adresse) × 256 + opacité, y = couleur RVB.
// Texte : x = (20000 + adresse) × 256 + 1, y = dixièmes de taille × 4096 + gras × 1024 + italique × 256 + souligné × 128 + barré × 64 + police × 16 + alignement × 4.
// Gras et italique : 1 pour oui, 2 pour non. Zéro partout : la cellule suit le tableau.

/** Réglages propres à une cellule ; ce qui manque suit le tableau. */
export interface CellFormat {
  bold?: boolean;
  italic?: boolean;
  underline?: true;
  strikethrough?: true;
  family?: 'serif' | 'mono';
  size?: number;
  color?: string;
  align?: 'left' | 'center' | 'right';
}
/** Changement demandé : `null` rend le réglage du tableau. */
export type CellFormatPatch = { [Key in keyof CellFormat]?: CellFormat[Key] | null | false };
export type CellFormats = ReadonlyMap<string, CellFormat>;

/** Aspect complet du texte d’une cellule, hérité du tableau puis de sa première ligne. */
/** `natural` : personne n’a choisi l’alignement ; une ligne lue de droite à gauche commence alors à droite. */
export interface CellLook { natural?: true; weight: number; bold: boolean; italic: boolean; underline: boolean; strikethrough: boolean; family?: 'serif' | 'mono'; size: number; color?: string; align: 'left' | 'center' | 'right' }

const colorAddress = 10_000, textAddress = 20_000, endAddress = 30_000;
const families = ['serif', 'mono'] as const, aligns = ['left', 'center', 'right'] as const;
const flag = (value: boolean | undefined) => value === undefined ? 0 : value ? 1 : 2;
const unflag = (value: number) => value === 1 ? true : value === 2 ? false : undefined;

/** Lit une entrée de mise en forme dans `into` ; faux si le point porte autre chose. */
export function readFormatPoint({ x, y }: Point, into: Map<string, CellFormat>): boolean {
  const alpha = x % 256, address = Math.floor(x / 256);
  if (address < colorAddress || address >= endAddress) return false;
  const text = address >= textAddress;
  const cell = address - (text ? textAddress : colorAddress);
  const row = Math.floor(cell / 100), column = cell % 100;
  if (row >= tableRowLimit || column >= tableColumnLimit || !alpha || y < 0 || y > 0xffffff) return true;
  const key = `${row}:${column}`;
  const bold = unflag(y >> 10 & 3), italic = unflag(y >> 8 & 3);
  const family = families[(y >> 4 & 3) - 1], align = aligns[(y >> 2 & 3) - 1];
  const hex = (value: number, size: number) => value.toString(16).padStart(size, '0');
  const format: CellFormat = !text ? { color: `#${hex(y, 6)}${alpha < 255 ? hex(alpha, 2) : ''}` } : {
    ...(y >> 12 && { size: (y >> 12) / 10 }), ...(bold !== undefined && { bold }), ...(italic !== undefined && { italic }),
    ...(y & 128 && { underline: true }), ...(y & 64 && { strikethrough: true }), ...(family && { family }), ...(align && { align }),
  };
  if (Object.keys(format).length) into.set(key, { ...into.get(key), ...format });
  return true;
}

export function writeFormatPoints(formats: CellFormats | undefined): Point[] {
  return [...formats ?? []].flatMap(([key, { bold, italic, underline, strikethrough, family, size, color, align }]) => {
    const [row, column] = key.split(':').map(Number);
    const address = row * 100 + column;
    const ink = /^#([0-9a-f]{6})([0-9a-f]{2})?$/iu.exec(color ?? '');
    const alpha = ink?.[2] ? parseInt(ink[2], 16) : 255;
    const text = Math.min(4095, Math.round((size ?? 0) * 10)) * 4096 + flag(bold) * 1024 + flag(italic) * 256 + (underline ? 128 : 0) + (strikethrough ? 64 : 0)
      + (family ? families.indexOf(family) + 1 : 0) * 16 + (align ? aligns.indexOf(align) + 1 : 0) * 4;
    return [...(ink && alpha ? [{ x: (colorAddress + address) * 256 + alpha, y: parseInt(ink[1], 16) }] : []),
      ...(text ? [{ x: (textAddress + address) * 256 + 1, y: text }] : [])];
  });
}

export type TableText = Pick<BoardObject, 'fontSize' | 'fontWeight' | 'fontStyle' | 'textColor' | 'textAlign'>;
export const tableFontSize = 15;

export function cellLook(table: TableText, row: number, format: CellFormat = {}): CellLook {
  const heading = row === 0 && table.fontWeight !== 'bold';
  const bold = format.bold ?? (heading || table.fontWeight === 'bold');
  // L’encre automatique ne se dit pas : `layoutTable` la choisit d’après le fond de la cellule.
  const chosen = format.color ?? table.textColor;
  const color = isAutomaticInk(chosen) ? undefined : chosen;
  return { bold, weight: !bold ? 500 : heading && format.bold === undefined ? 675 : 700, italic: format.italic ?? table.fontStyle === 'italic',
    underline: Boolean(format.underline), strikethrough: Boolean(format.strikethrough), ...(format.family && { family: format.family }),
    size: format.size ?? table.fontSize ?? tableFontSize, ...(color && { color }), align: format.align ?? table.textAlign ?? 'left', ...(!format.align && !table.textAlign && { natural: true as const }) };
}

const boardFont = 'Inter, Segoe UI, sans-serif'; // hors traduction : police
export const cellFontFamily = ({ family }: Pick<CellLook, 'family'>, fallback = boardFont) => family ? boardRichTextFontFamily(family) : fallback;
/** Police du canevas pour ce texte, à cette taille. */
export const cellFont = (look: CellLook, size = look.size) => `${look.italic ? 'italic' : 'normal'} ${look.weight} ${size}px ${cellFontFamily(look)}`;

/** Traits d’un texte souligné ou barré, sous chaque ligne, aux mêmes proportions que le texte enrichi. */
export function cellRules({ underline, strikethrough, align }: Pick<CellLook, 'underline' | 'strikethrough' | 'align'>, size: number,
  area: { x: number; width: number }, baseline: number, width: number) {
  const x = area.x + (align === 'center' ? (area.width - width) / 2 : align === 'right' ? area.width - width : 0);
  const height = Math.max(0.5, size * 0.065);
  return width <= 0 ? [] : [...(underline ? [{ x, y: baseline + size * 0.09, w: width, h: height }] : []),
    ...(strikethrough ? [{ x, y: baseline - size * 0.3, w: width, h: height }] : [])];
}

/** Applique un réglage : ce qui revient à la valeur du tableau ne se retient pas. */
export function patchCellFormat(table: TableText, row: number, format: CellFormat | undefined, patch: CellFormatPatch): CellFormat | undefined {
  const next = Object.fromEntries(Object.entries({ ...format, ...patch }).filter(([key, value]) =>
    value !== null && value !== undefined && (value !== false || key === 'bold' || key === 'italic'))) as CellFormat;
  const plain = cellLook(table, row);
  if (next.bold === plain.bold) delete next.bold;
  if (next.italic === plain.italic) delete next.italic;
  if (next.size === plain.size) delete next.size;
  if (next.align === plain.align) delete next.align;
  if (next.color?.toLowerCase() === plain.color?.toLowerCase()) delete next.color;
  return Object.keys(next).length ? next : undefined;
}

/** Ce qui change la place prise par un texte. */
export const formatMetrics = ({ bold, italic, family, size }: CellFormat = {}) => JSON.stringify([bold, italic, family, size]);

/** Polices propres aux cellules, à charger ou à joindre avant de peindre ces tableaux. */
export function tableFontFormats(objects: Iterable<BoardObject>): Map<string, BoardLabelTextFormat> {
  const found = new Map<string, BoardLabelTextFormat>();
  for (const { type, points } of objects) {
    if (type !== 'table' || !points) continue;
    for (const { x, y } of points) {
      const family = x >= textAddress * 256 && x < endAddress * 256 && Number.isInteger(y) && y > 0 ? families[(y >> 4 & 3) - 1] : undefined;
      if (family) found.set(`table:${family}`, { version: 1, label: { basis: '', defaults: { family } } });
    }
    for (const { runs } of readStyledWords(readTableExtras(points).extras?.w)?.values() ?? []) for (const { family } of runs) {
      if (family) found.set(`table:${family}`, { version: 1, label: { basis: '', defaults: { family } } });
    }
    if (found.size === families.length) break;
  }
  return found;
}
