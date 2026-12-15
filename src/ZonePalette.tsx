import { Grid2X2, PanelTop, X } from 'lucide-react';
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { ZonePlacementKind } from './model';
import { usePlacementDrag, type PlaceChoice } from './use-placement-drag';
import './zone-palette.css';

const choices = [
  { kind: 'free', label: 'Zone libre', Icon: PanelTop },
  { kind: 'grid', label: 'Zone en grille', Icon: Grid2X2 },
] as const;

export default function ZonePalette({ controls, anchor, gridAvailable, place, cancelDrag, close }: {
  controls: HTMLElement; anchor: HTMLButtonElement; gridAvailable: boolean;
  place: PlaceChoice<ZonePlacementKind>; cancelDrag: RefObject<(() => void) | null>;
  close: (restoreFocus: boolean) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const { preview, handlers, cancel } = usePlacementDrag(place, { allowed: kind => kind === 'free' || gridAvailable });

  useLayoutEffect(() => { first.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    cancelDrag.current = cancel;
    return () => { cancelDrag.current = null; };
  }, [cancel, cancelDrag]);
  useLayoutEffect(() => {
    const dismissOutside = (event: Event) => {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !anchor.contains(event.target)) {
        cancel();
        close(false);
      }
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('focusin', dismissOutside, true);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('focusin', dismissOutside, true);
    };
  }, [anchor, cancel, close]);

  function dismiss() {
    cancel();
    close(true);
  }

  return <>
    {createPortal(<div id="zone-palette" className="zone-palette" ref={panel} role="group" aria-label="Ajouter une zone"
      aria-describedby="zone-placement-hint" onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          dismiss();
        }
      }}>
      <div className="zone-palette__header"><strong>Zones</strong>
        <button type="button" className="icon-button" aria-label="Fermer la palette Zones" onClick={dismiss}>
          <X size={16} aria-hidden="true"/>
        </button>
      </div>
      <div className="zone-palette__choices" onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled');
        buttons[buttons.length === 2 && event.target === buttons[0] ? 1 : 0]?.focus({ preventScroll: true });
      }}>
        {choices.map(({ kind, label, Icon }) => (kind === 'free' || gridAvailable) &&
          <button type="button" key={kind} ref={kind === 'free' ? first : undefined} {...handlers(kind)}>
            <Icon size={20} aria-hidden="true"/><span>{label}</span>
          </button>)}
      </div>
      <p id="zone-placement-hint">Glissez une zone ou cliquez pour la créer au centre.</p>
    </div>, controls)}
    {preview && <div className="zone-palette-preview" data-testid="zone-placement-preview" aria-hidden="true" style={{
      left: preview.x, top: preview.y, width: preview.width, height: preview.height,
    }}/>}
  </>;
}
