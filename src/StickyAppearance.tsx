import { useId, useRef, useState, type ReactNode } from 'react';
import { Square } from 'lucide-react';
import { useAppearanceButton } from './appearance-button';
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
  const { bind: activate, reset } = useAppearanceButton();
  const [open, setOpen] = useState(false);
  const currentFormat = stickyFormat(note);
  const border = stickyBorderEnabled(note);

  return <>
    <button type="button" className="sticky-border-trigger" aria-label="Bordure du post-it" title="Bordure du post-it"
      aria-pressed={border} {...activate(() => change({ strokeWidth: border ? 0 : 2 }))}>
      <Square size={16} aria-hidden="true"/>
    </button>
    <button ref={trigger} type="button" className="sticky-appearance-trigger" aria-label="Apparence du post-it"
      title="Taille et forme du post-it" aria-expanded={open} aria-controls={open ? controls : undefined}
      onClick={() => setOpen(current => !current)}>{icon}</button>
    {open && <div id={controls} className="sticky-appearance" role="group" aria-label="Apparence du post-it" onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      reset();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }}>
      {formats.map(([format, label]) => {
        const patch = stickyFormatPatch(note, format);
        return <button key={format} type="button" aria-pressed={format === currentFormat}
          disabled={format !== currentFormat && gridManaged && patch.w !== undefined}
          {...activate(() => { if (format !== currentFormat) change(patch); })}>{label}</button>;
      })}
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
