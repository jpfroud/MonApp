import { jsPDF } from 'jspdf';
import { decodeBoardDocument } from '../server/board-document.mjs';
import { t } from './i18n/text.ts';

const regularFont = 'NotoSans-Regular.ttf';
const fontName = 'CanevifDocumentSans';
// NFC singletons with a distinct nonzero glyph in the pinned Noto Sans Regular face.
// Keep this bounded repertoire independent from the font parser used by jsPDF.
const supportedRanges = [
  [0x0020, 0x007e], [0x00a0, 0x00ac], [0x00ae, 0x024f],
  [0x0370, 0x0373], [0x0376, 0x0377], [0x037a, 0x037d], [0x037f, 0x037f],
  [0x0386, 0x0386], [0x0388, 0x038a], [0x038c, 0x038c], [0x038e, 0x03a1],
  [0x03a3, 0x03e1], [0x03f0, 0x03f5], [0x03f7, 0x0481], [0x048a, 0x052f],
  [0x1e00, 0x1f15], [0x1f18, 0x1f1d], [0x1f20, 0x1f45], [0x1f48, 0x1f4d],
  [0x1f50, 0x1f57], [0x1f59, 0x1f59], [0x1f5b, 0x1f5b], [0x1f5d, 0x1f5d],
  [0x1f5f, 0x1f70], [0x1f72, 0x1f72], [0x1f74, 0x1f74], [0x1f76, 0x1f76],
  [0x1f78, 0x1f78], [0x1f7a, 0x1f7a], [0x1f7c, 0x1f7c], [0x1f80, 0x1fb4],
  [0x1fb6, 0x1fba], [0x1fbc, 0x1fbc], [0x1fc2, 0x1fc4], [0x1fc6, 0x1fc8],
  [0x1fca, 0x1fca], [0x1fcc, 0x1fcc], [0x1fd0, 0x1fd2], [0x1fd6, 0x1fda],
  [0x1fe0, 0x1fe2], [0x1fe4, 0x1fea], [0x1fec, 0x1fec], [0x1ff2, 0x1ff4],
  [0x1ff6, 0x1ff8], [0x1ffa, 0x1ffa], [0x1ffc, 0x1ffc],
  [0x2010, 0x2015], [0x2018, 0x2022], [0x2026, 0x2026], [0x202f, 0x2034],
  [0x2039, 0x203a], [0x2044, 0x2044],
  [0x20ac, 0x20ac], [0x20b4, 0x20b4], [0x20ba, 0x20ba], [0x20bd, 0x20bd],
  [0x2103, 0x2103], [0x2109, 0x2109], [0x2116, 0x2116], [0x2122, 0x2122], [0x2212, 0x2212],
] as const;
const margin = 52;
let bundledFont: string | undefined;

/** Vrai quand la police du projet sait écrire ce caractère. */
const knownCharacter = (character: string) => {
  const point = character.codePointAt(0)!;
  return supportedRanges.some(([first, last]) => point >= first && point <= last);
};

function checkedText(value: string) {
  const text = value.normalize('NFC');
  for (const character of text) {
    const point = character.codePointAt(0)!;
    if (character !== '\n' && !knownCharacter(character)) {
      const codePoint = point.toString(16).toUpperCase().padStart(4, '0');
      throw new Error(
        t('Le PDF ne prend pas en charge le caractère U+{codePoint}. Utilisez l’export Markdown pour conserver tout le texte.', { codePoint }),
      );
    }
  }
  return text;
}

function wrapLine(text: string, width: number, measure: (text: string) => number) {
  const lines: string[] = [];
  let line = '';
  // « ? », « ! », « : » et « ; » suivent leur mot quand les deux tiennent sur une ligne.
  const words = (text.match(/[^ ]+ [?!:;]+(?= |$) *|[^ ]+ *| +/gu) ?? []).flatMap(word => measure(word) <= width ? word : word.match(/[^ ]+ *| +/gu) ?? []);
  for (const word of words) {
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

/** Ajoute la police du projet au fichier, puis la choisit. */
function selectDocumentFont(pdf: jsPDF, fontBase64: string) {
  pdf.addFileToVFS(regularFont, fontBase64);
  pdf.addFont(regularFont, fontName, 'normal');
  pdf.setFont(fontName, 'normal');
}

/** Blocs du document dans l’ordre des pages ; `read` contrôle ou prépare chaque texte. */
function pageBlocks(text: string, read: (value: string) => string) {
  const document = decodeBoardDocument(text);
  if (!document) throw new Error(t('Ce document publié ne peut pas être lu.'));
  const title = read(document.title);
  const blocks = document.blocks.map(block => ({
    text: read(block.text),
    size: block.kind === 'heading' ? 16 : 11,
    gap: block.kind === 'heading' ? 10 : 6,
    keepWithNext: block.kind === 'heading',
    marker: block.kind === 'bullet' ? '•' : block.kind === 'checklist' ? (block.checked ? '[x]' : '[ ]') : '',
  }));
  blocks.unshift({ text: title.trim() ? title : t('Document sans titre'), size: 24, gap: 16, keepWithNext: true, marker: '' });
  return { title, blocks };
}

function fileName(title: string) {
  const suggestedName = title.trim().replace(/[\n]+/gu, ' ').slice(0, 120).replace(/[\ud800-\udbff]$/u, '');
  const name = !suggestedName || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(suggestedName)
    ? t('Document') : suggestedName;
  return name + '.pdf';
}

export function encodePublishedDocumentPdf(text: string, fontBase64: string) {
  const { title, blocks } = pageBlocks(text, checkedText);
  const pdf = new jsPDF({ orientation: 'portrait', format: 'a4', unit: 'pt', compress: true, putOnlyUsedFonts: true });
  selectDocumentFont(pdf, fontBase64);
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

  return { blob: pdf.output('blob'), name: fileName(title) };
}

async function documentFont(signal: AbortSignal) {
  if (!bundledFont) {
    const url = new URL('./assets/noto-sans/NotoSans-Regular.ttf', import.meta.url);
    const response = await fetch(url, { signal, mode: 'same-origin' });
    if (!response.ok) throw new Error(t('La police du PDF est indisponible. Réessayez.'));
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== 621572) throw new Error(t('La police du PDF ne peut pas être lue.'));
    signal.throwIfAborted();
    bundledFont = base64Font(bytes);
  }
  signal.throwIfAborted();
  return bundledFont;
}

/** Une écriture que la police du projet ne connaît pas se peint avec celles de l’appareil ; le texte reste cherchable. */
export async function renderPublishedDocumentPdf(text: string, signal: AbortSignal) {
  const { title, blocks } = pageBlocks(text, value => value);
  if (blocks.some(block => Array.from(block.text.normalize('NFC')).some(character => character !== '\n' && !knownCharacter(character)))) {
    const { paintDocumentPdf } = await import('./board-document-painted-pdf.ts');
    return { blob: await paintDocumentPdf(blocks, margin, signal), name: fileName(title) };
  }
  return encodePublishedDocumentPdf(text, await documentFont(signal));
}
