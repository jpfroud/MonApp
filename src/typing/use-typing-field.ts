import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { browsesByKey, holdsGesture, isModifierKey, isTypedKey, restingField, startsComposition, typedAhead } from './typed-keys';

/** Au-delà, une lettre encore enfoncée est un geste. macOS ne répète pas une lettre tenue dans un champ de texte. */
const holdDelay = 500;

type TypingSurface = {
  canvas: RefObject<HTMLCanvasElement | null>;
  field: RefObject<HTMLTextAreaElement | null>;
  /** Objet où la première touche écrit, si aucune saisie ni aucun geste n’est en cours. */
  target: () => string | undefined;
  /** Saisie ouverte. `saving` : le serveur ne l’a pas encore confirmée, ou la note suivante va s’ouvrir. */
  edited: () => { id: string; saving: boolean } | undefined;
  /** Objet choisi pendant que cette saisie est encore ouverte ; `null` si aucun, absent si la suite s’ouvre d’elle-même. */
  next: () => string | null | undefined;
  /** Cet objet se choisit mais ne s’écrit pas : la lettre n’est ni écrite, ni prise pour un raccourci. */
  closed: () => boolean;
  /** Dit pourquoi l’objet choisi ne s’écrit pas. */
  explain: () => void;
  /** Ouvre la saisie ; faux si l’objet la refuse. */
  open: () => boolean;
  /** Dit que la saisie précédente reste ouverte, ou que la frappe gardée est perdue. */
  refuse: (lost?: boolean) => void;
  /** Referme sans rien enregistrer, si seule cette lettre a été écrite. */
  abandon: (letter: string) => boolean;
};

/** Frappe gardée pendant que la saisie `from` s’enregistre. `open` ouvre la suivante ; absent si elle s’ouvre d’elle-même. */
type Ahead = { from: string; to?: string; text?: string; open?: () => boolean };

/** Touches gardées avec la frappe, puis rejouées dans la saisie qui suit. */
const replayedKeys = new Map([['\t', 'Tab'], ['\v', 'Tab'], ['\n', 'Enter'], ['\x1b', 'Escape'], [' ', 'Space']]);

type TypingControl = {
  rest: () => void;
  write: (event: KeyboardEvent) => boolean;
  release: () => void;
  afterSave: (open: () => boolean) => void;
};
const idle: TypingControl = { rest: () => undefined, write: () => false, release: () => undefined, afterSave: () => undefined };

function copyKey(event: KeyboardEvent, type = event.type) {
  const { key, code, location, altKey, ctrlKey, metaKey, shiftKey } = event;
  return new KeyboardEvent(type, { key, code, location, altKey, ctrlKey, metaKey, shiftKey, repeat: type === event.type && event.repeat,
    modifierAltGraph: event.getModifierState('AltGraph'), modifierCapsLock: event.getModifierState('CapsLock'),
    bubbles: true, cancelable: true, composed: true });
}

/**
 * Écrire sans ouvrir la saisie : la première touche tombe sur l’objet sélectionné.
 *
 * Le canevas n’est pas un champ de texte : une touche morte (^ puis e) ou une saisie composée commencée sur lui est perdue.
 * Au repos, l’éditeur encore invisible prend donc le curseur à sa place, après un geste de souris seulement : au doigt, il
 * ouvrirait le clavier de l’écran, et au clavier il ferait parler les lecteurs d’écran à chaque objet parcouru.
 * À la moindre action, le canevas reprend d’abord le curseur : raccourcis, presse-papiers et panneaux ne changent pas.
 *
 * `ready` est l’objet que la première touche peut ouvrir à ce rendu. Rend celui dont le champ attend.
 */
export function useTypingField(surface: TypingSurface, ready: string | undefined) {
  const latest = useRef(surface);
  latest.current = surface;
  const [waiting, setWaiting] = useState<string>();
  const armed = waiting === ready ? ready : undefined;
  const control = useRef(idle);

  useLayoutEffect(() => {
    const controller = new AbortController();
    const listener = { capture: true, signal: controller.signal };
    const copies = new WeakSet<Event>();
    let timer = 0;
    let mouse = false;
    let pressed = false;
    let holding = false;
    /** Première lettre écrite, tant qu’elle reste enfoncée et peut devenir un geste. */
    let first: KeyboardEvent | undefined;
    let holdTimer = 0;
    /** `first` est tombée sur un objet qui ne s’écrit pas : l’expliquer si elle est relâchée avant de devenir un geste. */
    let refused = false;
    let ahead: Ahead | undefined;

    const focusCanvas = () => latest.current.canvas.current?.focus({ preventScroll: true });
    // Une saisie qui vient de finir reste un instant à l’écran : y taper rouvrirait l’objet avec son ancien texte.
    const resting = (target: EventTarget | null) => {
      const { field, edited } = latest.current;
      return target !== null && target === field.current && field.current.hasAttribute(restingField) && !edited();
    };
    const handBack = () => { if (resting(document.activeElement)) focusCanvas(); };
    /** Rejoue une touche sur le canevas ; faux si une commande l’a prise. */
    const relay = (event: KeyboardEvent, type?: string) => {
      const copy = copyKey(event, type);
      copies.add(copy);
      return latest.current.canvas.current?.dispatchEvent(copy) ?? true;
    };

    const open = () => {
      let opened = false;
      flushSync(() => {
        opened = latest.current.open();
        if (opened) setWaiting(undefined);
      });
      return opened;
    };
    const reopen = (id: string) => () => latest.current.target() === id && open();
    /** Rien n’a pu recevoir la frappe gardée : le dire plutôt que la perdre en silence. */
    const lose = () => {
      if (ahead?.text || ahead?.open && !ahead.to) latest.current.refuse(Boolean(ahead.text));
      ahead = undefined;
    };
    /** Garde la touche pour la saisie suivante ; faux si c’est une commande. */
    const keep = (event: KeyboardEvent, to?: string | null) => {
      const edited = latest.current.edited();
      if (!edited) return false;
      // Une note demandée entre-temps passe avant l’objet sélectionné.
      const started = ahead?.from === edited.id && (ahead.to === to || ahead.open && !ahead.to) ? ahead : undefined;
      const text = started || to !== null ? typedAhead(started?.text, event, started ? !started.to : to === undefined) : undefined;
      if (text === undefined) {
        if (event.key === 'Escape') ahead = undefined;
        return false;
      }
      event.preventDefault();
      if (!edited.saving) {
        latest.current.refuse();
        return true;
      }
      if (!started) lose();
      // Un texte tout effacé reste gardé : un Retour arrière de trop supprimerait l’objet choisi.
      ahead = { ...(started ?? { from: edited.id, ...(to && { to, open: reopen(to) }) }), text };
      return true;
    };
    const insert = (text: string) => {
      const { field, edited } = latest.current;
      const input = field.current;
      const id = edited()?.id;
      if (!input || !id || document.activeElement !== input) {
        if (text) latest.current.refuse(true);
        return;
      }
      // L’espace après un tiret ou « 1. » est une touche à rejouer aussi : c’est elle qui commence une liste.
      const marker = /^(?:[-*]|1\.) /u.exec(text)?.[0];
      const end = marker ? marker.length - 1 : text.search(/[\t\v\n\x1b]/u);
      const now = end < 0 ? text : text.slice(0, end);
      // La saisie garde ainsi sa mise en forme, et « Annuler » efface ce texte d’un coup.
      if (now) document.execCommand('insertText', false, now);
      if (end < 0) return;
      const code = replayedKeys.get(text[end]);
      const replayed = new KeyboardEvent('keydown', { key: code === 'Space' ? ' ' : code, code, shiftKey: text[end] === '\v',
        bubbles: true, cancelable: true });
      copies.add(replayed);
      // Un texte refermé doit être à jour partout avant de se rouvrir : le rendu suit aussitôt.
      flushSync(() => { input.dispatchEvent(replayed); });
      if ((code === 'Enter' || code === 'Space') && !replayed.defaultPrevented) document.execCommand('insertText', false, text[end]);
      const later = text.slice(end + 1);
      if (!later) return;
      const still = edited();
      // Même texte, encore ouvert : une ligne de plus, ou un Tab qui n’a changé qu’un niveau de liste.
      if (code !== 'Escape' && still?.id === id && !still.saving) {
        insert(later);
        return;
      }
      // Échap laisse l’objet sélectionné : la suite s’y écrit encore.
      ahead = { from: id, text: later, ...(code === 'Escape' && { to: id, open: reopen(id) }) };
      release();
    };
    /** La saisie précédente est enregistrée : rend la frappe gardée à celle qui la suit. */
    const release = () => {
      if (!ahead) return;
      const kept = ahead;
      const { from, to, text = '', open: openNext } = kept;
      const edited = latest.current.edited();
      if (edited?.saving) return;
      if (!edited && !openNext) {
        // La suite s’ouvre d’elle-même, dans la foulée. Sinon, elle ne s’ouvrira plus.
        window.setTimeout(() => { if (ahead === kept && !latest.current.edited()) lose(); });
        return;
      }
      ahead = undefined;
      if (to && !text) return;
      if (edited ? edited.id !== from && (!to || to === edited.id) : openNext?.()) insert(text);
      // Un croquis dit lui-même pourquoi il ne prend pas la frappe.
      else if ((text || openNext && !to) && !(to && latest.current.target() === to && latest.current.closed())) latest.current.refuse(Boolean(text));
    };
    const afterSave = (openNext: () => boolean) => {
      const edited = latest.current.edited();
      if (edited?.saving) ahead = { from: edited.id, open: openNext };
      else if (edited) latest.current.refuse();
    };

    const write = (event: KeyboardEvent) => {
      if (latest.current.edited()) {
        const to = latest.current.next();
        return to !== undefined && keep(event, to);
      }
      if (!isTypedKey(event)) return false;
      refused = latest.current.closed();
      if (refused) {
        event.preventDefault();
        if (!holdsGesture(event)) {
          if (!event.repeat) latest.current.explain();
          return true;
        }
      } else if (!open()) return false;
      if (holdsGesture(event)) {
        first = event;
        // Appuyer sur l’objet lui-même pendant que la lettre est tenue doit atteindre le canevas, pas ce champ.
        latest.current.field.current?.style.setProperty('pointer-events', 'none');
        holdTimer = window.setTimeout(becomeGesture, holdDelay);
      }
      return true;
    };
    const forget = () => {
      if (!first) return;
      first = undefined;
      latest.current.field.current?.style.removeProperty('pointer-events');
      window.clearTimeout(holdTimer);
    };
    const becomeGesture = () => {
      const letter = first;
      forget();
      if (!letter || !refused && !latest.current.abandon(letter.key)) return;
      focusCanvas();
      flushSync(() => { relay(letter, 'keydown'); });
    };

    const arm = () => {
      timer = 0;
      const { canvas, field, target, edited } = latest.current;
      if (!mouse || pressed || holding || edited() || !canvas.current || document.activeElement !== canvas.current) return;
      const id = target();
      if (!id) return;
      flushSync(() => setWaiting(id));
      const input = field.current;
      // Ce rendu a pu ouvrir une saisie, ou un panneau qui a pris le curseur.
      if (!input || edited() || document.activeElement !== canvas.current) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    };
    const rest = () => { if (!timer) timer = window.setTimeout(arm, 0); };
    control.current = { rest, write, afterSave, release: () => { if (ahead) queueMicrotask(release); } };

    window.addEventListener('pointerdown', event => {
      mouse = event.pointerType === 'mouse' && !window.matchMedia('(pointer: coarse)').matches;
      pressed = true;
      if (!ahead?.open) lose();
      if (event.target === latest.current.canvas.current) becomeGesture();
      forget();
      handBack();
    }, listener);
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { pressed = false; rest(); }, listener);
    window.addEventListener('focusin', event => {
      const { canvas, field } = latest.current;
      const onBoard = event.target === canvas.current;
      // Ailleurs, ouvrir l’objet prendrait le curseur à la personne ; sur le tableau, la note attendue ne s’est pas ouverte.
      if (event.target !== field.current && !(onBoard && ahead?.open)) lose();
      if (onBoard) rest();
    }, listener);
    window.addEventListener('blur', event => {
      if (event.target !== window) return;
      pressed = holding = false;
      forget();
    }, listener);

    window.addEventListener('keydown', event => {
      if (copies.has(event)) return;
      if (!isModifierKey(event)) holding = true;
      if (first && event.repeat && event.code === first.code) {
        // Le délai seul décide : un clavier réglé vif répète une lettre à peine appuyée.
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      forget();
      const { canvas, field, edited } = latest.current;
      const atRest = resting(event.target);
      if (event.defaultPrevented) return;
      // Après Tab, le champ garde le curseur jusqu’à la note suivante ; dans une grille, il passe entre-temps par la page.
      const onPage = event.target === document.body;
      if ((onPage || event.target === field.current) && edited()?.saving) {
        if (keep(event, onPage ? latest.current.next() : undefined)) event.stopImmediatePropagation();
        return;
      }
      if (!atRest && event.target !== canvas.current) return;
      if (browsesByKey(event)) mouse = false;
      if (write(event)) {
        // Le navigateur insère lui-même le caractère dans le champ qui vient de prendre le curseur.
        event.stopImmediatePropagation();
        return;
      }
      if (!atRest || startsComposition(event) || event.isComposing) return;
      event.stopImmediatePropagation();
      if (!isModifierKey(event)) handBack();
      if (!relay(event)) event.preventDefault();
    }, listener);
    window.addEventListener('keyup', event => {
      if (copies.has(event)) return;
      if (event.code === first?.code) {
        forget();
        if (refused) latest.current.explain();
      }
      // macOS ne signale pas le relâchement d’une lettre pressée avec Cmd, seulement celui de Cmd.
      if (!isModifierKey(event) || event.key === 'Meta') holding = false;
      if (resting(event.target)) {
        event.stopImmediatePropagation();
        relay(event);
      }
      rest();
    }, listener);
    // Touche morte, méthode de saisie, dictée, émoji : le texte arrive sans touche imprimable.
    for (const type of ['compositionstart', 'beforeinput']) window.addEventListener(type, event => {
      if (resting(event.target) && !open()) event.preventDefault();
    }, listener);

    return () => {
      controller.abort();
      ahead = undefined;
      window.clearTimeout(timer);
      window.clearTimeout(holdTimer);
      control.current = idle;
    };
  }, []);

  useEffect(() => { if (ready) control.current.rest(); }, [ready]);
  // À chaque rendu : la fin d’un enregistrement se voit à l’éditeur, pas à la sélection.
  useEffect(() => { control.current.release(); });

  // Le champ disparaît avec sa cible : objet verrouillé ou supprimé par une autre personne, droit retiré.
  const wasArmed = useRef(false);
  useLayoutEffect(() => {
    if (wasArmed.current && !armed && !latest.current.edited() && document.activeElement === document.body) {
      latest.current.canvas.current?.focus({ preventScroll: true });
    }
    wasArmed.current = Boolean(armed);
  }, [armed]);

  return {
    armed,
    write: (event: KeyboardEvent) => control.current.write(event),
    /** Reprend un geste quand la saisie en cours sera enregistrée, ou dit qu’elle reste ouverte. */
    afterSave: (open: () => boolean) => control.current.afterSave(open),
  };
}
