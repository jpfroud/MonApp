import { t } from '../i18n/text.ts';
/** Ce qu’une touche veut dire quand un objet inscriptible est sélectionné : un caractère, une saisie composée ou une commande. */
export type PressedKey = Pick<KeyboardEvent, 'key' | 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'isComposing' | 'getModifierState'>;

/** Repère le champ invisible qui attend la première touche à la place du canevas. */
export const restingField = 'data-typing-field';
/** Valeur de `restingField` pour le champ d’attente. */
export const awaitingField = 'next';

/** Saut de ligne du texte reçu d’un bloc : il s’écrit tel quel, alors que la touche Entrée se rejoue. */
export const writtenLine = '\u2028';
const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** Fin de frappe gardée quand la personne a refermé le texte, puis quitté l’objet. */
export const leftBoard = '\x1b\x1b';

/** Texte dicté, composé ou collé : aucun de ses signes ne doit passer pour une touche à rejouer. */
export function receivedText(text: string) {
  return text.replace(/\r\n?|[\n\v]/gu, writtenLine).replace(/\t/gu, ' ').replace(/\x1b/gu, '');
}

/** Le curseur est sur le tableau : sur le canevas, ou sur le champ qui attend pour lui. */
export function holdsBoardFocus(target: EventTarget | null): target is HTMLElement {
  return target instanceof HTMLCanvasElement && target.classList.contains('canevif-canvas__surface')
    || target instanceof HTMLTextAreaElement && target.hasAttribute(restingField);
}

/** La personne écrit : dans un champ, ou dans celui qui attend la fin d’un enregistrement. */
export function writesInField(target: Element | null) {
  return Boolean(target?.matches('input, textarea, select, [contenteditable="true"]'))
    && (!holdsBoardFocus(target) || target.getAttribute(restingField) === awaitingField);
}

/** Commandes du tableau avec Alt seul : elles passent avant les signes que macOS tire de la touche Option. */
const altCommands = /^(?:Key[CDHIMNRWZ]|Digit[12]|Equal)$/u;
// hors traduction : noms de touches du navigateur
const modifiers = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'FnLock', 'OS']);
// hors traduction : noms de touches du navigateur
const unfinished = new Set(['', 'Dead', 'Process', 'Unidentified', 'Compose']);
/** Connecteur, laser, contenu agrandi, loupe : le geste dure tant que la lettre est enfoncée. */
const heldLetters = new Set(['c', 'h', 'x', 'z']);
/** L’espace déplace la vue, ces deux signes la rapprochent et l’éloignent, même quand un objet est sélectionné. */
const viewKeys = new Set([' ', '+', '-']);

const onMac = () => /mac/iu.test(navigator.platform);

export function isModifierKey({ key }: Pick<PressedKey, 'key'>) {
  return modifiers.has(key);
}

/** Touche morte ou méthode de saisie : seul le champ actif connaît la suite. */
export function startsComposition({ key, code, altKey }: Pick<PressedKey, 'key' | 'code' | 'altKey'>) {
  return unfinished.has(key) && !(altKey && altCommands.test(code));
}

/** Première touche d’une saisie. Espace n’en fait pas partie : il déplace la vue. */
export function isTypedKey(event: PressedKey, mac = onMac()) {
  const { key, altKey, ctrlKey, metaKey } = event;
  // « Enter » ou « F5 » est un nom, toujours en ASCII ; certaines écritures donnent un caractère en plusieurs signes.
  const character = Array.from(key).length === 1 || /[^\x20-\x7e]/u.test(key);
  if (!character || viewKeys.has(key) || metaKey || event.isComposing) return false;
  if (!altKey && !ctrlKey || event.getModifierState('AltGraph')) return true;
  return mac && altKey && !ctrlKey && !altCommands.test(event.code);
}

/**
 * Frappe gardée pendant que la saisie précédente s’enregistre, une touche plus tard. `text` est absent tant que rien n’est écrit.
 * Tab, Entrée et Échap y restent des touches, à rejouer ; Annuler efface tout. Rend undefined si la touche n’en fait pas partie.
 * `requested` : la note suivante est déjà demandée, donc l’espace, « + » et « - » y commencent aussi un texte.
 */
export function typedAhead(text: string | undefined, event: PressedKey & { repeat: boolean }, requested = false, mac?: boolean) {
  const { key, altKey, ctrlKey, metaKey, shiftKey } = event;
  if (text?.endsWith(leftBoard) && isTypedKey(event, mac)) return text;
  const written = requested && !text && viewKeys.has(key) && !altKey && !ctrlKey && !metaKey;
  if (written || isTypedKey(event, mac)) return event.repeat ? text : (text ?? '') + key;
  if (text === undefined || !text && /^(?:Enter|Escape|Tab)$/u.test(key) || startsComposition(event)) return;
  if ((ctrlKey || metaKey) && !altKey && key.toLowerCase() === 'z') return '';
  // Deux Échap ont tout refermé : les touches d’après étaient des raccourcis, elles ne s’écrivent nulle part.
  if (text.endsWith(leftBoard)) return text;
  // Ctrl+Entrée finit le texte, comme Échap.
  if ((ctrlKey || metaKey) && !altKey && key === 'Enter') return /[\t\x1b]$/u.test(text) ? text : text + '\x1b';
  if (altKey || ctrlKey || metaKey) return;
  // Maj+Tab ne referme pas le texte : dans une liste, il remonte d’un niveau, autant de fois que pressé.
  if (key === 'Tab' && shiftKey) return text.endsWith('\x1b') ? text : `${text}\v`;
  const closed = /[\t\x1b]$/u.test(text);
  if (key === 'Escape' && text.endsWith('\x1b') && !event.repeat) return `${text}\x1b`;
  if (key === 'Escape' || key === 'Tab') return closed ? text : text + (key === 'Tab' ? '\t' : '\x1b');
  if (key === 'Backspace') return closed ? text : Array.from(graphemes.segment(text), ({ segment }) => segment).slice(0, -1).join('');
  if (key === 'Enter') return `${text}\n`;
  // Espace, « + » et « - » s’écrivent, puisque la saisie est commencée.
  return Array.from(key).length === 1 ? text + key : text;
}

/** Frappe gardée, telle que la personne la relirait : les touches à rejouer y séparent les textes. */
export function plainAhead(text: string) {
  return text.replace(/[\t\v\x1b]+/gu, '\n').replaceAll(writtenLine, '\n').trim();
}

/** Ctrl+F depuis un texte ouvert sur le tableau : la recherche du navigateur n’y trouverait rien. */
export function searchesFromBoardText({ target, key, altKey, ctrlKey, metaKey, shiftKey }: Pick<KeyboardEvent, 'target' | 'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>) {
  // Sur Mac, Ctrl+F avance le curseur d’une lettre : seul Cmd+F cherche.
  return (onMac() ? metaKey && !ctrlKey : ctrlKey && !metaKey) && !altKey && !shiftKey && key.toLowerCase() === 'f'
    && target instanceof Element && target.matches('.canevif-canvas__editor, .table-cells__field');
}

/** Aller d’objet en objet au clavier : le champ invisible ferait parler un lecteur d’écran à chaque pas. */
export function browsesByKey({ key, code, altKey }: Pick<PressedKey, 'key' | 'code' | 'altKey'>) {
  return key === 'Tab' || altKey && (/^(?:Arrow|Home$|End$)/u.test(key) || code === 'KeyH');
}

export function holdsGesture({ key, altKey, ctrlKey, metaKey, shiftKey }: PressedKey) {
  return heldLetters.has(key.toLowerCase()) && !altKey && !ctrlKey && !metaKey && !shiftKey;
}
