import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { holdsGesture, isModifierKey, isTypedKey, startsComposition } from './typed-keys';

/** Au-delà, une lettre encore enfoncée est un geste. macOS ne répète pas une lettre tenue dans un champ de texte. */
const holdDelay = 500;

type TypingSurface = {
  canvas: RefObject<HTMLCanvasElement | null>;
  field: RefObject<HTMLTextAreaElement | null>;
  /** Objet où la première touche écrit, si aucun geste n’est en cours. */
  target: () => string | undefined;
  editing: () => boolean;
  /** Ouvre la saisie ; faux si l’objet la refuse. */
  open: () => boolean;
  /** Referme sans rien enregistrer, si seule cette lettre a été écrite. */
  abandon: (letter: string) => boolean;
};

type TypingControl = { rest: () => void; write: (event: KeyboardEvent) => boolean };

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
  const control = useRef<TypingControl>({ rest: () => undefined, write: () => false });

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

    const focusCanvas = () => latest.current.canvas.current?.focus({ preventScroll: true });
    const resting = (target: EventTarget | null) => target !== null && target === latest.current.field.current && !latest.current.editing();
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
    const write = (event: KeyboardEvent) => {
      if (!open()) return false;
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
      if (!letter || !latest.current.abandon(letter.key)) return;
      focusCanvas();
      flushSync(() => { relay(letter, 'keydown'); });
    };

    const arm = () => {
      timer = 0;
      const { canvas, field, target, editing } = latest.current;
      if (!mouse || pressed || holding || editing() || !canvas.current || document.activeElement !== canvas.current) return;
      const id = target();
      if (!id) return;
      flushSync(() => setWaiting(id));
      const input = field.current;
      // Ce rendu peut aussi ouvrir un panneau demandé juste avant : il garde le clavier qu’il vient de prendre.
      if (!input || editing() || document.activeElement !== canvas.current) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    };
    const rest = () => { if (!timer) timer = window.setTimeout(arm, 0); };
    control.current = { rest, write };

    window.addEventListener('pointerdown', event => {
      mouse = event.pointerType === 'mouse' && !window.matchMedia('(pointer: coarse)').matches;
      pressed = true;
      if (event.target === latest.current.canvas.current) becomeGesture();
      forget();
      handBack();
    }, listener);
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { pressed = false; rest(); }, listener);
    window.addEventListener('focusin', event => { if (event.target === latest.current.canvas.current) rest(); }, listener);
    window.addEventListener('blur', event => {
      if (event.target !== window) return;
      pressed = holding = false;
      forget();
    }, listener);

    window.addEventListener('keydown', event => {
      if (copies.has(event)) return;
      if (!isModifierKey(event)) holding = true;
      if (first && event.repeat && event.code === first.code) {
        event.preventDefault();
        event.stopImmediatePropagation();
        becomeGesture();
        return;
      }
      forget();
      const atRest = resting(event.target);
      if (event.defaultPrevented || latest.current.editing() || !atRest && event.target !== latest.current.canvas.current) return;
      if (isTypedKey(event) && write(event)) {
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
      if (event.code === first?.code) forget();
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
      window.clearTimeout(timer);
      window.clearTimeout(holdTimer);
      control.current = { rest: () => undefined, write: () => false };
    };
  }, []);

  useEffect(() => { if (ready) control.current.rest(); }, [ready]);

  // Le champ disparaît avec sa cible : objet verrouillé ou supprimé par une autre personne, droit retiré.
  const wasArmed = useRef(false);
  useLayoutEffect(() => {
    if (wasArmed.current && !armed && !latest.current.editing() && document.activeElement === document.body) {
      latest.current.canvas.current?.focus({ preventScroll: true });
    }
    wasArmed.current = Boolean(armed);
  }, [armed]);

  return { armed, write: (event: KeyboardEvent) => isTypedKey(event) && control.current.write(event) };
}
