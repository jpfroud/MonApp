import { forwardRef, useEffect, useId, useImperativeHandle, useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { BoardObject, Point } from './model';
import { rotatedShapeBounds } from '../server/shape-rotation.mjs';

export type MinimapViewport = Point & { width: number; height: number };
export type MinimapHandle = { setViewport: (view: MinimapViewport) => void };

type Projector = Point & { scale: number };
type Density = { bounds: MinimapViewport; image: HTMLCanvasElement };
type Drag = { id: number; projector: Projector; offset: Point; start: Point; moved: boolean };

const PADDING = 8;
const COLUMNS = 40;
const ROWS = 28;

function center(bounds: MinimapViewport): Point {
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

function buildDensity(objects: BoardObject[]): Density | null {
  if (!objects.length) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const object of objects) {
    if (object.type === 'connector' && (object.fromId || object.toId)) continue;
    const { x, y, w, h } = rotatedShapeBounds(object);
    left = Math.min(left, x, x + w);
    top = Math.min(top, y, y + h);
    right = Math.max(right, x, x + w);
    bottom = Math.max(bottom, y, y + h);
  }
  if (!Number.isFinite(left)) return null;
  const bounds = { x: left, y: top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
  const counts = new Uint32Array(COLUMNS * ROWS);
  for (const object of objects) {
    if (object.type === 'connector' && (object.fromId || object.toId)) continue;
    const column = Math.min(COLUMNS - 1, Math.max(0, Math.floor((object.x + object.w / 2 - left) * COLUMNS / bounds.width)));
    const row = Math.min(ROWS - 1, Math.max(0, Math.floor((object.y + object.h / 2 - top) * ROWS / bounds.height)));
    counts[row * COLUMNS + column] += 1;
  }
  const image = document.createElement('canvas');
  image.width = COLUMNS;
  image.height = ROWS;
  const context = image.getContext('2d');
  if (!context) return null;
  const pixels = context.createImageData(COLUMNS, ROWS);
  for (let index = 0; index < counts.length; index += 1) {
    if (!counts[index]) continue;
    const offset = index * 4;
    pixels.data[offset] = 0;
    pixels.data[offset + 1] = 99;
    pixels.data[offset + 2] = 94;
    pixels.data[offset + 3] = Math.min(221, Math.round(105 + 25 * Math.log2(counts[index])));
  }
  context.putImageData(pixels, 0, 0);
  return { bounds, image };
}

function project(view: MinimapViewport, content: MinimapViewport | undefined, width: number, height: number): Projector {
  const left = Math.min(view.x, content?.x ?? view.x);
  const top = Math.min(view.y, content?.y ?? view.y);
  const right = Math.max(view.x + view.width, content ? content.x + content.width : view.x + view.width);
  const bottom = Math.max(view.y + view.height, content ? content.y + content.height : view.y + view.height);
  const scale = Math.min(Math.max(1, width - 2 * PADDING) / (right - left), Math.max(1, height - 2 * PADDING) / (bottom - top));
  return { x: width / 2 - (left + right) * scale / 2, y: height / 2 - (top + bottom) * scale / 2, scale };
}

function worldAt(point: Point, projector: Projector): Point {
  return { x: (point.x - projector.x) / projector.scale, y: (point.y - projector.y) / projector.scale };
}

function pointAt(event: PointerEvent<HTMLDivElement>, canvas: HTMLCanvasElement): Point {
  const bounds = canvas.getBoundingClientRect();
  return { x: Math.min(bounds.width, Math.max(0, event.clientX - bounds.x)), y: Math.min(bounds.height, Math.max(0, event.clientY - bounds.y)) };
}

export default forwardRef<MinimapHandle, { objects: BoardObject[]; onNavigate: (point: Point) => void }>(function Minimap({ objects, onNavigate }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<MinimapViewport | null>(null);
  const density = useRef<Density | null>(null);
  const dimensions = useRef({ width: 0, height: 0, ratio: 1 });
  const drag = useRef<Drag | null>(null);
  const helpId = useId();

  function paint() {
    const context = canvas.current?.getContext('2d');
    const currentView = view.current;
    const { width, height, ratio } = dimensions.current;
    if (!context || !currentView || !width || !height) return;
    const background = density.current;
    const camera = drag.current?.projector ?? project(currentView, background?.bounds, width, height);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    if (background) {
      const { bounds, image } = background;
      context.imageSmoothingEnabled = false;
      context.drawImage(image, camera.x + bounds.x * camera.scale, camera.y + bounds.y * camera.scale, bounds.width * camera.scale, bounds.height * camera.scale);
    }
    const left = camera.x + currentView.x * camera.scale;
    const top = camera.y + currentView.y * camera.scale;
    const w = Math.max(3, currentView.width * camera.scale);
    const h = Math.max(3, currentView.height * camera.scale);
    context.fillStyle = '#00a39521';
    context.strokeStyle = '#2f66e8';
    context.lineWidth = 1.5;
    context.fillRect(left, top, w, h);
    context.strokeRect(left, top, w, h);
  }

  useImperativeHandle(ref, () => ({
    setViewport(next) {
      const before = view.current;
      if (before?.x === next.x && before.y === next.y && before.width === next.width && before.height === next.height) return;
      view.current = next;
      paint();
    },
  }), []);

  useEffect(() => {
    density.current = buildDensity(objects);
    paint();
  }, [objects]);

  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    const resize = () => {
      const width = surface.clientWidth;
      const height = surface.clientHeight;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      if (width === dimensions.current.width && height === dimensions.current.height && ratio === dimensions.current.ratio) return;
      dimensions.current = { width, height, ratio };
      surface.width = Math.round(width * ratio);
      surface.height = Math.round(height * ratio);
      paint();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(surface);
    resize();
    return () => observer.disconnect();
  }, []);

  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    const currentView = view.current;
    const surface = canvas.current;
    if (!surface || !currentView || drag.current || event.button !== 0) return;
    const { width, height } = dimensions.current;
    const projector = project(currentView, density.current?.bounds, width, height);
    const start = pointAt(event, surface);
    const point = worldAt(start, projector);
    const initial = center(currentView);
    const inside = point.x >= currentView.x && point.y >= currentView.y && point.x <= currentView.x + currentView.width && point.y <= currentView.y + currentView.height;
    const offset = inside ? { x: point.x - initial.x, y: point.y - initial.y } : { x: 0, y: 0 };
    drag.current = { id: event.pointerId, projector, offset, start, moved: false };
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    if (!inside) onNavigate(point);
  }

  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const action = drag.current;
    const surface = canvas.current;
    if (!action || !surface || event.pointerId !== action.id) return;
    const local = pointAt(event, surface);
    if (!action.moved && Math.hypot(local.x - action.start.x, local.y - action.start.y) < 3) return;
    action.moved = true;
    const target = worldAt(local, action.projector);
    onNavigate({ x: target.x - action.offset.x, y: target.y - action.offset.y });
  }

  function finishPointer(event: PointerEvent<HTMLDivElement>, save: boolean) {
    const action = drag.current;
    const surface = canvas.current;
    if (!action || !surface || event.pointerId !== action.id) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (save) {
      const target = worldAt(pointAt(event, surface), action.projector);
      onNavigate(action.moved ? { x: target.x - action.offset.x, y: target.y - action.offset.y } : target);
    }
    paint();
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    const currentView = view.current;
    if (!currentView || event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    if (key === 'Home') {
      event.preventDefault();
      onNavigate(density.current ? center(density.current.bounds) : { x: 0, y: 0 });
      return;
    }
    if (!['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(key)) return;
    event.preventDefault();
    const target = center(currentView);
    const step = event.shiftKey ? 0.5 : 0.2;
    if (key === 'ArrowLeft' || key === 'ArrowRight') target.x += currentView.width * step * (key === 'ArrowLeft' ? -1 : 1);
    else target.y += currentView.height * step * (key === 'ArrowUp' ? -1 : 1);
    onNavigate(target);
  }

  return (
    <div className="monapp-minimap" role="group" aria-label="Mini-carte du tableau" aria-describedby={helpId} tabIndex={0} data-testid="board-minimap"
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={event => finishPointer(event, true)}
      onPointerCancel={event => finishPointer(event, false)} onLostPointerCapture={event => finishPointer(event, false)} onKeyDown={keyDown}>
      <canvas ref={canvas} aria-hidden="true"/>
      <span id={helpId} className="monapp-minimap__help">Utilisez les flèches pour déplacer la vue, Maj pour accélérer et Début pour centrer le tableau.</span>
    </div>
  );
});
