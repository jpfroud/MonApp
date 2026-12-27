import { handRouteTurnLimit } from './drawing-looks.mjs';
import { motionIdLimit, motionPlaceLimit } from './motion-limits.mjs';
import { maximumTextSize, minimumTextSize } from './text-size.mjs';

export const motionStreamLimit = 120;
/** Objets montrés à la fois dans un tableau, toutes personnes comprises. */
export const motionRoomIdLimit = 2000;
/** Sans nouvelle de la page qui déplace, l’objet revient à sa place : réseau coupé, onglet figé. */
export const motionLifetime = 5000;
/** Un geste tenu immobile se redit : une page sans nouvelle remet l’objet à sa place, même si la fin du geste s’est perdue. */
export const motionReminder = 2500;
/** Un petit geste passe même quand quelques grands choix occupent tout le tableau. */
const smallMotion = 10;
/** Une liste d’objets part une fois par geste. Reprendre sans arrêt un grand choix ne la renvoie pas à chaque passage. */
const startPausePerId = 5;
/** Au-delà de ce nombre de gestes simultanés, chacun part un passage sur deux. */
const crowd = 30;
const crowdInterval = 190;
const messageLimit = 24 * 1024;
/** Poids approché d’un envoi à toute la salle ; le reste part au suivant. */
const frameLimit = 48 * 1024;
const coordinateLimit = 1e8;
const sideLimit = 1e6;
/** Commun à tous les tableaux : une salle rouverte ne reprend pas le numéro d’un geste qu’une page montre encore. */
let sequence = 0;
const idPattern = /^[\w-]{1,128}$/u;
/** Nombres attendus par nature de geste : place commune, rotation (milieu, angle), échelle ou étirement (coin ou côté, place voulue, cadre). */
const sizes = { at: 2, turn: 3, scale: 7, stretch: 7 };
const gripCounts = { scale: 4, stretch: 8 };

const within = (value, limit) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit;
const tenth = value => Math.round(value * 10) / 10;
const place = value => Array.isArray(value) && value.length === 6 && within(value[0], coordinateLimit) && within(value[1], coordinateLimit)
  && within(value[2], sideLimit) && within(value[3], sideLimit) && within(value[4], 360)
  && (value[5] === null || within(value[5], maximumTextSize) && value[5] >= minimumTextSize);

function motionOf(kind, values, count) {
  if (!Array.isArray(values)) return undefined;
  if (kind === 'places') {
    if (values.length !== count || count > motionPlaceLimit || !values.every(place)) return undefined;
    return values.map(entry => entry.map(value => value === null ? null : tenth(value)));
  }
  // Tracé d’un connecteur : deux côtés, direction et quarts de tour, deux places d’attache, puis part et écart de chaque segment.
  if (kind === 'route') {
    const pairs = (values.length - 5) / 2;
    const share = value => within(value, 1) && value >= 0;
    const valid = count === 1 && Number.isInteger(pairs) && pairs >= 0 && pairs <= handRouteTurnLimit && values.every((value, index) => index < 2 ? [0, 1, 2, 3, 4].includes(value)
      : index === 2 ? Number.isInteger(value) && value >= 0 && value < 32 : index < 5 || index % 2 ? share(value) : within(value, 1e6));
    return valid ? [...values] : undefined;
  }
  if (!Object.hasOwn(sizes, kind) || values.length !== sizes[kind] || !values.every(value => within(value, coordinateLimit))) return undefined;
  if (kind === 'turn' && Math.abs(values[2]) > 360 || gripCounts[kind] && !(Number.isInteger(values[0]) && values[0] >= 0 && values[0] < gripCounts[kind])) return undefined;
  if (gripCounts[kind] && !(values[5] >= 0 && values[6] >= 0 && values[5] + values[6] >= 1)) return undefined;
  return kind === 'turn' ? [values[0], values[1], tenth(values[2])] : kind === 'at' ? values.map(tenth) : [...values];
}

/**
 * Lit un message de geste. `undefined` : à ignorer, sans réponse. Sans numéro, le geste est fini ; sans objets, il continue ;
 * sans nature, il est tenu immobile.
 */
export function motionInput(input, byteLength) {
  if (byteLength > messageLimit) return undefined;
  const { key, ids, from, kind, values } = input;
  // Le geste qui finit, ou celui que ce geste remplace, garde sa place.
  const kept = input.kept === true && { kept: true };
  if (key === undefined) return { ...kept };
  if (!Number.isSafeInteger(key) || key < 0) return undefined;
  if (ids === undefined) {
    if (kind === undefined) return { key, ...(input.dropped === true && { dropped: true }) };
    return typeof kind === 'string' ? { key, kind, values } : undefined;
  }
  if (!Array.isArray(ids) || !ids.length || ids.length > motionIdLimit || !ids.every(id => typeof id === 'string' && idPattern.test(id))
    || new Set(ids).size !== ids.length) return undefined;
  if (!Array.isArray(from) || from.length !== 5 || !from.every(value => within(value, coordinateLimit))) return undefined;
  const read = motionOf(kind, values, ids.length);
  return read && { key, ids: [...ids], from: [...from], kind, values: read, ...kept };
}

/**
 * Objets que d’autres déplacent, redimensionnent ou tournent en ce moment. Tout reste en mémoire et ne devient jamais une modification.
 * Une personne n’a qu’un geste montré. Le message ne dit pas qui le fait. `flush` relit pour chacun s’il peut partir : un refus le retire
 * chez les autres, et il revient s’il redevient permis.
 */
export function createObjectMotions() {
  const streams = new Map();
  /** Gestes à effacer ; vrai si l’objet garde la place du lâcher jusqu’à son enregistrement. */
  const ended = new Map();
  /** Prochain contrôle permis d’une liste d’objets neuve, par personne : lâcher et reprendre, ou essuyer un refus, ne l’avance pas. */
  const pauses = new Map();
  let held = 0;
  /** Une base lente retient aussi les nouvelles du geste, derrière ce qu’il enregistre : il ne s’efface pas pour autant. */
  const alive = (stream, time) => stream.expiresAt > time || stream.source?.saving > 0;
  const weight = ({ ids, kind, published }) => 60 + (published ? 0 : ids.length * 40) + (kind === 'places' ? ids.length * 45 : 60);

  function withdraw(stream, kept = false) {
    if (stream.published) ended.set(stream.id, kept);
    stream.published = false;
    stream.dirty = true;
  }
  function remove(owner, stream, kept) {
    withdraw(stream, kept);
    held -= stream.ids.length;
    streams.delete(owner);
  }
  const start = ({ id, key, ids, from, kind, values, at }) => ({ id, key, ids, from, kind, values, ...(at !== undefined && { at }) });
  /** Gestes lâchés, parmi ceux que montre cet envoi : la place enregistrée l’emporte dès qu’elle arrive. */
  const droppedIn = given => { const dropped = given.filter(stream => stream.dropped).map(({ id }) => id); return dropped.length ? { dropped } : {}; };
  const shown = () => [...streams.values()].filter(({ published }) => published);

  return {
    /** Les gestes que le prochain `flush` peut contrôler : un geste en pause ne fait rien lire. */
    asked: time => [...streams].flatMap(([owner, stream]) => alive(stream, time) && (stream.published || !(pauses.get(owner) > time)) ? [stream] : []),
    get idle() { return !streams.size && !ended.size && !pauses.size; },
    /** `owner` désigne la personne, `source` son onglet ou sa liaison, `at` l’heure du geste quand sa page la donne. */
    update(owner, source, input, time, at) {
      let stream = streams.get(owner);
      const own = stream?.source === source;
      if (input.key === undefined) {
        if (own) remove(owner, stream, input.kept);
        return;
      }
      if (!input.ids) {
        if (!own || stream.key !== input.key) return;
        if (input.kind !== undefined) {
          const values = input.kind === stream.kind ? motionOf(input.kind, input.values, stream.ids.length) : undefined;
          if (!values) return;
          if (JSON.stringify(values) !== JSON.stringify(stream.values)) Object.assign(stream, { values, at, dirty: true });
        }
        // Redit avec ses valeurs : un visiteur l’apprend aussi.
        if (input.dropped && !stream.dropped) Object.assign(stream, { dropped: true, values: [...stream.values], dirty: true });
        stream.expiresAt = time + motionLifetime;
        return;
      }
      if (stream) remove(owner, stream, own && input.kept);
      if (streams.size >= motionStreamLimit || input.ids.length > smallMotion && held + input.ids.length > motionRoomIdLimit) return;
      const { kept: _, ...motion } = input;
      stream = { ...motion, at, id: ++sequence, owner, source, published: false, dirty: true, sentAt: -Infinity, expiresAt: time + motionLifetime };
      held += input.ids.length;
      streams.set(owner, stream);
    },
    clear(owner, source) {
      const stream = streams.get(owner);
      if (stream?.source === source) remove(owner, stream);
    },
    clearAll() {
      for (const [owner, stream] of streams) remove(owner, stream);
    },
    /** À appeler juste avant d’envoyer : `allows` dit si le geste peut encore se montrer ; undefined, qu’il n’a pas été contrôlé et attend. Rend ce qui a changé, ou rien. */
    flush(time, allows) {
      const started = [];
      const moved = [];
      const sent = [];
      for (const [owner, until] of pauses) if (until <= time) pauses.delete(owner);
      const interval = streams.size > crowd ? crowdInterval : 0;
      let room = frameLimit;
      // Qui attend depuis le plus longtemps passe d’abord.
      for (const [owner, stream] of [...streams].sort(([, a], [, b]) => a.sentAt - b.sentAt)) {
        if (!alive(stream, time)) { remove(owner, stream); continue; }
        if (!stream.published && (room <= 0 || pauses.has(owner))) continue;
        const permitted = allows(stream);
        if (permitted === undefined) continue;
        if (!stream.published) pauses.set(owner, time + stream.ids.length * startPausePerId);
        if (!permitted) { withdraw(stream); continue; }
        // Des valeurs neuves, même égales, se renvoient aussi aux visiteurs.
        if (!stream.dirty && time - stream.sentAt >= motionReminder) Object.assign(stream, { values: [...stream.values], dirty: true });
        if (!stream.dirty || room <= 0 || stream.published && time - stream.sentAt < interval) continue;
        room -= weight(stream);
        if (stream.published) moved.push(stream.at === undefined ? [stream.id, stream.values] : [stream.id, stream.values, stream.at]);
        else {
          // Un geste retiré puis permis de nouveau repart sous un autre numéro : l’effacement du précédent ne le touche pas.
          if (ended.has(stream.id)) stream.id = ++sequence;
          started.push(start(stream));
        }
        Object.assign(stream, { dirty: false, published: true, sentAt: time });
        sent.push(stream);
      }
      if (!started.length && !moved.length && !ended.size) return null;
      const kept = [...ended].flatMap(([id, kept]) => kept ? [id] : []);
      const frame = { type: 'object-motions', started, moved, ended: [...ended.keys()], ...(kept.length && { kept }), ...droppedIn(sent) };
      ended.clear();
      return frame;
    },
    /** Tout ce que montrent les autres écrans, pour qui arrive ou a manqué un envoi. Seulement après `flush`, qui vient de le contrôler. */
    current: () => ({ type: 'object-motions', reset: true, started: shown().map(start), moved: [], ended: [], ...droppedIn(shown()) }),
    shown,
  };
}
