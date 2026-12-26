import { isGifUrl, movingGif } from './gif';
import './images.css';
import { t } from '../i18n/text.ts';

type Box = { x: number; y: number; w: number; h: number };
/** Un GIF visible, en pixels du canevas. `box` entoure l’image tournée, `size` est sa taille propre, `above` ce qui est posé dessus. */
export type MovingImage = { id: string; url: string; name: string; box: Box; size: { w: number; h: number }; angle: number; radius: number; opacity: number; above: () => readonly Box[] };
export type MovingImages = {
  /** Vrai si ce GIF bouge en ce moment : le canevas s’ouvre alors à sa place. */
  plays: (id: string) => boolean;
  place: (images: readonly MovingImage[]) => void;
  dispose: () => void;
};

/** Plus petit, un GIF ne laisserait pas de place à son bouton : il reste sur sa première image. */
const smallest = 56;
/** Au-delà, les suivants restent sur leur première image. */
const mostPlaying = 60;
const button = 28, margin = 6;
/** Choix de cette page, gardé quand on change de tableau et revient. */
const stopped = new Set<string>();
export const isGifStopped = (id: string) => stopped.has(id);
const icons = { pause: '<path d="M8 5v14M16 5v14"/>', play: '<path d="M8 5l11 7-11 7z"/>' };

/**
 * Joue les GIF sous le canevas, qui s’ouvre à leur place : le navigateur anime seul, sans redessiner le tableau, et tout ce qui
 * est posé, tracé ou sélectionné par-dessus reste devant. Un GIF ne bouge jamais sans son bouton.
 */
export function createMovingImages(frames: HTMLElement, controls: HTMLElement, redraw: () => void): MovingImages {
  type Entry = { url: string; moves: boolean; picture?: HTMLImageElement; control: HTMLButtonElement };
  const shown = new Map<string, Entry>();
  let playing = new Set<string>();
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  still.addEventListener('change', redraw);

  function add({ id, url }: MovingImage) {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'moving-image__button';
    control.addEventListener('click', () => {
      if (!stopped.delete(id)) stopped.add(id);
      redraw();
    });
    const entry: Entry = { url, moves: movingGif(url), control };
    if (entry.moves) controls.append(control);
    shown.set(id, entry);
    return entry;
  }

  function remove(id: string) {
    const entry = shown.get(id);
    entry?.picture?.remove();
    entry?.control.remove();
    shown.delete(id);
  }

  /** Premier coin de l’image que rien ne recouvre. */
  function freeCorner({ x, y, w, h }: Box, above: readonly Box[]) {
    const [left, right, top, bottom] = [x + margin, x + w - margin - button, y + margin, y + h - margin - button];
    return [[left, top], [right, top], [left, bottom], [right, bottom]].find(([cx, cy]) =>
      !above.some(hole => hole.x < cx + button && hole.x + hole.w > cx && hole.y < cy + button && hole.y + hole.h > cy));
  }

  return {
    plays: id => playing.has(id),
    place(images) {
      const visible = new Map(still.matches ? [] : images.filter(({ url, box }) => isGifUrl(url) && Math.min(box.w, box.h) >= smallest).slice(0, mostPlaying).map(image => [image.id, image]));
      for (const [id, { url }] of shown) if (visible.get(id)?.url !== url) remove(id);
      const next = new Set<string>();
      for (const image of visible.values()) {
        const { id, url, name, box: { x, y, w, h }, size, angle } = image;
        const entry = shown.get(id) ?? add(image);
        if (!entry.moves) continue;
        const { control } = entry;
        const corner = freeCorner(image.box, image.above());
        const paused = stopped.has(id) || !corner;
        control.hidden = !corner;
        if (paused) {
          // Le canevas redessine d’abord la première image ; le GIF ne part qu’au passage suivant, sans trou.
          if (!playing.has(id)) {
            entry.picture?.remove();
            entry.picture = undefined;
          }
        } else if (!entry.picture) {
          const picture = entry.picture = new Image();
          picture.className = 'moving-image';
          picture.dataset.objectId = id;
          picture.alt = '';
          picture.onload = redraw;
          picture.src = url;
          frames.append(picture);
        }
        if (!paused && entry.picture?.complete && entry.picture.naturalWidth) next.add(id);
        if (entry.picture) Object.assign(entry.picture.style, { width: `${size.w}px`, height: `${size.h}px`, borderRadius: `${image.radius}px`, opacity: String(image.opacity),
          transform: `translate(${x + (w - size.w) / 2}px, ${y + (h - size.h) / 2}px)${angle ? ` rotate(${angle}deg)` : ''}` });
        if (corner) control.style.transform = `translate(${Math.round(corner[0])}px, ${Math.round(corner[1])}px)`;
        const title = paused ? t('Relancer l’animation') : t('Arrêter l’animation');
        const label = !name ? title : paused ? t('Relancer l’animation : {name}', { name }) : t('Arrêter l’animation : {name}', { name });
        if (control.ariaLabel !== label) {
          control.ariaLabel = label;
          control.title = title;
          control.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[paused ? 'play' : 'pause']}</svg>`;
        }
      }
      const changed = next.size !== playing.size || [...next].some(id => !playing.has(id));
      playing = next;
      if (changed) redraw();
    },
    dispose() {
      still.removeEventListener('change', redraw);
      for (const id of [...shown.keys()]) remove(id);
    },
  };
}
