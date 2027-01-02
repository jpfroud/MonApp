import type { jsPDF } from 'jspdf';
import { bidiLevels, visualOrder, writesRightToLeft } from './bidi.ts';

/**
 * Police sans dessin, pour le texte invisible d’un PDF : chaque signe, de n’importe quelle écriture, y est une case vide de même largeur qui dit
 * au lecteur quel texte elle porte. Le chinois, l’arabe, le hindi ou un émoji se cherchent et se copient ainsi sans embarquer leurs polices.
 */
const signs = new Intl.Segmenter('und', { granularity: 'grapheme' });
/** Largeur d’une case, en part de la taille du texte. */
const advance = 0.5;
// hors traduction : noms internes au fichier
const fontName = 'CanevifAnyScript';
// jsPDF n’ajoute une police que depuis un fichier : celle-ci prend la place d’une police ordinaire dont Canevif ne se sert jamais.
const borrowed = 'zapfdingbats';

/** Octets sans effet dans une chaîne de PDF, et que jsPDF ne prend pas pour une fin de ligne. */
const safeBytes = Array.from({ length: 0x7f - 0x21 }, (_, index) => index + 0x21).filter(byte => !'()\\?'.includes(String.fromCharCode(byte)));

type Font = { objectNumber: number; isAlreadyPutted?: boolean; postScriptName?: string };
type PutFont = { font: Font; out: (line: string) => void; newObject: () => number; putStream: (stream: { data: string; objectId: number; addLength1?: boolean; filters?: string[] }) => void };

/** Fichier TrueType le plus court qu’un lecteur accepte : un seul signe, vide. */
function emptyTrueType() {
  const words = (...values: number[]) => values.flatMap(value => [value >> 8 & 0xff, value & 0xff]);
  const tables: [string, number[]][] = [
    ['glyf', [0, 0, 0, 0]],
    ['head', words(1, 0, 1, 0, 0, 0, 0x5f0f, 0x3cf5, 0, 1000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0)],
    ['hhea', words(1, 0, 800, 0xff38, 0, 500, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1)],
    ['hmtx', words(500, 0)],
    ['loca', words(0, 0)],
    ['maxp', words(1, 0, 1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0)],
  ];
  const sum = (bytes: number[]) => {
    let total = 0;
    for (let at = 0; at < bytes.length; at += 4) total = (total + ((bytes[at] << 24 | (bytes[at + 1] ?? 0) << 16 | (bytes[at + 2] ?? 0) << 8 | (bytes[at + 3] ?? 0)) >>> 0)) >>> 0;
    return total;
  };
  const long = (value: number) => words(value >>> 16, value & 0xffff);
  const header = [...words(1, 0, tables.length, 64, 2, tables.length * 16 - 64)], body: number[] = [];
  for (const [tag, bytes] of tables) {
    header.push(...Array.from(tag, sign => sign.charCodeAt(0)), ...long(sum(bytes)), ...long(12 + tables.length * 16 + body.length), ...long(bytes.length));
    body.push(...bytes, ...Array<number>((4 - bytes.length % 4) % 4).fill(0));
  }
  return String.fromCharCode(...header, ...body);
}

const hex = (value: number) => value.toString(16).padStart(4, '0');
const utf16 = (text: string) => Array.from({ length: text.length }, (_, index) => hex(text.charCodeAt(index))).join('');

function unicodeMap(codes: ReadonlyMap<string, number>) {
  const rows = Array.from(codes, ([text, code]) => `<${hex(code)}> <${utf16(text)}>`), blocks: string[] = [];
  for (let at = 0; at < rows.length; at += 100) blocks.push(`${Math.min(100, rows.length - at)} beginbfchar\n${rows.slice(at, at + 100).join('\n')}\nendbfchar`);
  return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <ffff>
endcodespacerange
${blocks.join('\n')}
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
}

/** Signes d’une ligne de gauche à droite, comme ils se voient : un lecteur de PDF remet lui-même l’arabe et l’hébreu dans l’ordre de lecture. */
function shownSigns(text: string) {
  const parts = Array.from(signs.segment(text), ({ index, segment }) => ({ index, segment }));
  if (!writesRightToLeft(text)) return parts.map(({ segment }) => segment);
  const levels = bidiLevels(text);
  return visualOrder(parts.map(({ index }) => levels[index])).map(rank => parts[rank].segment);
}

export type AnyScriptFont = (text: string, x: number, y: number, size: number, width: number, angle: number) => void;

export function anyScriptFont(pdf: jsPDF): AnyScriptFont {
  const codes = new Map<string, number>();
  const codeOf = (sign: string) => {
    let code = codes.get(sign);
    // Plus de huit mille signes différents dans un seul fichier : les suivants ne se cherchent pas.
    if (code === undefined && codes.size < safeBytes.length ** 2) {
      codes.set(sign, code = safeBytes[Math.floor(codes.size / safeBytes.length)] << 8 | safeBytes[codes.size % safeBytes.length]);
    }
    return code;
  };
  pdf.internal.events.subscribe('putFont', ({ font, out, newObject, putStream }: PutFont) => {
    if (!codes.size || !/^ZapfDingbats$/iu.test(font.postScriptName ?? '')) return;
    const object = (...lines: string[]) => {
      const id = newObject();
      for (const line of lines) out(line);
      out('endobj');
      return id;
    };
    const stream = (data: string, addLength1 = false, filters?: string[]) => {
      const id = newObject();
      putStream({ data, objectId: id, addLength1, ...(filters && { filters }) });
      out('endobj');
      return id;
    };
    const file = stream(emptyTrueType(), true), unicode = stream(unicodeMap(codes), false, ['FlateEncode']);
    // Toutes les cases montrent le seul signe du fichier.
    const glyphs = stream('\0'.repeat(0x10000), false, ['FlateEncode']);
    const descriptor = object('<< /Type /FontDescriptor', `/FontName /${fontName}`, `/FontFile2 ${file} 0 R`, '/FontBBox [0 -200 500 800]',
      '/Flags 4 /StemV 80 /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 >>');
    const descendant = object('<< /Type /Font /Subtype /CIDFontType2', `/BaseFont /${fontName}`, `/FontDescriptor ${descriptor} 0 R`,
      `/CIDToGIDMap ${glyphs} 0 R`, `/DW ${advance * 1000}`, '/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>');
    font.objectNumber = object('<< /Type /Font /Subtype /Type0', `/BaseFont /${fontName}`, '/Encoding /Identity-H', `/ToUnicode ${unicode} 0 R`,
      `/DescendantFonts [${descendant} 0 R] >>`);
    font.isAlreadyPutted = true;
  });

  return (text, x, y, size, width, angle) => {
    const known = shownSigns(text).flatMap(sign => codeOf(sign) ?? []);
    if (!known.length || !(size > 0) || !(width > 0)) return;
    pdf.setFont(borrowed, 'normal');
    pdf.setFontSize(size);
    pdf.text(known.map(code => String.fromCharCode(code >> 8, code & 0xff)).join(''), x, y, { renderingMode: 'invisible', angle,
      horizontalScale: width / (known.length * size * advance),
      // `sourceEncoding` inconnu de jsPDF : les octets partent tels quels.
      flags: { noBOM: true, autoencode: false, sourceEncoding: 'none' } } as Parameters<jsPDF['text']>[3]);
  };
}
