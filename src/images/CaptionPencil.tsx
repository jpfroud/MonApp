import type { Ref, RefObject } from 'react';
import { Pencil } from 'lucide-react';
import { useHoverTarget, type HoverHandle } from '../use-hover-target';
import './images.css';
import { t } from '../i18n/text.ts';

type Point = { x: number; y: number };
/** Bandeau de la légende, en pixels du canevas. */
export type CaptionTarget = { id: string; box: Point & { w: number; h: number } };
export type CaptionPencilHandle = HoverHandle;

const size = 28;
const same = (next: CaptionTarget, shown: CaptionTarget) => next.id === shown.id && (['x', 'y', 'w', 'h'] as const).every(side => next.box[side] === shown.box[side]);

/** Crayon qui paraît quand la souris passe sur une image légendée. Au doigt, la barre de l’image porte la même commande. */
export default function CaptionPencil({ surface, read, edit, handle }: {
  surface: RefObject<HTMLCanvasElement | null>;
  read: (screen: Point) => CaptionTarget | undefined;
  edit: (id: string) => void;
  /** À prévenir après chaque dessin : l’image a pu bouger ou disparaître sous la souris. */
  handle: Ref<CaptionPencilHandle>;
}) {
  const { target, leave } = useHoverTarget({ surface, read: screen => screen && read(screen), same, button: 'caption-pencil', handle });
  if (!target) return null;
  const { x, y, w, h } = target.box;
  return <button type="button" className="caption-pencil" aria-label={t('Modifier la légende')} title={t('Modifier la légende')} tabIndex={-1}
    style={{ width: size, height: size, transform: `translate(${Math.round(x + w - size - 4)}px, ${Math.round(y + (h - size) / 2)}px)` }}
    onPointerLeave={event => { if (event.relatedTarget !== surface.current) leave(); }}
    onClick={() => {
      leave();
      edit(target.id);
    }}><Pencil size={15} aria-hidden="true"/></button>;
}
