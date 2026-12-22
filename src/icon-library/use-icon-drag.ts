import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { usePlacementDrag, type PlaceChoice } from '../use-placement-drag';

type Press = { x: number; y: number; timer: number; held: boolean };
type ButtonPointer = PointerEvent<HTMLButtonElement>;

/**
 * Glisser une icône hors d’une liste qui défile. À la souris, le geste commun aux panneaux. Au doigt ou au stylet,
 * un balayage fait défiler, un toucher pose l’icône, et la tenir un instant permet de la glisser.
 */
export function useIconDrag<T>(list: RefObject<HTMLElement | null>, place: PlaceChoice<T>) {
  const { preview, handlers: common, cancel } = usePlacementDrag(place);
  const press = useRef<Press>(undefined);
  const [held, setHeld] = useState<T>();

  useEffect(() => () => clearTimeout(press.current?.timer), []);
  useEffect(() => {
    // React écoute « touchmove » sans pouvoir le retenir. Icône en main, la liste ne doit plus défiler.
    const element = list.current;
    const keepStill = (event: TouchEvent) => {
      if (press.current?.held && event.cancelable) event.preventDefault();
    };
    element?.addEventListener('touchmove', keepStill, { passive: false });
    return () => element?.removeEventListener('touchmove', keepStill);
  }, [list]);

  function release() {
    clearTimeout(press.current?.timer);
    press.current = undefined;
    setHeld(undefined);
  }
  function abandon() {
    release();
    cancel();
  }

  function handlers(choice: T) {
    const shared = common(choice);
    return {
      ...shared,
      onPointerDown(event: ButtonPointer) {
        shared.onPointerDown(event);
        if (event.pointerType === 'mouse' || !event.isPrimary) return;
        release();
        const started: Press = { x: event.clientX, y: event.clientY, held: false, timer: window.setTimeout(() => {
          started.held = true;
          setHeld(choice);
        }, 350) };
        press.current = started;
      },
      onPointerMove(event: ButtonPointer) {
        const touch = press.current;
        if (!touch || touch.held) shared.onPointerMove(event);
        else if (Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > 10) abandon();
      },
      onPointerUp(event: ButtonPointer) {
        const touch = press.current;
        release();
        // Un doigt glisse toujours un peu. Sans appui maintenu, ce n’est qu’un toucher : le clic qui suit pose l’icône.
        shared.onPointerUp(touch && !touch.held ? { ...event, clientX: touch.x, clientY: touch.y } : event);
      },
      onPointerCancel: abandon,
      onLostPointerCapture: abandon,
      onBlur: abandon,
      onContextMenu(event: MouseEvent<HTMLButtonElement>) {
        if (press.current) event.preventDefault();
      },
    };
  }
  return { preview, held, handlers };
}
