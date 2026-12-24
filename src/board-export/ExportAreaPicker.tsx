import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { BoardView } from '../model';
import type { PageArea } from '../pdf-page-tiles';
import { drawnArea, movedArea, smallestArea, worldArea, type SurfaceSize } from './export-area';
import '../board-cover-picker.css';
import './export-dialog.css';
import { t } from '../i18n/text.ts';

const steps: Record<string, [number, number]> = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] };

/** Cadre la partie du tableau à exporter : un rectangle libre tiré sur le canevas, ou les flèches. */
export default function ExportAreaPicker({ currentView, onSelect, onCancel, label = t('Partie du tableau à exporter') }: {
  /** Ce que désigne le cadre. */
  label?: string;
  currentView: () => BoardView; onSelect: (area: PageArea) => void; onCancel: () => void;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const size = useRef<SurfaceSize>({ width: 0, height: 0 });
  const drag = useRef<{ pointer: number; x: number; y: number; previous: PageArea | undefined } | null>(null);
  const [region, setRegion] = useState<PageArea>();

  useLayoutEffect(() => {
    const node = surface.current;
    if (!node) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = node;
      if (width === size.current.width && height === size.current.height) return;
      size.current = { width, height };
      drag.current = null;
      setRegion({ x: width * .15, y: height * .15, w: width * .7, h: height * .7 });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    const focus = requestAnimationFrame(() => node.focus({ preventScroll: true }));
    return () => { cancelAnimationFrame(focus); observer.disconnect(); };
  }, []);

  const usable = region !== undefined && region.w >= smallestArea && region.h >= smallestArea;
  const apply = () => { if (region && usable) onSelect(worldArea(region, size.current, currentView())); };
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current) return;
    drag.current = { pointer: event.pointerId, ...point(event), previous: region };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function update(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer === event.pointerId) setRegion(drawnArea(drag.current, point(event), size.current));
  }
  function end(event: PointerEvent<HTMLDivElement>, discard = false) {
    const active = drag.current;
    if (active?.pointer !== event.pointerId) return;
    drag.current = null;
    const next = drawnArea(active, point(event), size.current);
    // Un simple clic ne remplace pas le cadre par un point.
    setRegion(discard || next.w < smallestArea || next.h < smallestArea ? active.previous : next);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const step = steps[event.key];
    if (event.key === 'Escape') onCancel();
    else if (event.target !== surface.current) return;
    else if (event.key === 'Enter') apply();
    else if (step && region && !drag.current) setRegion(movedArea(region, step, event.shiftKey, size.current));
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return <section className="board-cover-picker export-area-picker" aria-label={label} onKeyDown={onKeyDown}>
    <div className="board-cover-picker-surface" ref={surface} tabIndex={0} role="group" aria-label={label === t('Partie du tableau à exporter') ? t('Cadre de la partie à exporter') : t('Cadre : {label}', { label })}
      aria-describedby="export-area-help" onPointerDown={begin} onPointerMove={update} onPointerUp={end}
      onPointerCancel={event => end(event, true)} onLostPointerCapture={event => end(event, true)}>
      {region && <div className="board-cover-selection" aria-hidden="true" style={{ left: region.x, top: region.y, width: region.w, height: region.h }}/>}
    </div>
    <div className="board-cover-picker-actions">
      <p id="export-area-help">{t('Tracez un rectangle. Les flèches le déplacent ; avec Maj, elles changent sa taille.')}</p>
      <button type="button" className="button button-secondary" onClick={onCancel}>{t('Annuler')}</button>
      <button type="button" className="button button-primary" disabled={!usable} onClick={apply}>{t('Garder ce cadre')}</button>
    </div>
  </section>;
}
