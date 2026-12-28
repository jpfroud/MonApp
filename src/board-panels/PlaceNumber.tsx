import { useLayoutEffect, useRef } from 'react';

const shown = (value: number) => Math.round(value * 10) / 10;

/** Position ou taille, enregistrée en quittant le champ. Une valeur qui change ailleurs ne le remplace pas : il garde le clavier et ce qui y est tapé. */
export function PlaceNumber({ label, value, min, readOnly, save }: { label: string; value: number; min?: number; readOnly?: boolean; save: (value: number) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const last = useRef(String(shown(value)));
  /** Demandée par Entrée, en attente de l’objet. */
  const sent = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const input = field.current!, next = String(shown(value));
    if (input.value === last.current || document.activeElement !== input) {
      const whole = document.activeElement === input && input.value !== next;
      input.value = next;
      if (whole) input.select();
    }
    last.current = next;
    sent.current = undefined;
  }, [value]);
  /** Une valeur impossible ne reste pas affichée : le champ reprend celle de l’objet. */
  function write(input: HTMLInputElement) {
    const next = input.valueAsNumber;
    if (readOnly || !Number.isFinite(next) || min !== undefined && next < min) input.value = String(shown(value));
    else if (next !== shown(value)) { sent.current = input.value; save(next); }
  }
  return <input ref={field} aria-label={label} type="number" defaultValue={shown(value)} min={min} step="any" readOnly={readOnly} onBlur={event => {
      // Demandée par Entrée et toujours pas prise : refusée. Le champ rend la vraie valeur.
      if (event.currentTarget.value === sent.current) { event.currentTarget.value = String(shown(value)); sent.current = undefined; }
      else write(event.currentTarget);
    }}
    onKeyDown={event => {
      if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
      event.preventDefault();
      write(event.currentTarget);
      event.currentTarget.select();
    }}/>;
}
