import type { Point } from '../model';
import { createDelay, createTrack, type Track } from './track.ts';

export type Camera = Point & { zoom: number };

/** Une vue que quelqu’un suit part plus souvent ; les autres ne servent qu’à qui commencerait à suivre. */
export const viewInterval = (followed: boolean) => followed ? 50 : 125;
/** Temps donné pour rejoindre la personne suivie, au début ou après un détour. */
const joining = 45;

/** À zoom et place mêlés ainsi, le point que vise la personne reste fixe à l’écran pendant qu’elle zoome. */
const between = (from: Camera, to: Camera, share: number): Camera => ({
  x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, zoom: from.zoom + (to.zoom - from.zoom) * share });
const same = (first: Camera, second: Camera) => first.x === second.x && first.y === second.y && first.zoom === second.zoom;

/** Rejoue la caméra de la personne suivie. `moving` : le chemin que ce canevas montre en ce moment, s’il y en a un. */
export function createFollowedCamera() {
  const delay = createDelay();
  let track: Track<Camera> | undefined;
  return (next: Camera, at: number, shown: Camera, moving: Track<Camera> | undefined, resting: boolean): Track<Camera> => {
    if (!track || moving !== track && !(resting && same(track.target, shown))) track = createTrack({ ...shown }, at - joining, between, delay);
    track.push(next, at, performance.now());
    return track;
  };
}
