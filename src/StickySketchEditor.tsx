import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { stickySketchLimits, type SketchPoint, type StickySketch } from '../server/sticky-sketch.mjs';
import { objectBodyFill } from './canvas-object-style';
import type { BoardObject } from './model';
import { roundedSticky } from './sticky-appearance';
import { appendStickySketchPoint, boundSketchPoint, eraseStickySketchStroke, stickySketchInk } from './sticky-sketch';
import { t } from './i18n/text.ts';

const { coordinate } = stickySketchLimits;
const middle = coordinate / 2;

export function StickySketchEditor({ note, save, close, left, touched }: {
  note: BoardObject;
  save: (draft: StickySketch | null) => Promise<string | undefined>;
  close: () => void;
  /** Dernier état du croquis, trait en cours compris, quand l’éditeur disparaît. */
  left: (strokes: StickySketch) => void;
  touched: () => void;
}) {
  const [sketch, setSketch] = useState<StickySketch>(note.stickySketch ?? []);
  const [tool, setTool] = useState<'pencil' | 'eraser'>('pencil');
  const [workingStroke, setWorkingStroke] = useState<SketchPoint[]>([]);
  const [cursor, setCursor] = useState<SketchPoint>([middle, middle]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(false);
  const pointer = useRef<number | null>(null);
  const keyboard = useRef(false);
  const stroke = useRef<SketchPoint[]>([]);
  const instructions = useId();
  const clip = useId();
  const round = roundedSticky(note);
  const changed = JSON.stringify(sketch) !== JSON.stringify(note.stickySketch ?? []);
  const last = useRef({ sketch, left });
  useLayoutEffect(() => { last.current = { sketch, left }; });
  useLayoutEffect(() => { if (changed || workingStroke.length) touched(); });
  useLayoutEffect(() => () => {
    const { sketch, left } = last.current;
    left(stroke.current.length ? [...sketch, stroke.current] : sketch);
  }, []);

  function draw(point: SketchPoint) {
    const next = appendStickySketchPoint(sketch, stroke.current, point);
    if (!next) {
      setLimit(true);
      return;
    }
    if (next === stroke.current) return;
    stroke.current = next;
    setWorkingStroke(next);
  }

  function finish(keep: boolean) {
    const points = stroke.current;
    stroke.current = [];
    setWorkingStroke([]);
    if (keep && points.length) setSketch(current => [...current, points]);
  }

  function erase(point: SketchPoint) {
    setSketch(current => eraseStickySketchStroke(current, point));
    setLimit(false);
  }

  function pointerPoint(event: PointerEvent<SVGSVGElement>): SketchPoint {
    const bounds = event.currentTarget.getBoundingClientRect();
    return boundSketchPoint((event.clientX - bounds.left) / bounds.width * coordinate,
      (event.clientY - bounds.top) / bounds.height * coordinate, round);
  }

  function endPointer(event: PointerEvent<SVGSVGElement>, commit: boolean) {
    if (pointer.current !== event.pointerId) return;
    pointer.current = null;
    finish(commit);
  }

  function keyboardDraw(event: KeyboardEvent<SVGSVGElement>) {
    if (saving || pointer.current !== null || event.ctrlKey || event.metaKey || event.altKey) return;
    const step = event.shiftKey ? 100 : 25;
    const distance = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (distance) {
      event.preventDefault();
      const next = boundSketchPoint(cursor[0] + distance[0], cursor[1] + distance[1], round);
      setCursor(next);
      if (keyboard.current) draw(next);
    } else if (event.key === ' ' && !event.repeat) {
      event.preventDefault();
      if (tool === 'eraser') erase(cursor);
      else if (keyboard.current) {
        keyboard.current = false;
        finish(true);
      } else {
        keyboard.current = true;
        draw(cursor);
      }
    }
  }

  async function submit() {
    if (!changed || saving || workingStroke.length) return;
    setError('');
    setSaving(true);
    const rejection = await save(sketch.length ? sketch : null);
    if (rejection) {
      setError(rejection);
      setSaving(false);
    } else close();
  }

  function chooseTool(next: typeof tool) {
    keyboard.current = false;
    pointer.current = null;
    finish(false);
    setTool(next);
  }

  const drawStroke = (points: SketchPoint[], index: number) => points.length === 1
    ? <circle key={index} cx={points[0][0]} cy={points[0][1]} r="9" fill={stickySketchInk}/>
    : <polyline key={index} points={points.map(point => point.join(',')).join(' ')} stroke={stickySketchInk}
      strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" fill="none"/>;

  return <div className="sticky-sketch-editor" aria-busy={saving}>
    <div role="group" aria-label={t('Outils du croquis')} className="dialog-actions">
      <button type="button" className="button button-secondary" aria-pressed={tool === 'pencil'} disabled={saving} onClick={() => chooseTool('pencil')}>{t('Crayon')}</button>
      <button type="button" className="button button-secondary" aria-pressed={tool === 'eraser'} disabled={saving} onClick={() => chooseTool('eraser')}>{t('Gomme')}</button>
    </div>
    <svg className="sticky-sketch-editor__surface" data-tool={tool} viewBox={`0 0 ${coordinate} ${coordinate}`} preserveAspectRatio="none"
      style={{ aspectRatio: Math.max(0.65, Math.min(1.7, note.w / Math.max(1, note.h))) }}
      role="group" tabIndex={0} aria-label={t('Surface du croquis')} aria-describedby={instructions}
      onKeyDown={keyboardDraw}
      onBlur={() => { if (keyboard.current) { keyboard.current = false; finish(false); } }}
      onPointerDown={event => {
        if (saving || !event.isPrimary || event.button !== 0 || pointer.current !== null) return;
        keyboard.current = false;
        finish(false);
        pointer.current = event.pointerId;
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* leave and cancel still discard the draft */ }
        if (tool === 'eraser') erase(pointerPoint(event));
        else draw(pointerPoint(event));
      }}
      onPointerMove={event => {
        if (pointer.current !== event.pointerId) return;
        if (tool === 'eraser') erase(pointerPoint(event));
        else draw(pointerPoint(event));
      }}
      onPointerUp={event => { if (pointer.current === event.pointerId && tool === 'pencil') draw(pointerPoint(event)); endPointer(event, true); }}
      onPointerLeave={event => { if (!event.currentTarget.hasPointerCapture(event.pointerId)) endPointer(event, false); }}
      onPointerCancel={event => endPointer(event, false)} onLostPointerCapture={event => endPointer(event, false)}>
      <defs><clipPath id={clip}>{round ? <circle cx={middle} cy={middle} r={middle}/> : <rect width={coordinate} height={coordinate} rx="30"/>}</clipPath></defs>
      <g clipPath={`url(#${clip})`}>
        <rect width={coordinate} height={coordinate} fill={objectBodyFill(note)}/>
        {sketch.map(drawStroke)}
        {workingStroke.length > 0 && drawStroke(workingStroke, sketch.length)}
        <circle className="sticky-sketch-editor__cursor" cx={cursor[0]} cy={cursor[1]} r="20" fill="none" stroke={stickySketchInk} strokeWidth="6"/>
      </g>
    </svg>
    <p id={instructions} className="field-hint">{t('Les flèches déplacent le curseur. Espace commence ou termine un trait, ou efface avec la gomme.')}</p>
    {limit && <p role="status" className="field-hint">{t('Le croquis a atteint sa limite. Vous pouvez retirer un trait pour continuer.')}</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="dialog-actions">
      <button type="button" className="button button-secondary" disabled={saving} onClick={close}>{t('Annuler')}</button>
      <button type="button" className="button button-primary" disabled={saving || !changed || workingStroke.length > 0}
        onClick={() => void submit()}>{t('Enregistrer le croquis')}</button>
    </div>
  </div>;
}
