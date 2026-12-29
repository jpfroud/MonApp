import { useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent as ReactPointerEvent, type Ref, type RefObject } from 'react';
import type { CanvasCommentPin, CommentPlace } from '../model';
import { holdsBoardFocus } from '../typing/typed-keys';
import type { PlacementPointer } from '../use-placement-drag';
import { Avatar } from '../ui';
import CommentPreview from './CommentPreview';
import { commentCardSpot, layoutCommentPins, pointPinSpot, type ScreenBox } from './comment-pin-layout';
import './comments.css';
import { plural, t } from '../i18n/text.ts';

const dragDistance = 5;
/** Au toucher, la pastille se tient un instant avant de se glisser : un balayage ne la déplace pas. */
const touchHold = 350;
const edge = 8;
/** Le temps de traverser une pastille sans la lire, puis de rejoindre son aperçu. */
const previewDelay = 250;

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
  /** Place d’un fil à l’écran ; `id` retrouve la dernière connue si son objet vient de disparaître. */
  locate: (id: string, place: CommentPlace) => { box: ScreenBox; visible: boolean; text?: string } | undefined;
}

export interface CommentPinsHandle {
  position: (scene: CommentPinScene) => void;
}

type Press = { id: string; pointer: number; x: number; y: number; armed: boolean; timer: number };

const pinName = ({ id, authorName, count, unread }: CanvasCommentPin) => id === 'new' ? t('Nouveau commentaire')
  : unread
    ? plural(count, 'Ouvrir le fil de {name} : {count} message, non lu', 'Ouvrir le fil de {name} : {count} messages, non lu', { name: authorName, count })
    : plural(count, 'Ouvrir le fil de {name} : {count} message', 'Ouvrir le fil de {name} : {count} messages', { name: authorName, count });

function setHidden(element: HTMLElement, hidden: boolean) {
  if (element.hidden !== hidden) element.hidden = hidden;
}

function moveTo(element: HTMLElement, x: number, y: number) {
  const transform = `translate(${x}px, ${y}px)`;
  if (element.style.transform !== transform) element.style.transform = transform;
}

/** Pastilles des fils ouverts, à taille constante, et carte du fil gardée à côté de la sienne. */
export default function CommentPins({ ref, pins, card, focusRequest, placing, surface, open, menu, move, aim, reposition, scroll }: {
  ref: Ref<CommentPinsHandle>;
  pins: readonly CanvasCommentPin[];
  card?: { id: string; place?: CommentPlace; element: HTMLElement | null };
  focusRequest?: RefObject<string | null>;
  /** Outil Commentaire en main : l’objet sous la souris se marque. */
  placing: boolean;
  surface: () => HTMLElement | null;
  open?: (id: string) => void;
  menu?: (id: string, anchor: HTMLButtonElement) => void;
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
  const [previewId, setPreviewId] = useState<string>();
  const previewTimer = useRef(0);
  const previewElement = useRef<HTMLDivElement>(null);
  const restoringFocus = useRef(false);
  const previewName = useId();
  const previewed = previewId === card?.id ? undefined : pins.find(pin => pin.id === previewId);
  // Une pastille partie puis revenue ne rouvre pas son aperçu d’elle-même.
  useEffect(() => { if (!pins.some(pin => pin.id === previewId)) setPreviewId(undefined); }, [pins, previewId]);

  function preview(id: string | undefined, delay = previewDelay) {
    window.clearTimeout(previewTimer.current);
    if (delay) previewTimer.current = window.setTimeout(() => setPreviewId(id), delay);
    else setPreviewId(id);
  }

  function position(scene: CommentPinScene) {
    const root = layer.current;
    if (!root) return;
    const size = window.matchMedia('(pointer: coarse)').matches ? 44 : 36;
    if (root.style.getPropertyValue('--comment-pin-size') !== `${size}px`) root.style.setProperty('--comment-pin-size', `${size}px`);
    const located = new Map(pins.flatMap(pin => {
      const found = scene.locate(pin.id, pin.place);
      return found ? [[pin.id, found]] : [];
    }));
    const dragged = drag.current;
    const options = { width: scene.width, height: scene.height, size, spacing: size === 44 ? 44 : 24, obstacles: scene.obstacles };
    const shown = scene.hidden ? [] : pins.flatMap(({ id }) => {
      const found = located.get(id);
      return found?.visible && id !== dragged?.id ? [{ id, box: found.box }] : [];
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
      const name = text ? t('{name}, sur « {text} »', { name: button.dataset.name ?? '', text }) : button.dataset.name ?? '';
      if (button.getAttribute('aria-label') !== name) button.setAttribute('aria-label', name);
      setHidden(button, false);
      if (id !== 'new') button.tabIndex = 0;
      if (focusRequest?.current === id) {
        focusRequest.current = null;
        const active = document.activeElement;
        restoringFocus.current = true;
        if (!active || active === document.body || holdsBoardFocus(active)) button.focus({ preventScroll: true });
        restoringFocus.current = false;
      }
    }

    if (previewElement.current && previewed) {
      const spot = spots.get(previewed.id);
      setHidden(previewElement.current, !spot || Boolean(dragged));
      if (spot) {
        const { offsetWidth: width, offsetHeight: height } = previewElement.current;
        const { x, y } = commentCardSpot(spot, size, { width, height }, scene.free);
        moveTo(previewElement.current, x, y);
        previewElement.current.dataset.placed = '';
      }
    }

    if (!card || !cardElement) { revealed.current = undefined; return; }
    cardElement.toggleAttribute('data-dragging', card.id === dragged?.id);
    const place = pins.find(pin => pin.id === card.id)?.place ?? card.place;
    const found = located.get(card.id) ?? (place && scene.locate(card.id, place));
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

  useLayoutEffect(reposition, [pins, card?.id, card?.place, cardElement, placing, previewed]);

  /** La molette au-dessus d’une pastille ou de son aperçu agit sur le tableau. */
  function wheel(event: WheelEvent) {
    event.preventDefault();
    surface()?.dispatchEvent(new WheelEvent('wheel', event));
  }

  useEffect(() => {
    const bubble = previewElement.current;
    if (!bubble) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      preview(undefined, 0);
    };
    window.addEventListener('keydown', dismiss, true);
    bubble.addEventListener('wheel', wheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', dismiss, true);
      bubble.removeEventListener('wheel', wheel);
    };
  }, [previewed?.id]);
  useEffect(() => () => window.clearTimeout(previewTimer.current), []);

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

  // La pastille tenue s’efface, résolue ailleurs ou par une coupure : le geste s’arrête avec elle, sinon plus aucune ne se glisserait.
  useLayoutEffect(() => {
    if (press.current && !pins.some(({ id }) => id === press.current?.id)) stop();
  }, [pins]);

  function pressPin(event: ReactPointerEvent<HTMLButtonElement>, { id, movable }: CanvasCommentPin) {
    preview(undefined, 0);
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

  function pinMenu(id: string, anchor: HTMLButtonElement, held: boolean) {
    // Au doigt, l’appui long sert à glisser la pastille.
    if (press.current && !held) return;
    suppressClick.current = held;
    stop();
    preview(undefined, 0);
    menu?.(id, anchor);
  }

  /** Le clavier rendu à la pastille par sa carte ne rouvre pas l’aperçu de ce qui vient d’être lu. */
  function focusPin(event: FocusEvent<HTMLButtonElement>, id: string) {
    if (restoringFocus.current || event.relatedTarget?.closest('.comment-card') || !event.currentTarget.matches(':focus-visible')) return;
    preview(id, 0);
  }

  return <><div className="canvas-comment-pins" data-yields-pinch="" ref={layer}>
    <div className="comment-drop-target" ref={target} hidden/>
    {pins.map(pin => <Pin key={pin.id} pin={pin} active={pin.id === card?.id} surface={surface} suppressClick={suppressClick} open={open}
      menu={menu && ((anchor, held) => pinMenu(pin.id, anchor, held))}
      describedBy={previewed === pin ? previewName : undefined} onFocus={event => focusPin(event, pin.id)} onBlur={() => preview(undefined, 0)}
      handlers={{ onPointerDown: event => pressPin(event, pin), onPointerMove: dragPin, onPointerUp: dropPin, onPointerCancel: stop, onLostPointerCapture: stop,
        onPointerEnter: event => { if (event.pointerType !== 'touch' && !event.buttons && pin.id !== 'new') preview(pin.id); },
        onPointerLeave: event => { if (event.pointerType !== 'touch') preview(undefined); } }}/>)}
  </div>
  {previewed && <CommentPreview key={previewed.id} ref={previewElement} id={previewName} pin={previewed}
    onPointerEnter={() => window.clearTimeout(previewTimer.current)} onPointerLeave={() => preview(undefined)}
    onClick={() => { preview(undefined, 0); open?.(previewed.id); }}/>}</>;
}

type PinHandler = (event: ReactPointerEvent<HTMLButtonElement>) => void;

function Pin({ pin, active, surface, suppressClick, open, menu, describedBy, onFocus, onBlur, handlers }: {
  pin: CanvasCommentPin;
  active: boolean;
  surface: () => HTMLElement | null;
  suppressClick: RefObject<boolean>;
  open?: (id: string) => void;
  menu?: (anchor: HTMLButtonElement, held: boolean) => void;
  /** Aperçu affiché à côté de la pastille. */
  describedBy?: string;
  onFocus: (event: FocusEvent<HTMLButtonElement>) => void;
  onBlur: () => void;
  handlers: Record<'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture' | 'onPointerEnter' | 'onPointerLeave', PinHandler>;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const { id, place, count, authorName, color, movable, unread } = pin;

  useLayoutEffect(() => {
    const element = button.current;
    return () => { if (element && document.activeElement === element) surface()?.focus({ preventScroll: true }); };
  }, []);

  return <button ref={button} type="button" className="comment-pin" hidden tabIndex={-1} aria-label={pinName(pin)} data-name={pinName(pin)}
    aria-haspopup={id === 'new' ? undefined : 'dialog'} aria-expanded={id === 'new' ? undefined : active}
    data-testid="canvas-comment-pin" data-comment-id={id} data-object-id={'objectId' in place ? place.objectId : undefined}
    data-active={active || undefined} data-movable={movable || undefined} aria-describedby={describedBy} onFocus={onFocus} onBlur={onBlur}
    data-unread={unread || undefined}
    onContextMenu={event => { event.preventDefault(); if (id !== 'new') menu?.(event.currentTarget, event.ctrlKey); }} {...handlers}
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
