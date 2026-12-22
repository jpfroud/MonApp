import { useEffect, useEffectEvent, useRef, useState } from 'react';
import PlacementPreview from '../board-shell/PlacementPreview';
import { Icon } from '../ui';
import type { PlacementBox, PlacementPointer } from '../use-placement-drag';

/**
 * Pose des objets repris d’une version : la silhouette suit le pointeur, un clic sur le tableau les dépose.
 * Au clavier, le bouton les pose au centre de la vue.
 */
export default function PlaceRecovered({ count, surface, place, cancel }: {
  count: number;
  surface: HTMLElement | null;
  place: (position: PlacementPointer | undefined, commit: boolean) => PlacementBox | undefined;
  cancel: () => void;
}) {
  const [preview, setPreview] = useState<PlacementBox>();
  const pressed = useRef<number | null>(null);
  const spaceHeld = useRef(false);
  const onCanvas = (event: Event) => event.target instanceof HTMLCanvasElement && event.target.tabIndex === 0 && Boolean(surface?.contains(event.target));

  const press = useEffectEvent((event: PointerEvent) => {
    // Un second doigt annule l’appui ; la barre d’espace et le clic du milieu déplacent toujours la vue.
    if (pressed.current !== null) {
      pressed.current = null;
      setPreview(undefined);
    } else if (event.isPrimary && event.button === 0 && !spaceHeld.current && onCanvas(event)) pressed.current = event.pointerId;
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  const move = useEffectEvent((event: PointerEvent) => {
    if (event.isPrimary && (pressed.current === null || pressed.current === event.pointerId)) setPreview(event.buttons > 1 ? undefined : place(event, false));
  });
  const release = useEffectEvent((event: PointerEvent) => {
    if (pressed.current !== event.pointerId) return;
    pressed.current = null;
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
    window.addEventListener('blur', () => { pressed.current = null; spaceHeld.current = false; setPreview(undefined); }, options);
    return () => controller.abort();
  }, []);

  return <div className="board-attention">
    <Icon name="history" size={16}/>
    <span role="status">{count === 1 ? 'Cliquez à l’endroit où poser l’objet récupéré.' : `Cliquez à l’endroit où poser les ${count} objets récupérés.`}</span>
    <button type="button" className="button button-primary" autoFocus onClick={() => place(undefined, true)}>Placer au centre</button>
    <button type="button" className="button button-secondary" onClick={cancel}>Annuler</button>
    <PlacementPreview surface={surface} box={preview} className="placement-preview--recovered"/>
  </div>;
}
