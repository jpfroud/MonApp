import type { KeyboardEvent, Ref } from 'react';
import { largestSpacing, spacingAxes, steppedGap, type SpacingAxis } from './selection-spacing';
import './spacing-sliders.css';

export type SpacingGaps = Partial<Record<SpacingAxis, number>>;
type Box = { x: number; y: number; width: number; height: number };

const names = { x: 'Écart entre les colonnes', y: 'Écart entre les rangées' } as const;
const steps = new Map([['ArrowRight', 1], ['ArrowUp', 1], ['ArrowLeft', -1], ['ArrowDown', -1], ['PageUp', 5], ['PageDown', -5]]);

/** Les traits d’espacement au clavier : un curseur par direction, posé sur le premier intervalle. La souris et le doigt passent au travers. */
export default function SpacingSliders({ gaps, layer, change, leave }: {
  gaps: SpacingGaps; layer: Ref<HTMLDivElement>; change: (axis: SpacingAxis, gap: number) => void; leave: () => void;
}) {
  function press(event: KeyboardEvent, axis: SpacingAxis, gap: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
    const step = steps.get(event.key);
    if (step === undefined && event.key !== 'Home' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') { leave(); return; }
    // Une touche maintenue remplirait l’historique : chaque appui compte pour un pas.
    if (event.repeat) return;
    const next = step === undefined ? 0 : steppedGap(gap, step);
    if (next !== gap) change(axis, next);
  }

  return <div className="spacing-sliders" ref={layer}>{spacingAxes.map(axis => {
    const gap = gaps[axis];
    return gap !== undefined && <div key={axis} className="spacing-slider" data-axis={axis} data-value={gap} tabIndex={0} role="slider"
      aria-label={names[axis]} aria-orientation={axis === 'x' ? 'horizontal' : 'vertical'}
      aria-valuemin={0} aria-valuemax={largestSpacing} aria-valuenow={gap} onKeyDown={event => press(event, axis, gap)}/>;
  })}</div>;
}

/** Pose les curseurs sur leur intervalle, en pixels d’écran, sans sortir de la partie visible : y placer le focus ne fait pas défiler la page. */
export function placeSpacingSliders(layer: HTMLElement | null, boxes: Partial<Record<SpacingAxis, Box>>, view: { width: number; height: number }) {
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
