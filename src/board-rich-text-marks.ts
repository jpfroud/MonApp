import type { BoardLabelTextFormat } from '../server/board-rich-text.mjs';
import type { BoardRichTextSelectionPatch } from './board-rich-text-selection';
import { canvasInk, colorContrast } from './canvas-object-style';
import { t } from './i18n/text.ts';

export type TextSelection = { start: number; end: number };
export type BaseMarks = { bold?: boolean; italic?: boolean; color?: string };
export type TextInkAppearance = { foreground: string; background: string; surface: string };
export type TextMark = 'bold' | 'italic' | 'underline' | 'strikethrough';
export type FormatControl = TextMark | 'family' | 'color' | 'highlight';
export type ListKind = 'bullet' | 'ordered';

export const textFamilies = [
  { value: 'sans', label: t('Sans sérif') },
  { value: 'serif', label: t('Sérif') },
  { value: 'mono', label: t('Monospace') },
] as const;

const inkPalette = [
  { label: t('Ardoise'), dark: '#33404b', light: '#ffffff', fallback: '#000000' },
  { label: t('Bleu'), dark: '#174b86', light: '#aad0ff' },
  { label: t('Vert'), dark: '#075957', light: '#a5eed4' },
  { label: t('Rouge'), dark: '#8b2938', light: '#ffbcc6' },
  { label: t('Prune'), dark: '#593789', light: '#ddc5ff' },
];

export function inkBackdrop(background: string, surface: string) {
  if (colorContrast(canvasInk, background) !== undefined) return background;
  if (!CSS.supports('color', background)) return;
  const sample = document.createElement('canvas');
  sample.width = sample.height = 1;
  const context = sample.getContext('2d');
  if (!context) return;
  context.fillStyle = surface;
  context.fillRect(0, 0, 1, 1);
  context.fillStyle = background;
  context.fillRect(0, 0, 1, 1);
  const { data } = context.getImageData(0, 0, 1, 1);
  return '#' + Array.from(data.subarray(0, 3), channel => channel.toString(16).padStart(2, '0')).join('');
}

export function inkChoices(backdrop: string) {
  return inkPalette.flatMap(({ label, dark, light, fallback }) => {
    const darkContrast = colorContrast(dark, backdrop) ?? 0;
    const lightContrast = colorContrast(light, backdrop) ?? 0;
    if (Math.max(darkContrast, lightContrast) < 4.5) return fallback ? [{ label, value: fallback }] : [];
    return [{ label, value: darkContrast >= lightContrast ? dark : light }];
  });
}

function inherited(format: BoardLabelTextFormat | null, base: BaseMarks, control: FormatControl) {
  if (control === 'color') return base.color ?? '';
  if (control === 'highlight') return '';
  if (control === 'bold' || control === 'italic') return base[control] ?? false;
  return format?.label.defaults?.[control] ?? (control === 'family' ? '' : false);
}

/** Valeur commune au passage ; « mixed » lorsqu’elle change d’un caractère à l’autre. */
export function selectedValue(format: BoardLabelTextFormat | null, base: BaseMarks, selection: TextSelection | undefined,
  control: FormatControl) {
  const normal = inherited(format, base, control);
  if (!selection || selection.start >= selection.end) return normal;
  let value: string | boolean | undefined;
  let end = selection.start;
  for (const run of format?.label.runs ?? []) {
    if (run.end <= end) continue;
    if (run.start >= selection.end) break;
    if (run.start > end) {
      if (value !== undefined && value !== normal) return 'mixed';
      value = normal;
    }
    const marked = run[control] ?? normal;
    if (value !== undefined && value !== marked) return 'mixed';
    value = marked;
    end = run.end;
    if (end >= selection.end) break;
  }
  return end < selection.end && value !== undefined && value !== normal ? 'mixed' : value ?? normal;
}

/** Au point d’insertion, la frappe prolonge le caractère qui précède, sauf style choisi entre-temps. */
export function caretValue(format: BoardLabelTextFormat | null, base: BaseMarks, caret: number, control: FormatControl,
  typing?: BoardRichTextSelectionPatch) {
  const chosen = typing?.[control];
  if (chosen === null) return control === 'family' || control === 'color' || control === 'highlight' ? '' : false;
  if (chosen !== undefined) return chosen;
  const run = format?.label.runs?.find(({ start, end }) => start < caret && caret <= end);
  return run?.[control] ?? inherited(format, base, control);
}

export function selectedLabelMark(format: BoardLabelTextFormat | null, base: BaseMarks, selection: TextSelection, mark: 'bold' | 'italic') {
  const state = selectedValue(format, base, selection, mark);
  return state === 'mixed' ? state : state === true;
}

export function selectedListState(format: BoardLabelTextFormat | null, text: string, selection: TextSelection | undefined, kind: ListKind) {
  const entries = format?.label.list;
  if (!entries?.length) return false;
  const from = selection?.start ?? text.length;
  const to = selection && selection.end > from ? selection.end - 1 : from;
  const start = from === 0 ? 0 : text.lastIndexOf('\n', from - 1) + 1;
  const matched = entries.filter(entry => entry.kind === kind && entry.start >= start && entry.start <= to).length;
  if (matched === 0) return false;
  const selectedLines = text.slice(start, to + 1).split('\n').length - Number(text[to] === '\n');
  return matched === selectedLines ? true : 'mixed';
}
