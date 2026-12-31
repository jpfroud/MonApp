import { pdfOps, type Mark, type OperatorList, type PageMarks, type PdfFont } from './marks.ts';
import type { Counts, Leftover } from './rebuild.ts';

/**
 * Ce qu’une personne peut envoyer quand la reprise d’un PDF déçoit : la structure et des comptes, jamais un texte, une image, un nom,
 * une adresse ni une place exacte. Tout ce qui sort d’ici est un nombre ou un mot écrit dans ce fichier.
 */
export type PageDiagnostic = { size: number[]; operations: Record<string, number>; marks: Record<string, number>; signatures: { shape: string; count: number; size: number[] }[];
  fonts: { count: number; type3: number; named: number }; textSizes: Record<string, number>; angles: Record<string, number>; leftovers: Record<string, number>; counts: Counts };
export type PdfDiagnostic = { format: 'canevif-pdf-diagnostic'; version: 1; madeBy: string; pages: number; megabytes: number; seconds: number; details: PageDiagnostic[] };

const names = new Map<number, string>(Object.entries(pdfOps).map(([name, number]) => [number, name]));
const makers = ['Skia/PDF', 'cairo', 'PDFKit', 'jsPDF', 'pdf-lib', 'Quartz', 'Prince', 'iText', 'PDFium', 'Ghostscript', 'wkhtmltopdf', 'Qt', 'LibreOffice', 'ReportLab', 'svg2pdf', 'PDFsharp', 'TCPDF', 'FPDF', 'pdfmake', 'mPDF'] as const; // hors traduction : noms de logiciels

/** Le nom du logiciel seulement s’il est connu d’ici : ce champ du PDF peut contenir n’importe quoi. */
export function knownMaker(...fields: unknown[]) {
  const written = fields.filter(field => typeof field === 'string').join(' ').slice(0, 1000).toLowerCase();
  const found = makers.filter(maker => written.includes(maker.toLowerCase()));
  return found.join(' + ') || (written.trim() ? 'other' : 'none');
}

const tally = (values: Iterable<string>, limit = 60) => {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Object.fromEntries([...counts].sort((a, b) => b[1] - a[1]).slice(0, limit));
};
/** Arrondi à deux chiffres : un ordre de grandeur, pas une mesure. */
const rough = (value: number) => Number(value.toPrecision(2)) || 0;

function signature(mark: Mark) {
  const state = `${mark.odd ? ' mask' : ''}${mark.alpha < 0.99 ? ' alpha' : ''}${mark.cut ? ' cut' : ''}`;
  if (mark.kind !== 'path') return mark.kind + state;
  const drawn = mark.subpaths.slice(0, 3).map(({ segments, closed }) => {
    const curves = segments.filter(({ curve }) => curve).length;
    const some = (count: number) => count > 12 ? `${2 ** Math.floor(Math.log2(count))}+` : String(count);
    return `L${some(segments.length - curves)}C${some(curves)}${closed ? 'z' : ''}`;
  }).join(' ');
  return `path ${mark.fill ? 'fill ' : ''}${mark.stroke ? 'stroke ' : ''}${mark.dash.length ? 'dash ' : ''}${drawn}${mark.subpaths.length > 3 ? ' …' : ''}${state}`;
}

export function pageDiagnostic(list: OperatorList, page: PageMarks, fonts: ReadonlyMap<string, PdfFont>, leftovers: readonly Leftover[], counts: Counts): PageDiagnostic {
  const kinds = new Map<string, { count: number; width: number[]; height: number[] }>();
  for (const mark of page.marks) {
    const key = signature(mark), known = kinds.get(key) ?? { count: 0, width: [], height: [] };
    known.count += 1;
    if (known.width.length < 200) { known.width.push(mark.box.x1 - mark.box.x0); known.height.push(mark.box.y1 - mark.box.y0); }
    kinds.set(key, known);
  }
  const middle = (values: number[]) => rough(values.sort((a, b) => a - b)[values.length >> 1] ?? 0);
  const texts = page.marks.filter(mark => mark.kind === 'text');
  return {
    size: [rough(page.width), rough(page.height)],
    operations: tally(Array.from(list.fnArray, number => names.get(number) ?? `n${Number(number)}`), 80),
    marks: tally(page.marks.map(({ kind }) => kind)),
    signatures: [...kinds].sort((a, b) => b[1].count - a[1].count).slice(0, 60).map(([shape, { count, width, height }]) => ({ shape, count, size: [middle(width), middle(height)] })),
    fonts: { count: fonts.size, type3: [...fonts.values()].filter(font => font.isType3Font).length, named: [...fonts.values()].filter(font => font.name).length },
    textSizes: tally(texts.map(({ size }) => String(rough(size))), 20), angles: tally(texts.map(({ angle }) => String(Math.round(angle / 5) * 5)), 12),
    leftovers: tally(leftovers.map(({ picture, ops }) => `${picture ? 'image' : 'drawing'}-${ops.length > 1 ? 'group' : 'single'}`)), counts,
  };
}
