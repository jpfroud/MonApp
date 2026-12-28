/**
 * Ce qui se glisse par-dessus le tableau (carte, note privée, bord d’un tableau, pastille, recadrage) prend le premier doigt pour lui.
 * Un second doigt annonce un pincement : le glisser s’abandonne, et le tableau reçoit les deux doigts. Rien n’a changé au serveur.
 * L’élément le permet par `data-yields-pinch`, et abandonne son geste sur `pointercancel`.
 */
const yielding = '[data-yields-pinch]';
/** Appuis rendus au tableau : ils ne comptent pas comme un nouveau toucher ailleurs. */
const returned = new WeakSet<Event>();
export const isReturnedTouch = (event: Event) => returned.has(event);

export function watchPinch(canvas: HTMLCanvasElement) {
  /** Doigts posés : où chacun s’est posé, et où il est. */
  const fingers = new Map<number, { target: EventTarget | null; at: PointerEvent }>();
  const surface = canvas.closest('.canvas-area') ?? canvas.parentElement;
  const yields = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest(yielding)) && Boolean(surface?.contains(target));
  function send(target: EventTarget, type: 'pointerdown' | 'pointercancel', { pointerId, isPrimary, clientX, clientY }: PointerEvent) {
    const event = new PointerEvent(type, { pointerId, pointerType: 'touch', isPrimary, clientX, clientY, buttons: type === 'pointerdown' ? 1 : 0, bubbles: true, cancelable: true });
    returned.add(event);
    target.dispatchEvent(event);
  }
  function press(event: PointerEvent) {
    if (event.pointerType !== 'touch' || returned.has(event)) return;
    // Un premier doigt oublié (élément retiré, geste repris par le navigateur) ne compte plus.
    if (event.isPrimary) fingers.clear();
    const first = fingers.values().next().value;
    fingers.set(event.pointerId, { target: event.target, at: event });
    if (!first?.target || fingers.size > 2) return;
    const held = yields(first.target), over = yields(event.target);
    if (!(held || first.target === canvas) || !(over || event.target === canvas) || !held && !over) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (held) {
      send(first.target, 'pointercancel', first.at);
      send(canvas, 'pointerdown', first.at);
    }
    send(canvas, 'pointerdown', event);
  }
  const move = (event: PointerEvent) => { const finger = fingers.get(event.pointerId); if (finger) finger.at = event; };
  const lift = (event: PointerEvent) => { if (!returned.has(event)) fingers.delete(event.pointerId); };
  const controller = new AbortController(), options = { capture: true, signal: controller.signal };
  window.addEventListener('pointerdown', press, options);
  window.addEventListener('pointermove', move, options);
  window.addEventListener('pointerup', lift, options);
  window.addEventListener('pointercancel', lift, options);
  return () => controller.abort();
}
