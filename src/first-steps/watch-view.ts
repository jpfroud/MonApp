import { holdsBoardFocus } from '../typing/typed-keys';
import { viewMoved, type GuideView } from './first-steps';

const settleTime = 350;
/** En deçà, un appui reste un appui : la main tremble un peu. */
const travel = 8;

/**
 * Signale un déplacement de la vue voulu par la personne : glisser, molette, touches, boutons de navigation, mini-carte.
 * Les mouvements que l’application fait d’elle-même ne comptent pas : au téléphone, elle s’approche de la note
 * qu’on écrit, puis rend la vue d’avant dès qu’on touche ailleurs.
 */
export function watchView(view: { readonly current: GuideView }, moved: () => void) {
  const presses = new Map<number, { clientX: number; clientY: number }>();
  let from: GuideView | undefined;
  let timer = 0;

  const watch = (event: Event) => {
    const { target } = event;
    if (!(target instanceof Element)) return;
    const onBoard = holdsBoardFocus(target) || target === document.body;
    if (!onBoard && !target.closest('.board-navigation-area, .canevif-minimap')) return;
    if (event instanceof PointerEvent) {
      const { pointerId, clientX, clientY, type } = event;
      if (type === 'pointerdown') {
        presses.set(pointerId, { clientX, clientY });
        from ??= { ...view.current };
        return;
      }
      const start = presses.get(pointerId);
      if (!start) return;
      if (type !== 'pointermove') presses.delete(pointerId);
      if (onBoard && Math.hypot(clientX - start.clientX, clientY - start.clientY) < travel) {
        if (!timer && !presses.size) from = undefined;
        return;
      }
    }
    from ??= { ...view.current };
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = 0;
      if (from && viewMoved(from, view.current)) moved();
      from = undefined;
    }, settleTime);
  };
  const gestures = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'wheel', 'keydown'];
  for (const type of gestures) window.addEventListener(type, watch, { capture: true, passive: true });
  return () => {
    window.clearTimeout(timer);
    for (const type of gestures) window.removeEventListener(type, watch, { capture: true });
  };
}
