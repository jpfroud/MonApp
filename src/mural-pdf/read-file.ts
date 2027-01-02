import { AnnotationMode, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { normalizeObjectLink } from '../../server/object-link.mjs';
import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { encodeCanvas } from '../encode-canvas';
import type { BoardObject } from '../model';
import { openPdfDocument, untilAborted } from '../pdf-import';
import { locale, t } from '../i18n/text.ts';
import { boardTitle } from './board-title.ts';
import { fitTexts } from './fit-texts';
import { knownMaker, pageDiagnostic, type PdfDiagnostic } from './diagnostic.ts';
import { inkless, onlyBlocksWith, paints, pdfOps, readMarks, TooComplexPage, wholeBlocks, type Box, type ImageMark, type OperatorList, type PageMarks, type PdfFont } from './marks.ts';
import { notesCsvLimits, notesFromCsv } from './notes-csv.ts';
import { rebuild, type Counts, type Leftover, type RebuiltObject } from './rebuild.ts';
import { sceneLimits, sceneOf, sceneProblem, type PageScene } from './scene.ts';
import { unpackAll } from './unpack.ts';

/** Reconnaît et lit un fichier exporté de Mural, dans le navigateur seulement. Le nom et l’extension ne comptent pas : ses premiers octets décident. */
export const boardFileLimits = Object.freeze({ bytes: 100 * 1024 * 1024, pages: 30, seconds: 240 });
export type BoardFileKind = 'pdf' | 'zip' | 'text' | 'unknown';
export type PreparedFile = { name: string; kind: 'pdf' | 'csv'; objects: BoardObject[]; textFormats: { objectId: string; format: BoardLabelTextFormat }[]; counts: Counts; pages: number;
  /** Le fichier ne contient qu’une image : rien ne sera modifiable. */ flat: boolean; /** Pages ou post-it laissés de côté, au-delà des limites. */ omitted: number; missingPictures: number; diagnostic?: PdfDiagnostic };
export type ReadingProgress = (step: { page: number; pages: number; pictures?: { done: number; total: number } }) => void;

export async function fileKind(file: Blob): Promise<BoardFileKind> {
  const start = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  if (new TextDecoder('latin1').decode(start).includes('%PDF-')) return 'pdf';
  if (start[0] === 0x50 && start[1] === 0x4b && start[2] === 3 && start[3] === 4) return 'zip';
  return start.length && !start.includes(0) ? 'text' : 'unknown';
}

const emptyCounts = (): Counts => ({ sticky: 0, shape: 0, text: 0, line: 0, area: 0, picture: 0, frozen: 0, shadow: 0, unseen: 0, simplified: 0, cutText: 0, illegible: 0, faint: 0, smaller: 0, notes: 0 });

/** Une archive devient les fichiers qu’elle contient ; tout autre fichier reste seul. Une archive dans l’archive ne s’ouvre pas. */
export async function expand(file: File, signal?: AbortSignal): Promise<{ files: File[]; left: number }> {
  if (!file.size || file.size > boardFileLimits.bytes || await fileKind(file) !== 'zip') return { files: [file], left: 0 };
  const unpacked = await unpackAll(new Uint8Array(await file.arrayBuffer()), breather(signal)), files = unpacked.files.map(({ name, bytes }) => new File([bytes as BlobPart], name));
  if (unpacked.unreadable) throw new Error(t('Cette archive ne s’ouvre pas ici. Décompressez-la, puis déposez ses fichiers un par un.'));
  if (!files.length && unpacked.left) throw new Error(t('Les fichiers de cette archive dépassent {max} Mio une fois ouverts. Déposez-les un par un.', { max: boardFileLimits.bytes / 1024 ** 2 }));
  if (!files.length) throw new Error(t('Cette archive ne contient ni PDF ni CSV. Dans Mural, choisissez le format « PDF file ».'));
  return { files, left: unpacked.left };
}

export async function readBoardFile(file: File, signal: AbortSignal, progress?: ReadingProgress): Promise<PreparedFile> {
  if (!file.size) throw new Error(t('Ce fichier est vide.'));
  if (file.size > boardFileLimits.bytes) throw new Error(t('Ce fichier dépasse {max} Mio. Dans Mural, choisissez « Selection » pour l’exporter en plusieurs morceaux.', { max: boardFileLimits.bytes / 1024 ** 2 }));
  const kind = await fileKind(file);
  signal.throwIfAborted();
  if (kind === 'pdf') return readPdf(file, signal, progress);
  if (kind === 'text' && file.size <= notesCsvLimits.bytes && !/^\s*</u.test(await file.slice(0, 200).text())) {
    const notes = notesFromCsv(decoded(await file.arrayBuffer()), () => crypto.randomUUID());
    signal.throwIfAborted();
    if (notes) return { name: (boardTitle(file.name) || t('Tableau repris de Mural')), kind: 'csv', objects: notes.objects, textFormats: [], counts: { ...emptyCounts(), sticky: notes.objects.length, cutText: notes.cut }, pages: 1, flat: false, omitted: notes.left, missingPictures: 0 };
  }
  throw new Error(t('Ce fichier n’est pas un export de Mural. Dans Mural, choisissez le format « PDF file ».'));
}

/** Un tableur français enregistre souvent en Windows-1252 : ses accents ne sont pas de l’UTF-8. */
function decoded(bytes: ArrayBuffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1252').decode(bytes); }
}

/** Vrai si la première page a l’air d’un tableau : plusieurs post-it. Un rapport ou une facture n’en a pas. */
/** Bornes du coup d’œil donné d’office à un PDF lâché sur un tableau : personne ne l’a demandé, il ne doit rien ralentir. */
const glance = Object.freeze({ bytes: 30 * 1024 * 1024, seconds: 10, operations: 300_000, marks: 20_000, segments: 200_000, glyphs: 300_000, depth: 1000, comparisons: 4_000_000 });
const judged = new WeakMap<File, boolean>();
export async function looksLikeBoard(file: File, signal: AbortSignal) {
  const known = judged.get(file);
  if (known !== undefined) return known;
  if (file.size > glance.bytes || await fileKind(file) !== 'pdf') return false;
  const { pdf, alive, close } = await openPdfDocument(file, signal, { fontDetails: true });
  try {
    const analyse = async (document: PDFDocumentProxy, work: AbortSignal) => analysed(await untilAborted(document.getPage(1), work), document, work, true);
    const { counts } = (await analyse(pdf, AbortSignal.any([signal, alive, AbortSignal.timeout(glance.seconds * 1000)]))).result;
    judged.set(file, counts.sticky >= 3);
    return counts.sticky >= 3;
  } catch (error) {
    // Trop chargé une fois, il l’est encore au dépôt suivant.
    if (error instanceof TooComplexPage) judged.set(file, false);
    throw error;
  } finally { void close().catch(() => {}); }
}

const longestSide = 1400, darkShadow = 110;

async function readPdf(file: File, signal: AbortSignal, progress?: ReadingProgress): Promise<PreparedFile> {
  const started = performance.now();
  const { pdf, alive, close } = await openPdfDocument(file, signal, { fontDetails: true });
  const patience = visibleDeadline(boardFileLimits.seconds), deadline = patience.signal, work = AbortSignal.any([signal, alive, deadline]);
  try {
    const pages = Math.min(pdf.numPages, boardFileLimits.pages);
    const info = await untilAborted(pdf.getMetadata(), work).then(({ info }) => info as Record<string, unknown>, () => undefined);
    work.throwIfAborted();
    const diagnostic: PdfDiagnostic = { format: 'canevif-pdf-diagnostic', version: 1, madeBy: knownMaker(info?.Producer, info?.Creator), pages: pdf.numPages,
      megabytes: Math.ceil(file.size / 1024 ** 2), seconds: 0, details: [] };
    const scenes: PageScene[] = [];
    const counts = emptyCounts();
    let bytes = 0, pictures = 0, missingPictures = 0, total = 0, flat = true;
    for (let number = 1; number <= pages; number += 1) {
      work.throwIfAborted();
      progress?.({ page: number, pages });
      const scene = await readPage(pdf, number, work, diagnostic, (done, total) => progress?.({ page: number, pages, pictures: { done, total } }),
        // Chaque page restante garde sa part de la place des images.
        (own: number) => Math.min(Math.floor((sceneLimits.pictures - pictures) / (pages - number + 1)), Math.floor(sceneLimits.bytes * 0.93) - bytes - own));
      bytes += scene.bytes;
      pictures += scene.pictureBytes;
      missingPictures += scene.missing;
      if (scene.counts.sticky + scene.counts.shape + scene.counts.text + scene.counts.line + scene.counts.area) flat = false;
      total += scene.objects.length;
      if (total > sceneLimits.objects) throw new Error(t('Ce tableau compte plus de {max} objets. Dans Mural, choisissez « Selection » pour l’exporter en plusieurs morceaux.', { max: sceneLimits.objects.toLocaleString(locale) }));
      for (const key of Object.keys(counts) as (keyof Counts)[]) counts[key] += scene.counts[key];
      scenes.push(scene);
    }
    diagnostic.seconds = Math.round((performance.now() - started) / 1000);
    const { objects: placed, textFormats, baselines } = sceneOf(scenes, number => t('Page {number}', { number }));
    // Trop lourd : inutile de mettre en page des milliers de textes pour l’apprendre.
    if (sceneProblem(placed, textFormats)) throw new Error(t('Ce tableau est trop lourd. Dans Mural, choisissez « Selection » pour l’exporter en plusieurs morceaux.'));
    const { objects, smaller, cut } = await fitTexts(placed, textFormats, new Set(scenes.flatMap(({ unwrapped }) => unwrapped)), baselines, breather(work), new Set(scenes.flatMap(({ bounded = [] }) => bounded)));
    counts.smaller = smaller;
    counts.cutText += cut;
    work.throwIfAborted();
    if (!objects.length) throw new Error(t('Ce PDF ne montre rien à reprendre.'));
    return { name: (boardTitle(file.name) || t('Tableau repris de Mural')), kind: 'pdf', objects, textFormats, counts, pages, flat, omitted: pdf.numPages - pages, missingPictures, diagnostic };
  } catch (error) {
    signal.throwIfAborted();
    if (deadline.aborted) throw new Error(t('Ce tableau est trop long à lire ici. Dans Mural, choisissez « Selection » pour l’exporter en plusieurs morceaux.'));
    if (error instanceof TooComplexPage) throw new Error(t('Ce tableau est trop chargé pour être lu d’un bloc. Dans Mural, choisissez « Selection » pour l’exporter en plusieurs morceaux.'));
    throw error instanceof Error && error.name === 'Error' ? error : new Error(t('Le document PDF n’a pas pu être lu.'));
  } finally {
    patience.stop();
    void close().catch(() => {});
  }
}

/** Rend la main à la page toutes les 40 ms, et s’arrête si la personne ou le délai le demande. */
function breather(signal?: AbortSignal) {
  let since = performance.now();
  return () => {
    signal?.throwIfAborted();
    if (performance.now() - since < 40) return;
    return new Promise<void>(resolve => { setTimeout(() => { since = performance.now(); resolve(); }); });
  };
}

/** Délai compté page visible seulement : dans un onglet caché, le navigateur suspend le dessin, et la lecture reprend au retour. */
function visibleDeadline(seconds: number) {
  const controller = new AbortController();
  // Le temps passé, et non les battements : une page occupée en saute. Un ordinateur en veille ne compte que trente secondes.
  let spent = 0, since = performance.now();
  const count = () => { const now = performance.now(); if (!document.hidden) spent += Math.min(now - since, 30_000); since = now; if (spent >= seconds * 1000) controller.abort(); };
  const shown = () => { if (document.hidden) spent += Math.min(performance.now() - since, 30_000); since = performance.now(); };
  const clock = window.setInterval(count, 1000);
  document.addEventListener('visibilitychange', shown);
  return { signal: controller.signal, stop: () => { window.clearInterval(clock); document.removeEventListener('visibilitychange', shown); } };
}

async function draw(page: PDFPageProxy, canvas: HTMLCanvasElement, box: Box, scale: number, filter: (index: number, list: OperatorList) => boolean, signal: AbortSignal) {
  const canvasContext = canvas.getContext('2d', { willReadFrequently: true });
  if (!canvasContext) throw new Error(t('Traitement d’image indisponible.'));
  // Un fond transparent : pdf.js peindrait sinon la page en blanc sous l’image.
  const task = page.render({ canvas: null, canvasContext, viewport: page.getViewport({ scale, offsetX: -box.x0 * scale, offsetY: -box.y0 * scale }), annotationMode: AnnotationMode.DISABLE,
    background: 'rgba(0,0,0,0)', operationsFilter: ((index: number, list: OperatorList) => filter(index, list)) as never });
  const cancel = () => task.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try { await untilAborted(task.promise, signal); }
  catch (error) { signal.throwIfAborted(); throw error; }
  finally { signal.removeEventListener('abort', cancel); }
}

/** PDFKit donne à chaque objet son bloc et à chaque texte son repère ; un autre générateur peut en ouvrir un par mot. */
export const madeWithBlocks = (info?: Record<string, unknown>) => knownMaker(info?.Producer, info?.Creator).includes('PDFKit');
const ownBlocks = (pdf: PDFDocumentProxy, signal: AbortSignal) => untilAborted(pdf.getMetadata(), signal).then(({ info }) => madeWithBlocks(info as Record<string, unknown>), () => false);

/** Lit une page sans en dessiner aucune image. */
async function analysed(page: PDFPageProxy, pdf: PDFDocumentProxy, signal: AbortSignal, light = false) {
  const { width, height, transform } = page.getViewport({ scale: 1 });
  if (![width, height].every(value => Number.isFinite(value) && value > 0 && value <= 1e6)) throw new Error(t('Les dimensions de cette page sont invalides.'));
  // Un premier passage sans rien peindre : il attend les polices et les images, et montre la suite de gestes que les suivants rejoueront.
  let list: OperatorList = { fnArray: [], argsArray: [] };
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  await draw(page, canvas, { x0: 0, y0: 0, x1: 1, y1: 1 }, 1, (index, seen) => { list = seen; return seen.fnArray[index] === 1; }, signal);
  signal.throwIfAborted();
  const layers = await untilAborted(pdf.getOptionalContentConfig({ intent: 'display' }), signal);
  const fonts = new Map<string, PdfFont>();
  const marks = readMarks(list, { width, height, transform, ...(light && { limits: glance }), visible: layer => { try { return layers.isVisible(layer as never); } catch { return false; } },
    font: name => {
      const known = fonts.get(name) ?? (page.commonObjs.has(name) ? page.commonObjs.get(name) as PdfFont : undefined);
      if (known) fonts.set(name, known);
      return known;
    } });
  const { links, notes } = await linksOf(page, signal), shadows = new Map<string, boolean>();
  const result = rebuild(marks, { id: () => crypto.randomUUID(), isShadow: mark => shadowed(page, mark, shadows), links, blocks: await ownBlocks(pdf, signal), ...(light && { comparisons: glance.comparisons }) });
  result.counts.notes = notes;
  return { width, height, list, fonts, marks, result };
}

async function readPage(pdf: PDFDocumentProxy, number: number, signal: AbortSignal, diagnostic: PdfDiagnostic, progress: (done: number, total: number) => void, room: (own: number) => number): Promise<PageScene & { bytes: number }> {
  const page = await untilAborted(pdf.getPage(number), signal), canvas = document.createElement('canvas');
  try {
    const { width, height, list, fonts, marks, result: { objects, formats, leftovers, counts, unwrapped, bounded, baselines } } = await analysed(page, pdf, signal);
    diagnostic.details.push(pageDiagnostic(list, marks, fonts, leftovers, counts));
    const blocks = wholeBlocks(list), pictures: RebuiltObject[] = [], own = new Blob([JSON.stringify([objects, formats])]).size, budget = Math.max(0, room(own));
    let used = 0, missing = 0;
    for (const [index, leftover] of leftovers.entries()) {
      signal.throwIfAborted();
      progress(index, leftovers.length);
      const share = Math.min(sceneLimits.picture, Math.floor(3 * (budget - used) / (leftovers.length - index)), budget - used);
      const url = leftover.hollow ? '' : await snapshot(page, canvas, leftover, list, blocks, marks, share, signal);
      const { box, op } = leftover;
      const place = { id: crypto.randomUUID(), op, ...(leftover.parent && { frameParentId: leftover.parent }), ...(leftover.link && { linkUrl: leftover.link }), x: box.x0, y: box.y0, w: Math.max(1, box.x1 - box.x0), h: Math.max(1, box.y1 - box.y0) };
      const kind = leftover.picture ? 'picture' : 'frozen';
      if (url === null) {
        counts[kind] -= 1;
        // Des mots que la page elle-même ne montre pas : comptés, comme les autres.
        if (leftover.ops.some(op => list.fnArray[op] === pdfOps.showText)) counts.unseen += 1;
        continue;
      }
      if (url) { used += url.length; pictures.push({ ...place, type: 'image', url }); }
      else { counts[kind] -= 1; missing += 1; pictures.push({ ...place, type: 'rect', shape: 'rectangle', fill: '#f1f3f5', stroke: '#868e96', strokeWidth: 1, text: t('Image non reprise') }); }
    }
    return { width, height, objects: [...objects, ...pictures].sort((a, b) => a.op - b.op), formats, counts, unwrapped, bounded, baselines, pictureBytes: used, bytes: own + used, missing };
  } finally {
    canvas.width = canvas.height = 0;
    page.cleanup();
  }
}

/** L’image d’un reste, seul sur un fond transparent. Vide si elle ne tient pas ; `null` si elle ne montre rien. */
async function snapshot(page: PDFPageProxy, canvas: HTMLCanvasElement, { box, ops }: Leftover, gestures: OperatorList, blocks: ReadonlyMap<number, number>, { masks, clippers, advances }: PageMarks, limit: number, signal: AbortSignal) {
  const kept = new Set(ops), swaps = inkless(gestures, kept, { masks, clippers, advances });
  const w = Math.max(1, box.x1 - box.x0), h = Math.max(1, box.y1 - box.y0);
  let scale = Math.min(3, longestSide / Math.max(w, h));
  for (let attempt = 0; attempt < 5; attempt += 1, scale *= 0.62) {
    canvas.width = Math.max(1, Math.min(longestSide, Math.ceil(w * scale)));
    canvas.height = Math.max(1, Math.min(longestSide, Math.ceil(h * scale)));
    // Une page de milliers d’objets serait sinon rejouée en entier pour chacune de ses images.
    const useful = onlyBlocksWith(blocks, [...kept, ...masks]);
    const gone = [...swaps].map(([op, args]) => { const own = gestures.argsArray[op]; (gestures.argsArray as unknown[])[op] = args; return [op, own] as const; });
    try { await draw(page, canvas, box, scale, (index, list) => useful(index) && (!paints(list, index) || kept.has(index) || masks.has(index) || swaps.has(index)), signal); }
    finally { for (const [op, own] of gone) (gestures.argsArray as unknown[])[op] = own; }
    const points = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height).data;
    let opaque = true, inked = false;
    for (let index = 3; index < points.length; index += 4) { if (points[index]) inked = true; if (points[index] < 250) opaque = false; }
    if (!inked) return null;
    for (const [type, quality] of [['image/webp', 0.86], [opaque ? 'image/jpeg' : 'image/png', 0.82]] as const) {
      const blob = await encodeCanvas(canvas, type, quality);
      signal.throwIfAborted();
      // Un moteur qui n’écrit pas le WebP rend un PNG sans le dire : un JPEG est alors bien plus léger pour une photo.
      if (!blob || blob.type !== type || 4 * Math.ceil(blob.size / 3) + 30 > limit) continue;
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error(t('Ce fichier n’a pas pu être lu.')));
        reader.readAsDataURL(blob);
      });
    }
  }
  return '';
}

/** Vrai si une image n’est qu’une ombre : sombre, grise, jamais opaque, transparente au bord. */
function shadowed(page: PDFPageProxy, { image, alpha }: ImageMark, known: Map<string, boolean>) {
  if (!image) return false;
  const seen = known.get(image);
  if (seen !== undefined) return seen;
  let shadow = false;
  try {
    const store = image.startsWith('g_') ? page.commonObjs : page.objs;
    const bitmap = store.has(image) ? (store.get(image) as { bitmap?: ImageBitmap } | null)?.bitmap : undefined;
    if (bitmap) {
      const side = 24, sample = document.createElement('canvas');
      sample.width = sample.height = side;
      const context = sample.getContext('2d', { willReadFrequently: true });
      context?.drawImage(bitmap, 0, 0, side, side);
      const points = context?.getImageData(0, 0, side, side).data;
      if (points) {
        shadow = true;
        let inked = false;
        for (let index = 0; index < points.length && shadow; index += 4) {
          const [red, green, blue, opacity] = points.subarray(index, index + 4), column = index / 4 % side, row = Math.floor(index / 4 / side);
          if (opacity > 12) { inked = true; if (Math.max(red, green, blue) > darkShadow + (opacity < 40 ? 90 : 0) || Math.max(red, green, blue) - Math.min(red, green, blue) > 40) shadow = false; }
          if (opacity * alpha > 190 || opacity > 60 && (!column || !row || column === side - 1 || row === side - 1)) shadow = false;
        }
        shadow &&= inked;
      }
      sample.width = sample.height = 0;
    }
  } catch { shadow = false; }
  known.set(image, shadow);
  return shadow;
}

/** Liens web du PDF : gardés comme une adresse sur l’objet, jamais demandés. */
async function linksOf(page: PDFPageProxy, signal: AbortSignal) {
  const annotations = await untilAborted(page.getAnnotations({ intent: 'display' }), signal).catch(() => []);
  signal.throwIfAborted();
  const viewport = page.getViewport({ scale: 1 });
  const notes = annotations.filter(({ subtype }: { subtype?: string }) => subtype !== 'Link' && subtype !== 'Popup').length;
  return { notes, links: annotations.slice(0, 2000).flatMap((annotation: { subtype?: string; url?: unknown; rect?: number[] }) => {
    const url = annotation.subtype === 'Link' && typeof annotation.url === 'string' ? normalizeObjectLink(annotation.url) : undefined;
    if (!url || annotation.rect?.length !== 4) return [];
    const [ax, ay] = viewport.convertToViewportPoint(annotation.rect[0], annotation.rect[1]), [bx, by] = viewport.convertToViewportPoint(annotation.rect[2], annotation.rect[3]);
    return [{ url, box: { x0: Math.min(ax, bx), y0: Math.min(ay, by), x1: Math.max(ax, bx), y1: Math.max(ay, by) } }];
  }) };
}
