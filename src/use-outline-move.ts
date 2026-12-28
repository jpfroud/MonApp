import { useCallback, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes } from 'react';
import type { BranchRow as Step } from './outline-branches';
import { t } from './i18n/text.ts';

type MoveStep = (id: string, anchorId: string, side: 'before' | 'after', trigger: HTMLButtonElement) => void;
type Gesture = {
  source: number; steps: Step[]; scope: string; tiles: boolean;
  handle: HTMLButtonElement;
  position: number;
  pointer?: { id: number; x: number; y: number; startX: number; startY: number; moving: boolean };
};
type Marker = { source: number; position: number; dragging: boolean };

function insertionIndex(list: HTMLOListElement, x: number, y: number, gesture: Gesture) {
  const box = list.getBoundingClientRect();
  if (x < box.left || y < box.top || x >= box.left + list.clientWidth || y >= box.top + list.clientHeight) return -1;
  // Hit-test independently of pointer capture. Gaps between adjoining rows also accept a drop.
  let row: HTMLElement | null = null;
  for (const [dx, dy] of [[0, 0], [0, -5], [0, 5], [-5, 0], [5, 0]]) {
    const target = document.elementFromPoint(x + dx, y + dy)?.closest<HTMLElement>('[data-outline-index]');
    if (target?.parentElement === list) { row = target; break; }
  }
  if (!row) return -1;
  const anchor = Number(row.dataset.outlineIndex);
  const rect = row.getBoundingClientRect();
  const after = gesture.tiles && rect.width < list.clientWidth * .9
    ? x >= rect.left + rect.width / 2 : y >= rect.top + rect.height / 2;
  const source = gesture.steps[gesture.source];
  const target = gesture.steps[anchor];
  if (!target || target.siblings !== source.siblings) return -1;
  const slot = target.rank + Number(after);
  return source.siblings[slot > source.rank ? slot - 1 : slot];
}

export function useOutlineMove(steps: Step[], tiles: boolean, scope: string | undefined, move?: MoveStep) {
  const list = useRef<HTMLOListElement>(null);
  const active = useRef<Gesture | undefined>(undefined);
  const frame = useRef<number | undefined>(undefined);
  const suppressClick = useRef(false);
  const pressed = useRef<{ x: number; y: number } | undefined>(undefined);
  const [marker, setMarker] = useState<Marker>();
  const [message, setMessage] = useState('');
  const available = !!move && !!scope && steps.length > 1;

  function valid(gesture: Gesture) {
    return available && scope === gesture.scope && gesture.tiles === tiles && steps.length === gesture.steps.length
      && steps.every((step, index) => step.id === gesture.steps[index].id && step.generation === gesture.steps[index].generation
        && step.note === gesture.steps[index].note && step.parentId === gesture.steps[index].parentId
        && step.expanded === gesture.steps[index].expanded);
  }
  function stop() {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
    const gesture = active.current;
    active.current = undefined;
    // Keep native capture until pointerup so an aborted drag cannot click the backdrop.
    if (gesture?.pointer) suppressClick.current = true;
  }
  function finish(commit: boolean) {
    const gesture = active.current;
    if (!gesture) return;
    stop();
    setMarker(undefined);
    const { source, position } = gesture;
    const anchor = steps[position];
    if (!commit || !valid(gesture) || !anchor || position === source || anchor.parentId !== steps[source].parentId) {
      if (!gesture.pointer && document.activeElement === gesture.handle) {
        gesture.handle.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
      setMessage(commit && position === source ? t('L’étape reste à sa place.') : t('Déplacement annulé.'));
      return;
    }
    setMessage('');
    move?.(steps[source].id, anchor.id, position < source ? 'before' : 'after', gesture.handle);
  }
  function mark(gesture: Gesture, position: number) {
    gesture.position = position;
    const dragging = Boolean(gesture.pointer?.moving);
    setMarker(last => last && last.position === position && last.source === gesture.source && last.dragging === dragging
      ? last : { position, source: gesture.source, dragging });
    const target = gesture.steps[position];
    setMessage(target ? t('Position {number} sur {count}', { number: target.rank + 1, count: target.siblings.length }) : t('Relâchez pour annuler.'));
  }
  useLayoutEffect(() => {
    if (active.current && !valid(active.current)) finish(false);
  });
  useLayoutEffect(() => {
    function cancel() { if (active.current) finish(false); }
    function escape(event: KeyboardEvent) {
      if (!active.current || event.key !== 'Escape') return;
      event.stopPropagation();
      event.preventDefault();
      cancel();
    }
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', cancel);
    return () => {
      stop();
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancel);
    };
  }, []);

  function updatePointer() {
    frame.current = undefined;
    const gesture = active.current;
    const pointer = gesture?.pointer;
    const root = list.current;
    if (!root || !gesture || !pointer?.moving) return;
    const { x, y } = pointer;
    const box = root.getBoundingClientRect();
    if (x >= box.left && x < box.right && y >= box.top && y < box.bottom) {
      const delta = y < box.top + 32 ? -1 : y > box.bottom - 32 ? 1 : 0;
      const before = root.scrollTop;
      if (delta) root.scrollTop += delta * 12;
      if (before !== root.scrollTop) frame.current = requestAnimationFrame(updatePointer);
    }
    mark(gesture, insertionIndex(root, x, y, gesture));
  }

  function begin(handle: HTMLButtonElement, source: number) {
    if (!scope || !available) return;
    if (active.current) finish(false);
    const gesture: Gesture = { source, steps, scope, tiles, handle, position: source };
    active.current = gesture;
    return gesture;
  }
  function toggle(handle: HTMLButtonElement, index: number) {
    if (active.current?.pointer) return;
    if (active.current?.handle === handle) return finish(true);
    handle.focus({ preventScroll: true });
    const gesture = begin(handle, index);
    if (gesture) mark(gesture, index);
  }
  function bind(index: number): ButtonHTMLAttributes<HTMLButtonElement> {
    return {
      'aria-pressed': marker?.source === index,
      'aria-disabled': !available,
      'aria-description': t('Glissez, ou utilisez Entrée, les flèches puis Entrée. Échap pour annuler.'),
      title: t('Glisser pour déplacer ou cliquer puis utiliser les flèches'),
      onPointerDown(event) {
        if (event.button !== 0 || !event.isPrimary || active.current?.pointer || !available) return;
        // A native mouse-down in WebKit would blur this button immediately after focus.
        event.preventDefault();
        suppressClick.current = false;
        const handle = event.currentTarget;
        handle.focus({ preventScroll: true });
        const gesture = active.current?.handle === handle ? active.current : begin(handle, index);
        if (!gesture) return;
        handle.setPointerCapture(event.pointerId);
        gesture.pointer = { id: event.pointerId, startX: event.clientX, startY: event.clientY,
          x: event.clientX, y: event.clientY, moving: false };
      },
      onPointerMove(event) {
        const pointer = active.current?.pointer;
        if (!pointer || pointer.id !== event.pointerId) return;
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        if (!pointer.moving && Math.hypot(pointer.x - pointer.startX, pointer.y - pointer.startY) < 4) return;
        pointer.moving = true;
        if (frame.current === undefined) frame.current = requestAnimationFrame(updatePointer);
      },
      onPointerUp(event) {
        const gesture = active.current;
        const pointer = gesture?.pointer;
        if (!gesture || !pointer || pointer.id !== event.pointerId) return;
        if (!pointer.moving && Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) < 4) {
          // A short tap is followed by a native click, including on touch screens.
          gesture.pointer = undefined;
          if (!marker) active.current = undefined;
          return;
        }
        gesture.position = list.current ? insertionIndex(list.current, event.clientX, event.clientY, gesture) : -1;
        finish(true);
      },
      onLostPointerCapture(event) {
        if (active.current?.pointer?.id === event.pointerId) finish(false);
      },
      onPointerCancel(event) {
        if (active.current?.pointer?.id === event.pointerId) finish(false);
      },
      onBlur(event) {
        if (active.current?.handle === event.currentTarget) finish(false);
      },
      onClick(event) {
        if (event.detail === 0 || !suppressClick.current) toggle(event.currentTarget, index);
        suppressClick.current = false;
      },
      onKeyDown(event) {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (!event.repeat) toggle(event.currentTarget, index);
          return;
        }
        const gesture = active.current;
        if (!gesture || gesture.pointer || gesture.handle !== event.currentTarget) return;
        const { rank, siblings } = steps[gesture.position];
        let next = rank;
        switch (event.key) {
          case 'ArrowUp': case 'ArrowLeft': next--; break;
          case 'ArrowDown': case 'ArrowRight': next++; break;
          case 'Home': next = 0; break;
          case 'End': next = siblings.length - 1; break;
          default: return;
        }
        event.preventDefault();
        event.stopPropagation();
        const position = siblings[Math.max(0, Math.min(siblings.length - 1, next))];
        mark(gesture, position);
        const line = position > index ? steps[position].branchEnd : position;
        list.current?.children[line]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      },
    };
  }
  /** L’étape entière se glisse à la souris ; un clic garde son effet, et le doigt continue de faire défiler la liste. */
  function bindStep(index: number): Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture' | 'onClickCapture'> {
    const { onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture } = bind(index);
    return {
      onPointerDown(event) {
        pressed.current = undefined;
        if (event.pointerType !== 'mouse' || event.button !== 0 || !event.isPrimary || active.current || !available) return;
        suppressClick.current = false;
        pressed.current = { x: event.clientX, y: event.clientY };
        // Dès l’appui : un geste rapide sort de la ligne avant le premier mouvement reçu, et prendrait sa voisine.
        event.currentTarget.setPointerCapture(event.pointerId);
      },
      onPointerMove(event) {
        const start = pressed.current;
        if (start && !(event.buttons & 1)) pressed.current = undefined;
        else if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 4) {
          pressed.current = undefined;
          const handle = event.currentTarget;
          const gesture = begin(handle, index);
          if (!gesture) return;
          gesture.pointer = { id: event.pointerId, startX: start.x, startY: start.y, x: event.clientX, y: event.clientY, moving: false };
        }
        onPointerMove?.(event);
      },
      onPointerUp(event) { pressed.current = undefined; onPointerUp?.(event); },
      onPointerCancel, onLostPointerCapture,
      onClickCapture(event) {
        if (event.detail !== 0 && suppressClick.current) { event.preventDefault(); event.stopPropagation(); }
        suppressClick.current = false;
      },
    };
  }
  function insertion(index: number) {
    if (!marker || marker.position === marker.source || !steps[marker.position]) return;
    if (marker.position < marker.source) return marker.position === index ? 'before' : undefined;
    return steps[marker.position].branchEnd === index ? 'after' : undefined;
  }
  const dismiss = useCallback(() => { if (!active.current) setMessage(''); }, []);
  return { list, bind, bindStep, insertion, message, marker, dismiss };
}
