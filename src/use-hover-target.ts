import { useEffect, useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react';

type Point = { x: number; y: number };
/** À prévenir après chaque dessin : l’objet a pu bouger ou disparaître sous la souris. */
export type HoverHandle = { refresh: () => void };

/** Ce que la souris survole sur le canevas, pour un bouton posé par-dessus. Le doigt et le stylet appuyé ne survolent rien. */
export function useHoverTarget<Target>({ surface, read, same, button, handle }: {
  surface: RefObject<HTMLCanvasElement | null>;
  read: (screen: Point | undefined) => Target | undefined;
  same: (next: Target, shown: Target) => boolean;
  /** Classe du bouton : passer du canevas à lui ne quitte pas la cible. */
  button: string;
  handle: Ref<HoverHandle>;
}) {
  const [target, setTarget] = useState<Target>();
  const pointed = useRef<Point | undefined>(undefined);
  const latest = useRef({ read, same, target });
  latest.current = { read, same, target };
  const look = useRef(() => {
    const { read: find, same: equal, target: shown } = latest.current;
    const next = find(pointed.current);
    if (next && shown ? !equal(next, shown) : next !== shown) setTarget(next);
  });
  useImperativeHandle(handle, () => ({ refresh() { if (latest.current.target) look.current(); } }), []);

  useEffect(() => {
    const canvas = surface.current;
    if (!canvas) return;
    const point = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      pointed.current = event.pointerType === 'touch' || event.buttons ? undefined : { x: event.clientX - box.left, y: event.clientY - box.top };
      look.current();
    };
    const leave = (event: PointerEvent) => {
      if (event.relatedTarget instanceof Element && event.relatedTarget.closest(`.${button}`)) return;
      pointed.current = undefined;
      look.current();
    };
    const events = [['pointermove', point], ['pointerdown', point], ['pointerup', point], ['pointerleave', leave]] as const;
    for (const [name, listen] of events) canvas.addEventListener(name, listen);
    return () => { for (const [name, listen] of events) canvas.removeEventListener(name, listen); };
  }, [surface, button]);

  /** La souris n’est plus sur la cible, ou la commande est lancée. */
  const leave = useRef(() => {
    pointed.current = undefined;
    look.current();
  });
  return { target, leave: leave.current };
}
