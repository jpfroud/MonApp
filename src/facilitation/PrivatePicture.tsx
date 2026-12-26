import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { connectionGeometry } from '../connection-line';
import type { BoardPaper } from '../board-background';
import type { BoardObject } from '../model';

/** Dessin du canevas, prêté aux objets privés : ils ont ainsi le même aspect avant et après la révélation. */
export type PrivateDrawing = {
  paint: (context: CanvasRenderingContext2D, object: BoardObject, options: { zoom: number; paper?: BoardPaper; editing: boolean; picture?: HTMLImageElement }) => void;
  /** Champ de saisie d’un texte ou d’une forme, dans le repère de l’objet. */
  editorStyle: (object: BoardObject, text: string, paper?: BoardPaper) => CSSProperties;
  textHeight: (object: BoardObject) => number;
};

const largestSide = 4096;
/** Le contour, une pointe de flèche ou un nom sous un symbole dépassent de la boîte. */
const marginOf = ({ type, strokeWidth = 2.5 }: BoardObject) => type === 'text' ? 4 : type === 'pen' ? strokeWidth + 2 : strokeWidth * 2 + 40;

/** Une image inclinée dépasse aussi de son cadre. */
const turnedMargin = ({ w, h, turned }: BoardObject) => turned ? Math.ceil((Math.hypot(w, h) - Math.min(w, h)) / 2) : 0;

/** Image décodée, ou rien tant qu’elle ne l’est pas. */
function usePicture(url?: string) {
  const [picture, setPicture] = useState<HTMLImageElement>();
  useEffect(() => {
    setPicture(undefined);
    if (!url) return;
    let current = true;
    const image = new Image();
    image.onload = () => { if (current) setPicture(image); };
    image.src = url;
    return () => { current = false; };
  }, [url]);
  return picture;
}

/** Zoom arrondi au double supérieur : un dessin reste net sans se refaire à chaque cran de molette. */
export function useWorldZoom(layer: RefObject<HTMLElement | null>) {
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const world = layer.current?.parentElement;
    if (!world) return;
    const read = () => setZoom(2 ** Math.min(3, Math.max(-3, Math.ceil(Math.log2(Number(world.style.getPropertyValue('--canvas-zoom')) || 1)))));
    read();
    const observer = new MutationObserver(read);
    observer.observe(world, { attributes: true, attributeFilter: ['style'] });
    return () => observer.disconnect();
  }, [layer]);
  return zoom;
}

export default function PrivatePicture({ object, drawing, zoom, paper: { surface = '', ink } = {}, editing }: { object: BoardObject; drawing: PrivateDrawing; zoom: number; paper?: Partial<BoardPaper>; editing: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [fonts, setFonts] = useState(0);
  useEffect(() => {
    let current = true;
    void document.fonts.ready.then(() => { if (current) setFonts(1); });
    return () => { current = false; };
  }, []);
  const { url, ...drawn } = object;
  const picture = usePicture(url);
  const margin = marginOf(object) + turnedMargin(object);
  const width = object.w + margin * 2, height = object.h + margin * 2;
  // La place ne change pas le dessin : déplacer l’objet ne le repeint pas.
  const look = JSON.stringify({ ...drawn, x: 0, y: 0 });
  useLayoutEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    const scale = Math.min(zoom * window.devicePixelRatio, largestSide / Math.max(width, height));
    context.canvas.width = Math.max(1, Math.ceil(width * scale));
    context.canvas.height = Math.max(1, Math.ceil(height * scale));
    context.setTransform(scale, 0, 0, scale, margin * scale, margin * scale);
    drawing.paint(context, { ...JSON.parse(look) as BoardObject, ...(url && { url }) }, { picture, zoom, paper: surface ? { surface, ink } : undefined, editing });
  }, [look, url, picture, drawing, zoom, surface, ink, editing, margin, width, height, fonts]);
  return <canvas ref={canvas} className="private-note__picture" aria-hidden="true" data-private-picture={url && (picture ? 'ready' : 'loading')} style={{ left: -margin, top: -margin, width, height }}/>;
}

/** Surface cliquable d’un trait ou d’un dessin : la ligne elle-même, élargie pour le doigt, et non toute sa boîte. */
export function PrivateHitArea({ object }: { object: BoardObject }) {
  const placed = { ...object, x: 0, y: 0 };
  let path: string;
  if (object.type === 'pen') path = (object.points ?? []).map(({ x, y }, index) => `${index ? 'L' : 'M'}${x} ${y}`).join('');
  else {
    const { kind, points } = connectionGeometry(placed, new Map()).path;
    path = kind === 'polyline' ? points.map(({ x, y }, index) => `${index ? 'L' : 'M'}${x} ${y}`).join('')
      : `M${points[0].x} ${points[0].y}C${points.slice(1).map(({ x, y }) => `${x} ${y}`).join(' ')}`;
  }
  return <svg className="private-note__hit" aria-hidden="true" width="1" height="1"><path d={path} style={{ '--stroke': `${object.strokeWidth ?? 2.5}px` } as CSSProperties}/></svg>;
}
