import { useEffect, useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react';
import { Pencil } from 'lucide-react';
import './images.css';

type Point = { x: number; y: number };
/** Bandeau de la légende, en pixels du canevas. */
export type CaptionTarget = { id: string; box: Point & { w: number; h: number } };
export type CaptionPencilHandle = { refresh: () => void };

const size = 28;

/** Crayon qui paraît quand la souris passe sur une image légendée. Au doigt, la barre de l’image porte la même commande. */
export default function CaptionPencil({ surface, read, edit, handle }: {
  surface: RefObject<HTMLCanvasElement | null>;
  read: (screen: Point) => CaptionTarget | undefined;
  edit: (id: string) => void;
  /** À prévenir après chaque dessin : l’image a pu bouger ou disparaître sous la souris. */
  handle: Ref<CaptionPencilHandle>;
}) {
  const [target, setTarget] = useState<CaptionTarget>();
  const pointed = useRef<Point | undefined>(undefined);
  const latest = useRef({ read, target });
  latest.current = { read, target };
  const look = useRef(() => {
    const { read: find, target: shown } = latest.current;
    const next = pointed.current && find(pointed.current);
    if (next?.id !== shown?.id || next && shown && (['x', 'y', 'w', 'h'] as const).some(side => next.box[side] !== shown.box[side])) setTarget(next);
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
      if (event.relatedTarget instanceof Element && event.relatedTarget.closest('.caption-pencil')) return;
      pointed.current = undefined;
      look.current();
    };
    const events = [['pointermove', point], ['pointerdown', point], ['pointerup', point], ['pointerleave', leave]] as const;
    for (const [name, listen] of events) canvas.addEventListener(name, listen);
    return () => { for (const [name, listen] of events) canvas.removeEventListener(name, listen); };
  }, [surface]);

  if (!target) return null;
  const { x, y, w, h } = target.box;
  return <button type="button" className="caption-pencil" aria-label="Modifier la légende" title="Modifier la légende" tabIndex={-1}
    style={{ width: size, height: size, transform: `translate(${Math.round(x + w - size - 4)}px, ${Math.round(y + (h - size) / 2)}px)` }}
    onPointerLeave={event => {
      if (event.relatedTarget === surface.current) return;
      pointed.current = undefined;
      look.current();
    }}
    onClick={() => {
      pointed.current = undefined;
      setTarget(undefined);
      edit(target.id);
    }}><Pencil size={15} aria-hidden="true"/></button>;
}
