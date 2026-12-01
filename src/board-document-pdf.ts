import { jsPDF } from 'jspdf';
import { decodeBoardDocument } from '../server/board-document.mjs';

const regularFont = 'NotoSans-Regular.ttf';
const fontName = 'MonAppDocumentSans';
const supportedCharacter = /^[\u000a\u0020-\u007e\u00a0-\u00ac\u00ae-\u00ff\u0152\u0153\u0178\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026\u202f\u20ac]$/u;
const margin = 52;
let bundledFont: string | undefined;

function checkedText(value: string) {
  const text = value.normalize('NFC');
  for (const character of text) {
    if (!supportedCharacter.test(character)) {
      const codePoint = character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0');
      throw new Error(
        'Le PDF ne prend pas en charge le caractère U+' + codePoint
        + '. Utilisez l’export Markdown pour conserver tout le texte.',
      );
    }
  }
  return text;
}

function wrapLine(text: string, width: number, measure: (text: string) => number) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.match(/[^ ]+ *| +/gu) ?? []) {
    if (line && measure(line + word) > width) {
      lines.push(line);
      line = '';
    }
    if (measure(word) <= width) {
      line += word;
      continue;
    }
    // A long word can fill several lines. Checked text contains only single-code-point graphemes.
    for (const character of word) {
      if (line && measure(line + character) > width) {
        lines.push(line);
        line = '';
      }
      line += character;
    }
  }
  return [...lines, line];
}

function base64Font(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

export function encodePublishedDocumentPdf(text: string, fontBase64: string) {
  const document = decodeBoardDocument(text);
  if (!document) throw new Error('Ce document publié ne peut pas être lu.');
  const title = checkedText(document.title);
  const blocks = document.blocks.map(block => ({
    text: checkedText(block.text),
    size: block.kind === 'heading' ? 16 : 11,
    gap: block.kind === 'heading' ? 10 : 6,
    keepWithNext: block.kind === 'heading',
    marker: block.kind === 'bullet' ? '•' : block.kind === 'checklist' ? (block.checked ? '[x]' : '[ ]') : '',
  }));
  blocks.unshift({ text: title.trim() ? title : 'Document sans titre', size: 24, gap: 16, keepWithNext: true, marker: '' });

  const pdf = new jsPDF({ orientation: 'portrait', format: 'a4', unit: 'pt', compress: true, putOnlyUsedFonts: true });
  pdf.addFileToVFS(regularFont, fontBase64);
  pdf.addFont(regularFont, fontName, 'normal');
  pdf.setFont(fontName, 'normal');
  const contentWidth = pdf.internal.pageSize.getWidth() - 2 * margin;
  const bottom = pdf.internal.pageSize.getHeight() - margin;

  const laidOut = blocks.map(block => {
    pdf.setFontSize(block.size);
    const indent = block.marker ? 28 : 0;
    const lines = block.text.split('\n').flatMap(line => wrapLine(line, contentWidth - indent, value => pdf.getTextWidth(value)));
    return { ...block, indent, lines, lineHeight: Math.ceil(block.size * 1.4) };
  });

  let top = margin;
  let lastContentPage = 1;
  function nextPage() {
    pdf.addPage();
    top = margin;
  }

  for (const [index, block] of laidOut.entries()) {
    const next = laidOut[index + 1];
    const keepHeight = block.lineHeight * block.lines.length + block.gap + (next?.lineHeight ?? 0);
    if (block.keepWithNext && next && keepHeight <= bottom - margin && top + keepHeight > bottom) nextPage();
    pdf.setFontSize(block.size);
    for (const [lineIndex, line] of block.lines.entries()) {
      if (top + block.lineHeight > bottom) nextPage();
      const baseline = top + block.size;
      const marker = lineIndex === 0 && block.marker;
      if (marker) pdf.text(marker, margin, baseline);
      if (line) pdf.text(line, margin + block.indent, baseline);
      if (marker || line.trim()) lastContentPage = pdf.getNumberOfPages();
      top += block.lineHeight;
    }
    top += block.gap;
  }
  while (pdf.getNumberOfPages() > lastContentPage) pdf.deletePage(pdf.getNumberOfPages());

  const suggestedName = title.trim().replace(/[\n]+/gu, ' ').slice(0, 120);
  const name = !suggestedName || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(suggestedName)
    ? 'Document' : suggestedName;
  return { blob: pdf.output('blob'), name: name + '.pdf' };
}

export async function renderPublishedDocumentPdf(text: string, signal: AbortSignal) {
  if (!bundledFont) {
    const url = new URL('./assets/noto-sans/NotoSans-Regular.ttf', import.meta.url);
    const response = await fetch(url, { signal, mode: 'same-origin' });
    if (!response.ok) throw new Error('La police du PDF est indisponible. Réessayez.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== 621572) throw new Error('La police du PDF ne peut pas être lue.');
    signal.throwIfAborted();
    bundledFont = base64Font(bytes);
  }
  signal.throwIfAborted();
  return encodePublishedDocumentPdf(text, bundledFont);
}
