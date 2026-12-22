import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent, type Ref, type RefObject } from 'react';
import type { CanvasCommentPin, CommentPlace } from '../model';
import type { PlacementPointer } from '../use-placement-drag';
import { Avatar } from '../ui';
import { commentCardSpot, layoutCommentPins, pointPinSpot, type ScreenBox } from './comment-pin-layout';
import './comments.css';

const dragDistance = 5;
/** Au toucher, la pastille se tient un instant avant de se glisser : un balayage ne la déplace pas. */
const touchHold = 350;
const edge = 8;

export interface CommentAim {
  place: CommentPlace;
  /** Objet visé, à l’écran. */
  box?: ScreenBox;
}

export interface CommentPinScene {
  width: number;
  height: number;
  hidden: boolean;
  /** Barres posées sur le canevas. */
  obstacles: readonly ScreenBox[];
  /** Zone entre les barres, où la carte doit tenir. */
  free: ScreenBox;
  /** Faux tant que la vue est en mouvement vers sa destination. */
  settled: boolean;
  locate: (place: CommentPlace) => { box: ScreenBox; visible: boolean; text?: string } | undefined;
}

export interface CommentPinsHandle {
  position: (scene: CommentPinScene) => void;
}

type Press = { id: string; pointer: number; x: number; y: number; armed: boolean; timer: number };

const pinName = ({ id, authorName, count }: CanvasCommentPin) => id === 'new' ? 'Nouveau commentaire'
  : `Ouvrir le fil de ${authorName} : ${count} message${count > 1 ? 's' : ''}`;

function setHidden(element: HTMLElement, hidden: boolean) {
  if (element.hidden !== hidden) element.hidden = hidden;
}

function moveTo(element: HTMLElement, x: number, y: number) {
  const transform = `translate(${x}px, ${y}px)`;
  if (element.style.transform !== transform) element.style.transform = transform;
}

/** Pastilles des fils ouverts, à taille constante, et carte du fil gardée à côté de la sienne. */
export default function CommentPins({ ref, pins, card, focusRequest, placing, surface, open, move, aim, reposition, scroll }: {
  ref: Ref<CommentPinsHandle>;
  pins: readonly CanvasCommentPin[];
  card?: { id: string; place?: CommentPlace; element: HTMLElement | null };
  focusRequest?: RefObject<string | null>;
  /** Outil Commentaire en main : l’objet sous la souris se marque. */
  placing: boolean;
  surface: () => HTMLElement | null;
  open?: (id: string) => void;
  move?: (id: string, place: CommentPlace) => void;
  aim: (pointer: PlacementPointer) => CommentAim | undefined;
  /** Demande au canevas de rappeler `position` à la prochaine image. */
  reposition: () => void;
  /** Fait défiler la vue vers le bas du tableau. */
  scroll: (distance: number) => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const drag = useRef<{ id: string; pointer: PlacementPointer; aim?: CommentAim } | null>(null);
  const suppressClick = useRef(false);
  const mouse = useRef<PlacementPointer | null>(null);
  const armed = useRef(placing);
  armed.current = placing;
  const revealed = useRef<string | undefined>(undefined);
  const cardElement = card?.element;

  function position(scene: CommentPinScene) {
    const root = layer.current;
    if (!root) return;
    const size = window.matchMedia('(pointer: coarse)').matches ? 44 : 36;
    if (root.style.getPropertyValue('--comment-pin-size') !== `${size}px`) root.style.setProperty('--comment-pin-size', `${size}px`);
    const located = new Map(pins.flatMap(pin => {
      const found = scene.locate(pin.place);
      return found ? [[pin.id, found]] : [];
    }));
    const dragged = drag.current;
    const options = { width: scene.width, height: scene.height, size, spacing: size === 44 ? 44 : 24, obstacles: scene.obstacles };
    const shown = scene.hidden ? [] : pins.flatMap(({ id, place }) => {
      const found = located.get(id);
      return found?.visible && id !== dragged?.id ? [{ id, box: found.box, ...('objectId' in place && { objectId: place.objectId }) }] : [];
    });
    const spots = layoutCommentPins(shown, options);
    if (dragged) {
      const area = root.getBoundingClientRect();
      dragged.aim = aim(dragged.pointer);
      spots.set(dragged.id, pointPinSpot({ x: dragged.pointer.clientX - area.left, y: dragged.pointer.clientY - area.top }, size));
    }
    if (target.current) {
      const box = dragged ? dragged.aim?.box : placing && mouse.current ? aim(mouse.current)?.box : undefined;
      setHidden(target.current, !box);
      if (box) {
        moveTo(target.current, Math.round(box.x), Math.round(box.y));
        target.current.style.width = `${Math.round(box.width)}px`;
        target.current.style.height = `${Math.round(box.height)}px`;
      }
    }

    for (const button of root.querySelectorAll<HTMLButtonElement>('[data-comment-id]')) {
      const id = button.dataset.commentId!;
      const spot = spots.get(id);
      if (!spot) {
        if (button === document.activeElement) surface()?.focus({ preventScroll: true });
        setHidden(button, true);
        button.tabIndex = -1;
        continue;
      }
      moveTo(button, spot.x, spot.y);
      button.toggleAttribute('data-dragging', id === dragged?.id);
      button.toggleAttribute('data-refused', id === dragged?.id && !dragged.aim);
      const text = located.get(id)?.text?.trim().replace(/\s+/gu, ' ').slice(0, 60);
      const name = button.dataset.name + (text ? `, sur « ${text} »` : '');
      if (button.getAttribute('aria-label') !== name) button.setAttribute('aria-label', name);
      setHidden(button, false);
      if (id !== 'new') button.tabIndex = 0;
      if (focusRequest?.current === id) {
        focusRequest.current = null;
        const active = document.activeElement;
        if (!active || active === document.body || active === surface()) button.focus({ preventScroll: true });
      }
    }

    if (!card || !cardElement) { revealed.current = undefined; return; }
    cardElement.toggleAttribute('data-dragging', card.id === dragged?.id);
    const place = pins.find(pin => pin.id === card.id)?.place ?? card.place;
    const found = located.get(card.id) ?? (place && scene.locate(place));
    const spot = spots.get(card.id) ?? (found && layoutCommentPins([{ id: card.id, box: found.box }], options).get(card.id));
    if (cardElement.dataset.sheet !== undefined) {
      cardElement.style.removeProperty('transform');
      if (spot && scene.settled && !dragged && revealed.current !== card.id) {
        revealed.current = card.id;
        // Sa vraie attache, sans les barres : une fois la vue défilée, elles ne l’écartent plus.
        const { y } = layoutCommentPins(shown, { ...options, height: Infinity, obstacles: [] }).get(card.id) ?? spot;
        const covered = y + size + edge - (cardElement.getBoundingClientRect().top - root.getBoundingClientRect().top);
        if (covered > 0) scroll(covered);
      }
    } else {
      const room = `${Math.max(0, scene.free.height - 2 * edge)}px`;
      if (cardElement.style.getPropertyValue('--comment-card-room') !== room) cardElement.style.setProperty('--comment-card-room', room);
      const { offsetWidth: width, offsetHeight: height } = cardElement;
      const { x, y } = spot ? commentCardSpot(spot, size, { width, height }, scene.free) : { x: scene.free.x + (scene.free.width - width) / 2, y: scene.free.y + edge };
      // L’objet a disparu pendant la lecture : la carte reste où elle est.
      if (spot || !cardElement.style.transform) moveTo(cardElement, x, y);
    }
    if (cardElement.dataset.placed === undefined) cardElement.dataset.placed = '';
  }

  useImperativeHandle(ref, () => ({ position }));

  useLayoutEffect(reposition, [pins, card?.id, card?.place, cardElement, placing]);

  useEffect(() => {
    if (!cardElement) return;
    const observer = new ResizeObserver(reposition);
    observer.observe(cardElement);
    return () => observer.disconnect();
  }, [cardElement]);

  function stop() {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
    if (!drag.current) return;
    drag.current = null;
    reposition();
  }

  useEffect(() => {
    const root = layer.current;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      surface()?.dispatchEvent(new WheelEvent('wheel', event));
    };
    const abandon = (event: Event) => {
      if (!drag.current) return;
      if (event instanceof KeyboardEvent) {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
      }
      stop();
    };
    const canvas = surface();
    const track = (event: PointerEvent) => {
      const over = event.type === 'pointermove' && event.pointerType === 'mouse' && !event.buttons;
      mouse.current = over ? { clientX: event.clientX, clientY: event.clientY } : null;
      if (armed.current) reposition();
    };
    root?.addEventListener('wheel', wheel, { passive: false });
    canvas?.addEventListener('pointermove', track);
    canvas?.addEventListener('pointerleave', track);
    window.addEventListener('keydown', abandon, true);
    window.addEventListener('blur', abandon);
    return () => {
      root?.removeEventListener('wheel', wheel);
      canvas?.removeEventListener('pointermove', track);
      canvas?.removeEventListener('pointerleave', track);
      window.removeEventListener('keydown', abandon, true);
      window.removeEventListener('blur', abandon);
      stop();
    };
  }, []);

  function pressPin(event: ReactPointerEvent<HTMLButtonElement>, { id, movable }: CanvasCommentPin) {
    if (event.button !== 0 || !event.isPrimary) return;
    suppressClick.current = false;
    if (!movable || press.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const held: Press = { id, pointer: event.pointerId, x: event.clientX, y: event.clientY, armed: event.pointerType !== 'touch', timer: 0 };
    if (!held.armed) held.timer = window.setTimeout(() => { held.armed = true; }, touchHold);
    press.current = held;
  }

  function dragPin(event: ReactPointerEvent<HTMLButtonElement>) {
    const held = press.current;
    if (!held || held.pointer !== event.pointerId) return;
    if (!drag.current) {
      if (Math.hypot(event.clientX - held.x, event.clientY - held.y) < dragDistance) return;
      suppressClick.current = true;
      if (!held.armed) { stop(); return; }
    }
    drag.current = { id: held.id, pointer: { clientX: event.clientX, clientY: event.clientY } };
    reposition();
  }

  function dropPin(event: ReactPointerEvent<HTMLButtonElement>) {
    if (press.current?.pointer !== event.pointerId) return;
    const dropped = drag.current && { id: drag.current.id, aim: aim(event) };
    stop();
    if (dropped?.aim) move?.(dropped.id, dropped.aim.place);
  }

  return <div className="canvas-comment-pins" ref={layer}>
    <div className="comment-drop-target" ref={target} hidden/>
    {pins.map(pin => <Pin key={pin.id} pin={pin} active={pin.id === card?.id} surface={surface} suppressClick={suppressClick} open={open}
      handlers={{ onPointerDown: event => pressPin(event, pin), onPointerMove: dragPin, onPointerUp: dropPin, onPointerCancel: stop, onLostPointerCapture: stop }}/>)}
  </div>;
}

type PinHandler = (event: ReactPointerEvent<HTMLButtonElement>) => void;

function Pin({ pin, active, surface, suppressClick, open, handlers }: {
  pin: CanvasCommentPin;
  active: boolean;
  surface: () => HTMLElement | null;
  suppressClick: RefObject<boolean>;
  open?: (id: string) => void;
  handlers: Record<'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture', PinHandler>;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const { id, place, count, authorName, color, preview, movable } = pin;

  useLayoutEffect(() => {
    const element = button.current;
    return () => { if (element && document.activeElement === element) surface()?.focus({ preventScroll: true }); };
  }, []);

  return <button ref={button} type="button" className="comment-pin" hidden tabIndex={-1} aria-label={pinName(pin)} data-name={pinName(pin)}
    aria-haspopup={id === 'new' ? undefined : 'dialog'} aria-expanded={id === 'new' ? undefined : active}
    data-testid="canvas-comment-pin" data-comment-id={id} data-object-id={'objectId' in place ? place.objectId : undefined}
    data-active={active || undefined} data-movable={movable || undefined} title={preview ? `${authorName} · ${preview}` : undefined}
    onContextMenu={event => event.preventDefault()} {...handlers}
    // Déplacer la bulle en cours n’interrompt pas la saisie.
    onMouseDown={id === 'new' ? event => event.preventDefault() : undefined}
    onClick={event => {
      if (id === 'new' || suppressClick.current && event.detail !== 0) return;
      open?.(id);
    }}>
    <Avatar name={authorName} color={color} small decorative/>
    {count > 1 && <span className="comment-pin__count" aria-hidden="true">{count}</span>}
  </button>;
}
