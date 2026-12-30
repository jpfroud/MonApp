import { connectionGeometry, connectionLabelArea, connectionLabelBackground, connectionLabelStyle, connectionStyle, layoutConnectionLabel } from './connection-line.ts';
import { hasImageCaption, imageCaptionBand, imageCaptionHidden, imageCaptionLayout } from './image-caption.ts';
import type { EditableBoardPresentationLine, EditableBoardPresentationPicture, EditableBoardPresentationShape, PptxPicture } from './board-pptx.ts';
import type { BoardObject, LineTip, Point } from './model';

/** Ce que la page ajoute à la réponse du serveur : les images lues, et tous ses objets pour tracer une liaison comme à l’écran. */
export type PptxMedia = { pictures: ReadonlyMap<string, PptxPicture>; objects: ReadonlyMap<string, BoardObject> };

type Origin = { x: number; y: number };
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
      const near = ([left, top]: readonly [number, number]) => Math.hypot(at.x - left, at.y - top) <= 2;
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
    shapes.push({ kind: 'rect', caption: true, ...local(laid), width: laid.w, height: laid.h, fill: connectionLabelBackground, stroke: null, strokeWidth: 0,
      text: area.text, textColor: textColor.slice(0, 7), fontSize: laid.size, automaticSize: true, textAlign: 'center', textAnchor: 'center', textInset: 0,
      paragraphs: () => [{ runs: [{ text: area.text, fontSize: laid.size, fontWeight: label.weight, fontStyle: label.italic === 'italic' ? 'italic' : 'normal', underline: false, strikethrough: false, color: textColor.slice(0, 7) }] }] });
  }
  return shapes;
}

/** Une image garde ses proportions dans son cadre, comme à l’écran ; sa légende devient un texte modifiable. */
export function projectPicture(object: BoardObject, slide: Origin, image: PptxPicture, color: Color): Array<EditableBoardPresentationPicture | EditableBoardPresentationShape> {
  const [x, y] = [object.x - slide.x, object.y - slide.y];
  const scale = Math.min(object.w / image.width, object.h / image.height);
  const [width, height] = [image.width * scale, image.height * scale];
  const fill = object.fill ? color(object.fill) : null;
  const stroke = object.stroke && object.strokeWidth !== 0 ? color(object.stroke) : null;
  const shapes: Array<EditableBoardPresentationPicture | EditableBoardPresentationShape> = [];
  if (fill || stroke) shapes.push({ kind: 'rect', caption: true, x, y, width: object.w, height: object.h, fill, stroke, strokeWidth: stroke ? object.strokeWidth ?? 1.8 : 0 });
  shapes.push({ kind: 'picture', objectId: object.id, x: x + (object.w - width) / 2, y: y + (object.h - height) / 2, width, height, image, ...(typeof object.imageAlt === 'string' && { description: object.imageAlt }) });
  if (!hasImageCaption(object) || imageCaptionHidden(object)) return shapes;
  const text = object.text!.trim();
  const { band, size } = imageCaptionLayout(object, room => text.split('\n').reduce((lines, line) => lines + Math.max(1, Math.ceil(roughWidth(line, object.fontSize ?? 14) / Math.max(1, room))), 0));
  const textColor = color(object.textColor ?? '#343654');
  if (textColor) shapes.push({ kind: 'rect', caption: true, x: band.x - slide.x, y: band.y - slide.y, width: band.w, height: band.h, fill: imageCaptionBand, stroke: null, strokeWidth: 0,
    text, textColor: textColor.slice(0, 7), fontSize: size, automaticSize: true, textAlign: object.textAlign ?? 'center', textAnchor: 'center', textInset: Math.min(8, band.w * 0.05) });
  return shapes;
}

const native = { 'image/png': 'png', 'image/jpeg': 'jpg' } as const;

/** Lit une image du tableau. PowerPoint n’ouvre partout que PNG et JPEG : les autres formats deviennent un PNG. */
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
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
    const drawn = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!drawn) throw new Error('image');
    return { bytes: new Uint8Array(await drawn.arrayBuffer()), extension: 'png', width, height };
  } finally { bitmap.close(); }
}

/** Une même image posée plusieurs fois n’est lue, puis enregistrée dans le fichier, qu’une fois. Une image illisible manque : l’export la refuse par son nom. */
export async function readPptxPictures(objects: readonly { id: string; url?: string }[]) {
  const read = new Map<string, Promise<PptxPicture | undefined>>();
  const found = await Promise.all(objects.map(async ({ id, url }) => {
    if (!url) return [];
    if (!read.has(url)) read.set(url, readPptxPicture(url).catch(() => undefined));
    const picture = await read.get(url);
    return picture ? [[id, picture] as const] : [];
  }));
  return new Map(found.flat());
}
