import type { BoardObject } from './model';
import { frameContentSelection } from './frame-layout.ts';
import { frameRootFrames } from '../server/frame-hierarchy.mjs';

type PageArea = Pick<BoardObject, 'x' | 'y' | 'w' | 'h'>;
type PageRenderer = (
  objects: BoardObject[],
  area?: PageArea,
  referenceScene?: readonly BoardObject[],
) => Promise<{ image: Blob; width: number; height: number }>;

const pageLimit = 30;
const imageBudgetMiB = 48;

export async function renderBoardPdf(objects: BoardObject[], renderPage?: PageRenderer, orderedFrames?: readonly Pick<BoardObject, 'id'>[]): Promise<Blob> {
  const actualFrames = frameRootFrames(objects);
  let frames = actualFrames;
  if (orderedFrames) {
    const remaining = new Map(actualFrames.map(frame => [frame.id, frame]));
    frames = [];
    for (const { id } of orderedFrames) {
      const frame = remaining.get(id);
      if (!frame) continue;
      frames.push(frame);
      remaining.delete(id);
    }
  }
  if (!frames.length && actualFrames.length) throw new Error('Aucun cadre inclus dans la présentation à exporter.');
  if (frames.length > pageLimit) throw new Error(`Réduisez le tableau à ${pageLimit} cadres pour l’export PDF.`);

  const areas: (PageArea | undefined)[] = frames.length
    ? frames.map(({ x, y, w, h }) => ({ x, y, w, h }))
    : [undefined];
  const render = renderPage ?? (await import('./Canvas')).renderBoardPage;
  return encodeBoardPdf(areas.map(area => () => render(objects, area)));
}

export async function renderSelectedFramesPdf(objects: BoardObject[], selection: readonly Pick<BoardObject, 'id'>[], renderPage?: PageRenderer): Promise<Blob> {
  const available = new Map(objects.filter(object => object.type === 'frame' && object.w > 0 && object.h > 0).map(frame => [frame.id, frame]));
  const frames: BoardObject[] = [];
  for (const { id } of selection) {
    const frame = available.get(id);
    if (!frame) continue;
    frames.push(frame);
    available.delete(id);
  }
  if (!frames.length) throw new Error('Sélectionnez au moins un cadre pour l’export PDF.');
  if (frames.length > pageLimit) throw new Error(`Sélectionnez au plus ${pageLimit} cadres pour l’export PDF.`);

  const render = renderPage ?? (await import('./Canvas')).renderBoardPage;
  return encodeBoardPdf(frames.map(({ id, x, y, w, h }) => () => render(frameContentSelection(objects, [id]), { x, y, w, h }, objects)));
}

async function encodeBoardPdf(pages: Array<() => ReturnType<PageRenderer>>): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  let pdf: InstanceType<typeof jsPDF> | undefined;
  let bytes = 0;
  for (const render of pages) {
    const { image, width, height } = await render();
    if (image.type !== 'image/jpeg' || image.size === 0 ||
      !Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1) {
      throw new Error('Le rendu d’une page PDF est indisponible.');
    }
    bytes += image.size;
    if (bytes > imageBudgetMiB * 1024 ** 2) {
      throw new Error(`Les images de l’export PDF dépassent ${imageBudgetMiB} Mio. Réduisez le nombre de cadres ou leur contenu.`);
    }

    // Set the page size at 96 pixels per inch and embed the original JPEG bytes.
    const pageWidth = width * 72 / 96;
    const pageHeight = height * 72 / 96;
    const format = [pageWidth, pageHeight];
    const orientation = pageWidth > pageHeight ? 'landscape' : 'portrait';
    if (pdf) {
      pdf.addPage(format, orientation);
    } else {
      pdf = new jsPDF({ unit: 'pt', format, orientation, putOnlyUsedFonts: true });
    }
    pdf.addImage(new Uint8Array(await image.arrayBuffer()), 'JPEG', 0, 0, pageWidth, pageHeight, undefined, 'NONE');
  }

  return pdf!.output('blob');
}
