import { isGifUrl, movingGif } from './gif';
import './images.css';

type Box = { x: number; y: number; w: number; h: number };
/** Un GIF visible, en pixels du canevas. `box` entoure l’image tournée, `size` est sa taille propre, `above` ce qui est posé dessus. */
export type MovingImage = { id: string; url: string; name: string; box: Box; size: { w: number; h: number }; angle: number; radius: number; above: readonly Box[] };
export type MovingImages = {
  /** Vrai si ce GIF bouge en ce moment : le canevas lui laisse alors sa place, sinon sa première image se verrait à travers. */
  plays: (id: string) => boolean;
  place: (images: readonly MovingImage[]) => void; dispose: () => void };

const smallest = 32;
const button = 28;
/** Choix de cette page, gardé quand on change de tableau et revient. */
const stopped = new Set<string>();
const icons = { pause: '<path d="M8 5v14M16 5v14"/>', play: '<path d="M8 5l11 7-11 7z"/>' };

/** Ce qui reste de l’image, en rectangles disjoints, une fois retiré ce qui est posé dessus. */
function uncovered({ x, y, w, h }: Box, above: readonly Box[]) {
  let parts = [{ left: 0, top: 0, right: w, bottom: h }];
  for (const hole of above) {
    const cut = { left: hole.x - x, top: hole.y - y, right: hole.x - x + hole.w, bottom: hole.y - y + hole.h };
    parts = parts.flatMap(part => {
      if (cut.left >= part.right || cut.right <= part.left || cut.top >= part.bottom || cut.bottom <= part.top) return [part];
      const top = Math.max(part.top, cut.top), bottom = Math.min(part.bottom, cut.bottom);
      return [{ ...part, bottom: top }, { ...part, top: bottom }, { ...part, top, bottom, right: cut.left }, { ...part, top, bottom, left: cut.right }]
        .filter(({ left, right, top: high, bottom: low }) => right > left && low > high);
    });
    if (parts.length > 200) return [];
  }
  return parts;
}

/**
 * Joue les GIF au-dessus du canevas, qui n’en dessine que la première image : le navigateur anime seul, sans redessiner le tableau.
 * Ce qui est posé sur un GIF y découpe sa place, pour rester devant.
 */
export function createMovingImages(layer: HTMLElement, redraw: () => void): MovingImages {
  type Entry = { url: string; moves: boolean; picture?: HTMLImageElement; frame: HTMLElement; control: HTMLButtonElement };
  const shown = new Map<string, Entry>();
  let playing = new Set<string>();
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  still.addEventListener('change', redraw);

  function add({ id, url }: MovingImage) {
    const frame = document.createElement('div');
    frame.className = 'moving-image';
    frame.dataset.objectId = id;
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'moving-image__button';
    control.addEventListener('click', () => {
      if (!stopped.delete(id)) stopped.add(id);
      redraw();
    });
    const entry: Entry = { url, moves: movingGif(url), frame, control };
    if (entry.moves) layer.append(frame, control);
    shown.set(id, entry);
    return entry;
  }

  function remove(id: string) {
    const entry = shown.get(id);
    entry?.frame.remove();
    entry?.control.remove();
    shown.delete(id);
  }

  return {
    plays: id => playing.has(id),
    place(images) {
      const visible = new Map(still.matches ? [] : images.filter(({ url, box }) => isGifUrl(url) && Math.min(box.w, box.h) >= smallest).map(image => [image.id, image]));
      for (const [id, { url }] of shown) if (visible.get(id)?.url !== url) remove(id);
      const next = new Set<string>();
      for (const image of visible.values()) {
        const { id, url, name, box: { x, y, w, h }, size, angle, above } = image;
        const entry = shown.get(id) ?? add(image);
        if (!entry.moves) continue;
        const { frame, control } = entry;
        const paused = stopped.has(id);
        // Le canevas redessine d’abord la première image ; le GIF ne part qu’au passage suivant, sans trou.
        if (paused) {
          if (playing.has(id)) continue;
          frame.replaceChildren();
          entry.picture = undefined;
        } else if (!entry.picture) {
          const picture = entry.picture = new Image();
          picture.onload = redraw;
          picture.alt = '';
          picture.draggable = false;
          picture.src = url;
          frame.append(picture);
        }
        if (!paused && entry.picture?.complete && entry.picture.naturalWidth) next.add(id);
        const parts = above.length ? uncovered(image.box, above) : undefined;
        Object.assign(frame.style, { width: `${w}px`, height: `${h}px`, transform: `translate(${x}px, ${y}px)`,
          clipPath: parts ? `path("${parts.map(({ left, top, right, bottom }) => `M${left} ${top}H${right}V${bottom}H${left}Z`).join('') || 'M0 0Z'}")` : '' });
        if (entry.picture) Object.assign(entry.picture.style, { left: `${(w - size.w) / 2}px`, top: `${(h - size.h) / 2}px`, width: `${size.w}px`, height: `${size.h}px`,
          borderRadius: `${image.radius}px`, transform: angle ? `rotate(${angle}deg)` : '' });
        const corner = { x: x + 6, y: y + 6 };
        const covered = above.some(hole => hole.x < corner.x + button && hole.x + hole.w > corner.x && hole.y < corner.y + button && hole.y + hole.h > corner.y);
        control.hidden = covered || Math.min(w, h) < 72;
        control.style.transform = `translate(${Math.round(corner.x)}px, ${Math.round(corner.y)}px)`;
        const label = `${paused ? 'Relancer' : 'Arrêter'} l’animation${name ? ` : ${name}` : ''}`;
        if (control.ariaLabel !== label) {
          control.ariaLabel = label;
          control.title = paused ? 'Relancer l’animation' : 'Arrêter l’animation';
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
