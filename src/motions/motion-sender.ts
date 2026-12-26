import type { BoardObject } from '../model';
import { motionStands, motionStart, type Motion } from './object-motions.ts';

/** Une liste de places pèse plus lourd qu’un mouvement commun : elle part moins souvent. */
const interval = (heavy: boolean) => heavy ? 100 : 50;
const heavyMessage = 600;
/** Bouton tenu sans bouger : l’objet reste montré à sa place du moment. */
const signalInterval = 2000;
const savingLimit = 10_000;
const recentKeys = 20;

type Gesture = { action: object; key: number; read: () => Motion | undefined; sent?: { ids: string; kind: string; values: string }; ids: string[]; start?: string | number[];
  shown?: (id: string) => BoardObject | undefined };

export type MotionSender = {
  /**
   * Le geste `action` est en cours. `read` donne son mouvement du moment, ou rien s’il est fini ou n’a pas encore bougé ; `shown`, un objet
   * tel que le tableau le peint, geste en attente d’une réponse compris.
   */
  follow: (action: object, read: () => Motion | undefined, shown?: Gesture['shown']) => void;
  /** Plus aucun geste, enregistré ou abandonné. */
  finish: () => void;
};

/** Annonce les objets que cette personne déplace, sans jamais retarder ni remplacer l’enregistrement. `send` rend faux si rien ne part. */
export function createMotionSender({ ready, busy, send, awaits, current = () => undefined }: {
  ready: () => boolean;
  busy: () => boolean;
  send: (message: { key?: number; ids?: string[]; from?: number[]; kind?: string; values?: Motion['values']; at?: number; kept?: true; dropped?: true }) => void;
  /** Le résultat du geste attend encore la réponse du serveur. */
  awaits: (ids: readonly string[]) => boolean;
  /** L’objet tel que cette page le montre, modifications en route comprises. */
  current?: (id: string) => BoardObject | undefined;
}) {
  const keys: number[] = [];
  let gesture: Gesture | undefined;
  let sentAt = -Infinity;
  let heavy = false;
  let sendTimer = 0;
  let signalTimer = 0;
  let settleTimer = 0;
  /** Objets d’un geste remplacé avant sa fin : si le nouveau geste n’annonce rien, cette fin reste à envoyer. */
  let owed: Pick<Gesture, 'ids' | 'start' | 'shown'> | undefined;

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
  /** Vrai si l’objet a été lâché à une nouvelle place : les autres l’y laissent jusqu’à son enregistrement. */
  function kept({ ids, start, shown }: NonNullable<typeof owed>) {
    const objects = start ? [current(ids[0]), awaits(ids) ? shown?.(ids[0]) : undefined] : [];
    return objects.some(object => object && motionStands(object, start!)) ? { kept: true as const } : {};
  }
  function end() {
    stop();
    const last = gesture?.sent ? gesture : owed;
    if (last && ready()) send(kept(last));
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
      const object = current(ids[0]);
      gesture.start = object && motionStart(object, kind);
      send({ key: gesture.key, ids, from, kind, values, at, ...(owed && kept(owed)) });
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
    const { ids } = gesture.sent ? gesture : owed!;
    const { key, sent } = gesture;
    const since = performance.now();
    let signalled = since;
    const settle = () => {
      const now = performance.now();
      if (!awaits(ids) || now - since >= savingLimit) return end();
      // Le serveur oublierait un geste sans nouvelle avant la réponse.
      if (sent && now - signalled >= signalInterval && ready() && !busy()) { signalled = now; send({ key }); }
      settleTimer = window.setTimeout(settle, 50);
    };
    settleTimer = window.setTimeout(() => {
      // Le bouton est lâché, l’enregistrement attend : les autres montreront sa vraie place dès qu’elle leur arrive, avant même cette page.
      if (sent && awaits(ids) && ready()) send({ key, dropped: true });
      settle();
    }, 0);
  }
  return {
    isOwn: (key: number) => keys.includes(key),
    finish,
    follow(action: object, read: () => Motion | undefined, shown?: Gesture['shown']) {
      if (gesture?.action !== action) {
        // Le serveur ne garde qu’un geste par personne : le suivant remplace celui-ci.
        stop();
        if (gesture?.sent) owed = gesture;
        gesture = { action, key: nextKey(), read, ids: [], shown };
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
