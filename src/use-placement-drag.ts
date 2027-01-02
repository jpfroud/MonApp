import { useCallback, useLayoutEffect, useRef, useState, type FocusEvent, type MouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { Point } from './model';
import { holdsBoardFocus } from './typing/typed-keys';

export type PlacementPointer = Pick<PointerEvent, 'clientX' | 'clientY'>;
export type PlacementBox = Point & {
  width: number;
  height: number;
  /** Objet visé, à souligner pendant le glisser. */
  target?: Point & { width: number; height: number };
};
export type PlaceChoice<T> = (choice: T, position: PlacementPointer | undefined, commit: boolean) => PlacementBox | undefined;
/** `keyed` : une touche a été pressée pendant le geste. */
type Drag<T> = PlacementPointer & { id: number; moved: boolean; choice: T; keyed?: boolean };
/** Actions propres au bouton : `click` remplace la pose au clic, `hold` répond à un appui long sans bouger. */
type ButtonActions = { click: (event: MouseEvent<HTMLButtonElement>) => void; hold?: (button: HTMLButtonElement) => void };
const holdDelay = 500;
/** Dès le premier mouvement, avant même l’aperçu : la barre de l’objet sélectionné s’efface et n’arrête pas un geste très court. */
const showPlacing = (placing: boolean) => { document.documentElement.toggleAttribute('data-placing', placing); };

export function usePlacementDrag<T>(place: PlaceChoice<T>, options: {
  epoch?: symbol; suspended?: boolean; allowed?: (choice: T) => boolean;
} = {}) {
  const drag = useRef<Drag<T> | null>(null);
  const suppressClick = useRef(false);
  const holdTimer = useRef(0);
  const [preview, setPreview] = useState<PlacementBox & { choice: T }>();
  /** Vrai si un geste était en cours. */
  const cancel = useCallback(() => {
    if (!drag.current) return false;
    drag.current = null;
    showPlacing(false);
    suppressClick.current = true;
    setPreview(undefined);
    return true;
  }, []);

  useLayoutEffect(() => {
    cancel();
    const anotherContact = (event: PointerEvent) => {
      if (!drag.current || drag.current.id === event.pointerId) return;
      cancel();
      event.stopPropagation();
      event.preventDefault();
    };
    window.addEventListener('pointerdown', anotherContact, true);
    const keyPressed = () => { if (drag.current) drag.current.keyed = true; };
    window.addEventListener('keydown', keyPressed, true);
    window.addEventListener('blur', cancel);
    // La molette zoome ou déplace la vue : l’aperçu ne correspondrait plus à l’endroit visé. Un simple appui reste un clic.
    const viewMoved = () => { if (drag.current?.moved) cancel(); };
    window.addEventListener('wheel', viewMoved, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', anotherContact, true);
      window.removeEventListener('keydown', keyPressed, true);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('wheel', viewMoved, true);
      if (drag.current) showPlacing(false);
    };
  }, [cancel, options.epoch]);

  useLayoutEffect(() => {
    if (options.suspended || (drag.current && options.allowed?.(drag.current.choice) === false)) cancel();
  }, [cancel, options.suspended, options.allowed]);

  function track(event: ReactPointerEvent<HTMLButtonElement>, release: boolean, ownClick: boolean) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    active.moved ||= Math.hypot(event.clientX - active.clientX, event.clientY - active.clientY) >= 5;
    if (release) drag.current = null;
    if (!active.moved) return;
    showPlacing(true);
    // Un bouton qui a sa propre action la garde quand le pointeur a tremblé ou y est revenu.
    if (release && ownClick && event.currentTarget.contains(document.elementFromPoint(event.clientX, event.clientY))) {
      showPlacing(false);
      suppressClick.current = false;
      setPreview(undefined);
      return;
    }
    // A captured button can still receive a click after a drag, even when released off the canvas.
    suppressClick.current = true;
    let box: ReturnType<typeof place>;
    // Même si la pose échoue, la barre de l’objet choisi revient.
    try { box = place(active.choice, event, release); } finally { if (release) showPlacing(false); }
    setPreview(box && { ...box, choice: active.choice });
  }

  /** Sans action propre au bouton, un simple clic pose aussi l’objet. */
  function handlers(choice: T, own?: ButtonActions) {
    return {
      onPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
        if (event.button !== 0 || !event.isPrimary || drag.current) return;
        // Safari does not focus a button when clicking it. Keep keyboard cancellation on the drag source.
        event.currentTarget.focus({ preventScroll: true, focusVisible: false });
        event.currentTarget.setPointerCapture(event.pointerId);
        suppressClick.current = false;
        drag.current = { clientX: event.clientX, clientY: event.clientY, id: event.pointerId, moved: false, choice };
        const { currentTarget } = event;
        window.clearTimeout(holdTimer.current);
        if (own?.hold) holdTimer.current = window.setTimeout(() => {
          if (drag.current && !drag.current.moved && cancel()) own.hold!(currentTarget);
        }, holdDelay);
      },
      onMouseDown(event: MouseEvent<HTMLButtonElement>) {
        if (event.button === 0) event.preventDefault();
      },
      onBlur(event: FocusEvent<HTMLButtonElement>) {
        // Le tableau reprend le curseur quand une création se termine : le geste commencé depuis continue, et Échap l’abandonne encore.
        // Repris par un raccourci, il abandonne le geste.
        if (drag.current && !drag.current.keyed && holdsBoardFocus(event.relatedTarget)) event.currentTarget.focus({ preventScroll: true, focusVisible: false });
        else cancel();
      },
      onPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => track(event, false, Boolean(own)),
      onPointerUp: (event: ReactPointerEvent<HTMLButtonElement>) => track(event, true, Boolean(own)),
      onLostPointerCapture: cancel,
      onPointerCancel: cancel,
      onClick(event: MouseEvent<HTMLButtonElement>) {
        if (drag.current || suppressClick.current && event.detail > 0) return;
        if (own) own.click(event);
        else place(choice, undefined, true);
      },
    };
  }
  return { preview, handlers, cancel };
}
