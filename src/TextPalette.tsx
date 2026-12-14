import { X } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { usePlacementDrag, type PlaceChoice } from './use-placement-drag';
import './text-palette.css';

const choices = [
  { variant: 'heading', label: 'Titre', shortcut: 'Ctrl+Alt+H' },
  { variant: 'paragraph', label: 'Paragraphe', shortcut: 'Ctrl+Alt+T' },
] as const;
export type TextChoice = typeof choices[number]['variant'];

export default function TextPalette({ controls, place, close, suspended }: {
  controls: HTMLElement; place: PlaceChoice<TextChoice>; close: () => void; suspended: boolean;
}) {
  const first = useRef<HTMLButtonElement>(null);
  const { preview, handlers, cancel } = usePlacementDrag(place, { suspended });
  useLayoutEffect(() => {
    if (document.activeElement === document.body || controls.contains(document.activeElement) || document.activeElement instanceof HTMLCanvasElement) {
      first.current?.focus({ preventScroll: true });
    }
  }, [controls]);

  if (suspended) return null;
  return <>
    {createPortal(<div className="text-palette" role="group" aria-label="Ajouter du texte"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        } else if (event.ctrlKey && event.altKey && !event.metaKey && !event.shiftKey && !event.nativeEvent.isComposing
          && !event.getModifierState('AltGraph') && (event.code === 'KeyH' || event.code === 'KeyT')) {
          event.preventDefault();
          event.stopPropagation();
          if (!event.repeat) {
            cancel();
            place(event.code === 'KeyH' ? 'heading' : 'paragraph', undefined, true);
          }
        }
      }}>
      <div className="text-palette__header"><strong>Texte</strong>
        <button type="button" className="icon-button" aria-label="Quitter l’outil Texte" title="Quitter l’outil Texte (Échap)" onClick={close}>
          <X size={16} aria-hidden="true"/>
        </button>
      </div>
      <div className="text-palette__choices" onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const buttons = event.currentTarget.querySelectorAll('button');
        buttons[event.target === buttons[0] ? 1 : 0]?.focus({ preventScroll: true });
      }}>
        {choices.map(({ variant, label, shortcut }, index) =>
          <button type="button" key={variant} ref={!index ? first : undefined} aria-label={label}
            title={label + ' (' + shortcut + ')'} data-variant={variant} {...handlers(variant)}>
            <span>{label}</span>
            <kbd aria-hidden="true">{shortcut}</kbd>
          </button>)}
      </div>
      <p>Glissez un style ou cliquez pour écrire au centre.</p>
    </div>, controls)}
    {preview && <div className="text-palette-preview" data-variant={preview.choice} aria-hidden="true" style={{
      left: preview.x, top: preview.y, width: preview.width, height: preview.height,
      fontSize: (preview.choice === 'heading' ? 30 : 23) * preview.height / 74,
    }}>{preview.choice === 'heading' ? 'Titre' : 'Paragraphe'}</div>}
  </>;
}
