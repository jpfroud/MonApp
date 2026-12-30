import { t } from './i18n/text.ts';
import { connectionGeometry, connectionLabelArea, connectionLabelBackground, connectionLabelStyle, connectionStyle, layoutConnectionLabel } from './connection-line.ts';
import { hasImageCaption, imageCaptionBand, imageCaptionHidden, imageCaptionLayout } from './image-caption.ts';
import { rotateShapePoint, shapeRotationDegrees } from '../server/shape-rotation.mjs';
import { projectStickySketch, sketchInk, stickySketchStrokeWidth } from './sticky-sketch.ts';
import type { EditableBoardPresentationItem, EditableBoardPresentationLine, EditableBoardPresentationPicture, EditableBoardPresentationShape, PptxPicture } from './board-pptx.ts';
import type { BoardObject, LineTip, Point } from './model';

/** Ce que la page ajoute à la réponse du serveur : les images lues, et tous ses objets pour tracer une liaison comme à l’écran. */
export type PptxMedia = { pictures: ReadonlyMap<string, PptxPicture>; objects: ReadonlyMap<string, BoardObject> };

type Origin = { x: number; y: number; w: number; h: number };
/** Ce qui déborde un peu de la diapositive y rentre ; un arrondi ne compte pas comme un débord. */
const within = (start: number, size: number, room: number) => Math.max(0, Math.min(start, room - size));
type Color = (value: string) => string | null;

/** PowerPoint n’a ni barre ni pointe creuse : la pointe pleine la plus proche, et rien pour une barre. */
const heads: Record<LineTip, EditableBoardPresentationLine['head']> = { triangle: 'triangle', 'open-triangle': 'triangle', circle: 'oval', diamond: 'diamond', bar: undefined };
/** Largeur moyenne d’un signe, pour répartir un texte sans canevas. */
const roughWidth = (text: string, size: number) => Array.from(text).length * size * 0.56;

/** Une ligne, une flèche ou un connecteur, puis son libellé en texte modifiable. */
export function projectLine(object: BoardObject, slide: Origin, objects: ReadonlyMap<string, BoardObject>, color: Color): Array<EditableBoardPresentationLine | EditableBoardPresentationShape> {
  const geometry = connectionGeometry(object, objects);
  const { path, strokeWidth, start, end } = geometry;
  const local = ({ x, y }: Point) => ({ x: x - slide.x, y: y - slide.y });
  const style = connectionStyle(object);
  const stroke = strokeWidth > 0 ? color(object.stroke ?? object.color ?? '#8065e9') : null;
  const shapes: Array<EditableBoardPresentationLine | EditableBoardPresentationShape> = [];
  if (stroke) {
    const tipped = (tip: LineTip | null, arrow: 'none' | 'arrow') => tip ? heads[tip] : arrow === 'arrow' ? 'arrow' as const : undefined;
    const attached = (id: string | null | undefined, at: Point) => {
      const target = id ? objects.get(id) : undefined;
      if (!target) return undefined;
      const { x, y, w, h } = target;
      const near = ([left, top]: readonly [number, number]) => { const place = rotateShapePoint(target, { x: left, y: top }); return Math.hypot(at.x - place.x, at.y - place.y) <= 2; };
      const side = ([['top', [x + w / 2, y]], ['left', [x, y + h / 2]], ['bottom', [x + w / 2, y + h]], ['right', [x + w, y + h / 2]]] as const).find(([, place]) => near(place));
      return side && { objectId: target.id, side: side[0] };
    };
    shapes.push({ kind: 'line', points: path.points.map(local), curved: path.kind === 'curve', stroke, strokeWidth,
      dash: style.linePattern === 'dashed' ? style.dashGap === 'wide' ? 'wide' : 'dashed' : style.linePattern === 'dotted' ? 'dotted' : undefined,
      head: tipped(style.startTip, style.lineStartArrow), tail: tipped(style.endTip, style.lineEndArrow),
      from: attached(object.fromId, start), to: attached(object.toId, end) });
  }
  const area = connectionLabelArea(object, start, end, 1, geometry.loopRight, geometry.labelCenter);
  const label = connectionLabelStyle(object);
  const laid = area && layoutConnectionLabel(area, text => roughWidth(text, area.size));
  const textColor = color(label.color);
  if (laid && textColor) {
    // Le texte reste entier et modifiable ; PowerPoint le coupe lui-même en lignes.
    const [width, height] = [Math.min(laid.w, slide.w), Math.min(laid.h, slide.h)], place = local(laid);
    // Près d’un bord, le libellé reste sur la diapositive : seul le trait peut en sortir.
    shapes.push({ kind: 'rect', caption: true, x: within(place.x, width, slide.w), y: within(place.y, height, slide.h), width, height, fill: connectionLabelBackground, stroke: null, strokeWidth: 0,
      text: area.text, textColor: textColor.slice(0, 7), fontSize: laid.size, automaticSize: true, textAlign: 'center', textAnchor: 'center', textInset: 0,
      paragraphs: () => [{ runs: [{ text: area.text, fontSize: laid.size, fontWeight: label.weight, fontStyle: label.italic === 'italic' ? 'italic' : 'normal', underline: false, strikethrough: false, color: textColor.slice(0, 7) }] }] });
  }
  return shapes;
}

/** Un trait à main levée. Un simple point garde deux extrémités, à peine écartées, comme à l’écran. */
function freehand(points: readonly Point[], stroke: string, strokeWidth: number): EditableBoardPresentationLine {
  const [first] = points;
  return { kind: 'line', drawn: true, points: points.length === 1 ? [first, { x: first.x + 0.1, y: first.y }] : points, curved: false, stroke, strokeWidth };
}

/** Un dessin garde son tracé, sa couleur et sa transparence de surligneur. Il peut sortir de la diapositive, comme à l’écran. */
export function projectDrawing(object: BoardObject, slide: Origin, color: Color): EditableBoardPresentationLine[] {
  const strokeWidth = object.strokeWidth ?? 2.5;
  const ink = strokeWidth > 0 ? color(object.stroke ?? object.color ?? '#8065e9') : null;
  const alpha = Math.round((ink?.length === 9 ? parseInt(ink.slice(7), 16) : 255) * Math.min(1, Math.max(0, object.opacity ?? 1)));
  if (!ink || !alpha || !object.points?.length) return [];
  const points = object.points.map(({ x, y }) => ({ x: object.x + x - slide.x, y: object.y + y - slide.y }));
  return [freehand(points, ink.slice(0, 7) + (alpha < 255 ? alpha.toString(16).padStart(2, '0') : ''), strokeWidth)];
}

/** Croquis d’un post-it, à part et par-dessus : ses traits ne comptent pas comme des objets de plus. */
export function projectSketch(note: BoardObject, slide: Origin, surface: string): EditableBoardPresentationLine[] {
  const width = stickySketchStrokeWidth(note.w, note.h);
  return projectStickySketch(note).filter(stroke => stroke.length)
    .map(stroke => ({ ...freehand(stroke.map(({ x, y }) => ({ x: x - slide.x, y: y - slide.y })), sketchInk(note, surface), width), caption: true as const }));
}

/** Tourne avec l’objet tout ce qui le dessine : sa forme, sa légende, ses étiquettes et ses traits. */
export function turnItems<Item extends EditableBoardPresentationItem>(items: Item[], object: BoardObject, slide: Origin): Item[] {
  const rotation = shapeRotationDegrees(object);
  if (!rotation) return items;
  const around = { ...object, x: object.x - slide.x, y: object.y - slide.y };
  return items.map(item => {
    if (item.kind === 'line') return { ...item, points: item.points.map(point => rotateShapePoint(around, point)) };
    const { x, y } = rotateShapePoint(around, { x: item.x + item.width / 2, y: item.y + item.height / 2 });
    return { ...item, x: x - item.width / 2, y: y - item.height / 2, rotation };
  });
}

/** Une image garde ses proportions dans son cadre, comme à l’écran ; sa légende devient un texte modifiable. */
export function projectPicture(object: BoardObject, slide: Origin, image: PptxPicture, color: Color): Array<EditableBoardPresentationPicture | EditableBoardPresentationShape> {
  const [x, y] = [object.x - slide.x, object.y - slide.y];
  const scale = Math.min(object.w / image.width, object.h / image.height);
  const [width, height] = [Math.min(object.w, image.width * scale), Math.min(object.h, image.height * scale)];
  const fill = object.fill ? color(object.fill) : null;
  const stroke = object.stroke && object.strokeWidth !== 0 ? color(object.stroke) : null;
  // Tournée, elle peut avoir un cadre droit qui déborde : la ramener décalerait l’image.
  const inside = shapeRotationDegrees(object) ? (start: number) => start : within;
  const shapes: Array<EditableBoardPresentationPicture | EditableBoardPresentationShape> = [];
  if (fill || stroke) shapes.push({ kind: 'rect', caption: true, x, y, width: object.w, height: object.h, fill, stroke, strokeWidth: stroke ? object.strokeWidth ?? 1.8 : 0 });
  shapes.push({ kind: 'picture', objectId: object.id, x: inside(x + (object.w - width) / 2, width, slide.w), y: inside(y + (object.h - height) / 2, height, slide.h), width, height, image, ...(typeof object.imageAlt === 'string' && { description: object.imageAlt }) });
  if (!hasImageCaption(object) || imageCaptionHidden(object)) return shapes;
  const text = object.text!.trim();
  const { band, size } = imageCaptionLayout(object, room => text.split('\n').reduce((lines, line) => lines + Math.max(1, Math.ceil(roughWidth(line, object.fontSize ?? 14) / Math.max(1, room))), 0));
  const textColor = color(object.textColor ?? '#343654');
  if (textColor) shapes.push({ kind: 'rect', caption: true, x: band.x - slide.x, y: band.y - slide.y, width: band.w, height: band.h, fill: imageCaptionBand, stroke: null, strokeWidth: 0,
    text, textColor: textColor.slice(0, 7), fontSize: size, automaticSize: true, textAlign: object.textAlign ?? 'center', textAnchor: 'center', textInset: Math.min(8, band.w * 0.05) });
  return shapes;
}

const native = { 'image/png': 'png', 'image/jpeg': 'jpg' } as const;

/** Lit une image du tableau. PowerPoint n’ouvre partout que PNG et JPEG : les autres formats deviennent un JPEG, bien plus léger pour une photo, ou un PNG s’ils ont de la transparence. */
export async function readPptxPicture(url: string): Promise<PptxPicture> {
  // `connect-src` interdit de lire une adresse `data:` avec `fetch`.
  const parts = /^data:(image\/[a-z]+);base64,([a-z0-9+/=]+)$/iu.exec(url);
  if (!parts) throw new Error('image');
  const blob = new Blob([Uint8Array.from(atob(parts[2]), sign => sign.charCodeAt(0))], { type: parts[1].toLowerCase() });
  const bitmap = await createImageBitmap(blob);
  try {
    const { width, height } = bitmap;
    const extension = native[blob.type as keyof typeof native];
    if (extension) return { bytes: new Uint8Array(await blob.arrayBuffer()), extension, width, height };
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width, height });
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, width, height);
    let opaque = true;
    for (let at = 3; opaque && at < data.length; at += 4) opaque = data[at] === 255;
    const drawn = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, opaque ? 'image/jpeg' : 'image/png', 0.92));
    if (!drawn) throw new Error('image');
    return { bytes: new Uint8Array(await drawn.arrayBuffer()), extension: opaque ? 'jpg' : 'png', width, height };
  } finally { bitmap.close(); }
}

/**
 * Une même image posée plusieurs fois n’est lue, puis enregistrée dans le fichier, qu’une fois. Une image illisible manque : l’export la
 * refuse par son nom. L’une après l’autre : des dizaines de photos ouvertes ensemble rempliraient la mémoire d’une tablette.
 */
export async function readPptxPictures(objects: readonly { id: string; url?: string }[], { limit, signal }: { limit: number; signal?: AbortSignal }) {
  const read = new Map<string, PptxPicture | undefined>(), found = new Map<string, PptxPicture>();
  let bytes = 0;
  for (const { id, url } of objects) {
    signal?.throwIfAborted();
    if (!url) continue;
    if (!read.has(url)) {
      const picture = await readPptxPicture(url).catch(() => undefined);
      read.set(url, picture);
      bytes += picture?.bytes.byteLength ?? 0;
      if (bytes > limit) throw tooManyPictureBytes(limit);
    }
    const picture = read.get(url);
    if (picture) found.set(id, picture);
  }
  signal?.throwIfAborted();
  return found;
}
const tooManyPictureBytes = (limit: number) => new Error(t('Les images de l’export PowerPoint dépassent {mebibytes} Mio.', { mebibytes: limit / 1024 ** 2 }));
