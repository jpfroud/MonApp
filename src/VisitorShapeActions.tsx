import { useCallback, useId, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { objectBodyFill } from './canvas-object-style';
import type { BoardObject } from './model';
import SelectionColorSwatches from './SelectionColorSwatches';
import type { VisitorShapeColor } from './visitor-board-api';
import type { VisitorShapeTarget } from './use-visitor-notes';

const shapeColorNames = { fill: 'Remplissage', stroke: 'Contour' } as const;
const paletteNames = { fill: 'Palette de remplissage', stroke: 'Palette de contour' } as const;
const shapeColorFields = ['fill', 'stroke'] as const;

export default function VisitorShapeActions({ shape, target, disabled, group, chooseColor, requestFocus }: {
  shape: BoardObject;
  target?: VisitorShapeTarget;
  disabled: boolean;
  group: Ref<HTMLDivElement>;
  chooseColor: (target: VisitorShapeTarget, field: VisitorShapeColor, before: string | null, color: string) => boolean;
  requestFocus: (button: HTMLButtonElement) => void;
}) {
  const paletteId = useId();
  const palette = useRef<HTMLDivElement>(null);
  const triggers = useRef<Partial<Record<VisitorShapeColor, HTMLButtonElement | null>>>({});
  const wasOpen = useRef(false);
  const [panel, setPanel] = useState<{ field: VisitorShapeColor; before: string | null; target: VisitorShapeTarget }>();
  const [feedback, setFeedback] = useState('');
  const close = useCallback((field: VisitorShapeColor) => {
    const trigger = triggers.current[field];
    if (trigger) requestFocus(trigger);
    setPanel(undefined);
  }, [requestFocus]);

  useLayoutEffect(() => {
    if (!panel) { wasOpen.current = false; return; }
    if (disabled || target?.connectionEpoch !== panel.target.connectionEpoch) { close(panel.field); return; }
    const first = palette.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
      ?? palette.current?.querySelector<HTMLButtonElement>('button');
    if (first) {
      if (wasOpen.current) first.focus({ preventScroll: true });
      else requestFocus(first);
    }
    wasOpen.current = true;
  }, [panel, disabled, target?.connectionEpoch, close, requestFocus]);

  const explicitColor = panel && shape[panel.field]?.toLowerCase();
  return <div ref={group} className="selection-formatting visitor-shape-actions" role="group" aria-label="Actions de la forme"
    onKeyDown={event => {
      if (event.key !== 'Escape' || !panel) return;
      event.preventDefault();
      event.stopPropagation();
      close(panel.field);
    }}>
    {shapeColorFields.map(field => {
      const open = panel?.field === field;
      const preview = field === 'fill' ? objectBodyFill(shape) : shape.stroke ?? shape.color ?? '#8065e9';
      return <button key={field} ref={element => { triggers.current[field] = element; }} type="button"
        className="visitor-shape-actions__trigger" aria-expanded={open} aria-controls={open ? paletteId : undefined} disabled={disabled}
        onClick={() => {
          if (open) close(field);
          else if (target) {
            setFeedback('');
            setPanel({ field, target, before: shape[field] ?? null });
          }
        }}>
        <span className="visitor-shape-actions__color" style={field === 'fill' ? { backgroundColor: preview } : { borderColor: preview }}
          aria-hidden="true"/>
        {shapeColorNames[field]}
      </button>;
    })}
    {panel && <div ref={palette} id={paletteId} className="visitor-shape-actions__palette" role="group" aria-label={paletteNames[panel.field]}>
      <SelectionColorSwatches activeColor={explicitColor ?? ''} disabled={disabled} onChoose={color => {
        if (chooseColor(panel.target, panel.field, panel.before, color)) close(panel.field);
        else setFeedback('La couleur a changé. Fermez puis rouvrez la palette.');
      }}/>
      {feedback && <p className="form-error" role="alert">{feedback}</p>}
    </div>}
  </div>;
}
