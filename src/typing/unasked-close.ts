import { restingField, writesInField } from './typed-keys.ts';

/**
 * Un champ peut se fermer sans que la personne l’ait demandé : présentation, mode privé, étape masquée, objet supprimé ou verrouillé par quelqu’un.
 * Les doigts continuent un instant. Ces touches n’agissent alors nulle part, jusqu’à une pause : ni raccourci, ni texte sur le tableau commun.
 */
const pause = 700;
let last = Number.NEGATIVE_INFINITY;
/** Recueille la suite d’un texte, pour la rendre à son auteur. */
type Tail = { text: string; pause: number; timer: number; give: (tail: string) => void };
let tail: Tail | undefined;
/** Le champ où la dernière lettre s’est écrite. */
let field: Element | null = null;
const pressed = new Set<string>();
/** Dernier champ où la personne était. Disparu sans qu’elle l’ait quitté, il laisse Suppr et Retour arrière sans effet jusqu’à son prochain geste. */
let writing: Element | null = null;
/** Champ que la personne vient de quitter : une commande qui lui rend un instant le clavier avant de le fermer n’y change rien. */
let quitted: Element | null = null;
function quit() { quitted = writing ?? quitted; writing = null; }

/** Vrai si la personne écrivait encore dans un champ il y a moins de `delay`. */
export const typedWithin = (delay: number) => performance.now() - last < delay;

/** Un champ où l’on écrit a le clavier. */
export const fieldOpen = () => takesText(document.activeElement);

/** Le temps de poser les doigts : un champ qui vient de s’ouvrir attend sa première lettre. */
const settling = 1500;
let opened = Number.NEGATIVE_INFINITY;

/** Vrai au milieu d’une phrase, ou juste avant : un champ ouvert a reçu une lettre, ou le clavier, à l’instant. */
export const writingNow = () => (typedWithin(pause) || performance.now() - opened < settling) && takesText(document.activeElement);

/** La personne vient elle-même d’annuler, de quitter ou de toucher une commande : ce qui se ferme alors vient d’elle. */
let asked = false;
/** Vrai si ce champ a le clavier et que la personne n’a rien fait qui le ferme : quelqu’un d’autre l’a fermé, la suite de sa phrase arrive. */
export const stillWriting = (element: Element | null) => !asked && element !== null && element === document.activeElement;

function endTail() {
  const ended = tail;
  if (!ended) return;
  tail = undefined;
  window.clearTimeout(ended.timer);
  if (ended.text) ended.give(ended.text);
}
function extendTail(ended: Tail, text: string) {
  ended.text = text;
  window.clearTimeout(ended.timer);
  ended.timer = window.setTimeout(endTail, ended.pause);
}
/**
 * Le champ se ferme au milieu d’une phrase : jusqu’à une pause, la suite s’ajoute au texte rendu à son auteur. Un clic, Échap ou Tab l’arrêtent.
 * Recueillie ici, dans le premier écouteur : plus tard, une lettre aurait déjà pris un outil, ou écrit dans l’objet choisi.
 */
export function catchTypedTail(written: string, give: (text: string) => void, pause = 1500) {
  endTail();
  tail = { text: '', pause, timer: window.setTimeout(endTail, pause), give: text => give(written + text) };
}

const list = /^(?:checkbox|radio|range|button|submit|reset|color|file|image)$/u;
function takesText(element: Element | null) {
  return writesInField(element) && !(element instanceof HTMLSelectElement) && !element!.hasAttribute(restingField)
    && !element!.matches(':disabled') && !(element instanceof HTMLInputElement && list.test(element.type))
    && !((element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) && element.readOnly);
}

function forget() { last = Number.NEGATIVE_INFINITY; field = null; }
/** Encore là et ouvert, il n’a pas été fermé : la personne, ou son lecteur d’écran, est simplement allée ailleurs. */
const gone = (element: Element | null) => !element?.isConnected || !takesText(element) || !element.checkVisibility();
const closed = () => gone(field);

export function watchUnaskedClose() {
  /** Le champ est resté ouvert : Tab dans une liste, Ctrl+Z ou « Gras » n’ont changé que son texte. */
  function settleAsked() {
    const active = document.activeElement;
    if (asked && takesText(active)) window.setTimeout(() => { if (active === document.activeElement && takesText(active)) asked = false; });
  }
  window.addEventListener('click', settleAsked, true);
  function swallow(event: KeyboardEvent) {
    pressed.add(event.code);
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  window.addEventListener('keydown', event => {
    // Une touche rejouée par la page a déjà été jugée.
    if (!event.isTrusted || event.isComposing) return;
    // Sous macOS, une lettre pressée avec Cmd n’annonce pas son relâchement : elle ne doit pas retenir le suivant.
    if (!event.repeat) pressed.delete(event.code);
    const { key } = event;
    if (/^(?:Shift|Control|Alt|Meta|CapsLock|AltGraph|Dead)$/u.test(key)) return;
    const command = (event.ctrlKey || event.metaKey || event.altKey) && !event.getModifierState('AltGraph');
    const letter = !command && [...key].length === 1;
    const written = letter || !command && (key === 'Backspace' || key === 'Delete');
    const leaves = /^(?:Escape|Tab|F\d+)$/u.test(key);
    asked = leaves || command && /^(?:z|y|enter)$/iu.test(key);
    settleAsked();
    if (takesText(document.activeElement)) {
      endTail();
      if (written || /^(?:Arrow.*|Home|End|Page.*)$/u.test(key)) writing = document.activeElement;
      else quit();
      // Entrée, Tab, Échap et les commandes ferment un champ parce que la personne le demande. Une lettre tenue peut être un geste, pas du texte.
      if (!written) forget();
      else if (!event.repeat) { last = performance.now(); field = document.activeElement; }
      return;
    }
    if (tail) {
      // Tab passait au post-it suivant : ce qui vient après en est la suite, sur une autre ligne.
      if (key === 'Tab' && !event.shiftKey && !command && (tail.text || typedWithin(pause))) { extendTail(tail, `${tail.text}\n`); swallow(event); return; }
      if (leaves) { endTail(); forget(); quit(); return; }
      // Coller : l’événement qui suit donne le contenu. Copier : le texte rendu est peut-être déjà affiché.
      if (command && ['v', 'c'].includes(key.toLowerCase())) return;
      if (letter) extendTail(tail, tail.text + key);
      else if (key === 'Backspace') extendTail(tail, [...tail.text].slice(0, -1).join(''));
      else if (key === 'Enter') extendTail(tail, `${tail.text}\n`);
      swallow(event);
      return;
    }
    if (!typedWithin(pause)) {
      // En lecture seule, le champ de plusieurs cellules choisies reçoit encore les touches.
      if (writing && (!gone(writing) || writing === document.activeElement)) quit();
      if (!writing) return;
      if (key === 'Delete' || key === 'Backspace') swallow(event);
      else quit();
      return;
    }
    // Le champ est resté ouvert : la personne en est sortie d’elle-même, et ce qui le fermera ensuite viendra d’elle.
    if (!closed()) { forget(); quit(); return; }
    // Coller, annuler ou avancer d’une lettre visaient aussi le champ : sur le tableau, ils colleraient, déferaient ou déplaceraient.
    if (leaves) { forget(); quit(); return; }
    // Seule la frappe prolonge l’attente : qui passe aux flèches ou aux commandes retrouve le tableau après 700 ms.
    if (written && !event.repeat) last = performance.now();
    swallow(event);
  }, true);
  /** Collé pour le champ qui vient de se fermer : ce contenu peut être privé, il ne va pas sur le tableau commun. */
  window.addEventListener('paste', event => {
    if (!tail || takesText(document.activeElement)) return;
    extendTail(tail, tail.text + (event.clipboardData?.getData('text/plain') ?? ''));
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  // Un bouton qui vient de recevoir le clavier s’active au relâchement de l’espace.
  window.addEventListener('keyup', event => {
    if (!pressed.delete(event.code)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  // Le clavier quitte un champ encore ouvert : la personne est allée ailleurs, ou a changé de fenêtre. Un champ retiré, lui, n’est plus là juste après.
  window.addEventListener('focusout', event => {
    const left = event.target;
    if (left === field) queueMicrotask(() => { if (left === field && !closed()) forget(); });
    if (left === writing) queueMicrotask(() => { if (left === writing && !gone(writing)) quit(); });
  }, true);
  // Une dictée ou un accent composé n’annoncent pas toujours une touche.
  window.addEventListener('beforeinput', event => { if (!event.inputType.startsWith('history')) asked = false; }, true);
  window.addEventListener('focusin', event => { if (event.target instanceof Element && takesText(event.target)) opened = performance.now(); }, true);
  window.addEventListener('focusin', event => { if (event.target instanceof Element && event.target !== quitted && takesText(event.target)) { writing = event.target; asked = false; } }, true);
  window.addEventListener('pointerdown', ({ target }) => {
    asked = target !== document.activeElement && !(target instanceof HTMLCanvasElement);
    endTail();
    forget();
    quit();
    if (quitted === target) quitted = null;
  }, true);
  window.addEventListener('blur', () => pressed.clear());
}
