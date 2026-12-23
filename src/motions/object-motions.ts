import type { BoardObject, Point } from '../model';
import { shapeRotationDegrees } from '../../server/shape-rotation.mjs';
import { scaledSelection, type SelectionHandle } from '../selection-scale.ts';
import { isConnectionLine } from '../connection-line.ts';
import { canShapeConnector } from '../shape-connector.ts';
import { isRoute, routedLine, sameRouteShape } from './route-motion.ts';
import { turnedAngle, turnedSelection } from '../turn-selection.ts';

/** Place d’un objet : x, y, largeur, hauteur, angle, puis taille de sa lettre si elle change. */
export type MotionPlace = [number, number, number, number, number, number | null];
/**
 * Mouvement commun à tous les objets d’un geste, ou place de chacun quand ils sont peu nombreux.
 * `at` : place du premier objet, les autres suivent. `turn` : milieu et angle. `scale` : coin tiré, place voulue, cadre du départ.
 * `route` : tracé d’un seul connecteur, façonné à la main.
 */
export type MotionShape = { kind: 'at' | 'turn' | 'scale' | 'route'; values: number[] } | { kind: 'places'; values: MotionPlace[] };
/** `from` : place du premier objet au départ, sans laquelle un mouvement déjà enregistré s’appliquerait deux fois. */
export type Motion = { ids: string[]; from: number[] } & MotionShape;
type StartedMotion = Motion & { id: number; key: number };
export type MotionFrame = { started: StartedMotion[]; moved: [number, MotionShape['values']][]; ended: number[]; reset?: boolean };

const handles: readonly SelectionHandle[] = ['nw', 'ne', 'se', 'sw'];
export const scaleValues = (handle: SelectionHandle, end: Point, { x, y, w, h }: { x: number; y: number; w: number; h: number }) =>
  [handles.indexOf(handle), end.x, end.y, x, y, w, h];
export const motionOrigin = (object: BoardObject) => [object.x, object.y, object.w, object.h, shapeRotationDegrees(object)];
export const motionPlace = (object: BoardObject, before: BoardObject): MotionPlace =>
  [object.x, object.y, object.w, object.h, shapeRotationDegrees(object), object.fontSize !== before.fontSize ? object.fontSize ?? null : null];

/** Rattrape la place reçue : dix envois par seconde se voient comme un mouvement continu. */
const catchUp = 60;
const close = 0.05;
/** Le serveur redit un geste tenu immobile. Sans nouvelle, sa fin s’est perdue : l’objet revient à sa place. */
const silence = 9000;
const lengths = { at: 2, turn: 3, scale: 7 };
const lines = new Set(['pen', 'line', 'arrow', 'connector']);

/** Une suite qui n’a pas la forme de son geste s’ignore. */
function matches({ kind, ids }: Motion, values: MotionShape['values']) {
  if (kind === 'route') return Array.isArray(values) && ids.length === 1 && isRoute(values as number[]);
  return Array.isArray(values) && values.length === (kind === 'places' ? ids.length : lengths[kind])
    && (kind !== 'places' || (values as MotionPlace[]).every(place => Array.isArray(place) && place.length === 6));
}

/** Un message forgé peut donner un côté nul ou un calcul impossible : l’objet garde alors sa place. */
function drawable({ type, x, y, w, h }: BoardObject) {
  return [x, y, w, h].every(Number.isFinite) && (lines.has(type) || w > 0 && h > 0);
}

function approach(shown: number, target: number, share: number, angle: boolean) {
  const distance = target - shown;
  return Math.abs(distance) < close || angle && Math.abs(distance) > 180 ? target : shown + distance * share;
}

function nearer({ kind, values }: MotionShape, target: MotionShape['values'], share: number): MotionShape {
  if (kind === 'places') {
    const places = target as MotionPlace[];
    return { kind, values: values.map((place, index) => place.map((value, field) => {
      const wanted = places[index][field];
      return value === null || wanted === null ? wanted : approach(value, wanted, share, field === 4);
    }) as MotionPlace) };
  }
  // Un segment de plus ou de moins, un autre côté : le tracé change de forme, il ne glisse pas.
  if (kind === 'route') {
    const wanted = target as number[];
    if (!sameRouteShape(values, wanted)) return { kind, values: wanted };
    return { kind, values: values.map((value, index) => Math.abs(wanted[index] - value) < 1e-4 ? wanted[index] : value + (wanted[index] - value) * share) };
  }
  return { kind, values: values.map((value, index) => approach(value, (target as number[])[index], share, kind === 'turn' && index === 2)) };
}

/** Un trait redimensionné seul garde son dessin, à l’échelle de son cadre. */
function placed(object: BoardObject, [x, y, w, h, angle, fontSize]: MotionPlace): BoardObject {
  const [across, down] = [object.w ? w / object.w : 1, object.h ? h / object.h : 1];
  return { ...object, x, y, w, h, ...(fontSize !== null && { fontSize }),
    ...(object.type === 'pen' && object.points && (across !== 1 || down !== 1) && { points: object.points.map(point => ({ ...point, x: point.x * across, y: point.y * down })) }),
    ...(Math.abs(shapeRotationDegrees(object) - angle) > close && turnedAngle(object, angle)) };
}

/** Objets d’un geste, contenu des zones compris : une zone part seule quand tout son contenu la suit. */
function withContents(ids: readonly string[], positions: ReadonlyMap<string, BoardObject>, children: () => ReadonlyMap<string, string[]>) {
  if (!ids.some(id => positions.get(id)?.type === 'frame')) return ids;
  const all = new Set(ids);
  for (const id of all) {
    if (positions.get(id)?.type === 'frame') for (const child of children().get(id) ?? []) if (!positions.get(child)?.locked) all.add(child);
  }
  return [...all];
}

function contentsOf(objects: Iterable<BoardObject>) {
  const contents = new Map<string, string[]>();
  for (const { id, frameParentId } of objects) {
    if (!frameParentId) continue;
    const known = contents.get(frameParentId);
    if (known) known.push(id);
    else contents.set(frameParentId, [id]);
  }
  return contents;
}

/** Retire de la liste ce qu’une zone emporte en entier. */
export function motionRoots(ids: readonly string[], objects: ReadonlyMap<string, BoardObject>) {
  const moving = new Set(ids);
  if (!ids.some(id => objects.get(id)?.type === 'frame')) return [...ids];
  const contents = contentsOf(objects.values());
  const whole = new Map<string, boolean>();
  const carries = (id: string): boolean => {
    let known = whole.get(id);
    if (known === undefined) {
      whole.set(id, false);
      known = objects.get(id)?.type === 'frame' && moving.has(id)
        && (contents.get(id) ?? []).every(child => moving.has(child) && (objects.get(child)?.type !== 'frame' || carries(child)));
      whole.set(id, known);
    }
    return known;
  };
  return ids.filter(id => {
    const parent = objects.get(id)?.frameParentId;
    return !parent || !carries(parent);
  });
}

/** Ce que d’autres déplacent en ce moment. Les objets du tableau ne changent pas : le canevas peint par-dessus. */
export type MotionOverlay = {
  readonly active: boolean;
  /** Avance vers les places reçues ; vrai tant que le mouvement n’est pas fini. */
  step: (time: number, still?: boolean) => boolean;
  /** Donne leur place montrée aux objets de `positions`, et rend ceux qui ont changé. `mine` garde la sienne. */
  apply: (positions: Map<string, BoardObject>, mine: ReadonlySet<string>) => Set<string>;
  repaint?: () => void;
};

/** `settleDelay` laisse la page peindre l’enregistrement, arrivé avant l’effacement. */
export function createMotionOverlay(isOwn: (key: number) => boolean, settleDelay = 80) {
  type Stream = StartedMotion & { shown: MotionShape; heardAt: number };
  const streams = new Map<number, Stream>();
  let timers = new Set<number>();
  let steppedAt = 0;
  let watch: number | undefined;

  const overlay: MotionOverlay = {
    get active() { return streams.size > 0; },
    step(time, still) {
      const share = still ? 1 : 1 - Math.exp(-Math.min(200, Math.max(0, time - steppedAt)) / catchUp);
      steppedAt = time;
      let moving = false;
      for (const stream of streams.values()) {
        stream.shown = nearer(stream.shown, stream.values, share);
        // Deux images peuvent porter la même heure : ne pas avancer ne veut pas dire être arrivé.
        moving ||= JSON.stringify(stream.shown.values) !== JSON.stringify(stream.values);
      }
      return moving;
    },
    apply(positions, mine) {
      const changed = new Set<string>();
      let contents: Map<string, string[]> | undefined;
      for (const { ids, from, shown } of streams.values()) {
        const anchor = positions.get(ids[0]);
        if (shown.kind === 'places') {
          ids.forEach((id, index) => {
            const object = positions.get(id);
            if (!object || mine.has(id)) return;
            const next = placed(object, shown.values[index]);
            if (!drawable(next)) return;
            positions.set(id, next);
            changed.add(id);
          });
          continue;
        }
        if (!anchor) continue;
        const { values } = shown;
        if (shown.kind === 'route') {
          if (mine.has(anchor.id) || changed.has(anchor.id) || !isConnectionLine(anchor) || !canShapeConnector(anchor)) continue;
          positions.set(anchor.id, routedLine(anchor, values));
          changed.add(anchor.id);
          continue;
        }
        if (shown.kind === 'at') {
          const [dx, dy] = [values[0] - anchor.x, values[1] - anchor.y];
          if (!dx && !dy) continue;
          for (const id of withContents(ids, positions, () => contents ??= contentsOf(positions.values()))) {
            const object = positions.get(id);
            if (!object || mine.has(id) || changed.has(id)) continue;
            positions.set(id, { ...object, x: object.x + dx, y: object.y + dy });
            changed.add(id);
          }
          continue;
        }
        // Une fois le geste enregistré, le premier objet n’est plus à sa place de départ.
        if (motionOrigin(anchor).some((value, index) => Math.abs(value - from[index]) > close)) continue;
        const objects = ids.flatMap(id => positions.get(id) ?? []);
        const [x, y, w, h] = values.slice(3);
        const places = shown.kind === 'turn' ? turnedSelection(objects, { x: values[0], y: values[1] }, values[2])
          : scaledSelection(objects, handles[values[0]], { x: values[1], y: values[2] }, { x, y, w, h });
        for (const object of objects) {
          if (mine.has(object.id)) continue;
          const next = { ...object, ...places.get(object.id) };
          if (!drawable(next)) continue;
          positions.set(object.id, next);
          changed.add(object.id);
        }
      }
      return changed;
    },
  };

  /** Retire tout sur-le-champ : manche privée, coupure, nouvel état du tableau. */
  function clear() {
    for (const timer of timers) window.clearTimeout(timer);
    timers = new Set();
    window.clearInterval(watch);
    watch = undefined;
    if (!streams.size) return;
    streams.clear();
    overlay.repaint?.();
  }

  function forget() {
    const limit = performance.now() - silence;
    let lost = false;
    for (const [id, { heardAt }] of streams) if (heardAt < limit) lost = streams.delete(id);
    if (lost) overlay.repaint?.();
    if (streams.size) return;
    window.clearInterval(watch);
    watch = undefined;
  }

  return {
    overlay, clear,
    receive({ started, moved, ended, reset }: MotionFrame) {
      const heardAt = performance.now();
      const kept = new Set(started.map(({ id }) => id));
      const gone = reset ? [...streams.keys()].filter(id => !kept.has(id)) : ended;
      for (const motion of started) {
        if (isOwn(motion.key) || !matches(motion, motion.values)) continue;
        const known = streams.get(motion.id);
        streams.set(motion.id, { ...motion, heardAt, shown: known?.shown.kind === motion.kind ? known.shown : { kind: motion.kind, values: motion.values } as MotionShape });
      }
      for (const [id, values] of moved) {
        const stream = streams.get(id);
        if (stream && matches(stream, values)) Object.assign(stream, { values, heardAt });
      }
      const leaving = gone.flatMap(id => streams.get(id) ?? []);
      if (leaving.length) {
        const timer = window.setTimeout(() => {
          timers.delete(timer);
          for (const stream of leaving) if (streams.get(stream.id) === stream) streams.delete(stream.id);
          overlay.repaint?.();
        }, settleDelay);
        timers.add(timer);
      }
      if (!streams.size) return;
      watch ??= window.setInterval(forget, 1000);
      overlay.repaint?.();
    },
  };
}
