import { useEffect, useRef, type Ref, type RefObject } from 'react';
import { SmilePlus } from 'lucide-react';
import { useHoverTarget, type HoverHandle } from './use-hover-target';
import './sticky-note-reactions.css';
import { t } from './i18n/text.ts';

type Point = { x: number; y: number };
/** Coin du post-it, en pixels du canevas. */
export type NoteCorner = Point & { id: string };

const size = 28;
const same = (next: NoteCorner, shown: NoteCorner) => next.id === shown.id && next.x === shown.x && next.y === shown.y;

/** Réagir sans choisir le post-it : le bouton paraît à son coin sous la souris. Au doigt et au clavier, la barre d’objet porte la même commande. */
export default function NoteReactionButton({ surface, read, corner, openId, open, close, handle }: {
  surface: RefObject<HTMLCanvasElement | null>;
  read: (screen: Point) => NoteCorner | undefined;
  corner: (id: string) => NoteCorner | undefined;
  /** Post-it dont la palette est ouverte depuis ce bouton : il reste en place tant qu’elle l’est. */
  openId?: string;
  open: (id: string, origin: HTMLButtonElement) => void;
  close: () => void;
  handle: Ref<HoverHandle>;
}) {
  const { target, leave } = useHoverTarget({ surface, read: screen => openId ? corner(openId) : screen && read(screen), same, button: 'note-reaction-button', handle });
  const expanded = Boolean(openId && target?.id === openId);
  // La palette s’est ouverte à une place : le post-it ou la vue qui bouge la referme.
  const opened = useRef<NoteCorner>(undefined);
  useEffect(() => {
    if (!openId) opened.current = undefined;
    else if (!target) close();
    else if (!opened.current) opened.current = target;
    else if (!same(target, opened.current)) close();
  }, [close, openId, target]);
  useEffect(() => { if (!openId) leave(); }, [leave, openId]);
  if (!target) return null;
  return <button type="button" className="note-reaction-button" aria-label={t('Réagir au post-it')} title={t('Réagir au post-it')} tabIndex={-1} aria-expanded={expanded}
    style={{ width: size, height: size, transform: `translate(${Math.round(target.x - size / 2)}px, ${Math.round(target.y - size / 2)}px)` }}
    onPointerLeave={event => { if (!openId && event.relatedTarget !== surface.current) leave(); }}
    onClick={event => { if (expanded) close(); else open(target.id, event.currentTarget); }}><SmilePlus size={16} aria-hidden="true"/></button>;
}
