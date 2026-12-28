import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { aimsAtBoard } from '../keyboard/board-keys';
import { browsesByKey, holdsGesture, isModifierKey, isTypedKey, leftBoard, plainAhead, receivedText, restingField, startsComposition, typedAhead, writtenLine } from './typed-keys';

/** Au-delà, une lettre encore enfoncée est un geste. macOS ne répète pas une lettre tenue dans un champ de texte. */
const holdDelay = 500;
/** Le serveur a répondu, ou ne répondra plus : la frappe gardée se rend. */
const expectedDelay = 16_000;

type TypingSurface = {
  canvas: RefObject<HTMLCanvasElement | null>;
  field: RefObject<HTMLTextAreaElement | null>;
  /** Champ d’attente : reçoit accents composés, dictées et émojis pendant qu’une saisie s’enregistre. */
  nextField: RefObject<HTMLTextAreaElement | null>;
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
  /** Dit que la saisie précédente reste ouverte, ou rend à la personne la frappe gardée qui n’a pas trouvé d’objet. */
  refuse: (text?: string) => void;
  /** Referme sans rien enregistrer, si seule cette lettre a été écrite. */
  abandon: (letter: string) => boolean;
};

/** Frappe gardée pendant que la saisie `from` s’enregistre. `open` ouvre la suivante ; absent si elle s’ouvre d’elle-même. */
/** `wanted` : objet que `open` ouvrira ; la frappe destinée à un autre ne le rejoint pas. */
type Ahead = { from: string; to?: string; text?: string; open?: () => boolean; wanted?: string };

/** Touches gardées avec la frappe, puis rejouées dans la saisie qui suit. */
const replayedKeys = new Map([['\t', 'Tab'], ['\v', 'Tab'], ['\n', 'Enter'], ['\x1b', 'Escape'], [' ', 'Space']]);

type TypingControl = {
  composing: () => boolean;
  follows: () => boolean;
  await: () => void;
  rest: () => void;
  write: (event: KeyboardEvent) => boolean;
  release: () => void;
  /** De la frappe attend l’objet suivant, en cours de création : ne pas y renoncer. */
  holds: () => boolean;
  afterSave: (open: () => boolean, wanted?: string) => void;
  expect: (id: string) => void;
  giveUp: (id: string) => void;
};
const idle: TypingControl = { composing: () => false, follows: () => false, await: () => undefined, rest: () => undefined, write: () => false, release: () => undefined, holds: () => false, afterSave: () => undefined, expect: () => undefined, giveUp: () => undefined };

const pastes = ({ key, altKey, ctrlKey, metaKey, shiftKey }: KeyboardEvent) => !altKey
  && ((ctrlKey || metaKey) && key.toLowerCase() === 'v' || shiftKey && key === 'Insert');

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
 * Pendant qu’une saisie s’enregistre, son champ ne s’écrit plus et le suivant n’existe pas encore. Le champ d’attente prend alors le
 * curseur : il est à cette page seulement, ne crée rien et ne s’envoie pas. Ce qu’il reçoit rejoint la frappe gardée, dans l’ordre.
 *
 * `ready` est l’objet que la première touche peut ouvrir à ce rendu. Rend celui dont le champ attend.
 */
export function useTypingField(surface: TypingSurface, ready: string | undefined) {
  const latest = useRef(surface);
  latest.current = surface;
  const [waiting, setWaiting] = useState<string>();
  const armed = waiting === ready ? ready : undefined;
  const [awaiting, setAwaiting] = useState(false);
  const control = useRef(idle);

  useLayoutEffect(() => {
    const controller = new AbortController();
    const listener = { capture: true, signal: controller.signal };
    const copies = new WeakSet<Event>();
    let timer = 0;
    let mouse = false;
    let pressed = false;
    let holding = false;
    /** Le clic en cours finit une frappe gardée : le tableau ne le voit pas. */
    let finishing = false;
    /** Première lettre écrite, tant qu’elle reste enfoncée et peut devenir un geste. */
    let first: KeyboardEvent | undefined;
    let holdTimer = 0;
    /** `first` est tombée sur un objet qui ne s’écrit pas : l’expliquer si elle est relâchée avant de devenir un geste. */
    let refused = false;
    let ahead: Ahead | undefined;
    /** Objet demandé au serveur, qui s’ouvrira à sa réponse : la frappe l’attend au lieu de partir en raccourcis. */
    let expected: { id: string; text?: string; timer: number } | undefined;
    /** Le champ d’attente a pris le curseur au champ qui s’enregistre, et non au canevas. */
    let followsField = false;
    /** Saisie qui s’enregistrait quand le champ d’attente a pris le curseur. */
    let savedId: string | undefined;
    /** Saisie composée en cours dans le champ d’attente : la saisie `from` s’enregistrait quand elle a commencé ; `afterClick`, un clic sur le tableau l’avait déjà close. */
    let composed: { from?: string; to?: string | null; ended?: boolean; afterClick?: boolean } | undefined;

    const inNext = (target: EventTarget | null) => target !== null && target === latest.current.nextField.current;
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
    /** Rien n’a pu recevoir la frappe gardée : la rendre plutôt que la perdre en silence. */
    const lose = () => {
      const kept = ahead;
      ahead = undefined;
      if (kept?.text || kept?.open && !kept.to && !kept.wanted) latest.current.refuse(kept.text && plainAhead(kept.text));
    };
    const giveUp = (id = expected?.id) => {
      if (!expected || expected.id !== id) return;
      const { text, timer } = expected;
      expected = undefined;
      window.clearTimeout(timer);
      if (text) latest.current.refuse(plainAhead(text));
    };
    const expect = (id: string) => {
      giveUp();
      expected = { id, timer: window.setTimeout(giveUp, expectedDelay) };
    };
    /** Garde la touche pour l’objet demandé ; faux si c’est une commande. */
    const keepExpected = (event: KeyboardEvent) => {
      if (!expected || latest.current.edited()) return false;
      const text = typedAhead(expected.text, event, true);
      if (text === undefined) return false;
      event.preventDefault();
      expected.text = text;
      return true;
    };
    /** Frappe déjà gardée pour cette même suite. Une note demandée entre-temps passe avant l’objet sélectionné ; plus rien de choisi, la touche redevient un raccourci. */
    const startedAhead = (from: string, to?: string | null) => ahead?.from === from && (ahead.to === to || ahead.open && !ahead.to && (!ahead.wanted || to === undefined || ahead.wanted === to)) ? ahead : undefined;
    const hold = (from: string, to: string | null | undefined, text: string) => {
      const started = startedAhead(from, to);
      if (!started) lose();
      ahead = { ...(started ?? { from, ...(to && { to, open: reopen(to) }) }), text };
    };
    /** Le champ d’attente rend le curseur : à la saisie ouverte, sinon au tableau. */
    const leaveNext = () => {
      const { canvas, field, nextField, edited } = latest.current;
      if (!nextField.current || composed) return;
      const opened = edited();
      if (inNext(document.activeElement)) {
        (opened ? field : canvas).current?.focus({ preventScroll: true });
        // Ouvert pendant une composition : son texte d’attente reste à remplacer, comme à toute ouverture.
        if (opened && opened.id !== savedId) field.current?.select();
      }
      setAwaiting(false);
    };
    /** Le texte composé, dicté ou choisi dans un sélecteur est entier : il suit les touches déjà gardées. */
    const collect = () => {
      const input = latest.current.nextField.current;
      const text = input && receivedText(input.value);
      const early = composed && !composed.afterClick;
      const { from = latest.current.edited()?.id, to = landingTarget() } = composed ?? {};
      composed = undefined;
      if (!input || !text) return;
      input.value = '';
      if (ahead?.text?.endsWith(leftBoard)) {
        // Commencé avant le clic, ce texte passe avant lui.
        if (early) ahead.text = ahead.text.slice(0, -leftBoard.length) + text + leftBoard;
        return;
      }
      // Rien n’est choisi : comme sur le canevas, ce texte ne va nulle part.
      if (from && to !== null) hold(from, to, (startedAhead(from, to)?.text ?? '') + text);
      else if (from && ahead?.from === from) hold(from, ahead.to, (ahead.text ?? '') + text);
      else if (!from) latest.current.refuse(plainAhead(text));
    };
    const landingTarget = () => followsField ? undefined : latest.current.next();
    /** Garde la touche pour la saisie suivante ; faux si c’est une commande. */
    const keep = (event: KeyboardEvent, to?: string | null) => {
      const edited = latest.current.edited();
      if (!edited) return false;
      const started = startedAhead(edited.id, to);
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
      // Un texte tout effacé reste gardé : un Retour arrière de trop supprimerait l’objet choisi.
      hold(edited.id, to, text);
      return true;
    };
    const insert = (text: string) => {
      const { field, edited } = latest.current;
      const input = field.current;
      const id = edited()?.id;
      if (!input || !id || document.activeElement !== input) {
        if (text) latest.current.refuse(plainAhead(text));
        return;
      }
      // L’espace après un tiret ou « 1. » est une touche à rejouer aussi : c’est elle qui commence une liste.
      const marker = /^(?:[-*]|1\.) /u.exec(text)?.[0];
      const end = marker ? marker.length - 1 : text.search(/[\t\v\n\x1b]/u);
      const now = end < 0 ? text : text.slice(0, end);
      // La saisie garde ainsi sa mise en forme, et « Annuler » efface ce texte d’un coup.
      if (now) document.execCommand('insertText', false, now.replaceAll(writtenLine, '\n'));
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
      if (code === 'Escape' && later === '\x1b') {
        focusCanvas();
        relay(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
        return;
      }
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
      const opened = expected && latest.current.edited();
      if (expected && opened) {
        const { id, text, timer } = expected;
        expected = undefined;
        window.clearTimeout(timer);
        if (text && opened.id === id) insert(text);
        else if (text) latest.current.refuse(plainAhead(text));
      }
      // Une saisie composée va à son terme dans le champ d’attente, même si la réponse arrive avant.
      if (composed) return;
      if (!ahead) {
        const { edited, nextField } = latest.current;
        if (!nextField.current || edited()?.saving) return;
        if (edited()) leaveNext();
        // La suite s’ouvre peut-être dans la foulée : ne rendre le curseur au tableau que sinon.
        else window.setTimeout(() => { if (!ahead && !latest.current.edited()?.saving) leaveNext(); });
        return;
      }
      const kept = ahead;
      const { from, to, text = '', open: openNext } = kept;
      const edited = latest.current.edited();
      if (edited?.saving) return;
      if (!edited && !openNext) {
        // La suite s’ouvre d’elle-même, dans la foulée. Sinon, elle ne s’ouvrira plus.
        window.setTimeout(() => { if (ahead === kept && !latest.current.edited()) { lose(); leaveNext(); } });
        return;
      }
      ahead = undefined;
      if (edited) leaveNext();
      if (to && !text) return;
      if (edited ? edited.id !== from && (!to || to === edited.id) : openNext?.()) insert(text);
      // Un croquis dit lui-même pourquoi il ne prend pas la frappe.
      else if ((text || openNext && !to && !kept.wanted) && !(to && latest.current.target() === to && latest.current.closed())) latest.current.refuse(text && plainAhead(text));
      if (!ahead) leaveNext();
    };
    const afterSave = (openNext: () => boolean, wanted?: string) => {
      const edited = latest.current.edited();
      if (ahead?.text) lose();
      if (edited?.saving) ahead = { from: edited.id, open: openNext, wanted };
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
      if (mouse && !pressed && !holding && edited()?.saving && document.activeElement === canvas.current && latest.current.next()) {
        followsField = false;
        awaitNext();
        return;
      }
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
    /** Donne le curseur au champ d’attente. */
    const awaitNext = () => {
      flushSync(() => setAwaiting(true));
      const input = latest.current.nextField.current;
      if (!input || !latest.current.edited()?.saving) return;
      savedId = latest.current.edited()?.id;
      input.focus({ preventScroll: true });
    };
    const awaitFromField = () => {
      const { field, edited } = latest.current;
      if (!edited()?.saving || !field.current || document.activeElement !== field.current) return;
      followsField = true;
      awaitNext();
    };
    const rest = () => { if (!timer) timer = window.setTimeout(arm, 0); };
    control.current = { rest, write, afterSave, expect, giveUp, composing: () => Boolean(composed), holds: () => Boolean(ahead?.text && !ahead.open),
      follows: () => followsField && inNext(document.activeElement),
      await: () => { if (latest.current.edited()?.saving) queueMicrotask(awaitFromField); },
      release: () => { if (expected || ahead || latest.current.nextField.current) queueMicrotask(release); } };

    // Le curseur reste au champ d’attente.
    window.addEventListener('mousedown', event => {
      if (!finishing) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, listener);
    window.addEventListener('pointerdown', event => {
      mouse = event.pointerType === 'mouse' && !window.matchMedia('(pointer: coarse)').matches;
      pressed = true;
      // Un clic sur le tableau finit le texte qui attend l’objet suivant, et ne fait que cela : il s’y écrira, puis rien ne restera choisi.
      finishing = event.button === 0 && Boolean(ahead?.text && !ahead.open && latest.current.edited()?.saving && event.target === latest.current.canvas.current);
      if (finishing && ahead) {
        ahead.text = ahead.text!.replace(/[\t\x1b]+$/u, '') + leftBoard;
        pressed = false;
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (!ahead?.open) lose();
      giveUp();
      if (event.target === latest.current.canvas.current) becomeGesture();
      forget();
      handBack();
    }, listener);
    window.addEventListener('compositionstart', event => {
      if (!inNext(event.target)) return;
      // Deux saisies qui se suivent sans pause arrivent ensemble : la première dit encore d’où elles partent.
      composed = { ...(composed ? { from: composed.from, to: composed.to } : { from: latest.current.edited()?.id, to: landingTarget() }), afterClick: ahead?.text?.endsWith(leftBoard) };
    }, listener);
    window.addEventListener('compositionend', event => {
      const ending = composed;
      if (!inNext(event.target) || !ending) return;
      ending.ended = true;
      // Le navigateur finit d’abord d’écrire le texte dans le champ.
      window.setTimeout(() => { if (composed === ending) { collect(); release(); } });
    }, listener);
    window.addEventListener('input', event => {
      if (!inNext(event.target)) return;
      event.stopImmediatePropagation();
      if (composed && !composed.ended || event instanceof InputEvent && event.isComposing) return;
      collect();
      release();
    }, listener);
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { pressed = false; rest(); }, listener);
    window.addEventListener('focusin', event => {
      const { canvas, field } = latest.current;
      const onBoard = event.target === canvas.current;
      // Ailleurs, ouvrir l’objet prendrait le curseur à la personne ; sur le tableau, la note attendue ne s’est pas ouverte.
      if (event.target !== field.current && !inNext(event.target) && !(onBoard && ahead?.open)) lose();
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
      if (inNext(event.target)) {
        event.stopImmediatePropagation();
        // Safari envoie l’Entrée qui valide une composition après sa fin, avec ce seul code.
        if (startsComposition(event) || event.isComposing || event.keyCode === 229) return;
        if (composed?.ended) {
          collect();
          release();
          const opened = edited();
          if (opened && !opened.saving && document.activeElement === field.current) {
            // La réponse était arrivée : cette touche est la première de la saisie qui vient de s’ouvrir.
            const typed = copyKey(event);
            copies.add(typed);
            if (!field.current?.dispatchEvent(typed)) event.preventDefault();
            return;
          }
        }
        // Le collage arrive dans le champ d’attente, comme une dictée.
        if (followsField && pastes(event)) return;
        if (keep(event, landingTarget()) || isModifierKey(event) && followsField) return;
        // Une commande : au tableau si le curseur en vient, sinon au champ qui s’enregistre.
        if (!followsField && !isModifierKey(event)) focusCanvas();
        const copy = copyKey(event);
        copies.add(copy);
        const heard = (followsField ? field : canvas).current?.dispatchEvent(copy) ?? true;
        if (!heard || followsField) event.preventDefault();
        return;
      }
      // Après Tab, le champ garde le curseur jusqu’à la note suivante ; dans une grille, il passe entre-temps par la page.
      const onPage = event.target === document.body;
      if ((onPage || event.target === field.current) && edited()?.saving) {
        if (keep(event, onPage ? latest.current.next() : undefined)) event.stopImmediatePropagation();
        return;
      }
      if ((atRest || onPage || event.target === canvas.current) && keepExpected(event)) {
        event.stopImmediatePropagation();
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
      if (resting(event.target) || inNext(event.target)) {
        event.stopImmediatePropagation();
        if (!inNext(event.target) || !followsField) relay(event);
      }
      rest();
    }, listener);
    // Touche morte, méthode de saisie, dictée, émoji : le texte arrive sans touche imprimable.
    for (const type of ['compositionstart', 'beforeinput']) window.addEventListener(type, event => {
      if (resting(event.target) && !open()) event.preventDefault();
    }, listener);

    return () => {
      controller.abort();
      collect();
      lose();
      giveUp();
      window.clearTimeout(timer);
      window.clearTimeout(holdTimer);
      control.current = idle;
    };
  }, []);

  useEffect(() => { if (ready) control.current.rest(); }, [ready]);
  // Dès le rendu où la saisie part : la touche suivante peut déjà commencer un accent.
  useLayoutEffect(() => { control.current.await(); });
  // À chaque rendu : la fin d’un enregistrement se voit à l’éditeur, pas à la sélection.
  useEffect(() => { control.current.release(); });

  // Le champ disparaît avec sa cible : objet verrouillé ou supprimé par une autre personne, droit retiré. Une personne partie lire un volet y reste.
  const wasArmed = useRef(false);
  useLayoutEffect(() => {
    if (wasArmed.current && !armed && !latest.current.edited() && document.activeElement === document.body && aimsAtBoard()) {
      latest.current.canvas.current?.focus({ preventScroll: true });
    }
    wasArmed.current = Boolean(armed);
  }, [armed]);

  return {
    armed,
    /** Le champ d’attente est à l’écran. */
    awaiting,
    /** Un accent ou une dictée est en cours dans le champ d’attente : lui prendre le curseur le couperait. */
    composing: () => control.current.composing(),
    /** Le curseur attend la suite de la saisie qui s’enregistre : la personne n’est pas partie ailleurs. */
    follows: () => control.current.follows(),
    write: (event: KeyboardEvent) => control.current.write(event),
    /** Reprend un geste quand la saisie en cours sera enregistrée, ou dit qu’elle reste ouverte. */
    afterSave: (open: () => boolean, wanted?: string) => control.current.afterSave(open, wanted),
    /** Cet objet s’ouvrira à la réponse du serveur : la frappe l’attend. */
    holds: () => control.current.holds(),
    expect: (id: string) => control.current.expect(id),
    /** Il ne s’ouvrira pas : la frappe gardée revient à la personne. */
    giveUp: (id: string) => control.current.giveUp(id),
  };
}
