import { imageFromFile } from './board-files';
import type { OfficePackage } from './pptx-package';
import { inspectVisioJpeg, invalidVisioJpeg } from './visio-jpeg.ts';
import { t } from './i18n/text.ts';

const mediaLimit = 12 * 1024 ** 2;
const sideLimit = 8_000;
const imagePixelLimit = 20_000_000;
const drawingPixelLimit = 60_000_000;
const aspectTolerance = 0.01;
const signature = [137, 80, 78, 71, 13, 10, 26, 10];
const ihdr = 0x49484452;
const idat = 0x49444154;
const iend = 0x49454e44;
const animationControl = 0x6163544c;
const depthsByColourType = [[1, 2, 4, 8, 16], [], [8, 16], [1, 2, 4, 8], [8, 16], [], [8, 16]];
const channelsByColourType = [1, 0, 3, 1, 2, 0, 4];
const adam7Passes = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
const inputChunkBytes = 4 * 1024;

type ImageMime = 'image/png' | 'image/jpeg';
type Raster = { width: number; height: number; url?: string };
type Png = Raster & { mime: 'image/png'; animated: boolean; dataStart: number; dataEnd: number; scanlineBytes: number };
type Jpeg = Raster & { mime: 'image/jpeg'; orientation: number };
type Bitmap = Png | Jpeg;

function invalidImage(mime: ImageMime = 'image/png'): never {
  if (mime === 'image/jpeg') throw invalidVisioJpeg();
  throw new Error(t('Une image PNG du dessin Visio est invalide.'));
}

function checkDimensions(width: number, height: number, mime: ImageMime) {
  if (!width || !height) invalidImage(mime);
  if (Math.max(width, height) > sideLimit || width * height > imagePixelLimit) {
    throw new Error(t('Une image {format} du dessin Visio dépasse la limite de dimensions ou de pixels.', { format: mime === 'image/png' ? 'PNG' : 'JPEG' }));
  }
}

function readPng(bytes: Uint8Array): Png {
  if (bytes.length < 45 || !signature.every((byte, index) => bytes[index] === byte)) invalidImage();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8) !== 13 || view.getUint32(12) !== ihdr) invalidImage();
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  checkDimensions(width, height, 'image/png');
  const depth = view.getUint8(24);
  const colourType = view.getUint8(25);
  const interlace = view.getUint8(28);
  if (!depthsByColourType[colourType]?.includes(depth) || view.getUint8(26) || view.getUint8(27) || interlace > 1) invalidImage();
  const bitsPerPixel = channelsByColourType[colourType] * depth;
  const rasterSize = (w: number, h: number) => w > 0 && h > 0 ? (1 + Math.ceil(w * bitsPerPixel / 8)) * h : 0;
  const scanlineBytes = interlace
    ? adam7Passes.reduce((size, [x, y, dx, dy]) => size + rasterSize(Math.ceil((width - x) / dx), Math.ceil((height - y) / dy)), 0)
    : rasterSize(width, height);
  let animated = false;
  let dataStart = 0;
  let dataEnd = 0;
  for (let offset = 33; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const kind = view.getUint32(offset + 4);
    const next = offset + length + 12;
    if (next > bytes.length || kind === ihdr) invalidImage();
    if (kind === iend) {
      if (length || !dataStart || next !== bytes.length) invalidImage();
      return { mime: 'image/png', width, height, animated, dataStart, dataEnd, scanlineBytes };
    }
    if (kind === idat) {
      if (dataEnd && dataEnd !== offset) invalidImage();
      dataStart ||= offset;
      dataEnd = next;
    }
    if (kind === animationControl) animated = true;
    offset = next;
  }
  return invalidImage();
}

async function validatePngPixels(bytes: Uint8Array, bitmap: Png, signal: AbortSignal) {
  // Image.decode() may accept incomplete scanlines. Validate the zlib stream with bounded input first.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let chunk = bitmap.dataStart;
  let data = chunk + 8;
  const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      while (chunk < bitmap.dataEnd) {
        const end = chunk + 8 + view.getUint32(chunk);
        if (data < end) {
          const next = Math.min(end, data + inputChunkBytes);
          controller.enqueue(Uint8Array.from(bytes.subarray(data, next)));
          data = next;
          return;
        }
        chunk = end + 4;
        data = chunk + 8;
      }
      controller.close();
    },
  });
  const reader = input.pipeThrough(new DecompressionStream('deflate'), { signal }).getReader();
  let size = 0;
  try {
    for (let result = await reader.read(); !result.done; result = await reader.read()) {
      size += result.value.byteLength;
      if (size > bitmap.scanlineBytes) invalidImage();
    }
    if (size !== bitmap.scanlineBytes) invalidImage();
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

let convertingVisioImage = false;
const waitingVisioImages = new Set<() => void>();

async function convertBitmap(bytes: Uint8Array, bitmap: Bitmap, signal: AbortSignal) {
  signal.throwIfAborted();
  if (convertingVisioImage) {
    await new Promise<void>((resolve, reject) => {
      const takeSlot = () => {
        signal.removeEventListener('abort', cancel);
        resolve();
      };
      const cancel = () => {
        waitingVisioImages.delete(takeSlot);
        reject(signal.reason);
      };
      waitingVisioImages.add(takeSlot);
      signal.addEventListener('abort', cancel, { once: true });
    });
  }
  convertingVisioImage = true;
  try {
    signal.throwIfAborted();
    if (bitmap.mime === 'image/png') await validatePngPixels(bytes, bitmap, signal);
    signal.throwIfAborted();
    const file = new File([Uint8Array.from(bytes)], bitmap.mime === 'image/png' ? 'visio.png' : 'visio.jpg', { type: bitmap.mime });
    return (await imageFromFile(file)).url;
  } finally {
    // Keep the slot occupied during handoff, even if the next reader has already been cancelled.
    const next = waitingVisioImages.values().next().value;
    if (next) {
      waitingVisioImages.delete(next);
      next();
    } else convertingVisioImage = false;
  }
}

export function visioImageReader(pkg: OfficePackage, signal: AbortSignal, sceneLimit: number) {
  const images = new Map<string, Bitmap | null>();
  let pixels = 0;
  let imageBytes = 0;

  function read(path: string, mime: ImageMime) {
    const bytes = pkg.read(path, mediaLimit);
    if (!bytes) invalidImage(mime);
    return bytes;
  }

  return async (path: string, w: number, h: number, mime: ImageMime = 'image/png') => {
    signal.throwIfAborted();
    let bytes: Uint8Array | undefined;
    let bitmap = images.get(path);
    if (bitmap === undefined) {
      bytes = read(path, mime);
      if (mime === 'image/png') bitmap = readPng(bytes);
      else {
        const header = inspectVisioJpeg(bytes, mediaLimit, (width, height) => checkDimensions(width, height, mime));
        bitmap = header ? { ...header, mime } : null;
      }
      images.set(path, bitmap);
    }
    if (!bitmap || (bitmap.mime === 'image/png' && bitmap.animated)) return undefined;
    const swapsAxes = bitmap.mime === 'image/jpeg' && bitmap.orientation >= 5;
    const [width, height] = swapsAxes ? [bitmap.height, bitmap.width] : [bitmap.width, bitmap.height];
    if (Math.abs((w * height) / (h * width) - 1) > aspectTolerance) return undefined;
    if (!bitmap.url) {
      pixels += bitmap.width * bitmap.height;
      if (pixels > drawingPixelLimit) throw new Error(t('Les images dépassent la limite de pixels du dessin Visio.'));
      bytes ??= read(path, mime);
      try {
        bitmap.url = await convertBitmap(bytes, bitmap, signal);
      } catch {
        signal.throwIfAborted();
        invalidImage(mime);
      }
      signal.throwIfAborted();
      if (!bitmap.url) invalidImage(mime);
    }
    // The full scene is measured on assembly. Bound the retained data URLs while reading pages too.
    imageBytes += bitmap.url.length;
    if (imageBytes > sceneLimit) throw new Error(t('Les objets du dessin Visio dépassent la capacité du tableau.'));
    return bitmap.url;
  };
}
