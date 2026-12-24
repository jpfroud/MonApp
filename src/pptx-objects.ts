import { maximumTextSize, minimumTextSize } from '../server/text-size.mjs';
import type { BoardObject } from './model';
import type { PowerPointPackage } from './pptx-package';
import type { PowerPointScene } from './pptx-scene';
import { imageFromFile } from './board-files';
import { t } from './i18n/text.ts';

const mediaLimit = 5 * 1024 ** 2;
const sceneLimit = 14 * 1024 ** 2;
const imagePixelLimit = 20_000_000;
const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10];
const encoder = new TextEncoder();

function jpegDimensions(view: DataView) {
  let offset = 2;
  while (offset + 3 < view.byteLength && view.getUint8(offset++) === 0xff) {
    while (offset < view.byteLength && view.getUint8(offset) === 0xff) offset++;
    if (offset + 3 > view.byteLength) break;
    const marker = view.getUint8(offset++);
    if (marker === 0xda || marker === 0xd9) break;
    const size = view.getUint16(offset);
    if (size < 2 || offset + size > view.byteLength) break;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (size < 8) break;
      return { width: view.getUint16(offset + 5), height: view.getUint16(offset + 3) };
    }
    offset += size;
  }
}

function imageFile(path: string, bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const png = bytes.length >= 33 && pngSignature.every((byte, index) => bytes[index] === byte)
    && view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452;
  const jpeg = bytes.length >= 12 && view.getUint16(0) === 0xffd8 && view.getUint16(bytes.length - 2) === 0xffd9;
  const expected = /\.png$/iu.test(path) ? 'image/png' : /\.jpe?g$/iu.test(path) ? 'image/jpeg' : undefined;
  const dimensions = png && expected === 'image/png' ? { width: view.getUint32(16), height: view.getUint32(20) }
    : jpeg && expected === 'image/jpeg' ? jpegDimensions(view) : undefined;
  if (!expected || !dimensions || !dimensions.width || !dimensions.height || Math.max(dimensions.width, dimensions.height) > 8000
    || dimensions.width * dimensions.height > imagePixelLimit) {
    throw new Error(t('Une image de la présentation est invalide ou trop grande.'));
  }
  return new File([Uint8Array.from(bytes)], path.split('/').at(-1) ?? 'image', { type: expected });
}

export async function powerPointBoardObjects(scene: PowerPointScene, archive: PowerPointPackage, signal: AbortSignal) {
  const scale = Math.min(1280 / scene.width, 980 / scene.height);
  const w = Math.max(1, Math.round(scene.width * scale));
  const h = Math.max(1, Math.round(scene.height * scale));
  const start = 120;
  const layoutGap = 120;
  const images = new Map<string, string>();
  const objects: BoardObject[] = [];
  let omitted = scene.omitted;
  let estimatedSize = 0;

  function add(object: BoardObject) {
    estimatedSize += encoder.encode(JSON.stringify(object)).byteLength + 1;
    if (estimatedSize > sceneLimit) throw new Error(t('Les objets de la présentation dépassent la capacité d’un tableau.'));
    objects.push(object);
  }

  for (const [index, slide] of scene.slides.entries()) {
    signal.throwIfAborted();
    const frameId = crypto.randomUUID();
    const x = start + (index % 3) * (w + layoutGap);
    const y = start + Math.floor(index / 3) * (h + layoutGap);
    add({ id: frameId, type: 'frame', x, y, w, h, text: slide.title, fill: '#ffffff' });
    for (const [layer, item] of slide.items.entries()) {
      signal.throwIfAborted();
      if (item.x + item.w <= 0 || item.x >= scene.width || item.y + item.h <= 0 || item.y >= scene.height) {
        omitted++;
        continue;
      }
      const area = { id: crypto.randomUUID(), frameParentId: frameId, layer: layer + 1,
        x: x + Math.round(item.x * scale), y: y + Math.round(item.y * scale),
        w: Math.max(1, Math.round(item.w * scale)), h: Math.max(1, Math.round(item.h * scale)) };
      if (item.type !== 'image') {
        const fontSize = Math.max(minimumTextSize, Math.min(maximumTextSize, Math.round((item.fontSize ?? 228_600) * scale)));
        const text = { text: item.text, fontSize, ...(item.textColor && { textColor: item.textColor }) };
        if (item.type === 'text') add({ ...area, ...text, type: 'text' });
        else add({ ...area, ...text, type: 'rect', shape: item.shape,
          ...(item.fill && { fill: item.fill }), ...(item.stroke && { stroke: item.stroke }) });
        continue;
      }
      let url = images.get(item.path);
      if (!url) {
        const bitmap = archive.read(item.path, mediaLimit);
        if (!bitmap) throw new Error(t('Une image de la présentation est introuvable.'));
        const image = await imageFromFile(imageFile(item.path, bitmap));
        signal.throwIfAborted();
        url = image.url;
        if (!url) throw new Error(t('Une image de la présentation n’a pas pu être importée.'));
        images.set(item.path, url);
      }
      add({ ...area, type: 'image', url });
    }
  }
  return { objects, omitted };
}
