import type { BoardObject, Point } from '../model';
import { shapeRotationDegrees } from '../../server/shape-rotation.mjs';
import { scaledSelection, stretchedSelection, type SelectionHandle, type SelectionSide } from '../selection-scale.ts';
import { isConnectionLine } from '../connection-line.ts';
import { canShapeConnector } from '../shape-connector.ts';
import { isRoute, routedLine, sameRouteShape } from './route-motion.ts';
import { turnedAngle, turnedSelection } from '../turn-selection.ts';
import { createDelays, createTrack, type Track } from '../live-playback/track.ts';

/** Place d’un objet : x, y, largeur, hauteur, angle, puis taille de sa lettre si elle change. */
export type MotionPlace = [number, number, number, number, number, number | null];
/**
 * Mouvement commun à tous les objets d’un geste, ou place de chacun quand ils sont peu nombreux.
 * `at` : place du premier objet, les autres suivent. `turn` : milieu et angle. `scale` : coin tiré, place voulue, cadre du départ.
 * `stretch` : comme `scale`, sans garder les proportions, par un coin ou un côté.
 * `route` : tracé d’un seul connecteur, façonné à la main.
 */
export type MotionShape = { kind: 'at' | 'turn' | 'scale' | 'stretch' | 'route'; values: number[] } | { kind: 'places'; values: MotionPlace[] };
/** `from` : place du premier objet au départ, sans laquelle un mouvement déjà enregistré s’appliquerait deux fois. */
export type Motion = { ids: string[]; from: number[] } & MotionShape;
/** `at` : heure du geste, dite par un serveur récent. */
type StartedMotion = Motion & { id: number; key: number; at?: number };
export type MotionFrame = { started: StartedMotion[]; moved: [id: number, values: MotionShape['values'], at?: number][]; ended: number[]; /** Gestes finis dont la place est gardée : l’objet y reste jusqu’à son enregistrement. */ kept?: number[];
  /** Gestes lâchés dont l’auteur attend la réponse : leur place enregistrée l’emporte dès qu’elle est peinte. */ dropped?: number[]; reset?: boolean };

const handles = ['nw', 'ne', 'se', 'sw', 'n', 'e', 's', 'w'] as const;
export const scaleValues = (handle: SelectionHandle | SelectionSide, end: Point, { x, y, w, h }: { x: number; y: number; w: number; h: number }) =>
  [handles.indexOf(handle), end.x, end.y, x, y, w, h];
export const motionOrigin = (object: BoardObject) => [object.x, object.y, object.w, object.h, shapeRotationDegrees(object)];
export const motionPlace = (object: BoardObject, before: BoardObject): MotionPlace =>
  [object.x, object.y, object.w, object.h, shapeRotationDegrees(object), object.fontSize !== before.fontSize ? object.fontSize ?? null : null];

const close = 0.05;
/** Le serveur redit un geste tenu immobile. Sans nouvelle, sa fin s’est perdue : l’objet revient à sa place. */
const silence = 9000;
/** Dernier bout de chemin d’un objet lâché, puis le temps laissé pour le finir. */
const landing = 45;
const longestLanding = 500;
/** Une place gardée attend au plus ce temps : l’enregistrement a pu être refusé. */
const longestSave = 5000;
const lengths = { at: 2, turn: 3, scale: 7, stretch: 7 };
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

/** Entre deux places reçues. Un angle qui passe le demi-tour ne revient pas en arrière. */
function between(kind: MotionShape['kind'], from: MotionShape['values'], to: MotionShape['values'], share: number): MotionShape['values'] {
  const mix = (start: number, end: number, angle: boolean) => angle && Math.abs(end - start) > 180 ? end : start + (end - start) * share;
  if (kind === 'places') {
    const places = to as MotionPlace[];
    return (from as MotionPlace[]).map((place, index) => place.map((value, field) => {
      const wanted = places[index][field];
      return value === null || wanted === null ? wanted : mix(value, wanted, field === 4);
    }) as MotionPlace);
  }
  const [start, end] = [from as number[], to as number[]];
  // Un segment de plus ou de moins, un autre côté : le tracé change de forme, il ne glisse pas.
  if (kind === 'route' && !sameRouteShape(start, end)) return start;
  return start.map((value, index) => mix(value, end[index], kind === 'turn' && index === 2));
}

/** Le relais arrondit les longueurs : un post-it retrouve ses proportions exactes, sinon ses lignes changeraient pendant le geste. */
function exactSize({ type, ...source }: BoardObject, w: number, h: number) {
  if (type !== 'sticky' || !(source.w > 0) || !(source.h > 0)) return { w, h };
  const scale = source.w > source.h ? w / source.w : h / source.h;
  const exact = { w: source.w * scale, h: source.h * scale };
  return Math.abs(exact.w - w) + Math.abs(exact.h - h) < 0.2 ? exact : { w, h };
}

/** Un trait redimensionné seul garde son dessin, à l’échelle de son cadre. */
function placed(object: BoardObject, [x, y, w, h, angle, fontSize]: MotionPlace): BoardObject {
  const [across, down] = [object.w ? w / object.w : 1, object.h ? h / object.h : 1];
  return { ...object, x, y, ...exactSize(object, w, h), ...(fontSize !== null && { fontSize }),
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

/** Une ligne façonnée garde sa place : c’est son tracé qui dit qu’elle a changé. */
export const motionStart = (object: BoardObject, kind: MotionShape['kind']) => kind === 'route' ? JSON.stringify(object) : motionOrigin(object);
export function motionStands(object: BoardObject, start: string | number[]) {
  return typeof start === 'string' ? JSON.stringify(object) !== start : motionOrigin(object).some((value, index) => Math.abs(value - start[index]) > close);
}

/**
 * `settleDelay` laisse la page peindre l’enregistrement, arrivé avant l’effacement. Une page chargée le peint plus tard :
 * `painting` rend, à l’effacement, de quoi savoir si elle a peint tout ce qu’elle avait reçu.
 */
export function createMotionOverlay(isOwn: (key: number) => boolean, settleDelay = 80, painting: () => () => boolean = () => () => true) {
  type Stream = StartedMotion & { shown: MotionShape; track: Track<MotionShape['values']>; heardAt: number; leaving?: boolean; /** Lâché, qu’il ait ou non fini son chemin. */ over?: boolean;
    /** Tracé d’une ligne au début du geste, tel que cette page le connaissait. */ route?: string;
    /** Départs des gestes précédents sur les mêmes objets : le tableau peint peut encore en montrer un. */ passed: (string | number[])[];
    /** Lâché à sa nouvelle place, que le tableau peint ne montre pas encore. */ unsaved?: boolean; dropped?: boolean; /** Sa place enregistrée est peinte : il se retire. */ settled?: boolean };
  const streams = new Map<number, Stream>();
  /** Le premier mouvement d’un geste profite de ce que les autres ont appris du réseau. */
  const nextDelay = createDelays();
  /** L’objet n’est plus à la place d’où est parti ce geste, ni à celles d’où sont partis les précédents. */
  const stands = ({ from, route, passed }: Stream, anchor: BoardObject) => [route ?? from, ...passed].every(start => motionStands(anchor, start));
  let timers = new Set<number>();
  let watch: number | undefined;

  const overlay: MotionOverlay = {
    get active() { return streams.size > 0; },
    step(time, still) {
      let moving = false;
      for (const stream of streams.values()) {
        const values = still ? stream.track.target : stream.track.step(time);
        stream.shown = { kind: stream.kind, values } as MotionShape;
        moving ||= !still && stream.track.moving;
      }
      return moving;
    },
    apply(positions, mine) {
      const changed = new Set<string>();
      let contents: Map<string, string[]> | undefined;
      for (const stream of streams.values()) {
        const { ids, from, shown } = stream;
        const anchor = positions.get(ids[0]);
        if (anchor && stream.kind === 'route') stream.route ??= JSON.stringify(anchor);
        if (stream.unsaved && (!anchor || mine.has(anchor.id) || stands(stream, anchor))) stream.unsaved = false;
        if (stream.dropped && !stream.settled && anchor && !mine.has(anchor.id) && stands(stream, anchor)) {
          stream.settled = stream.leaving = true;
          leave([stream], () => true);
        }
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
          // Lâché et enregistré : le geste finit son chemin jusqu’à la place gardée au lieu d’y sauter.
          if (stream.leaving && !mine.has(anchor.id) && stands(stream, anchor)) land(stream, [anchor.x, anchor.y]);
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
          : shown.kind === 'stretch' ? stretchedSelection(objects, handles[values[0]], { x: values[1], y: values[2] }, { x, y, w, h })
          : scaledSelection(objects, handles[values[0]] as SelectionHandle, { x: values[1], y: values[2] }, { x, y, w, h });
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

  function land(stream: Stream, place: number[]) {
    stream.leaving = false;
    const [x, y] = stream.track.target as number[];
    if (Math.abs(x - place[0]) <= close && Math.abs(y - place[1]) <= close) return;
    stream.track.finish(place, landing);
    overlay.repaint?.();
  }

  /** L’enregistrement arrive avant ou après l’effacement : le geste se retire une fois son chemin fini. */
  function leave(leaving: Stream[], painted: () => boolean, delay = settleDelay, since = performance.now()) {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      const waited = performance.now() - since;
      const shown = painted();
      const waiting: Stream[] = [];
      let removed = false;
      for (const stream of leaving) {
        if (streams.get(stream.id) !== stream) continue;
        const waits = stream.unsaved || !shown ? waited < longestSave : stream.track.moving && waited < settleDelay + longestLanding;
        if (waits) waiting.push(stream);
        else removed = streams.delete(stream.id);
      }
      if (waiting.length) leave(waiting, painted, landing, since);
      if (removed) overlay.repaint?.();
    }, delay);
    timers.add(timer);
  }

  /**
   * Un geste reprend les objets qu’un autre vient de lâcher : le précédent se retire aussitôt, sinon il les tirerait encore vers sa place.
   * Tourner et étirer se calculent depuis un départ déjà peint : le précédent reste jusque-là.
   */
  function takeOver({ id, ids, kind }: StartedMotion) {
    const passed: Stream['passed'] = [];
    if (kind !== 'at' && kind !== 'places') return passed;
    for (const [other, stream] of streams) {
      if (other === id || !stream.over && !stream.dropped || stream.ids.length !== ids.length || stream.ids.some((one, index) => one !== ids[index])) continue;
      passed.push(...stream.passed, stream.route ?? stream.from);
      streams.delete(other);
    }
    return passed;
  }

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
    receive({ started, moved, ended, kept: saved = [], dropped = [], reset }: MotionFrame) {
      const heardAt = performance.now();
      const kept = new Set(started.map(({ id }) => id));
      const gone = reset ? [...streams.keys()].filter(id => !kept.has(id)) : ended;
      for (const motion of started) {
        if (isOwn(motion.key) || !matches(motion, motion.values)) continue;
        const known = streams.get(motion.id);
        const at = motion.at ?? heardAt;
        const passed = [...known?.passed ?? [], ...takeOver(motion)];
        const track = known?.kind === motion.kind && known.ids.length === motion.ids.length ? known.track
          : createTrack<MotionShape['values']>(motion.values, at, (from, to, share) => between(motion.kind, from, to, share), nextDelay());
        if (track === known?.track) track.push(motion.values, at, heardAt);
        streams.set(motion.id, { ...motion, heardAt, track, passed, shown: track === known?.track ? known.shown : { kind: motion.kind, values: motion.values } as MotionShape });
      }
      for (const [id, values, at = heardAt] of moved) {
        const stream = streams.get(id);
        // Sa place enregistrée est peinte : un rappel de l’ancienne ne l’y ramène pas.
        if (stream) stream.heardAt = heardAt;
        if (!stream || stream.dropped || !matches(stream, values)) continue;
        stream.track.push(values, at, heardAt);
        stream.values = values;
      }
      for (const id of dropped) { const stream = streams.get(id); if (stream) stream.dropped = true; }
      const leaving = gone.flatMap(id => streams.get(id) ?? []);
      for (const stream of leaving) Object.assign(stream, { leaving: true, over: true, unsaved: saved.includes(stream.id) });
      if (leaving.length) leave(leaving, painting());
      if (!streams.size) return;
      watch ??= window.setInterval(forget, 1000);
      overlay.repaint?.();
    },
  };
}
