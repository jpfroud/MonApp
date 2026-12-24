import type { CursorOverlay, Point, Presence } from '../model';
import { createTrack, type Track } from './track.ts';

/** `[personne, x, y, âge, …]` : son chemin depuis l’envoi précédent. `[personne]` seul : son curseur ne se montre plus. */
export type CursorMove = [id: string, ...path: number[]];
type Person = Pick<Presence, 'userId' | 'name' | 'color' | 'animal'>;

const between = (from: Point, to: Point, share: number): Point => ({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share });

/** Curseurs des autres, rejoués à l’allure de leur main. Le mouvement vient d’une personne : il reste continu même avec moins d’animations. */
export function createCursorLayer() {
  const overlay: CursorOverlay = { peers: [], shown };
  const tracks = new Map<string, Track<Point>>();
  let people: readonly Person[] = [];
  let known = new Set<string>();

  /** Place à montrer à cette heure. Le même instant rend toujours la même place. */
  function shown(id: string, now: number) {
    const track = tracks.get(id);
    return track && { place: track.step(now), moving: track.moving };
  }
  function arrange() {
    overlay.peers = people.map(person => ({ ...person, ...tracks.get(person.userId)?.target ?? { x: 0, y: 0 }, active: tracks.has(person.userId) }));
  }
  function follow(id: string, place: Point, at: number, arrival: number) {
    const track = tracks.get(id);
    if (track) track.push(place, at, arrival);
    else tracks.set(id, createTrack(place, at, between));
  }

  return {
    overlay,
    setPeople(next: readonly Person[]) {
      people = next;
      known = new Set(next.map(({ userId }) => userId));
      arrange();
      overlay.repaint?.();
    },
    /** Tous les curseurs visibles. Sans `at`, un serveur plus ancien : l’heure d’arrivée en tient lieu. */
    setPlaces(places: readonly (readonly [id: string, x: number, y: number])[], at?: number) {
      const arrival = performance.now();
      const present = new Set(places.map(([id]) => id));
      for (const id of tracks.keys()) if (!present.has(id)) tracks.delete(id);
      for (const [id, x, y] of places) {
        const target = tracks.get(id)?.target;
        // La liste arrondit au dixième : elle ne déplace pas un curseur dont le chemin est déjà connu.
        if (!target || Math.abs(target.x - x) > 0.06 || Math.abs(target.y - y) > 0.06) follow(id, { x, y }, at ?? arrival, arrival);
      }
      arrange();
      overlay.repaint?.();
    },
    move(moves: readonly CursorMove[], at: number) {
      const arrival = performance.now();
      let changed = false;
      for (const [id, ...path] of moves) {
        if (!known.has(id)) continue;
        changed ||= tracks.has(id) !== path.length > 0;
        if (!path.length) tracks.delete(id);
        for (let index = 0; index + 2 < path.length; index += 3) follow(id, { x: path[index], y: path[index + 1] }, at - path[index + 2], arrival);
      }
      if (changed) arrange();
      overlay.repaint?.();
    },
    clear() {
      tracks.clear();
      people = [];
      known = new Set();
      overlay.peers = [];
      overlay.repaint?.();
    },
  };
}
