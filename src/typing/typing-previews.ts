import type { BoardObject } from '../model';
import type { TableCell } from '../table-style';
import type { VisitorAnimal } from '../visitor/identity';
import type { BoardLabelTextFormat } from '../../server/board-rich-text.mjs';
import { typingLabelFormat, typingStyle, type TypingStyle } from '../../server/typing-format.mjs';

/** Texte qu’une autre personne tape, tel qu’il arrive. Il ne modifie jamais l’objet : le tableau le peint par-dessus. */
export type TypingPreview = { id: string; userId: string; name: string; animal?: VisitorAnimal; color: string; objectId: string; cell?: TableCell; text: string;
  /** Sa mise en forme ; `null` s’il n’en a pas. Absente d’une page ou d’un serveur d’avant. */
  format?: TypingStyle | null };
export type TypingFrame = { updates: TypingPreview[]; removed: string[]; reset?: boolean };
/** Ce que le canevas peint : les aperçus de chaque objet, le plus récent en dernier. */
export type TypingOverlay = { byObject: ReadonlyMap<string, readonly TypingPreview[]>; repaint?: () => void };
/** `base` et `changed` restent sur l’appareil : le texte de l’objet à l’ouverture du champ, et s’il a changé depuis. */
export type TypingPlace = { objectId: string; cell?: TableCell; text: string; format?: BoardLabelTextFormat | null; /** Mise en forme enregistrée à l’ouverture du champ. */ savedFormat?: BoardLabelTextFormat | null; base?: string; changed?: boolean };
/** La liaison ouverte de cette page. Sans texte, le champ est toujours ouvert ; sans objet, il se ferme. */
export type TypingChannel = { waiting: number; post: (message: { epoch: string; objectId?: string; cell?: TableCell; text?: string; format?: TypingStyle | null }) => void };
export type TypingControl = { overlay: TypingOverlay; write: (place: TypingPlace) => void; finish: () => void };

const interval = 250;
const longInterval = 1000;
const longText = 2000;
const signalInterval = 2000;
/** Sur une liaison lente, l’aperçu cède la place aux modifications : il attend que l’envoi précédent soit parti. */
const busyBytes = 4096;
/** Le texte enregistré arrive avant l’effacement ; ce délai laisse la page le peindre. */
const settleDelay = 80;
const longestPaint = 5000;
const savingLimit = 4000;
/** Plus long que la patience de la file des commandes. */
const missedLimit = 12_000;
const nothing: ReadonlyMap<string, readonly TypingPreview[]> = new Map();

/**
 * Les aperçus reçus. `clear` les retire sur-le-champ : manche privée, coupure, nouvel état du tableau. `painting` rend, à l’effacement,
 * de quoi savoir si la page a peint tout ce qu’elle avait reçu : sinon l’ancien texte reviendrait un instant.
 */
export function createTypingOverlay(painting: () => () => boolean = () => () => true) {
  const overlay: TypingOverlay = { byObject: nothing };
  const previews = new Map<string, TypingPreview>();
  let timers = new Set<number>();
  function paint() {
    const byObject = new Map<string, TypingPreview[]>();
    for (const preview of previews.values()) byObject.set(preview.objectId, [...byObject.get(preview.objectId) ?? [], preview]);
    overlay.byObject = byObject;
    overlay.repaint?.();
  }
  function clear() {
    for (const timer of timers) window.clearTimeout(timer);
    timers = new Set();
    if (!previews.size) return;
    previews.clear();
    paint();
  }
  return {
    overlay, clear,
    receive({ updates, removed, reset }: TypingFrame, ownId?: string) {
      const kept = new Set(updates.map(({ id }) => id));
      const gone = reset ? [...previews.keys()].filter(id => !kept.has(id)) : removed.filter(id => previews.has(id));
      for (const preview of updates) {
        if (preview.userId === ownId) continue;
        previews.delete(preview.id);
        previews.set(preview.id, preview);
      }
      if (gone.length) {
        // Un aperçu revenu entre-temps n’est plus celui qui s’effaçait.
        const leaving = gone.map(id => previews.get(id));
        const painted = painting();
        const since = performance.now();
        const leave = () => {
          timers.delete(timer);
          if (!painted() && performance.now() - since < longestPaint) return wait();
          for (const preview of leaving) if (preview && previews.get(preview.id) === preview) previews.delete(preview.id);
          paint();
        };
        let timer: number;
        const wait = () => { timers.add(timer = window.setTimeout(leave, settleDelay)); };
        wait();
      }
      if (updates.length) paint();
    },
  };
}

/** Un même objet et un même aperçu rendent le même résultat : la mise en page se calcule une fois. */
const written = new WeakMap<TypingPreview, { source: BoardObject; object: BoardObject }>();
const formats = new WeakMap<TypingPreview, BoardLabelTextFormat | null>();
/** La mise en forme d’un aperçu, prête à peindre. */
export function writtenFormat(preview: TypingPreview) {
  let format = formats.get(preview);
  if (format === undefined) formats.set(preview, format = typingLabelFormat(preview.format ?? null, preview.text));
  return format;
}
const same = new WeakMap<TypingPreview, { saved: BoardLabelTextFormat | undefined; keeps: boolean }>();
/** Vrai quand cette personne n’a encore changé ni un style, ni une liste. Une page d’avant n’en dit rien. */
export function keepsFormat(preview: TypingPreview, saved: BoardLabelTextFormat | undefined) {
  if (preview.format === undefined) return true;
  const known = same.get(preview);
  if (known && known.saved === saved) return known.keeps;
  const keeps = JSON.stringify(typingStyle(saved ?? null, preview.text)) === JSON.stringify(preview.format);
  same.set(preview, { saved, keeps });
  return keeps;
}
export function writtenObject(source: BoardObject, preview: TypingPreview, write: () => BoardObject) {
  const known = written.get(preview);
  if (known?.source === source) return known.object;
  const object = write();
  written.set(preview, { source, object });
  return object;
}

/** Envoie ce que cette personne tape, sans jamais retarder ni remplacer l’enregistrement. */
export function createTypingSender({ connection, hidden, awaits, resumes = false }: {
  connection: () => TypingChannel | undefined;
  /** La personne ne montre pas son curseur, vote, ou travaille dans une fenêtre à elle. */
  hidden: () => boolean;
  /** Son dernier texte attend encore la réponse du serveur. */
  awaits: (objectId: string) => boolean;
  /** Un visiteur n’écrit rien en privé : la première lettre tapée après une manche rouvre son aperçu, sans attendre qu’il ferme son champ. */
  resumes?: boolean;
}) {
  let epoch: string | null = null;
  let place: TypingPlace | undefined;
  /**
   * Objets où cette personne a écrit pendant une manche privée. Leur texte ne se montre plus, même repris après elle : refusé pendant la
   * manche, il revient dans son champ. Il se montre de nouveau une fois le champ fermé hors d’une manche. Un tableau compte en entier :
   * une ligne insérée par une autre personne déplace la cellule où l’on écrit.
   */
  const sealed = new Set<string>();
  /** Champ qui portait déjà un texte quand une manche anonyme est passée sans que cette page l’ait vue. Il ne se montre pas non plus. */
  const missed = new Set<string>();
  /** Texte rendu à son auteur : ce champ ne se montre plus avant qu’il l’enregistre. */
  const returned = new Set<string>();
  /** Une écriture retenue par la file part après la fermeture du champ : la marque l’attend, sans se soucier du champ ouvert ensuite. */
  const forgetMissed = (objectId: string, since = performance.now()) => window.setTimeout(() => {
    if (place?.objectId === objectId && !finishTimer) return;
    if (awaits(objectId) && performance.now() - since < missedLimit) forgetMissed(objectId, since);
    else missed.delete(objectId);
  }, 50);
  let privateRound = false;
  /** Le champ s’est fermé hors d’une manche : son texte est parti s’enregistrer. */
  let released = false;
  let shown = false;
  let sentAt = -Infinity;
  let sendTimer = 0;
  let signalTimer = 0;
  let finishTimer = 0;

  const open = () => epoch ? connection() : undefined;
  const post = (message: Omit<Parameters<TypingChannel['post']>[0], 'epoch'> = {}) => { if (epoch) open()?.post({ epoch, ...message }); };
  function stop() {
    window.clearTimeout(sendTimer);
    // Un champ déjà fermé n’attendait plus que la réponse du serveur : il ne se montrera plus.
    if (finishTimer) place = undefined;
    window.clearTimeout(finishTimer);
    window.clearInterval(signalTimer);
    sendTimer = finishTimer = signalTimer = 0;
    if (shown) post();
    shown = false;
  }
  function send() {
    sendTimer = 0;
    const channel = open();
    if (!place || sealed.has(place.objectId) || missed.has(place.objectId) || returned.has(place.objectId) || !channel || hidden()) return;
    const pause = place.text.length > longText ? longInterval : interval;
    const wait = channel.waiting > busyBytes ? pause : pause - (performance.now() - sentAt);
    if (wait > 0) {
      sendTimer = window.setTimeout(send, Math.ceil(wait));
      return;
    }
    sentAt = performance.now();
    shown = true;
    const { objectId, cell, text } = place, format = typingStyle(place.format, text);
    post({ objectId, ...(cell && { cell }), text, ...(format !== undefined && { format }) });
    if (!signalTimer) signalTimer = window.setInterval(signal, signalInterval);
  }
  /** Une pause pour réfléchir n’efface rien : le champ est toujours ouvert. */
  function signal() {
    if (place && open()?.waiting === 0) post({ objectId: place.objectId });
  }
  return {
    /** Cette personne y a écrit pendant une manche privée, et son champ n’est pas encore fermé hors d’elle. */
    sealed: (objectId: string) => sealed.has(objectId),
    write(next: TypingPlace) {
      const reopened = finishTimer !== 0;
      window.clearTimeout(finishTimer);
      finishTimer = 0;
      if (!reopened && place?.objectId === next.objectId && place.cell?.row === next.cell?.row && place.cell?.column === next.cell?.column && place.text === next.text && place.format === next.format) return;
      if (privateRound) sealed.add(next.objectId);
      else if (reopened && released && place) sealed.delete(place.objectId);
      // Un texte changé par une autre personne change aussi sa base : seule la frappe de celle-ci compte.
      else if (resumes && place?.objectId === next.objectId && place.text !== next.text && place.base === next.base) sealed.delete(next.objectId);
      place = next;
      if (!sendTimer) send();
    },
    /** Le champ se ferme. Un texte à enregistrer reste montré jusqu’à la réponse du serveur, pour que l’ancien ne revienne pas un instant. */
    finish() {
      if (!place) return;
      const { objectId } = place;
      // Un second appel, avant la réponse, ne dit rien de la fermeture.
      if (!finishTimer) {
        released = !privateRound;
        returned.delete(objectId);
        if (missed.has(objectId)) forgetMissed(objectId);
      }
      const since = performance.now();
      if (sendTimer) {
        // Les dernières lettres partent avec l’enregistrement.
        window.clearTimeout(sendTimer);
        sendTimer = 0;
      }
      window.clearInterval(signalTimer);
      signalTimer = 0;
      const settle = () => {
        if (awaits(objectId) && performance.now() - since < savingLimit) {
          finishTimer = window.setTimeout(settle, 50);
          return;
        }
        finishTimer = 0;
        place = undefined;
        if (released) sealed.delete(objectId);
        stop();
      };
      window.clearTimeout(finishTimer);
      finishTimer = window.setTimeout(settle, 0);
    },
    /** Nouvelle règle du serveur : à l’ouverture, au retour du réseau, quand l’animation cache ou rend les curseurs. */
    applyPolicy(next: string | null) {
      if (next === epoch) return;
      window.clearInterval(signalTimer);
      signalTimer = 0;
      shown = false;
      epoch = next;
      sentAt = -Infinity;
      if (next && !finishTimer && !sendTimer) send();
    },
    /** Une manche privée commence ou se termine. Un champ ouvert avant ou pendant elle ne se montre plus jusqu’à sa fermeture. */
    setPrivate(active: boolean) {
      privateRound = active;
      if (!active) return;
      if (place) sealed.add(place.objectId);
      stop();
    },
    /** Une manche anonyme a commencé et fini pendant une coupure : ce qui était écrit avant paraîtrait sous le nom de son auteur. */
    miss() {
      if (!place?.changed) return;
      if (finishTimer) forgetMissed(place.objectId);
      missed.add(place.objectId);
      stop();
    },
    /** Le texte de cet objet doit revenir à son auteur au lieu de partir. */
    missed: (objectId: string) => missed.has(objectId),
    /** Son auteur sait maintenant que la manche est passée : l’enregistrer de nouveau est son choix. */
    accept: (objectId: string) => {
      if (missed.delete(objectId)) returned.add(objectId);
    },
    /** La personne vient de masquer ou de montrer son curseur. */
    refresh() {
      if (hidden()) stop();
      else if (!finishTimer && !sendTimer) send();
    },
    close() {
      place = undefined;
      stop();
    },
  };
}
