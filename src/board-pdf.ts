import type { BoardObject } from './model';
import type { PageIcon } from './icon-library/pdf-icons.ts';
import type { PageText, WideFont } from './pdf-text.ts';
import { areaContentSelection } from './frame-layout.ts';
import { pageTiles, tileSide, type PageArea } from './pdf-page-tiles.ts';
import { frameBox } from '../server/frame-appearance.mjs';
import { frameRootFrames } from '../server/frame-hierarchy.mjs';
import { t } from './i18n/text.ts';

type PageRenderer = (
  objects: BoardObject[],
  area: PageArea,
  referenceScene: readonly BoardObject[],
  maxSide: number,
) => Promise<{ image: Blob; width: number; height: number; icons?: readonly PageIcon[]; texts?: readonly PageText[] }>;
export type PdfProgress = (done: number, total: number) => void;
/** Ce qu’une page montre d’une zone ; rien si elle reste hors des limites du canevas. */
type ShownPart = (area: PageArea) => PageArea | undefined;
const whole: ShownPart = area => area;
type Page = { area: PageArea; title?: string; render: (area: PageArea, maxSide: number) => ReturnType<PageRenderer> };

export const pageLimit = 30;
const imageBudgetMiB = 48;
// La plus grande image que Mural exporte, 14 000 pixels de côté, partagée entre les pages du document.
const documentPixels = 14_000 ** 2;
const singleImage = tileSide ** 2;
// Au-delà, les lecteurs de PDF refusent la page.
const longestSide = 14_400;

class ImageBudgetError extends Error {}

/** Tout le contenu du tableau sur une seule page, qu’il soit rangé dans une zone ou non. */
export async function renderBoardPdf(objects: BoardObject[], area: PageArea, renderPage: PageRenderer, progress?: PdfProgress,
  referenceScene: readonly BoardObject[] = objects): Promise<Blob> {
  return encodeBoardPdf([{ area, render: (tile, side) => renderPage(objects, tile, referenceScene, side) }], progress);
}

/** Une page par zone, dans l’ordre de la présentation. Le contenu posé hors des zones n’y figure pas : `outsideFrames` le signale. */
export async function renderFramesPdf(objects: BoardObject[], renderPage: PageRenderer, orderedFrames?: readonly Pick<BoardObject, 'id'>[],
  progress?: PdfProgress): Promise<Blob> {
  const frames = framePages(objects, orderedFrames);
  if (!frames.length) {
    throw new Error(frameRootFrames(objects).length ? t('Aucune zone incluse dans la présentation à exporter.') : t('Ce tableau n’a pas de zone à exporter.'));
  }
  if (frames.length > pageLimit) throw new Error(t('Réduisez le tableau à {pageLimit} zones pour l’export PDF.', { pageLimit }));
  return encodeBoardPdf(frames.map(frame => ({
    area: frameBox(frame), title: frame.text, render: (tile, side) => renderPage(objects, tile, objects, side),
  })), progress);
}

/** Une page par étape du plan, puis par zone qui n’y est pas (`planPages`). */
export async function renderPlanPdf(objects: BoardObject[], renderPage: PageRenderer, pages: readonly (PageArea & { title: string })[], progress?: PdfProgress,
  referenceScene: readonly BoardObject[] = objects): Promise<Blob> {
  if (!pages.length) throw new Error(t('Aucune zone incluse dans la présentation à exporter.'));
  if (pages.length > pageLimit) throw new Error(t('Réduisez le tableau à {pageLimit} zones pour l’export PDF.', { pageLimit }));
  return encodeBoardPdf(pages.map(({ title, x, y, w, h }) => ({ area: { x, y, w, h }, title, render: (tile, side) => renderPage(objects, tile, referenceScene, side) })), progress);
}

export async function renderSelectedFramesPdf(objects: BoardObject[], selection: readonly Pick<BoardObject, 'id'>[], renderPage: PageRenderer,
  progress?: PdfProgress, referenceScene: readonly BoardObject[] = objects, shown: ShownPart = whole,
  prepared: (content: BoardObject[]) => BoardObject[] = content => content): Promise<Blob> {
  const frames = known(objects.filter(object => object.type === 'frame' && object.w > 0 && object.h > 0 && shown(frameBox(object))), selection);
  if (!frames.length) throw new Error(t('Sélectionnez au moins une zone pour l’export PDF.'));
  if (frames.length > pageLimit) throw new Error(t('Sélectionnez au plus {pageLimit} zones pour l’export PDF.', { pageLimit }));
  return encodeBoardPdf(frames.map(frame => {
    const content = prepared(areaContentSelection(objects, [frame.id]));
    return { area: shown(frameBox(frame))!, title: frame.text, render: (tile, side) => renderPage(content, tile, referenceScene, side) };
  }), progress);
}

export function framePages(objects: readonly BoardObject[], orderedFrames?: readonly Pick<BoardObject, 'id'>[]): BoardObject[] {
  const frames = frameRootFrames(objects);
  return orderedFrames ? known(frames, orderedFrames) : frames;
}

function known(frames: readonly BoardObject[], order: readonly Pick<BoardObject, 'id'>[]) {
  const remaining = new Map(frames.map(frame => [frame.id, frame]));
  return order.flatMap(({ id }) => {
    const frame = remaining.get(id);
    remaining.delete(id);
    return frame ?? [];
  });
}

async function encodeBoardPdf(pages: readonly Page[], progress?: PdfProgress): Promise<Blob> {
  for (let pixels = documentPixels / pages.length; ; pixels /= 4) {
    try { return await encodePages(pages, Math.max(pixels, singleImage), progress); }
    catch (error) {
      // Des photos sur tout le tableau : le même document, un peu moins fin, plutôt qu’aucun document.
      if (!(error instanceof ImageBudgetError) || pixels <= singleImage) throw error;
    }
  }
}

async function encodePages(pages: readonly Page[], pixels: number, progress?: PdfProgress): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  let pdf: InstanceType<typeof jsPDF> | undefined;
  // Un seul essai par fichier : sans réseau, chaque page attendrait.
  let wide: ReturnType<typeof wideFont> | undefined;
  let bytes = 0;
  const layouts = pages.map(({ area }) => pageTiles(area, pixels));
  const total = layouts.reduce((count, { tiles }) => count + tiles.length, 0);
  let done = 0;
  for (const [index, { title, render }] of pages.entries()) {
    const page = layouts[index];
    let ratio = 0;
    const icons = new Map<string, PageIcon>();
    const texts: PageText[] = [];
    for (const [position, tile] of page.tiles.entries()) {
      progress?.(done++, total);
      const { image, width, height, icons: apart = [], texts: written = [] } = await render(tile.area, Math.max(tile.width, tile.height));
      for (const icon of apart) icons.set(icon.id, icon);
      texts.push(...written);
      if (image.type !== 'image/jpeg' || image.size === 0 ||
        !Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1) {
        throw new Error(t('Le rendu d’une page PDF est indisponible.'));
      }
      bytes += image.size;
      if (bytes > imageBudgetMiB * 1024 ** 2) {
        throw new ImageBudgetError(t('Les images de l’export PDF dépassent {imageBudgetMiB} Mio. Réduisez le nombre de zones ou leur contenu.', { imageBudgetMiB }));
      }

      const whole = page.tiles.length === 1 ? { width, height } : page;
      if (!position) {
        // Set the page size at 96 pixels per inch and embed the original JPEG bytes.
        ratio = Math.min(72 / 96, longestSide / whole.width, longestSide / whole.height);
        const format = [whole.width * ratio, whole.height * ratio];
        const orientation = format[0] > format[1] ? 'landscape' : 'portrait';
        if (pdf) pdf.addPage(format, orientation);
        else pdf = new jsPDF({ unit: 'pt', format, orientation, putOnlyUsedFonts: true });
        // Le titre d’une zone ancienne s’écrit au-dessus de son bord, donc hors de sa page : le signet le garde.
        if (title?.trim()) pdf.outline.add(null, title.trim(), { pageNumber: index + 1 });
      }
      const place = page.tiles.length === 1 ? { x: 0, y: 0, ...whole } : tile;
      // Sans nom, jsPDF compare la première moitié des fichiers et confondrait deux images identiques en haut.
      pdf!.addImage(new Uint8Array(await image.arrayBuffer()), 'JPEG', place.x * ratio, place.y * ratio,
        place.width * ratio, place.height * ratio, `page-${index}-${position}`, 'NONE');
    }
    if (texts.length) {
      const { drawPdfTexts, needsWideFont } = await import('./pdf-text.ts');
      const { area } = pages[index];
      drawPdfTexts(pdf!, texts, area, pdf!.internal.pageSize.getWidth() / area.w, needsWideFont(texts) ? await (wide ??= wideFont()) : undefined);
    }
    // Par-dessus toutes les images de la page : une icône peut en chevaucher plusieurs.
    if (icons.size) {
      const { drawPdfIcons } = await import('./icon-library/pdf-icons.ts');
      const { area } = pages[index];
      drawPdfIcons(pdf!, icons.values(), area, pdf!.internal.pageSize.getWidth() / area.w);
    }
  }
  return pdf!.output('blob');
}

/** Une police de plus seulement quand un texte l’exige. Sans elle, le fichier part quand même : l’image montre tout. */
async function wideFont(): Promise<WideFont | undefined> {
  try {
    const { documentFont, knownCharacter, selectDocumentFont } = await import('./board-document-pdf.ts');
    const font = await documentFont(AbortSignal.timeout(10_000));
    return { select: pdf => selectDocumentFont(pdf, font), keeps: knownCharacter };
  } catch { return undefined; }
}
