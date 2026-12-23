import { bpmnGeometry, isBpmnShape } from '../bpmn-shape';
import { bareFigure, figureDetails, isFigure } from '../figure-shapes';
import type { DrawnShape } from '../model';
import { shapeVertices } from '../shape-geometry';

/** Contour d’une forme, tracé avec la même géométrie que sur le canevas. */
export default function ShapeIcon({ shape, w = 1, h = 1 }: { shape: DrawnShape; w?: number; h?: number }) {
  const size = 34;
  const scale = (size - 6) / Math.max(w, h);
  const box = { w: w * scale, h: h * scale, x: (size - w * scale) / 2, y: (size - h * scale) / 2 };
  const polygon = isBpmnShape(shape) ? undefined : shapeVertices[shape];
  const toPoints = (vertices: readonly (readonly [number, number])[], area: typeof box) =>
    vertices.map(([x, y]) => `${area.x + x * area.w},${area.y + y * area.h}`).join(' ');
  return <svg className="shape-icon" viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor"
    strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
    {isBpmnShape(shape) ? <BpmnSymbol shape={shape} box={box}/>
      : polygon ? <>{!bareFigure(shape) && <polygon points={toPoints(polygon, box)}/>}{isFigure(shape) && figureDetails[shape]?.map(({ points }, index) =>
        <polyline key={index} points={toPoints(points, box)}/>)}</>
        : shape === 'ellipse' ? <ellipse cx={box.x + box.w / 2} cy={box.y + box.h / 2} rx={box.w / 2} ry={box.h / 2}/>
          : <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={shape === 'rounded-rectangle' ? 5 : 1}/>}
  </svg>;
}

function BpmnSymbol({ shape, box }: { shape: Parameters<typeof bpmnGeometry>[0]; box: { x: number; y: number; w: number; h: number } }) {
  const { body, center, outline, radius, markers, strokeFactor } = bpmnGeometry(shape, box);
  const diamond = shapeVertices.diamond.map(([x, y]) => `${body.x + x * body.w},${body.y + y * body.h}`).join(' ');
  const width = 1.6;
  return <>
    {outline === 'ellipse' ? <ellipse cx={center.x} cy={center.y} rx={body.w / 2} ry={body.h / 2} strokeWidth={width * strokeFactor}/>
      : outline === 'diamond' ? <polygon points={diamond} strokeWidth={width * strokeFactor}/>
        : <rect x={body.x} y={body.y} width={body.w} height={body.h} rx={radius} strokeWidth={width * strokeFactor}/>}
    {markers.map((marker, index) => marker.kind === 'ellipse'
      ? <ellipse key={index} cx={marker.cx} cy={marker.cy} rx={marker.rx} ry={marker.ry} strokeWidth={width * marker.strokeFactor}/>
      : <polyline key={index} points={marker.points.map(({ x, y }) => `${x},${y}`).join(' ')} strokeWidth={width * marker.strokeFactor}/>)}
  </>;
}
