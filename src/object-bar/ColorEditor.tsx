import { percentText } from '../percent.ts';
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { t } from '../i18n/text.ts';

type Hsv = { h: number; s: number; v: number };

function toHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map(offset => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  const h = !delta ? 0 : max === r ? ((g - b) / delta + 6) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { h: h * 60, s: max ? delta / max : 0, v: max };
}

function toHex({ h, s, v }: Hsv) {
  const channel = (offset: number) => {
    const k = (offset + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0');
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

export function normalizedHex(draft: string) {
  const hex = draft.trim().toLowerCase().replace(/^#/, '');
  if (/^[0-9a-f]{6}$/.test(hex)) return `#${hex}`;
  return /^[0-9a-f]{3}$/.test(hex) ? `#${hex.replace(/./g, digit => digit + digit)}` : '';
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));

/** Choix libre d’une couleur : nuancier, teinte et code hexadécimal. */
export default function ColorEditor({ initial, title, action, busy = false, refused, notice, submit, cancel }: {
  initial: string;
  title: string;
  action: string;
  busy?: boolean;
  /** Motif d’indisponibilité de la couleur saisie. */
  refused?: (value: string) => string | undefined;
  notice?: string;
  /** `current` dit, après une attente, si la même couleur est toujours proposée dans cette saisie. */
  submit: (value: string, current: () => boolean) => void;
  cancel: () => void;
}) {
  const id = useId();
  const start = normalizedHex(initial) || '#2f66e8';
  const [color, setColor] = useState<Hsv>(() => toHsv(start));
  const [draft, setDraft] = useState(start);
  const field = useRef<HTMLInputElement>(null);
  const value = normalizedHex(draft);
  const proposed = useRef<string | undefined>(undefined);
  useEffect(() => { proposed.current = value; }, [value]);
  useEffect(() => () => { proposed.current = undefined; }, []);
  const refusal = value ? refused?.(value) : undefined;

  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, []);

  function pick(next: Hsv) {
    setColor(next);
    setDraft(toHex(next));
  }

  function pickAt(event: ReactPointerEvent<HTMLDivElement>) {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    pick({ ...color, s: clamp((event.clientX - left) / width), v: 1 - clamp((event.clientY - top) / height) });
  }

  function nudge(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 0.1 : 0.01;
    const s = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0;
    const v = event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0;
    if (!s && !v) return;
    event.preventDefault();
    pick({ ...color, s: clamp(color.s + s), v: clamp(color.v + v) });
  }

  const percent = (part: number) => percentText(Math.round(part * 100));
  return <form className="color-editor" data-panel-step aria-label={title} style={{ '--editor-hue': `hsl(${color.h} 100% 50%)`, '--editor-color': toHex(color) } as CSSProperties}
    onSubmit={event => {
      event.preventDefault();
      if (value && !busy && !refusal) submit(value, () => proposed.current === value);
    }}
    onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }}>
    <strong>{title}</strong>
    <div className="color-editor__shade" role="slider" tabIndex={0} aria-label={t('Saturation et luminosité')} aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={Math.round(color.s * 100)} aria-valuetext={t('Saturation {saturation}, luminosité {brightness}', { saturation: percent(color.s), brightness: percent(color.v) })}
      onKeyDown={nudge} onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pickAt(event);
      }} onPointerMove={event => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) pickAt(event);
      }}><i style={{ left: `${color.s * 100}%`, top: `${(1 - color.v) * 100}%` }}/></div>
    <input className="color-editor__hue" type="range" min={0} max={359} step={1} value={Math.round(color.h) % 360} aria-label={t('Teinte')}
      onChange={event => pick({ ...color, h: event.currentTarget.valueAsNumber })}/>
    <div className="color-editor__code">
      <span aria-hidden="true"/>
      <label htmlFor={id}>{t('Hexadécimal')}</label>
      <input ref={field} id={id} value={draft} maxLength={16} placeholder="#112233" spellCheck={false} autoComplete="off"
        aria-invalid={Boolean(draft && !value)} onChange={event => {
          setDraft(event.currentTarget.value);
          const next = normalizedHex(event.currentTarget.value);
          if (next) setColor(current => {
            const parsed = toHsv(next);
            return parsed.s === 0 ? { ...parsed, h: current.h } : parsed;
          });
        }}/>
    </div>
    {(refusal || notice) && <p role="status">{refusal || notice}</p>}
    <div className="color-editor__actions">
      <button type="button" className="button button-secondary" onClick={cancel}>{t('Annuler')}</button>
      <button type="submit" className="button button-primary" disabled={!value || busy || Boolean(refusal)}>{action}</button>
    </div>
  </form>;
}
