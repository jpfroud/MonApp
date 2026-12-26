import { useEffect, useRef, type RefObject } from 'react';
import { holdsBoardFocus } from './typing/typed-keys.ts';
import type { Point } from './model';

/** Point du tableau sous la souris, pour un collage au clavier. Rien si elle est sur une barre, hors de la page, ou si la personne touche l’écran. */
export function usePastingPoint(board: RefObject<{ pointAt: (clientX: number, clientY: number) => Point } | null>) {
  const mouse = useRef<Point>(undefined);
  useEffect(() => {
    const track = ({ pointerType, clientX, clientY }: PointerEvent) => { mouse.current = pointerType === 'mouse' ? { x: clientX, y: clientY } : undefined; };
    const leave = () => { mouse.current = undefined; };
    window.addEventListener('pointermove', track, true);
    window.addEventListener('pointerdown', track, true);
    document.documentElement.addEventListener('pointerleave', leave);
    return () => {
      window.removeEventListener('pointermove', track, true);
      window.removeEventListener('pointerdown', track, true);
      document.documentElement.removeEventListener('pointerleave', leave);
    };
  }, []);
  return () => {
    const { current: at } = mouse;
    const under = at && document.elementFromPoint(at.x, at.y);
    // Une note privée est posée par-dessus le tableau : la souris y est encore.
    return at && under && (holdsBoardFocus(under) || under.closest('[data-private-note]')) ? board.current?.pointAt(at.x, at.y) : undefined;
  };
}
