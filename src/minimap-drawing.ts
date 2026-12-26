import { frameAppearance, shownFrame } from '../server/frame-appearance.mjs';
import { rotatedShapeBounds, shapeRotationDegrees } from '../server/shape-rotation.mjs';
import { chartStyle } from './board-chart-geometry';
import { boardBackgrounds, defaultBoardBackground, type BoardBackground } from './board-background';
import { videoTileColors } from './board-video-tile';
import { fileTileColors, isFileTile } from './files/file-tiles.ts';
import { bpmnObjectGeometry } from './bpmn-shape';
import { objectBodyFill, orderObjects, renderedLabelColor, textStyle } from './canvas-object-style';
import { codeBlockColors } from './code-block';
import { connectionGeometry, isConnectionLine } from './connection-line';
import { deriveMindMapBranches } from './mind-map';
import type { BoardObject, Point } from './model';
import { bareFigure, figureDetails, isFigure, shownShape } from './figure-shapes';
import { shapeVertices } from './shape-geometry';

export type Area = { x: number; y: number; width: number; height: number };
type Limits = { x: number; y: number; w: number; h: number };

/** Un trait de crayon garde sa forme avec peu de points, même quand le tableau en compte des milliers. */
const pointsPerStroke = 24;
const textLines = 8;
const pictureTint = '#b7c7d3';
const lineInk = '#8065e9';
/** Le contour d’origine d’une zone ne se verrait plus à cette taille. */
const areaInk = '#a3b1bf';

const followsObjects = (object: BoardObject) => object.type === 'connector' && Boolean(object.fromId || object.toId);

/**
 * Étendue du contenu, avec les bords du tableau s’il en a. Une liaison attachée suit les objets qu’elle relie.
 * `closed` : rien ne se voit au-delà de ces bords, ils sont donc toute l’étendue.
 */
export function miniatureArea(objects: readonly BoardObject[], limits?: Limits, closed = false): Area | undefined {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const include = ({ x, y, w, h }: Limits) => {
    left = Math.min(left, x, x + w);
    top = Math.min(top, y, y + h);
    right = Math.max(right, x, x + w);
    bottom = Math.max(bottom, y, y + h);
  };
  if (limits) include(limits);
  if (!limits || !closed) for (const object of objects) if (!followsObjects(object)) include(rotatedShapeBounds(shownFrame(object)));
  if (![left, top, right, bottom].every(Number.isFinite)) return undefined;
  return { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}

function trace(context: CanvasRenderingContext2D, points: readonly Point[], origin: Point = { x: 0, y: 0 }) {
  const step = Math.max(1, Math.ceil((points.length - 1) / pointsPerStroke));
  context.beginPath();
  context.moveTo(origin.x + points[0].x, origin.y + points[0].y);
  for (let index = step; index < points.length - 1; index += step) context.lineTo(origin.x + points[index].x, origin.y + points[index].y);
  const last = points[points.length - 1];
  context.lineTo(origin.x + last.x, origin.y + last.y);
}

function outline(context: CanvasRenderingContext2D, object: BoardObject, box: Limits) {
  const { type } = object;
  const shape = shownShape(object);
  const kind = bpmnObjectGeometry(object)?.outline ?? shape ?? (type === 'ellipse' ? 'ellipse' : undefined);
  const { x, y, w, h } = box;
  context.beginPath();
  if (kind === 'ellipse') {
    context.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    return;
  }
  const vertices = kind && kind in shapeVertices ? shapeVertices[kind as keyof typeof shapeVertices] : undefined;
  if (!vertices) {
    context.rect(x, y, w, h);
    return;
  }
  vertices.forEach(([across, down], index) => context[index ? 'lineTo' : 'moveTo'](x + w * across, y + h * down));
  context.closePath();
}

/** Des mots illisibles se devinent : un trait léger par ligne. */
function drawWords(context: CanvasRenderingContext2D, object: BoardObject, ink: string | undefined, thin: number) {
  const { fontSize, textAlign, textColor } = textStyle(object);
  const lineHeight = fontSize * 1.35;
  const available = Math.max(1, object.w);
  let row = 0;
  context.fillStyle = renderedLabelColor(object, textColor, ink);
  context.globalAlpha *= 0.55;
  for (const paragraph of (object.text ?? '').split('\n')) {
    const length = paragraph.length * fontSize * 0.5;
    const rows = Math.max(1, Math.round(length / available));
    for (let line = 0; line < rows && row < textLines; line++, row++) {
      const width = Math.min(available, length - line * available);
      const inset = textAlign === 'center' ? (available - width) / 2 : textAlign === 'right' ? available - width : 0;
      context.fillRect(object.x + inset, object.y + row * lineHeight + fontSize * 0.35, width, Math.max(thin, fontSize * 0.36));
    }
  }
}

/** Couleurs du corps et du contour, d’après le canevas ; une image devient un aplat. */
function body(object: BoardObject): { fill: string; stroke?: string } {
  const { type, fill, stroke } = object;
  if (type === 'image') return { fill: fill && !/^#[\da-f]{6}00$/iu.test(fill) ? fill : pictureTint, stroke };
  if (type === 'video') return isFileTile(object) ? { fill: fill ?? fileTileColors.surface, stroke: stroke ?? fileTileColors.border } : { fill: fill ?? videoTileColors.surface, stroke };
  if (type === 'code') return { fill: codeBlockColors.surface };
  if (type === 'sticky') return { fill: objectBodyFill(object), stroke };
  if (type === 'frame') return { fill: objectBodyFill(object), stroke: stroke ?? (object.gridArea ? frameAppearance(object).stroke : areaInk) };
  if (type === 'rect' || type === 'ellipse') return { fill: objectBodyFill(object), stroke: stroke ?? object.color ?? lineInk };
  return { fill: objectBodyFill(object), stroke: stroke ?? chartStyle.axis };
}

/**
 * Dessine tout le contenu en petit : chaque objet à sa place, à sa taille et à sa couleur, les zones avec leur contour,
 * les liaisons et les dessins en trait fin. `scale` est le nombre de pixels de l’écran par unité du tableau.
 * `all` permet de suivre une liaison vers un objet qui, lui, n’est pas dessiné.
 */
export function drawMiniature(context: CanvasRenderingContext2D, objects: readonly BoardObject[], scale: number,
  background: BoardBackground = defaultBoardBackground, all: readonly BoardObject[] = objects) {
  const paper = boardBackgrounds[background];
  // Rien ne disparaît, même sur un tableau immense.
  const thin = 0.75 / scale;
  const least = 2.5 / scale;
  const lookup = new Map(all.map(object => [object.id, object]));
  context.lineCap = 'round';
  context.lineJoin = 'round';
  function drawLine(line: BoardObject) {
    const { path: { kind, points } } = connectionGeometry(line, lookup);
    context.strokeStyle = line.stroke ?? line.color ?? lineInk;
    context.lineWidth = Math.max(thin, line.strokeWidth ?? 2.5);
    if (kind === 'curve') {
      const [start, first, second, end] = points;
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.bezierCurveTo(first.x, first.y, second.x, second.y, end.x, end.y);
    } else trace(context, points);
    context.stroke();
  }
  for (const branch of deriveMindMapBranches(objects)) drawLine(branch);
  for (const object of orderObjects(objects)) {
    context.globalAlpha = object.opacity ?? 1;
    if (isConnectionLine(object)) {
      if (object.strokeWidth !== 0) drawLine(object);
      continue;
    }
    if (object.type === 'pen') {
      if (!object.points?.length || object.strokeWidth === 0) continue;
      context.strokeStyle = object.stroke ?? object.color ?? lineInk;
      context.lineWidth = Math.max(thin, object.strokeWidth ?? 2.5);
      trace(context, object.points, object);
      context.stroke();
      continue;
    }
    const angle = shapeRotationDegrees(object);
    if (angle) {
      const x = object.x + object.w / 2;
      const y = object.y + object.h / 2;
      context.save();
      context.translate(x, y);
      context.rotate(angle * Math.PI / 180);
      context.translate(-x, -y);
    }
    if (object.type === 'text') drawWords(context, object, 'ink' in paper ? paper.ink : undefined, thin);
    else {
      const box = shownFrame(object);
      const w = Math.max(box.w, least);
      const h = Math.max(box.h, least);
      const { fill, stroke } = body(object);
      outline(context, object, { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h });
      context.fillStyle = fill;
      context.fill();
      if (stroke && object.strokeWidth !== 0 && Math.min(w, h) > 1.5 * least) {
        context.strokeStyle = stroke;
        context.lineWidth = Math.max(thin, Math.min(object.strokeWidth ?? 1.8, 6));
        const shape = shownShape(object);
        // Des crochets ou des accolades n’ont pas de bord : seuls leurs traits se voient.
        if (isFigure(shape) && bareFigure(shape)) {
          for (const { points } of figureDetails[shape] ?? []) {
            trace(context, points.map(([across, down]) => ({ x: box.x + box.w * across, y: box.y + box.h * down })));
            context.stroke();
          }
        } else context.stroke();
      }
    }
    if (angle) context.restore();
  }
  context.globalAlpha = 1;
}
