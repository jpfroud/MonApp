import { Bold, Check, Italic, Strikethrough, Underline } from 'lucide-react';
import { useId, useState, type CSSProperties, type PointerEvent } from 'react';
import type { BoardLabelTextFormat, BoardRichTextFamily } from '../server/board-rich-text.mjs';
import { applyBoardRichTextSelectionStyle, type BoardRichTextSelectionPatch } from './board-rich-text-selection';
import './board-rich-text-fonts.css';
import './board-rich-text-editor.css';

type TextSelection = { start: number; end: number };
type Marks = Pick<BoardRichTextSelectionPatch, 'bold' | 'italic' | 'underline' | 'strikethrough'>;
type FormatControl = keyof Marks | 'family';
type BaseMarks = { bold?: boolean; italic?: boolean };

const markControls = [
  { key: 'bold', label: 'Gras', Icon: Bold },
  { key: 'italic', label: 'Italique', Icon: Italic },
  { key: 'underline', label: 'Souligner', Icon: Underline },
  { key: 'strikethrough', label: 'Barrer', Icon: Strikethrough },
] as const;

const families: { value: BoardRichTextFamily; label: string }[] = [
  { value: 'sans', label: 'Sans sérif' },
  { value: 'serif', label: 'Sérif' },
  { value: 'mono', label: 'Monospace' },
];

function inherited(format: BoardLabelTextFormat | null, base: BaseMarks, control: FormatControl) {
  if (control === 'bold' || control === 'italic') return base[control] ?? false;
  return format?.label.defaults?.[control] ?? (control === 'family' ? '' : false);
}

function selectedValue(format: BoardLabelTextFormat | null, base: BaseMarks, selection: TextSelection | undefined,
  control: FormatControl) {
  const normal = inherited(format, base, control);
  if (!selection || selection.start >= selection.end) return normal;
  let value: string | boolean | undefined;
  let end = selection.start;
  for (const run of format?.label.runs ?? []) {
    if (run.end <= end) continue;
    if (run.start >= selection.end) break;
    if (run.start > end) {
      if (value !== undefined && value !== normal) return 'mixed';
      value = normal;
    }
    const marked = run[control] ?? normal;
    if (value !== undefined && value !== marked) return 'mixed';
    value = marked;
    end = run.end;
    if (end >= selection.end) break;
  }
  return end < selection.end && value !== undefined && value !== normal ? 'mixed' : value ?? normal;
}

function keepTextFocus(event: PointerEvent<HTMLButtonElement>) {
  if (event.button === 0 && event.pointerType === 'mouse') event.preventDefault();
}

export function BoardRichTextToolbar({ selection, text, format, disabled, style, baseMarks = {}, onChange, onFinish }: {
  selection?: TextSelection;
  text: string;
  format: BoardLabelTextFormat | null;
  disabled?: boolean;
  style?: CSSProperties;
  baseMarks?: BaseMarks;
  onChange: (format: BoardLabelTextFormat | null) => void;
  onFinish: () => void;
}) {
  const feedbackId = useId();
  const [feedback, setFeedback] = useState('');
  const available = !disabled && !!selection && selection.start < selection.end;
  const family = selectedValue(format, baseMarks, selection, 'family');

  function apply(patch: BoardRichTextSelectionPatch) {
    if (!available || !selection) return;
    const result = applyBoardRichTextSelectionStyle(text, format, selection, patch);
    if (!result.ok) {
      setFeedback(result.reason === 'invalid-selection' ? 'Sélectionnez des caractères entiers.' : 'Cette mise en forme dépasse les limites du texte.');
      return;
    }
    setFeedback('');
    onChange(result.format);
  }

  return <div className="monapp-rich-text-toolbar" role="group" aria-label="Mise en forme du texte"
    style={style} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}
    aria-describedby={feedback ? feedbackId : undefined}>
    <select aria-label="Police" title="Police" disabled={!available}
      value={families.some(item => item.value === family) ? String(family) : ''}
      onChange={event => apply({ family: families.find(item => item.value === event.target.value)?.value ?? null })}>
      <option value="">Police</option>
      {families.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
    </select>
    <div className="monapp-rich-text-toolbar__marks">
      {markControls.map(({ key, label, Icon }) => {
        const state = selectedValue(format, baseMarks, selection, key);
        return <button key={key} type="button" title={label} aria-label={label} disabled={!available}
          aria-pressed={state === 'mixed' ? 'mixed' : state === true} onPointerDown={keepTextFocus}
          onClick={() => apply({ [key]: state !== true })}>
          <Icon aria-hidden="true" />
        </button>;
      })}
    </div>
    <button className="monapp-rich-text-toolbar__finish" type="button" disabled={disabled} onPointerDown={keepTextFocus} onClick={onFinish}>
      <Check aria-hidden="true" />
      <span>Terminer</span>
    </button>
    <span className="sr-only" role="status" id={feedbackId}>{feedback}</span>
  </div>;
}
