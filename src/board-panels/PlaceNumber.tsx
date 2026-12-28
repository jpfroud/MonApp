import { useLayoutEffect, useRef } from 'react';

const shown = (value: number) => Math.round(value * 10) / 10;

/** Position ou taille, enregistrée en quittant le champ. Une valeur qui change ailleurs ne le remplace pas : il garde le clavier et ce qui y est tapé. */
export function PlaceNumber({ label, value, min, readOnly, save }: { label: string; value: number; min?: number; readOnly?: boolean; save: (value: number) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const last = useRef(String(shown(value)));
  useLayoutEffect(() => {
    const input = field.current!, next = String(shown(value));
    if (input.value === last.current || document.activeElement !== input) {
      const whole = document.activeElement === input && input.value !== next;
      input.value = next;
      if (whole) input.select();
    }
    last.current = next;
  }, [value]);
  return <input ref={field} aria-label={label} type="number" defaultValue={shown(value)} min={min} step="any" readOnly={readOnly} onBlur={event => {
    const next = event.target.valueAsNumber;
    if (Number.isFinite(next) && next !== shown(value)) save(next);
  }}/>;
}
