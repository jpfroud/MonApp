import { holdsBoardFocus } from '../typing/typed-keys.ts';

/**
 * Suppr, Retour arrière, Couper et Dupliquer ne visent l’objet choisi que depuis la surface du tableau : jamais depuis un bouton, un volet,
 * un menu ou un champ. Quand personne n’a le clavier, un clic sur un simple texte par exemple, c’est le dernier endroit touché qui compte.
 */
let place: EventTarget | null = null;
/** Endroit pressé, jusqu’à la fin de ce clic. */
let pressed: EventTarget | null = null;

export function watchBoardPlace() {
  const release = () => { pressed = null; };
  window.addEventListener('pointerdown', ({ target }) => { place = pressed = target; }, true);
  window.addEventListener('focusin', ({ target }) => { place = target; }, true);
  // Au même appui, le champ d’attente rend d’abord le clavier au canevas, puis le clic le lui retire : c’est l’endroit pressé qui compte.
  window.addEventListener('focusout', ({ relatedTarget }) => { if (pressed && !relatedTarget) place = pressed; }, true);
  for (const type of ['click', 'keydown', 'pointercancel']) window.addEventListener(type, release, true);
}

/** Barre de l’objet choisi, et texte écrit sur l’objet lui-même : ce qui s’y referme rend le clavier au tableau. */
const ofObject = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('.object-bar, .canevif-canvas__editor'));

export function aimsAtBoard(target: EventTarget | null = document.activeElement) {
  if (target && target !== document.body && target !== document.documentElement && target !== document && target !== window) return holdsBoardFocus(target);
  return !place || holdsBoardFocus(place) || ofObject(place);
}

/** « Couper » arrive sans dire où est le clavier : seul un événement reçu par le canevas l’assure. */
export const cutsOnBoard = ({ target }: ClipboardEvent) => holdsBoardFocus(target) || aimsAtBoard();

/** La personne était sur le tableau ou dans une de ses cellules, et n’a pas pressé un bouton depuis : Safari n’y met pas le clavier. */
export const cameFromBoard = () => aimsAtBoard() || place instanceof Element && place.matches('.table-cells__field');

/** Rend le clavier à la cellule choisie, s’il y en a une : les touches suivantes la visent, elle et pas tout le tableau. */
export function focusChosenCell(board: HTMLElement | null | undefined) {
  const field = board?.querySelector<HTMLTextAreaElement>('.table-cells__field');
  if (!field) return false;
  field.focus({ preventScroll: true });
  return document.activeElement === field;
}
