import { useRef, type ButtonHTMLAttributes } from 'react';

// Keep the selection and observed state from press. A peer can change either before click.
export function usePressAction() {
  const press = useRef<{ button: HTMLButtonElement; keyboard: boolean; run: () => void; bounds?: DOMRect } | null>(null);
  /** `see` : ce que l’écran montre à l’appui, remis à la commande. */
  return function bind<Seen>(act: (seen?: Seen) => void, disabled?: boolean, see?: () => Seen): ButtonHTMLAttributes<HTMLButtonElement> {
    const run = () => {
      const seen = see?.();
      return () => act(seen);
    };
    return {
      onPointerDown(event) {
        if (!event.isPrimary || event.button !== 0) return;
        const button = event.currentTarget;
        // An action can shift under a stationary pointer when a collaborator changes the menu.
        button.setPointerCapture(event.pointerId);
        press.current = { button, keyboard: false, run: run(), bounds: button.getBoundingClientRect() };
      },
      onPointerCancel() { press.current = null; },
      onKeyDown(event) {
        if (!event.repeat && (event.key === ' ' || event.key === 'Enter')) {
          press.current = { button: event.currentTarget, keyboard: true, run: run() };
        }
      },
      onBlur(event) {
        if (press.current?.button === event.currentTarget) press.current = null;
      },
      onClick(event) {
        const start = press.current;
        press.current = null;
        if (disabled) return;
        if (start?.button === event.currentTarget && start.keyboard === (event.detail === 0)) {
          const bounds = start.bounds;
          if (bounds && (event.clientX < bounds.left || event.clientX >= bounds.right
            || event.clientY < bounds.top || event.clientY >= bounds.bottom)) return;
          start.run();
        } else run()();
      },
    };
  };
}
