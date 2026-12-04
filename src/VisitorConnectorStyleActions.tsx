import { useId, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { connectionStyle } from './connection-line';
import type { BoardObject } from './model';
import type { VisitorConnectorField, VisitorConnectorFieldValue } from './visitor-board-api';

const arrows = [['none', 'Aucune'], ['arrow', 'Flèche']] as const;
const choices = [
  { field: 'lineRoute', label: 'Trajet', options: [['straight', 'Direct'], ['elbow', 'À angle droit'], ['curve', 'Courbe']] },
  { field: 'linePattern', label: 'Trait', options: [['solid', 'Continu'], ['dashed', 'Tirets'], ['dotted', 'Pointillé']] },
  { field: 'lineStartArrow', label: 'Flèche au départ', options: arrows },
  { field: 'lineEndArrow', label: 'Flèche à l’arrivée', options: arrows },
] as const;

export default function VisitorConnectorStyleActions({ connector, group, editLabel, change, requestFocus }: {
  connector: BoardObject;
  group: Ref<HTMLDivElement>;
  editLabel: () => void;
  change: (field: VisitorConnectorField, before: VisitorConnectorFieldValue, value: VisitorConnectorFieldValue) => boolean;
  requestFocus: (button: HTMLButtonElement) => void;
}) {
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLSelectElement>(null);
  const colorInput = useRef<HTMLInputElement>(null);
  const colorBefore = useRef<string | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [colorDraft, setColorDraft] = useState<string>();
  const [widthDraft, setWidthDraft] = useState<{ value: string; before: number | null }>();
  const [feedback, setFeedback] = useState('');
  const style = connectionStyle(connector);
  const color = connector.stroke ?? connector.color ?? '#8065e9';
  const pickerColor = /^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/iu.test(color) ? color.slice(0, 7) : '#8065e9';

  function choose(field: VisitorConnectorField, before: VisitorConnectorFieldValue, value: VisitorConnectorFieldValue) {
    setFeedback(change(field, before, value) ? '' : 'Ce réglage a changé. Vérifiez la valeur actuelle.');
  }

  useLayoutEffect(() => {
    if (open) first.current?.focus({ preventScroll: true });
  }, [open]);

  useLayoutEffect(() => {
    const input = colorInput.current;
    if (!input) return;
    // The native change event is raised when the palette is confirmed.
    const applyColor = () => {
      const before = colorBefore.current === undefined ? connector.stroke ?? null : colorBefore.current;
      colorBefore.current = undefined;
      setColorDraft(undefined);
      setFeedback(change('stroke', before, input.value) ? '' : 'Ce réglage a changé. Vérifiez la valeur actuelle.');
    };
    input.addEventListener('change', applyColor);
    return () => input.removeEventListener('change', applyColor);
  }, [change, connector.stroke, open]);

  function close() {
    setOpen(false);
    setColorDraft(undefined);
    setWidthDraft(undefined);
    setFeedback('');
    colorBefore.current = undefined;
    if (trigger.current) requestFocus(trigger.current);
  }

  function finishWidth() {
    if (!widthDraft) return;
    setWidthDraft(undefined);
    const value = Number(widthDraft.value);
    if (!widthDraft.value || !Number.isFinite(value) || value < 0 || value > 32) {
      setFeedback('Saisissez une épaisseur entre 0 et 32.');
      return;
    }
    choose('strokeWidth', widthDraft.before, value);
  }

  return <div ref={group} className="selection-formatting visitor-connector-actions"
    role="group" aria-label="Actions du connecteur"
    onKeyDown={event => {
      if (event.key !== 'Escape' || !open) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }}>
    <button type="button" className="visitor-connector-actions__trigger" onClick={editLabel}>Modifier le libellé</button>
    <button ref={trigger} type="button" className="visitor-connector-actions__trigger"
      aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => open ? close() : setOpen(true)}>
      Apparence du connecteur
    </button>
    {open && <div id={panelId} className="visitor-connector-actions__panel" role="group" aria-label="Réglages du connecteur">
      {choices.map(({ field, label, options }, index) => <label key={field}>{label}
        <select ref={index === 0 ? first : undefined} value={style[field]}
          onChange={event => choose(field, connector[field] ?? null, event.currentTarget.value)}>
          {options.map(([value, name]) => <option value={value} key={value}>{name}</option>)}
        </select>
      </label>)}
      <label>Couleur du trait
        <input ref={colorInput} type="color" value={colorDraft ?? pickerColor}
          onClick={() => { colorBefore.current = connector.stroke ?? null; }}
          onInput={event => {
            if (colorBefore.current === undefined) colorBefore.current = connector.stroke ?? null;
            setColorDraft(event.currentTarget.value);
          }}
          onBlur={() => setColorDraft(undefined)}/>
      </label>
      <label>Épaisseur du trait
        <input type="number" step={0.1} min={0} max={32} inputMode="decimal" value={widthDraft?.value ?? connector.strokeWidth ?? 2.5}
          onChange={event => {
            setWidthDraft({ value: event.currentTarget.value, before: widthDraft ? widthDraft.before : connector.strokeWidth ?? null });
          }}
          onBlur={finishWidth}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            finishWidth();
          }}/>
      </label>
      {feedback && <p className="form-error" role="alert">{feedback}</p>}
    </div>}
  </div>;
}
