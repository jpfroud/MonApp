import { useRef, type ButtonHTMLAttributes } from 'react';

export function useAppearanceButton() {
  const press = useRef<{ pointerId: number; button: HTMLButtonElement; run: () => void } | undefined>(undefined);
  function reset() { press.current = undefined; }
  function bind(run: () => void): ButtonHTMLAttributes<HTMLButtonElement> {
    // Keep the command chosen at pointerdown if another member changes the object before click.
    return {
      onPointerDown(event) {
        if (event.isPrimary && event.button === 0) press.current = { pointerId: event.pointerId, button: event.currentTarget, run };
      },
      onPointerCancel(event) {
        if (press.current?.pointerId === event.pointerId) reset();
      },
      onPointerLeave(event) {
        if (event.pointerType === 'mouse' && press.current?.pointerId === event.pointerId) reset();
      },
      onClick(event) {
        const pressed = press.current;
        reset();
        const action = event.detail === 0 ? run : pressed?.button === event.currentTarget ? pressed.run : undefined;
        if (action) {
          // WebKit can leave the document focused after a pointer click on a button.
          event.currentTarget.focus({ preventScroll: true });
          action();
        }
      },
    };
  }
  return { bind, reset };
}
