import type { Motion } from './object-motions';

/** Une liste de places pèse plus lourd qu’un mouvement commun : elle part moins souvent. */
const interval = (heavy: boolean) => heavy ? 100 : 50;
const heavyMessage = 600;
/** Bouton tenu sans bouger : l’objet reste montré à sa place du moment. */
const signalInterval = 2000;
const savingLimit = 4000;
const recentKeys = 20;

export type MotionSender = {
  /** Le geste `action` est en cours. `read` donne son mouvement du moment, ou rien s’il est fini ou n’a pas encore bougé. */
  follow: (action: object, read: () => Motion | undefined) => void;
  /** Plus aucun geste, enregistré ou abandonné. */
  finish: () => void;
};

/** Annonce les objets que cette personne déplace, sans jamais retarder ni remplacer l’enregistrement. `send` rend faux si rien ne part. */
export function createMotionSender({ ready, busy, send, awaits }: {
  ready: () => boolean;
  busy: () => boolean;
  send: (message: { key?: number; ids?: string[]; from?: number[]; kind?: string; values?: Motion['values']; at?: number }) => void;
  /** Le résultat du geste attend encore la réponse du serveur. */
  awaits: (ids: readonly string[]) => boolean;
}) {
  type Gesture = { action: object; key: number; read: () => Motion | undefined; sent?: { ids: string; kind: string; values: string }; ids: string[] };
  const keys: number[] = [];
  let gesture: Gesture | undefined;
  let sentAt = -Infinity;
  let heavy = false;
  let sendTimer = 0;
  let signalTimer = 0;
  let settleTimer = 0;
  /** Objets d’un geste remplacé avant sa fin : si le nouveau geste n’annonce rien, cette fin reste à envoyer. */
  let owed: Gesture['ids'] | undefined;

  const nextKey = () => {
    const key = crypto.getRandomValues(new Uint32Array(1))[0];
    keys.push(key);
    if (keys.length > recentKeys) keys.shift();
    return key;
  };
  function stop() {
    window.clearTimeout(sendTimer);
    window.clearTimeout(settleTimer);
    window.clearInterval(signalTimer);
    sendTimer = settleTimer = signalTimer = 0;
  }
  function end() {
    stop();
    if ((gesture?.sent || owed) && ready()) send({});
    gesture = owed = undefined;
  }
  function publish() {
    sendTimer = 0;
    if (!gesture || settleTimer || !ready()) return;
    const wait = busy() ? interval(true) : interval(heavy) - (performance.now() - sentAt);
    if (wait > 0) {
      sendTimer = window.setTimeout(publish, Math.ceil(wait));
      return;
    }
    const motion = gesture.read();
    if (!motion) return;
    const { ids, from, kind, values } = motion;
    const at = Math.round(performance.now());
    const next = { ids: ids.join(), kind, values: JSON.stringify(values) };
    const { sent } = gesture;
    if (sent && sent.ids === next.ids && sent.kind === kind) {
      if (sent.values === next.values) return;
      send({ key: gesture.key, kind, values, at });
    } else {
      // D’autres objets suivent, comme ceux d’une grille qui se resserre : le geste s’annonce de nouveau.
      if (sent) gesture.key = nextKey();
      send({ key: gesture.key, ids, from, kind, values, at });
    }
    gesture.sent = next;
    heavy = next.values.length > heavyMessage;
    owed = undefined;
    gesture.ids = ids;
    sentAt = performance.now();
    if (!signalTimer) signalTimer = window.setInterval(signal, signalInterval);
  }
  function signal() {
    if (!gesture) return;
    // Un onglet caché ne peint plus : il n’apprend qu’ici que son geste est fini.
    if (!gesture.read()) return finish();
    if (gesture.sent && ready() && !busy()) send({ key: gesture.key });
  }
  function finish() {
    if (!gesture || settleTimer) return;
    if (!gesture.sent && !owed) return end();
    stop();
    const ids = gesture.sent ? gesture.ids : owed!;
    const since = performance.now();
    const settle = () => {
      if (awaits(ids) && performance.now() - since < savingLimit) settleTimer = window.setTimeout(settle, 50);
      else end();
    };
    settleTimer = window.setTimeout(settle, 0);
  }
  return {
    isOwn: (key: number) => keys.includes(key),
    finish,
    follow(action: object, read: () => Motion | undefined) {
      if (gesture?.action !== action) {
        // Le serveur ne garde qu’un geste par personne : le suivant remplace celui-ci.
        stop();
        if (gesture?.sent) owed = gesture.ids;
        gesture = { action, key: nextKey(), read, ids: [] };
      }
      gesture.read = read;
      if (!sendTimer) publish();
    },
    /** Nouvelle liaison : le geste en cours s’annonce de nouveau. */
    restart() {
      if (gesture) gesture.sent = undefined;
      owed = undefined;
    },
    close() {
      stop();
      gesture = owed = undefined;
    },
  };
}
