import { useLayoutEffect, useRef, type KeyboardEvent, type Ref } from 'react';
import { spacingAxes, spacingStep, type SpacingAxis } from './selection-spacing';
import './spacing-sliders.css';
import { t } from './i18n/text.ts';

export type SpacingGaps = Partial<Record<SpacingAxis, number>>;
/** Pas à ajouter à l’écart en place au moment de l’appui ; l’écran peut encore montrer le précédent. */
type Change = (axis: SpacingAxis, steps: number) => void;
export type SpacingBoxes = Partial<Record<SpacingAxis, { x: number; y: number; width: number; height: number }>>;

const names = { x: t('Écart entre les colonnes'), y: t('Écart entre les rangées') } as const;
/** L’écart n’a pas de limite ; un curseur doit pourtant en annoncer une. */
const usualGap = 100 * spacingStep;
const steps = new Map([['ArrowRight', 1], ['ArrowUp', 1], ['ArrowLeft', -1], ['ArrowDown', -1], ['PageUp', 5], ['PageDown', -5]]);

/** Les traits d’espacement au clavier : un curseur par direction, posé sur le premier intervalle. La souris et le doigt passent au travers. */
export default function SpacingSliders({ gaps, layer, change, leave }: {
  gaps: SpacingGaps; layer: Ref<HTMLDivElement>; change: Change; leave: () => void;
}) {
  return <div className="spacing-sliders" ref={layer}>{spacingAxes.map(axis => gaps[axis] !== undefined
    && <Slider key={axis} axis={axis} gap={gaps[axis]} change={change} leave={leave}/>)}</div>;
}

function Slider({ axis, gap, change, leave }: { axis: SpacingAxis; gap: number; change: Change; leave: () => void }) {
  const slider = useRef<HTMLDivElement>(null);
  const leaving = useRef(leave);
  leaving.current = leave;
  // La sélection peut cesser d’être une grille sous les doigts de quelqu’un d’autre : le focus revient au tableau au lieu de se perdre.
  useLayoutEffect(() => {
    const element = slider.current;
    return () => { if (element && element === document.activeElement) leaving.current(); };
  }, []);

  function press(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
    const step = steps.get(event.key);
    if (step === undefined && event.key !== 'Home' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') { leave(); return; }
    // Une touche maintenue remplirait l’historique : chaque appui compte pour un pas.
    if (!event.repeat) change(axis, step ?? -Infinity);
  }

  return <div ref={slider} className="spacing-slider" data-axis={axis} data-value={gap} tabIndex={0} role="slider"
    aria-label={names[axis]} aria-orientation={axis === 'x' ? 'horizontal' : 'vertical'}
    aria-valuemin={0} aria-valuemax={Math.max(usualGap, gap)} aria-valuenow={gap} onKeyDown={press}/>;
}

/** Pose les curseurs sur leur intervalle, en pixels d’écran, sans sortir de la partie visible : y placer le focus ne fait pas défiler la page. */
export function placeSpacingSliders(layer: HTMLElement | null, boxes: SpacingBoxes, view: { width: number; height: number }) {
  for (const slider of layer?.querySelectorAll<HTMLElement>('[data-axis]') ?? []) {
    const box = boxes[slider.dataset.axis as SpacingAxis];
    if (!box) continue;
    const left = Math.max(0, Math.min(view.width - 8, box.x));
    const top = Math.max(0, Math.min(view.height - 8, box.y));
    slider.style.translate = `${Math.round(left)}px ${Math.round(top)}px`;
    slider.style.width = `${Math.max(8, Math.round(Math.min(view.width, box.x + box.width) - left))}px`;
    slider.style.height = `${Math.max(8, Math.round(Math.min(view.height, box.y + box.height) - top))}px`;
  }
}
