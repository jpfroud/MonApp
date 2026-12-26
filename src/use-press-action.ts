import { createContext, useContext, useRef, type ButtonHTMLAttributes } from 'react';
import type { DropReason } from './command-queue';

/**
 * Relevé à l’appui, il dit au relâchement ce qui a changé sous les yeux de la personne : sa sélection, ou un objet touché par une autre personne.
 * Rien : seules ses propres écritures ont pu être confirmées entre-temps.
 */
export const PressWitnessContext = createContext<() => () => DropReason | undefined>(() => () => 'unable');

let outdated: DropReason | undefined;
/** Pendant l’appel d’une commande gardée depuis l’appui : ce qui a changé depuis. */
export const outdatedPress = () => outdated;

/** Ce que le bouton annonce : une bascule qui a changé de sens ne repart pas de l’état neuf. */
const announced = (button: HTMLButtonElement) => ['aria-label', 'aria-pressed', 'aria-checked'].map(name => button.getAttribute(name)).join('\n');

// Keep the selection and observed state from press. A peer can change either before click.
export function usePressAction() {
  const witness = useContext(PressWitnessContext);
  const press = useRef<{ button: HTMLButtonElement; keyboard: boolean; run: () => void; changed: () => DropReason | undefined; bounds?: DOMRect } | null>(null);
  /** `see` : ce que l’écran montre à l’appui, remis à la commande. */
  return function bind<Seen>(act: (seen?: Seen) => void, disabled?: boolean, see?: () => Seen): ButtonHTMLAttributes<HTMLButtonElement> {
    const run = () => {
      const seen = see?.();
      return () => act(seen);
    };
    const observe = (button: HTMLButtonElement) => {
      const [label, changed] = [announced(button), witness()];
      return () => changed() ?? (announced(button) === label ? undefined : 'unable' as const);
    };
    return {
      onPointerDown(event) {
        if (!event.isPrimary || event.button !== 0) return;
        const button = event.currentTarget;
        // An action can shift under a stationary pointer when a collaborator changes the menu.
        button.setPointerCapture(event.pointerId);
        press.current = { button, keyboard: false, run: run(), changed: observe(button), bounds: button.getBoundingClientRect() };
      },
      onPointerCancel() { press.current = null; },
      onKeyDown(event) {
        if (!event.repeat && (event.key === ' ' || event.key === 'Enter')) {
          press.current = { button: event.currentTarget, keyboard: true, run: run(), changed: observe(event.currentTarget) };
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
          // La commande de l’appui croit encore un enregistrement en cours s’il vient d’être confirmé : elle ne ferait rien, sans le dire.
          outdated = start.changed();
          try { (outdated ? start.run : run())(); } finally { outdated = undefined; }
        } else run()();
      },
    };
  };
}
