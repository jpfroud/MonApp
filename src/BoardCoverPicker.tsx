import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { coverRegion, coverWorldRegion } from './board-cover-region';
import './board-cover-picker.css';
import { t } from './i18n/text.ts';

type Position = { x: number; y: number };
type Region = Position & { w: number; h: number };
type Size = { width: number; height: number };
type View = Position & { zoom: number };

interface Props {
  currentView: () => View;
  onSelect: (region: Region) => void;
  onCancel: () => void;
}

const minimumWidth = 48;

function centeredRegion(size: Size) {
  const region = coverRegion({ x: 0, y: 0 }, { x: size.width * 0.82, y: size.height * 0.72 }, size);
  return region ? { ...region, x: (size.width - region.w) / 2, y: (size.height - region.h) / 2 } : undefined;
}

export default function BoardCoverPicker({ currentView, onSelect, onCancel }: Props) {
  const surface = useRef<HTMLDivElement>(null);
  const size = useRef<Size>({ width: 0, height: 0 });
  const drag = useRef<{ pointer: number; start: Position; previous: Region | undefined } | null>(null);
  const [region, setRegion] = useState<Region>();
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    const node = surface.current;
    if (!node) return;
    const measure = () => {
      const next = { width: node.clientWidth, height: node.clientHeight };
      if (next.width === size.current.width && next.height === size.current.height) return;
      size.current = next;
      const pointer = drag.current?.pointer;
      drag.current = null;
      if (pointer !== undefined && node.hasPointerCapture(pointer)) node.releasePointerCapture(pointer);
      setRegion(centeredRegion(next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    const focus = requestAnimationFrame(() => node.focus({ preventScroll: true }));
    return () => { cancelAnimationFrame(focus); observer.disconnect(); };
  }, []);

  function point(event: PointerEvent<HTMLDivElement>): Position {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  function apply() {
    if (!region || region.w < minimumWidth) return;
    try { onSelect(coverWorldRegion(region, size.current, currentView())); }
    catch { setError(t('La surface du tableau est indisponible.')); }
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    const { pointerId } = event;
    setError('');
    drag.current = { pointer: pointerId, start: point(event), previous: region };
    event.currentTarget.setPointerCapture(pointerId);
  }

  function update(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer !== event.pointerId) return;
    setRegion(coverRegion(drag.current.start, point(event), size.current));
  }

  function end(event: PointerEvent<HTMLDivElement>, discard = false) {
    const active = drag.current;
    if (!active || active.pointer !== event.pointerId) return;
    drag.current = null;
    const next = discard ? undefined : coverRegion(active.start, point(event), size.current);
    setRegion(next && next.w >= minimumWidth ? next : active.previous);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCancel(); return; }
    if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); apply(); return; }
    if (!region || drag.current) return;
    const { width, height } = size.current;
    if (['+', '=', '-'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      const maximum = Math.min(width, height * 16 / 9);
      const w = Math.min(maximum, Math.max(minimumWidth, region.w + (event.key === '-' ? -24 : 24)));
      const h = w * 9 / 16;
      setRegion({ x: Math.max(0, Math.min(width - w, region.x + (region.w - w) / 2)),
        y: Math.max(0, Math.min(height - h, region.y + (region.h - h) / 2)), w, h });
      return;
    }
    const movement = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] };
    if (Object.hasOwn(movement, event.key)) {
      event.preventDefault();
      event.stopPropagation();
      const [dx, dy] = movement[event.key as keyof typeof movement];
      setRegion({ ...region, x: Math.max(0, Math.min(width - region.w, region.x + dx)),
        y: Math.max(0, Math.min(height - region.h, region.y + dy)) });
    }
  }

  return <section className="board-cover-picker" aria-label={t('Sélection de la zone de couverture')}>
    <div className="board-cover-picker-surface" ref={surface} tabIndex={0} aria-label={t('Zone de sélection de la couverture')}
      aria-describedby="board-cover-picker-help" onKeyDown={onKeyDown}
      onPointerDown={begin} onPointerMove={update} onPointerUp={end}
      onPointerCancel={event => end(event, true)} onLostPointerCapture={event => end(event, true)}>
      {region && <div className="board-cover-selection" aria-hidden="true"
        style={{ left: region.x, top: region.y, width: region.w, height: region.h }}/>}
    </div>
    <div className="board-cover-picker-actions" onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCancel(); }
    }}>
      <p id="board-cover-picker-help">{t('Tracez un rectangle. Les flèches déplacent la zone et les touches + et − la redimensionnent.')}</p>
      <button type="button" className="button button-secondary" onClick={onCancel}>{t('Annuler')}</button>
      <button type="button" className="button button-primary" disabled={!region || region.w < minimumWidth} onClick={apply}>{t('Utiliser cette zone')}</button>
      {error && <span className="form-error" role="alert">{error}</span>}
    </div>
  </section>;
}
