import { useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { BoardObject } from './model';
import { stickyBorderEnabled, stickyFormat, stickyFormatPatch, stickySize,
  type StickyAppearancePatch, type StickyFormat, type StickySize } from './sticky-appearance';

const formats: [StickyFormat, string][] = [['rectangle', 'Rectangle'], ['square', 'Carré'], ['round', 'Rond']];
const sizes: [StickySize, string][] = [['small', 'Petit'], ['medium', 'Moyen'], ['large', 'Grand'], ['original', 'Dimensions d’origine']];

export function StickyAppearance({ note, gridManaged, icon, change }: {
  note: BoardObject;
  gridManaged: boolean;
  icon: ReactNode;
  change: (patch: StickyAppearancePatch) => void;
}) {
  const controls = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const press = useRef<{ pointerId: number; button: HTMLButtonElement; run: () => void } | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const currentFormat = stickyFormat(note);
  const border = stickyBorderEnabled(note);

  function activate(run: () => void): ButtonHTMLAttributes<HTMLButtonElement> {
    // WebKit can blur a button between pointerdown and its valid native click.
    return {
      onPointerDown(event) {
        if (event.isPrimary && event.button === 0) press.current = { pointerId: event.pointerId, button: event.currentTarget, run };
      },
      onPointerCancel(event) {
        if (press.current?.pointerId === event.pointerId) press.current = undefined;
      },
      onPointerLeave(event) {
        if (event.pointerType === 'mouse' && press.current?.pointerId === event.pointerId) press.current = undefined;
      },
      onClick(event) {
        const pressed = press.current;
        press.current = undefined;
        if (event.detail === 0) run();
        else if (pressed?.button === event.currentTarget) pressed.run();
      },
    };
  }

  return <>
    <button ref={trigger} type="button" className="sticky-appearance-trigger" aria-label="Apparence du post-it"
      title="Apparence du post-it" aria-expanded={open} aria-controls={open ? controls : undefined}
      onClick={() => setOpen(current => !current)}>{icon}</button>
    {open && <div id={controls} className="sticky-appearance" role="group" aria-label="Apparence du post-it" onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      press.current = undefined;
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }}>
      {formats.map(([format, label]) => {
        const patch = stickyFormatPatch(note, format);
        return <button key={format} type="button" aria-pressed={format === currentFormat}
          disabled={format !== currentFormat && gridManaged && patch.w !== undefined}
          {...activate(() => { if (format !== currentFormat) change(patch); })}>{label}</button>;
      })}
      <button type="button" aria-pressed={border} {...activate(() => change({ strokeWidth: border ? 0 : 2 }))}>Bordure</button>
      {gridManaged && <span className="sticky-appearance__hint">La zone en grille gère les dimensions.</span>}
      {!gridManaged && sizes.map(([size, label]) => {
        const geometry = stickySize(currentFormat, size);
        const unchanged = note.w === geometry.w && note.h === geometry.h;
        return <button key={size} type="button" aria-pressed={size === 'original' ? undefined : unchanged}
          {...activate(() => { if (!unchanged) change(geometry); })}>{label}</button>;
      })}
    </div>}
  </>;
}
