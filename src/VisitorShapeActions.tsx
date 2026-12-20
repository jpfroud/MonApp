import { useCallback, useId, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { canonicalFillColor, objectBodyFill } from './canvas-object-style';
import type { BoardObject } from './model';
import { VisitorColorPalette } from './SelectionColorSwatches';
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
  const triggers = useRef<Partial<Record<VisitorShapeColor, HTMLButtonElement | null>>>({});
  const [panel, setPanel] = useState<{ field: VisitorShapeColor; before: string | null; sampleColor: string; target: VisitorShapeTarget }>();
  const [feedback, setFeedback] = useState('');
  const close = useCallback((field: VisitorShapeColor) => {
    const trigger = triggers.current[field];
    if (trigger) requestFocus(trigger);
    setPanel(undefined);
  }, [requestFocus]);

  useLayoutEffect(() => {
    if (panel && (disabled || target?.connectionEpoch !== panel.target.connectionEpoch)) close(panel.field);
  }, [panel, disabled, target?.connectionEpoch, close]);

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
            setPanel({ field, target, before: shape[field] ?? null, sampleColor: canonicalFillColor(preview) });
          }
        }}>
        <span className="visitor-shape-actions__color" style={field === 'fill' ? { backgroundColor: preview } : { borderColor: preview }}
          aria-hidden="true"/>
        {shapeColorNames[field]}
      </button>;
    })}
    {panel && <VisitorColorPalette key={panel.field} id={paletteId} title={paletteNames[panel.field]}
      activeColor={panel.before ? canonicalFillColor(panel.before) : ''} sampleColor={panel.sampleColor} disabled={disabled}
      requestFocus={requestFocus} close={() => close(panel.field)} feedback={feedback} choose={color => {
        if (chooseColor(panel.target, panel.field, panel.before, color)) close(panel.field);
        else setFeedback('La couleur a changé. Fermez puis rouvrez la palette.');
      }}/>}
  </div>;
}
