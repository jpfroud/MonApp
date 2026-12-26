import { useEffect, useEffectEvent, useRef, useState } from 'react';
import PlacementPreview from '../board-shell/PlacementPreview';
import { Icon } from '../ui';
import type { PlacementBox, PlacementPointer } from '../use-placement-drag';
import { plural, t } from '../i18n/text.ts';

/**
 * Pose des objets repris d’une version : la silhouette suit le pointeur, un clic sur le tableau les dépose.
 * Au clavier, le bouton les pose au centre de la vue. Deux doigts déplacent toujours la vue.
 */
export default function PlaceRecovered({ count, surface, place, cancel }: {
  count: number;
  surface: HTMLElement | null;
  place: (position: PlacementPointer | undefined, commit: boolean) => PlacementBox | undefined;
  cancel: () => void;
}) {
  const [preview, setPreview] = useState<PlacementBox>();
  /** Appui retenu : il posera les objets s’il se relâche seul. */
  const held = useRef<{ canvas: HTMLCanvasElement; event: PointerEvent } | null>(null);
  const handingBack = useRef(false);
  const spaceHeld = useRef(false);
  const boardCanvas = ({ target }: Event) => target instanceof HTMLCanvasElement && target.tabIndex === 0 && surface?.contains(target) ? target : null;

  const press = useEffectEvent((event: PointerEvent) => {
    if (handingBack.current) return;
    const first = held.current;
    if (first) {
      held.current = null;
      setPreview(undefined);
      // Le tableau n’a pas vu le premier doigt : il lui est rendu avant le second, et le geste à deux doigts commence.
      const { pointerId, pointerType, isPrimary, clientX, clientY } = first.event;
      handingBack.current = true;
      first.canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId, pointerType, isPrimary, clientX, clientY, buttons: 1, bubbles: true, cancelable: true }));
      handingBack.current = false;
      return;
    }
    // La barre d’espace et le clic du milieu déplacent toujours la vue.
    const canvas = event.isPrimary && event.button === 0 && !spaceHeld.current && boardCanvas(event);
    if (!canvas) return;
    held.current = { canvas, event };
    event.preventDefault();
    event.stopPropagation();
  });
  const move = useEffectEvent((event: PointerEvent) => {
    const first = held.current;
    if (first ? first.event.pointerId !== event.pointerId : !event.isPrimary || event.pointerType === 'touch') return;
    if (first) first.event = event;
    setPreview(event.buttons > 1 ? undefined : place(event, false));
  });
  const release = useEffectEvent((event: PointerEvent) => {
    if (held.current?.event.pointerId !== event.pointerId) return;
    held.current = null;
    event.stopPropagation();
    if (event.type === 'pointerup') place(event, true);
    setPreview(undefined);
  });
  const key = useEffectEvent((event: KeyboardEvent) => {
    if (event.code === 'Space') spaceHeld.current = event.type === 'keydown';
    if (event.type !== 'keydown' || event.key !== 'Escape' || event.isComposing) return;
    // Un menu ou une fenêtre ouverts par-dessus se ferment d’abord.
    if (event.target instanceof Element && event.target.closest('dialog, [role=menu], .board-popover')) return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  });

  useEffect(() => {
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    window.addEventListener('pointerdown', event => press(event), options);
    window.addEventListener('pointermove', event => move(event), options);
    window.addEventListener('pointerup', event => release(event), options);
    window.addEventListener('pointercancel', event => release(event), options);
    window.addEventListener('keydown', event => key(event), options);
    window.addEventListener('keyup', event => key(event), options);
    // La vue vient de bouger : la silhouette ne montrerait plus le bon endroit.
    window.addEventListener('wheel', () => setPreview(undefined), { ...options, passive: true });
    window.addEventListener('blur', () => { held.current = null; spaceHeld.current = false; setPreview(undefined); }, options);
    return () => controller.abort();
  }, []);

  return <div className="board-attention">
    <Icon name="history" size={16}/>
    <span role="status">{plural(count, 'Cliquez à l’endroit où poser l’objet récupéré.', 'Cliquez à l’endroit où poser les {count} objets récupérés.', { count })}</span>
    <button type="button" className="button button-primary" autoFocus onClick={() => place(undefined, true)}>{t('Placer au centre')}</button>
    <button type="button" className="button button-secondary" onClick={cancel}>{t('Annuler')}</button>
    <PlacementPreview surface={surface} box={preview} className="placement-preview--recovered"/>
  </div>;
}
