import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PlacementBox } from '../use-placement-drag';
import PlacementPreview from './PlacementPreview';
import type { ToolDrag } from './quick-place';

/** Barres, champs et menus posés sur le canevas gardent leurs propres clics. */
const ownClicks = 'button, a, input, textarea, select, [role="toolbar"], [role="dialog"], [role="menu"]';
/** Touches qui servent à naviguer pendant que l’objet attend sous le pointeur. */
const navigationKeys = new Set([' ', 'Control', 'Shift', 'Alt', 'Meta', '+', '-', '=', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

/** Un outil choisi d’un clic suit le pointeur ; le clic suivant sur le tableau pose l’objet à cet endroit. */
export default function ArmedPlacement({ toolId, label, drag, surface, cancel }: {
  toolId: string; label: string; drag: ToolDrag; surface: HTMLElement; cancel: () => void;
}) {
  const [box, setBox] = useState<PlacementBox>();
  const latest = useRef({ drag, cancel });
  latest.current = { drag, cancel };

  useEffect(() => {
    let pressed = false;
    let frame = 0;
    let pointer: { clientX: number; clientY: number } | undefined;
    const onBoard = ({ target }: Event) => target instanceof Element && surface.contains(target) && !target.closest(ownClicks);
    const show = () => setBox(pointer && latest.current.drag.place(pointer, false));
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointer = onBoard(event) ? { clientX: event.clientX, clientY: event.clientY } : undefined;
      show();
    };
    // La vue a zoomé ou glissé : l’aperçu reprend la bonne taille à l’image suivante.
    const wheel = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { frame = requestAnimationFrame(show); }); };
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary) return;
      pressed = onBoard(event);
      if (pressed) event.stopPropagation();
      // Le bouton de l’outil le désarme lui-même ; tout autre clic abandonne la pose et garde son effet.
      else if (!(event.target instanceof Element && event.target.closest(`[data-tool="${toolId}"]`))) latest.current.cancel();
    };
    const hold = (event: Event) => {
      if (!pressed) return;
      event.stopPropagation();
      // Le canevas ne reprend pas le focus que la saisie va recevoir.
      if (event.type === 'mousedown') event.preventDefault();
    };
    const click = (event: MouseEvent) => {
      if (!pressed) return;
      pressed = false;
      event.stopPropagation();
      event.preventDefault();
      latest.current.drag.place(event, true);
      latest.current.cancel();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (navigationKeys.has(event.key) || event.ctrlKey || event.metaKey) return;
      latest.current.cancel();
    };
    const listeners = [['pointermove', move], ['pointerdown', down], ['mousedown', hold], ['pointerup', hold], ['mouseup', hold], ['click', click], ['keydown', key]] as const;
    for (const [type, listener] of listeners) window.addEventListener(type, listener as EventListener, true);
    window.addEventListener('wheel', wheel, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      for (const [type, listener] of listeners) window.removeEventListener(type, listener as EventListener, true);
      window.removeEventListener('wheel', wheel, true);
    };
  }, [surface, toolId]);

  return <>
    {box && <PlacementPreview surface={surface} box={box} {...drag.silhouette(box)}/>}
    {createPortal(<div className="board-lens" role="status" data-armed>{label}<span>Cliquez sur le tableau · Échap pour annuler</span></div>, surface)}
  </>;
}
