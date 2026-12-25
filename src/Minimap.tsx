import { forwardRef, useEffect, useId, useImperativeHandle, useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { boardBackgrounds, defaultBoardBackground, type BoardBackground } from './board-background';
import type { BoardObject, Point } from './model';
import { drawMiniature, miniatureArea, type Area } from './minimap-drawing';
import { t } from './i18n/text.ts';

export type MinimapViewport = Area;
export type MinimapHandle = { setViewport: (view: MinimapViewport) => void };

type Limits = { x: number; y: number; w: number; h: number };
type Projector = Point & { scale: number };
/** Le contenu dessiné une fois, puis reposé à chaque mouvement de la vue. */
type Picture = { area: Area | undefined; image?: HTMLCanvasElement; /** Pixels de l’image par unité du tableau. */ scale: number };
type Drag = { id: number; projector: Projector; offset: Point; start: Point; moved: boolean };

const PADDING = 8;
/** Marge de l’image, pour les traits et les objets agrandis au bord. */
const BLEED = 3;
const REFRESH_TIME = 150;

function center(bounds: MinimapViewport): Point {
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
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

type MinimapProps = {
  objects: BoardObject[];
  /** Ce qui se pose par-dessus le canevas et le contenu des copies liées peuvent changer sans que les objets changent. */
  layers?: BoardObject[];
  copies?: ReadonlyMap<string, object>;
  /** Les objets tels qu’ils se voient, sans ceux que la vue ne peut pas atteindre. Lu au moment de dessiner. */
  shown: () => BoardObject[];
  background?: BoardBackground;
  /** Bords du tableau ou de la zone d’un groupe, s’il y en a. */
  limits?: Limits;
  /** Rien ne se voit au-delà de ces bords. */
  closed: boolean;
  onNavigate: (point: Point) => void;
};

export default forwardRef<MinimapHandle, MinimapProps>(function Minimap({ objects, layers, copies, shown, background = defaultBoardBackground, limits, closed, onNavigate }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<MinimapViewport | null>(null);
  const picture = useRef<Picture | null>(null);
  const scene = useRef({ objects, shown, background, limits, closed });
  const refresh = useRef({ timer: 0, at: 0, cost: 0, stale: false });
  const dimensions = useRef({ width: 0, height: 0, ratio: 1 });
  const drag = useRef<Drag | null>(null);
  const helpId = useId();

  function camera(area: Area | undefined): Projector | undefined {
    const { width, height } = dimensions.current;
    if (!view.current || !width || !height) return undefined;
    return drag.current?.projector ?? project(view.current, area, width, height);
  }

  /** Redessine le contenu, puis la carte. */
  function render() {
    const started = performance.now();
    const { objects, shown, background, limits, closed } = scene.current;
    const { ratio } = dimensions.current;
    window.clearTimeout(refresh.current.timer);
    refresh.current.timer = 0;
    const visible = shown();
    const area = miniatureArea(visible, limits, closed);
    const projector = camera(area);
    if (!projector) return;
    const scale = projector.scale * ratio;
    let image: HTMLCanvasElement | undefined;
    if (area) {
      image = picture.current?.image ?? document.createElement('canvas');
      image.width = Math.ceil(area.width * scale) + 2 * BLEED;
      image.height = Math.ceil(area.height * scale) + 2 * BLEED;
      const context = image.getContext('2d');
      context?.setTransform(scale, 0, 0, scale, BLEED - area.x * scale, BLEED - area.y * scale);
      if (context) drawMiniature(context, visible, projector.scale, background, objects);
    }
    picture.current = { area, image, scale };
    const at = performance.now();
    refresh.current = { timer: 0, at, cost: at - started, stale: false };
    paint();
  }

  /** Au plus un vingtième du temps, même quand quarante personnes déplacent des objets. */
  function scheduleRender() {
    const { timer, at, cost } = refresh.current;
    if (timer) return;
    refresh.current.timer = window.setTimeout(render, Math.max(0, at + Math.max(REFRESH_TIME, 20 * cost) - performance.now()));
  }

  function paint() {
    const context = canvas.current?.getContext('2d');
    const currentView = view.current;
    if (!context || !currentView) return;
    if (!picture.current) { render(); return; }
    const { area, image, scale } = picture.current;
    const projector = camera(area);
    if (!projector) return;
    const { width, height, ratio } = dimensions.current;
    const { background, limits } = scene.current;
    const paper = boardBackgrounds[background];
    const dark = 'ink' in paper;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.fillStyle = limits ? paper.grid : paper.surface;
    context.fillRect(0, 0, width, height);
    if (limits) {
      context.fillStyle = paper.surface;
      context.fillRect(projector.x + limits.x * projector.scale, projector.y + limits.y * projector.scale, limits.w * projector.scale, limits.h * projector.scale);
    }
    if (area && image) {
      // À l’échelle où elle a été dessinée, l’image tombe juste sur les pixels ; sinon elle s’étire le temps d’être refaite.
      const zoom = projector.scale / scale;
      const left = projector.x + area.x * projector.scale - BLEED * zoom;
      const top = projector.y + area.y * projector.scale - BLEED * zoom;
      context.drawImage(image, Math.round(left * ratio) / ratio, Math.round(top * ratio) / ratio, image.width * zoom, image.height * zoom);
    }
    const left = projector.x + currentView.x * projector.scale;
    const top = projector.y + currentView.y * projector.scale;
    const w = Math.max(6, currentView.width * projector.scale);
    const h = Math.max(6, currentView.height * projector.scale);
    context.beginPath();
    context.rect(0, 0, width, height);
    context.rect(left, top, w, h);
    context.fillStyle = dark ? '#0000004d' : '#2234451c';
    context.fill('evenodd');
    context.strokeStyle = dark ? '#9dbbff' : '#2f66e8';
    context.lineWidth = 1.5;
    context.strokeRect(left, top, w, h);
    if (refresh.current.stale || Math.abs(scale / (projector.scale * ratio) - 1) > 0.02) scheduleRender();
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
    scene.current = { objects, shown, background, limits, closed };
    if (!picture.current) return;
    refresh.current.stale = true;
    scheduleRender();
  }, [background, closed, copies, layers, limits, objects]);
  useEffect(() => () => window.clearTimeout(refresh.current.timer), []);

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
    const projector = camera(picture.current?.area);
    if (!projector) return;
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
      onNavigate(picture.current?.area ? center(picture.current.area) : { x: 0, y: 0 });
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
    <div className="canevif-minimap" role="group" aria-label={t('Mini-carte du tableau')} aria-describedby={helpId} tabIndex={0} data-testid="board-minimap"
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={event => finishPointer(event, true)}
      onPointerCancel={event => finishPointer(event, false)} onLostPointerCapture={event => finishPointer(event, false)} onKeyDown={keyDown}>
      <canvas ref={canvas} aria-hidden="true"/>
      <span id={helpId} className="canevif-minimap__help">{t('Utilisez les flèches pour déplacer la vue, Maj pour accélérer et Origine pour centrer le tableau.')}</span>
    </div>
  );
});
