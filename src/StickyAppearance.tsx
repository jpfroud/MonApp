import { useId, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Square } from 'lucide-react';
import { useAppearanceButton } from './appearance-button';
import type { BoardObject } from './model';
import { stickyBorderEnabled, stickyFormat, stickyFormatPatch, stickySize,
  type StickyAppearancePatch, type StickyFormat, type StickySize } from './sticky-appearance';

const formats: [StickyFormat, string][] = [['rectangle', 'Rectangle'], ['square', 'Carré'], ['round', 'Rond']];
const sizes: [StickySize, string][] = [['small', 'Petit'], ['medium', 'Moyen'], ['large', 'Grand'], ['original', 'Taille par défaut']];

export function StickyAppearance({ targets, pending = false, icon, change, open, setOpen }: {
  targets: readonly { note: BoardObject; gridManaged: boolean }[];
  pending?: boolean;
  icon: ReactNode;
  change: (patches: StickyAppearancePatch[]) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const controls = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { bind: activate, reset } = useAppearanceButton();
  const multiple = targets.length > 1;
  const borders = targets.map(({ note }) => stickyBorderEnabled(note));
  const border = borders.every(Boolean) ? true : borders.some(Boolean) ? 'mixed' : false;
  const formatLabel = multiple ? 'Apparence des post-it' : 'Apparence du post-it';
  const borderLabel = multiple ? 'Bordure des post-it' : 'Bordure du post-it';
  const hasGridNote = targets.some(({ gridManaged }) => gridManaged);

  useLayoutEffect(() => {
    if (open) {
      const selected = panel.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]:enabled');
      (selected ?? panel.current?.querySelector<HTMLButtonElement>('button:enabled'))?.focus({ preventScroll: true });
    }
  }, [open]);

  function handleKeys(event: KeyboardEvent) {
    if (!open) return;
    if (event.key === 'Tab') {
      const button = trigger.current;
      requestAnimationFrame(() => {
        if (!button?.isConnected) return;
        const active = button.ownerDocument.activeElement;
        if (active !== button && !panel.current?.contains(active)) setOpen(false);
      });
      return;
    }
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    reset();
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  return <>
    <button type="button" className="sticky-border-trigger" aria-label={borderLabel} title={borderLabel}
      aria-pressed={border} aria-disabled={pending || undefined}
      {...activate(() => { if (!pending) change(targets.map(() => ({ strokeWidth: border === true ? 0 : 2 }))); })}>
      <Square size={16} aria-hidden="true"/>
    </button>
    <button ref={trigger} type="button" className="sticky-appearance-trigger" aria-label={formatLabel}
      title={multiple ? 'Taille et forme des post-it' : 'Taille et forme du post-it'} aria-expanded={open} aria-controls={open ? controls : undefined}
      onKeyDown={handleKeys} onClick={() => setOpen(!open)}>{icon}</button>
    {open && <div ref={panel} id={controls} className="sticky-appearance" role="group" aria-label={formatLabel} onKeyDown={handleKeys}>
      {formats.map(([format, label]) => {
        const matching = targets.map(({ note }) => stickyFormat(note) === format);
        const pressed = matching.every(Boolean) ? true : matching.some(Boolean) ? 'mixed' : false;
        const patches: StickyAppearancePatch[] = targets.map(({ note }, index) => matching[index]
          ? { shape: note.shape ?? 'rounded-rectangle' } : stickyFormatPatch(note, format));
        const blocked = targets.some(({ gridManaged }, index) => gridManaged && patches[index].w !== undefined);
        return <button key={format} type="button" aria-pressed={pressed} aria-disabled={pending || undefined}
          disabled={blocked}
          {...activate(() => { if (pressed !== true && !blocked && !pending) change(patches); })}>{label}</button>;
      })}
      {hasGridNote && <span className="sticky-appearance__hint">La zone en grille gère les dimensions.</span>}
      {!hasGridNote && sizes.map(([size, label]) => {
        const geometry = targets.map(({ note }) => stickySize(stickyFormat(note), size));
        const matching = targets.map(({ note }, index) => note.w === geometry[index].w && note.h === geometry[index].h);
        const pressed = matching.every(Boolean) ? true : matching.some(Boolean) ? 'mixed' : false;
        return <button key={size} type="button" aria-pressed={size === 'original' ? undefined : pressed} aria-disabled={pending || undefined}
          {...activate(() => { if (pressed !== true && !pending) change(geometry); })}>{label}</button>;
      })}
    </div>}
  </>;
}
