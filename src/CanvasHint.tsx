import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react';

type Point = { x: number; y: number };

export type Hint = {
  /** Ce que la bulle décrit : tant qu’il ne change pas, elle reste ouverte. */
  key: string;
  /** Endroit décrit, en pixels du canevas. */
  box: Point & { w: number; h: number };
  content: ReactNode;
};
export type CanvasHintHandle = { refresh: () => void };

const delay = 350;
const gap = 6;
const margin = 8;

/**
 * Bulle de survol du canevas. `read` dit ce que la souris désigne, sans rien ouvrir ni sélectionner.
 * La souris peut passer de l’objet à la bulle ; une touche, un geste ou un changement du tableau la ferme.
 * Au doigt il n’y a pas de survol : ce qu’elle montre doit aussi se lire ailleurs.
 */
export default function CanvasHint({ surface, read, handle }: {
  surface: RefObject<HTMLCanvasElement | null>;
  read: (screen: Point) => Hint | undefined;
  /** À prévenir après chaque dessin : l’objet a pu bouger, changer ou disparaître sous la souris. */
  handle: Ref<CanvasHintHandle>;
}) {
  const [hint, setHint] = useState<Hint>();
  const bubble = useRef<HTMLDivElement>(null);
  const pointed = useRef<Point>({ x: 0, y: 0 });
  const latest = useRef({ read, hint });
  latest.current = { read, hint };

  useImperativeHandle(handle, () => ({ refresh() {
    const { read, hint } = latest.current;
    if (!hint) return;
    const next = read(pointed.current);
    if (next?.key !== hint.key || next.box.x !== hint.box.x || next.box.y !== hint.box.y) setHint(next);
  } }), []);

  useEffect(() => {
    const canvas = surface.current;
    if (!canvas) return;
    let timer: number | undefined;
    const close = () => {
      window.clearTimeout(timer);
      if (latest.current.hint) setHint(undefined);
    };
    const move = (event: PointerEvent) => {
      window.clearTimeout(timer);
      if (event.pointerType === 'touch' || event.buttons) return close();
      const area = bubble.current?.getBoundingClientRect();
      if (area && event.clientX >= area.left && event.clientX <= area.right
        && event.clientY >= area.top - gap && event.clientY <= area.bottom + gap) return;
      const box = canvas.getBoundingClientRect();
      pointed.current = { x: event.clientX - box.left, y: event.clientY - box.top };
      const look = () => {
        const next = latest.current.read(pointed.current);
        if (next?.key !== latest.current.hint?.key) setHint(next);
      };
      // D’une étiquette à sa voisine, la bulle suit aussitôt ; sinon elle attend que la souris s’arrête.
      if (latest.current.hint) look();
      else timer = window.setTimeout(look, delay);
    };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerleave', close);
    canvas.addEventListener('pointerdown', close);
    canvas.addEventListener('wheel', close, { passive: true });
    window.addEventListener('keydown', close, true);
    return () => {
      window.clearTimeout(timer);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerleave', close);
      canvas.removeEventListener('pointerdown', close);
      canvas.removeEventListener('wheel', close);
      window.removeEventListener('keydown', close, true);
    };
  }, [surface]);

  useLayoutEffect(() => {
    const element = bubble.current;
    const view = element?.parentElement;
    if (!hint || !element || !view) return;
    const { x, y, w, h } = hint.box;
    const left = Math.max(margin, Math.min(x + (w - element.offsetWidth) / 2, view.clientWidth - element.offsetWidth - margin));
    const below = y + h + gap;
    const top = below + element.offsetHeight + margin <= view.clientHeight ? below : Math.max(margin, y - gap - element.offsetHeight);
    element.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }, [hint]);

  return hint && <div className="canvas-hint" role="tooltip" ref={bubble}>{hint.content}</div>;
}
