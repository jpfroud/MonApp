import { AnnotationMode, getDocument, PDFWorker, type PDFPageProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { encodeCanvas } from './encode-canvas';
import type { BoardObject } from './model';
import { t } from './i18n/text.ts';

export const pdfImportLimits = Object.freeze({ fileBytes: 30 * 1024 * 1024, selectedPages: 30 });

// The initial WebSocket snapshot includes the whole scene. Leave room under its 8 MiB queue limit.
const sceneByteLimit = 6 * 1024 * 1024;
const imageUrlLimit = 750_000;
const jpegPrefix = 'data:image/jpeg;base64,';
const resourcePath = '/assets/pdfjs-6.5.438/';
const encoder = new TextEncoder();

export interface LocalPdfImport {
  pageCount: number;
  preview: (page: number, signal: AbortSignal) => Promise<string>;
  /** Une page assez nette pour être lue. */
  read: (page: number, signal: AbortSignal) => Promise<string>;
  /** Première page en petit, aux bornes de `attachment-previews.mjs`. */
  thumbnail: (signal: AbortSignal) => Promise<string>;
  build: (pages: number[], signal: AbortSignal, progress?: (done: number, total: number) => void) => Promise<BoardObject[]>;
  compactPages: (pages: number[], signal: AbortSignal, progress?: (done: number, total: number) => void) => Promise<PdfCanvasPage[]>;
  close: () => Promise<void>;
}

export type PdfCanvasPage = { number: number; w: number; h: number; url: string };

export function parsePdfPageRange(input: string, pageCount: number) {
  const value = input.trim();
  const limit = pdfImportLimits.selectedPages;
  if (!Number.isSafeInteger(pageCount) || pageCount < 1) throw new Error(t('Le document ne contient aucune page accessible.'));
  if (!value) {
    if (pageCount > limit) throw new Error(t('Choisissez jusqu’à {limit} pages.', { limit }));
    return Array.from({ length: pageCount }, (_, index) => index + 1);
  }
  if (value.length > 240) throw new Error(t('La sélection de pages est trop longue.'));
  const selection = new Set<number>();
  for (const part of value.split(',')) {
    const range = /^\s*(\d+)\s*(?:[-–]\s*(\d+)\s*)?$/u.exec(part);
    if (!range) throw new Error(t('Saisissez des numéros ou des intervalles, par exemple 1-3, 6.'));
    const first = Number(range[1]);
    const last = Number(range[2] ?? range[1]);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 1 || last < first || last > pageCount) {
      throw new Error(t('Choisissez des pages comprises entre 1 et {pageCount}.', { pageCount }));
    }
    if (last - first >= limit) throw new Error(t('Choisissez jusqu’à {limit} pages.', { limit }));
    for (let number = first; number <= last; number += 1) selection.add(number);
    if (selection.size > limit) throw new Error(t('Choisissez jusqu’à {limit} pages.', { limit }));
  }
  return [...selection].sort((a, b) => a - b);
}

export function untilAborted<T>(work: Promise<T>, signal: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
    void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function readBlob(blob: Blob, format: 'bytes' | 'data-url', signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<string | ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => reader.abort();
    const finish = () => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) reject(signal.reason);
      else if (reader.result !== null) resolve(reader.result);
      else reject(reader.error ?? new Error(t('Ce fichier n’a pas pu être lu.')));
    };
    reader.addEventListener('loadend', finish, { once: true });
    signal.addEventListener('abort', abort, { once: true });
    try {
      if (format === 'bytes') reader.readAsArrayBuffer(blob);
      else reader.readAsDataURL(blob);
    } catch (error) {
      signal.removeEventListener('abort', abort);
      reject(error);
    }
  });
}

async function renderPage(page: PDFPageProxy, longSide: number, maxUrlChars: number, signal: AbortSignal) {
  const original = page.getViewport({ scale: 1 });
  if (![original.width, original.height].every(value => Number.isFinite(value) && value > 0)) {
    throw new Error(t('Les dimensions de cette page sont invalides.'));
  }
  const viewport = page.getViewport({ scale: longSide / Math.max(original.width, original.height) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.min(longSide, Math.ceil(viewport.width)));
  canvas.height = Math.max(1, Math.min(longSide, Math.ceil(viewport.height)));
  let render: RenderTask | undefined;
  const cancel = () => render?.cancel();
  try {
    signal.throwIfAborted();
    render = page.render({ canvas, viewport, annotationMode: AnnotationMode.ENABLE, background: '#ffffff' });
    signal.addEventListener('abort', cancel, { once: true });
    await untilAborted(render.promise, signal);
    signal.throwIfAborted();
    for (const quality of [0.9, 0.75, 0.6]) {
      const jpeg = await untilAborted(encodeCanvas(canvas, 'image/jpeg', quality), signal);
      if (jpeg?.type !== 'image/jpeg' || 4 * Math.ceil(jpeg.size / 3) + jpegPrefix.length > maxUrlChars) continue;
      const url = await readBlob(jpeg, 'data-url', signal);
      if (typeof url === 'string' && url.startsWith(jpegPrefix) && url.length <= maxUrlChars) return { url, width: original.width, height: original.height };
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    canvas.width = 0;
    canvas.height = 0;
  }
  return null;
}

/** Le document ouvert, dans son propre fil de calcul : ni script du fichier, ni formulaire XFA, ni adresse suivie. `alive` finit avec lui. */
export async function openPdfDocument(file: File, signal: AbortSignal, { fontDetails = false } = {}) {
  const bytes = await readBlob(file, 'bytes', signal);
  signal.throwIfAborted();
  if (!(bytes instanceof ArrayBuffer)) throw new Error(t('Ce fichier n’a pas pu être lu.'));
  const data = new Uint8Array(bytes);
  if (!new TextDecoder().decode(data.subarray(0, 1024)).includes('%PDF-')) throw new Error(t('Ce fichier ne contient pas de document PDF.'));

  const lifetime = new AbortController();
  const port = new Worker(workerUrl, { type: 'module' });
  const brokenWorker = () => lifetime.abort(new Error(t('Le moteur PDF ne répond pas.')));
  port.addEventListener('error', brokenWorker, { once: true });
  let worker: PDFWorker | undefined;
  let loading: ReturnType<typeof getDocument> | undefined;
  let closed: Promise<void> | undefined;
  function close() {
    if (!closed) {
      lifetime.abort();
      port.removeEventListener('error', brokenWorker);
      const destroyDocument = Promise.resolve().then(() => loading?.destroy());
      closed = untilAborted(destroyDocument, AbortSignal.timeout(1_500)).catch(() => {}).finally(() => {
        try { worker?.destroy(); }
        finally { port.terminate(); }
      });
    }
    return closed;
  }

  try {
    worker = PDFWorker.create({ port });
    const resources = new URL(resourcePath, window.location.origin);
    // Une page A4 numérisée à 600 points par pouce compte 34,8 millions de points : écartée, elle sortirait blanche.
    loading = getDocument({ data, worker, disableWorkerRendering: true, enableXfa: false, useWasm: false,
      useSystemFonts: true, useWorkerFetch: true, fontExtraProperties: fontDetails, stopAtErrors: true, maxImageSize: 36_000_000,
      canvasMaxAreaInBytes: 32 * 1024 * 1024,
      cMapUrl: new URL('cmaps/', resources).href, standardFontDataUrl: new URL('standard_fonts/', resources).href,
      wasmUrl: new URL('wasm/', resources).href, iccUrl: new URL('iccs/', resources).href });
    const opening = AbortSignal.any([signal, lifetime.signal, AbortSignal.timeout(35_000)]);
    const pdf = await untilAborted(loading.promise, opening);
    opening.throwIfAborted();
    if (!Number.isSafeInteger(pdf.numPages) || pdf.numPages < 1) throw new Error(t('Le document ne contient aucune page accessible.'));
    return { pdf, alive: lifetime.signal, close };
  } catch (error) {
    await close().catch(() => {});
    signal.throwIfAborted();
    throw readable(error);
  }
}

function readable(error: unknown) {
  if (error instanceof Error && error.name === 'PasswordException') return new Error(t('Ce PDF est protégé par un mot de passe.'));
  if (error instanceof Error && error.name === 'TimeoutError') return new Error(t('La lecture du PDF a dépassé le délai disponible.'));
  return new Error(t('Le document PDF n’a pas pu être lu.'));
}

export async function openPdfImport(file: File, signal: AbortSignal): Promise<LocalPdfImport> {
  if (!/\.pdf$/iu.test(file.name) || file.size === 0 || file.size > pdfImportLimits.fileBytes) {
    throw new Error(t('Sélectionnez un fichier .pdf de 30 Mio maximum.'));
  }
  const { pdf, alive, close } = await openPdfDocument(file, signal);

  async function raster(number: number, sizes: number[], maxUrlChars: number, task: AbortSignal) {
    const deadline = AbortSignal.timeout(25_000);
    const reading = AbortSignal.any([alive, task, deadline]);
    reading.throwIfAborted();
    let page: PDFPageProxy | undefined;
    try {
      page = await untilAborted(pdf.getPage(number), reading);
      for (const size of sizes) {
        const raster = await renderPage(page, size, maxUrlChars, reading);
        if (raster) return raster;
      }
      throw new Error(t('L’image de la page {number} dépasse la taille disponible.', { number }));
    } catch (error) {
      if (deadline.aborted && !task.aborted) throw new Error(t('La lecture de la page {number} a dépassé le délai disponible.', { number }));
      throw error;
    } finally { page?.cleanup(); }
  }

  async function renderSelection(pages: number[], task: AbortSignal, sizes: number[], maxUrlChars: number,
    accept: (page: PdfCanvasPage, index: number) => void) {
    if (pages.length === 0 || pages.length > pdfImportLimits.selectedPages) throw new Error(t('Choisissez entre une et 30 pages.'));
    const deadline = AbortSignal.timeout(120_000);
    const preparation = AbortSignal.any([alive, task, deadline]);
    try {
      for (const [index, number] of pages.entries()) {
        const { url, width, height } = await raster(number, sizes, maxUrlChars, preparation);
        preparation.throwIfAborted();
        const scale = 720 / Math.max(width, height);
        accept({ number, w: Math.max(1, Math.round(width * scale)), h: Math.max(1, Math.round(height * scale)), url }, index);
      }
    } catch (error) {
      if (deadline.aborted && !task.aborted) throw new Error(t('La préparation a dépassé le délai disponible. Réduisez la sélection de pages.'));
      throw error;
    }
  }

  return {
    pageCount: pdf.numPages,
    async preview(number, task) { return (await raster(number, [640], imageUrlLimit, task)).url; },
    async read(number, task) { return (await raster(number, [1600, 1150, 800], 4 * imageUrlLimit, task)).url; },
    async thumbnail(task) { return (await raster(1, [560, 400, 280], 120_000, task)).url; },
    async build(pages, task, progress) {
      const objects: BoardObject[] = [];
      let sceneBytes = 0;
      await renderSelection(pages, task, [1600, 1150, 800], imageUrlLimit, ({ number, w, h, url }, index) => {
        const frameId = crypto.randomUUID();
        const area = { x: 120 + (index % 3) * 840, y: 120 + Math.floor(index / 3) * 840, w, h };
        const frame: BoardObject = { ...area, id: frameId, type: 'frame', text: t('Page {number}', { number }), fill: '#ffffff' };
        const image: BoardObject = { ...area, id: crypto.randomUUID(), type: 'image', frameParentId: frameId, layer: 1, url };
        sceneBytes += encoder.encode(JSON.stringify(frame)).length + encoder.encode(JSON.stringify(image)).length + 2;
        if (sceneBytes > sceneByteLimit) throw new Error(t('Ces pages dépassent la capacité d’un tableau. Réduisez la sélection.'));
        objects.push(frame, image);
        progress?.(index + 1, pages.length);
      });
      return objects;
    },
    async compactPages(pages, task, progress) {
      const picked: PdfCanvasPage[] = [];
      // Les pages rejoignent un tableau vivant : ensemble, elles n’en prennent qu’une part.
      const maxUrlChars = Math.min(300_000, Math.floor(1536 * 1024 / Math.max(1, pages.length)));
      const maxSide = Math.min(1600, Math.floor(Math.sqrt(40_000_000 / Math.max(1, pages.length))));
      const sides = [...new Set([1600, 1150, 800, 560, 400, 280].map(side => Math.min(side, maxSide)))];
      await renderSelection(pages, task, sides, maxUrlChars, (page, index) => {
        picked.push(page);
        progress?.(index + 1, pages.length);
      });
      return picked;
    },
    close,
  };
}
