import { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import ToolPanel from './board-shell/ToolPanel';
import { navigateChoiceGrid } from './board-shell/grid-navigation';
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
    {createPortal(<ToolPanel title="Texte" label="Ajouter du texte" className="text-palette" closeLabel="Quitter l’outil Texte" close={close}
      hint="Ajoutez un titre pour structurer, un paragraphe pour en dire plus."
      onKeyDown={event => {
        if (!event.ctrlKey || !event.altKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing
          || event.getModifierState('AltGraph') || (event.code !== 'KeyH' && event.code !== 'KeyT')) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        cancel();
        place(event.code === 'KeyH' ? 'heading' : 'paragraph', undefined, true);
      }}>
      <div className="tool-panel__body tool-panel__tiles" onKeyDown={navigateChoiceGrid}>
        {choices.map(({ variant, label, shortcut }, index) =>
          <button type="button" key={variant} ref={!index ? first : undefined} className="tool-tile" aria-label={label}
            title={`${label} (${shortcut})`} data-variant={variant} {...handlers(variant)}>
            <span className="tool-tile__art" aria-hidden="true">{variant === 'heading' ? 'Aa' : <><i/><i/><i/></>}</span>
            <span>{label}</span>
          </button>)}
      </div>
    </ToolPanel>, controls)}
    {preview && <div className="placement-preview text-palette-preview" data-variant={preview.choice} aria-hidden="true" style={{
      left: preview.x, top: preview.y, width: preview.width, height: preview.height,
      fontSize: (preview.choice === 'heading' ? 30 : 23) * preview.height / 74,
    }}>{preview.choice === 'heading' ? 'Titre' : 'Paragraphe'}</div>}
  </>;
}
