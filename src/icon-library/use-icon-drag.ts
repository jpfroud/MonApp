import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { usePlacementDrag, type PlaceChoice } from '../use-placement-drag';

type DragOptions<T> = Parameters<typeof usePlacementDrag<T>>[1];

/** Durée de l’appui qui prend une icône en main, et glissement toléré avant d’y voir un balayage. */
const holdDelay = 350, slop = 10;
type Press = { x: number; y: number; timer: number; held: boolean };
type ButtonPointer = PointerEvent<HTMLButtonElement>;

/**
 * Glisser une icône hors d’une liste qui défile. À la souris ou au stylet, le geste commun aux panneaux. Au doigt,
 * un balayage fait défiler, un toucher pose l’icône, et la tenir un instant permet de la glisser. La bibliothèque de
 * contenu fait de même avec ses vignettes.
 */
export function useIconDrag<T>(list: RefObject<HTMLElement | null>, place: PlaceChoice<T>, options?: DragOptions<T>) {
  const { preview, handlers: common, cancel } = usePlacementDrag(place, options);
  const press = useRef<Press>(undefined);
  /** Dernier contact au doigt ou au stylet. Windows n’ouvre son menu d’appui long qu’une fois le doigt levé. */
  const touched = useRef(false);
  const [held, setHeld] = useState<T>();

  useEffect(() => {
    // Un second doigt annule le geste commun : l’icône n’est plus en main. Au premier contact, il n’y a encore rien à lâcher.
    window.addEventListener('pointerdown', release, true);
    return () => {
      window.removeEventListener('pointerdown', release, true);
      clearTimeout(press.current?.timer);
    };
  }, []);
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
        touched.current = event.pointerType !== 'mouse' && event.button === 0;
        if (!touched.current || !event.isPrimary) return;
        // Un stylet tient l’icône dès le contact : la liste ne défile pas dessous.
        const started: Press = { x: event.clientX, y: event.clientY, held: event.pointerType === 'pen', timer: window.setTimeout(() => {
          started.held = true;
          setHeld(choice);
        }, holdDelay) };
        press.current = started;
      },
      onPointerMove(event: ButtonPointer) {
        const touch = press.current;
        if (!touch || touch.held) shared.onPointerMove(event);
        else if (Math.hypot(event.clientX - touch.x, event.clientY - touch.y) > slop) abandon();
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
        if (touched.current) event.preventDefault();
      },
    };
  }
  return { preview, held, handlers, cancel: abandon };
}
