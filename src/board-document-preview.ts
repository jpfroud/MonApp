import { boardDocumentText, decodeBoardDocument } from '../server/board-document.mjs';
import { t } from './i18n/text.ts';
import { createTextMeasure } from './text-measure.ts';
import { lineTokens, paintedText } from './word-breaks.ts';

type Source = { text?: string };
type Box = { x: number; y: number; w: number; h: number };
type TextLine = { x: number; y: number; text: string; weight: number; size: number; color: string };

export const documentPreviewStyle = {
  paper: '#ffffff', border: '#beccdc', type: '#235b58', title: '#152437', body: '#425369', radius: 10,
};

function makePreview(object: Source) {
  const document = decodeBoardDocument(object.text);
  const rows = (document?.blocks ?? []).filter(block => block.text.trim()).slice(0, 10).map(block => {
    const content = block.text.trim().replace(/\s+/gu, ' ');
    const prefix = block.kind === 'bullet' ? '•  ' : block.kind === 'checklist' ? (block.checked ? '✓  ' : '□  ') : '';
    const excerpt = content.slice(0, 180).replace(/[\uD800-\uDBFF]$/u, '');
    return { text: `${prefix}${excerpt}${content.length > 180 ? '…' : ''}`, heading: block.kind === 'heading' };
  });
  return { title: document?.title.trim() || t('Document sans titre'), text: document ? boardDocumentText(document) : '', rows };
}

const previews = new WeakMap<Source, ReturnType<typeof makePreview>>();

export function boardDocumentPreview(object: Source) {
  const existing = previews.get(object);
  if (existing) return existing;
  const preview = makePreview(object);
  previews.set(object, preview);
  return preview;
}

const fontFamily = 'Inter, Segoe UI, sans-serif'; // hors traduction : police
const measureContext = createTextMeasure();
const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });

function measured(weight: number, size: number) {
  const context = measureContext();
  if (context) context.font = `${weight} ${size}px ${fontFamily}`;
  return (value: string) => context ? context.measureText(value).width : value.length * size * .56;
}
/** Lignes d’un paragraphe dans cette largeur. Un mot plus long que la carte se coupe. */
function wrap(text: string, room: number, weight: number, size: number): string[] {
  const width = measured(weight, size);
  const fits = (value: string) => width(value) <= room;
  const lines: string[] = [];
  let line = '';
  for (const token of lineTokens(text)) {
    if (fits((line + token).trimEnd())) { line += token; continue; }
    if (line.trim()) lines.push(line.trimEnd());
    line = '';
    if (!token.trim()) continue;
    for (const { segment } of graphemes.segment(token)) {
      if (line && !fits(line + segment)) { lines.push(line); line = ''; }
      line += segment;
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines.map(paintedText);
}

type Preview = { clip: Box; lines: TextLine[] };
/** Mesurer coûte : une fois par contenu et par taille. Déplacer la carte, recopiée à chaque image, ne remesure rien. */
const layouts = new Map<string, Preview>();
const layoutLimit = 400;
// Une police arrivée après coup change la largeur des mots.
if (typeof document !== 'undefined') document.fonts?.addEventListener?.('loadingdone', () => layouts.clear());

export function layoutDocumentPreview({ x, y, w, h, text }: Source & Box): Preview {
  const key = `${w}|${h}|${text ?? ''}`;
  let layout = layouts.get(key);
  if (!layout) {
    layout = layOut({ x: 0, y: 0, w, h, text });
    if (layouts.size >= layoutLimit) layouts.delete(layouts.keys().next().value!);
    layouts.set(key, layout);
  }
  return { clip: { ...layout.clip, x: layout.clip.x + x, y: layout.clip.y + y }, lines: layout.lines.map(line => ({ ...line, x: line.x + x, y: line.y + y })) };
}

function layOut(object: Source & Box): Preview {
  const margin = Math.min(22, object.w / 8, object.h / 8);
  const x = object.x + margin;
  const clip = { x, y: object.y + margin, w: object.w - margin * 2, h: object.h - margin * 2 };
  const lines: TextLine[] = [];
  if (clip.w < 32 || clip.h < 14) return { clip, lines };
  const preview = boardDocumentPreview(object);
  const style = documentPreviewStyle;
  let y = clip.y + 11;
  const bottom = clip.y + clip.h;
  lines.push({ x, y, text: t('Document'), weight: 650, size: 11, color: style.type });
  y += 31;
  if (y > bottom) return { clip, lines };
  for (const text of wrap(preview.title, clip.w, 700, 23).slice(0, 3)) {
    if (y > bottom) return { clip, lines };
    lines.push({ x, y, text, weight: 700, size: 23, color: style.title });
    y += 27;
  }
  for (const row of preview.rows) {
    if (y > bottom) break;
    const [weight, size, leading] = row.heading ? [700, 15, 20] : [500, 13, 17];
    // La suite d’une puce ou d’une case s’aligne sur son texte.
    const mark = /^[•✓□] {2}/u.exec(row.text)?.[0] ?? '';
    const indent = mark ? measured(weight, size)(mark) : 0;
    const words = wrap(row.text.slice(mark.length), clip.w - indent, weight, size);
    for (const [index, text] of words.entries()) {
      if (y > bottom) break;
      lines.push({ x: index ? x + indent : x, y, text: index ? text : mark + text, weight, size, color: row.heading ? style.title : style.body });
      y += index === words.length - 1 ? leading + (row.heading ? 3 : 2) : leading;
    }
  }
  return { clip, lines };
}
