import { jsPDF } from 'jspdf';
import { lineAlign, lineDirections, withDirection } from './bidi.ts';
import { encodeCanvas } from './encode-canvas.ts';
import { t } from './i18n/text.ts';
import { anyScriptFont } from './pdf-any-script.ts';
import { drawPdfTexts, type PageText } from './pdf-text.ts';
import { plainCanvasLines } from './plain-text-lines.ts';

type Block = { text: string; size: number; gap: number; keepWithNext: boolean; marker: string };
type Line = { text: string; rtl?: boolean; marker: string; size: number; indent: number; top: number };

const page = { x: 0, y: 0, w: 595.28, h: 841.89 };
const family = 'Segoe UI, system-ui, sans-serif'; // hors traduction : police
/** Pixels par point : 216 par pouce, net à l’impression. */
const sharpness = 3;

/** Document en chinois, en arabe, en hindi… : chaque page est peinte avec les polices de l’appareil, sous un texte invisible qui se cherche et se copie. */
export async function paintDocumentPdf(blocks: readonly Block[], margin: number, signal: AbortSignal) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(page.w * sharpness);
  canvas.height = Math.round(page.h * sharpness);
  const context = canvas.getContext('2d');
  if (!context) throw new Error(t('Ce navigateur ne peut pas dessiner les pages du document.'));
  const width = page.w - 2 * margin, bottom = page.h - margin;
  const fontOf = (size: number) => `${size >= 16 ? 600 : 400} ${size}px ${family}`;

  const laidOut = blocks.map(block => {
    context.font = fontOf(block.size);
    const indent = block.marker ? 28 : 0, leading = Math.ceil(block.size * 1.5);
    const lines = plainCanvasLines(block.text, { width: width - indent, height: Infinity }, leading, value => context.measureText(value).width);
    return { ...block, indent, leading, lines, directions: lineDirections(block.text, lines) };
  });
  const pages: Line[][] = [[]];
  let top = margin;
  for (const [index, block] of laidOut.entries()) {
    const next = laidOut[index + 1], kept = block.leading * block.lines.length + block.gap + (next?.leading ?? 0);
    if (block.keepWithNext && next && kept <= bottom - margin && top + kept > bottom) { pages.push([]); top = margin; }
    block.lines.forEach((text, rank) => {
      if (top + block.leading > bottom) { pages.push([]); top = margin; }
      pages.at(-1)!.push({ text, rtl: block.directions?.[rank], marker: rank ? '' : block.marker, size: block.size, indent: block.indent, top });
      top += block.leading;
    });
    top += block.gap;
  }
  while (pages.length > 1 && pages.at(-1)!.every(({ text, marker }) => !text.trim() && !marker)) pages.pop();

  const pdf = new jsPDF({ orientation: 'portrait', format: 'a4', unit: 'pt', compress: true, putOnlyUsedFonts: true });
  const write = anyScriptFont(pdf);
  for (const [index, lines] of pages.entries()) {
    signal.throwIfAborted();
    context.setTransform(sharpness, 0, 0, sharpness, 0, 0);
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, page.w, page.h);
    context.fillStyle = '#000000';
    context.textBaseline = 'alphabetic';
    const texts: PageText[] = [];
    for (const { text, rtl, marker, size, indent, top } of lines) {
      context.font = fontOf(size);
      const baseline = top + size * 1.1, right = lineAlign('left', null, rtl) === 'right';
      const put = (value: string, inset: number) => withDirection(context, rtl, () => {
        const measured = context.measureText(value).width, x = right ? page.w - margin - inset - measured : margin + inset;
        context.textAlign = 'left';
        context.fillText(value, x, baseline);
        if (value.trim()) texts.push({ text: value, x, y: baseline, width: measured, size, angle: 0 });
      });
      if (marker) put(marker, 0);
      if (text) put(text, indent);
    }
    const picture = await encodeCanvas(canvas, 'image/jpeg', 0.9);
    signal.throwIfAborted();
    if (!picture) throw new Error(t('Ce navigateur ne peut pas dessiner les pages du document.'));
    if (index) pdf.addPage('a4', 'portrait');
    pdf.addImage(new Uint8Array(await picture.arrayBuffer()), 'JPEG', 0, 0, page.w, page.h, `page-${index}`, 'NONE');
    drawPdfTexts(pdf, texts, page, 1, write);
  }
  canvas.width = canvas.height = 0;
  return pdf.output('blob');
}
