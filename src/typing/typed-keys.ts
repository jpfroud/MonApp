/** Ce qu’une touche veut dire quand un objet inscriptible est sélectionné : un caractère, une saisie composée ou une commande. */
export type PressedKey = Pick<KeyboardEvent, 'key' | 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'isComposing' | 'getModifierState'>;

/** Repère le champ qui attend la première touche : pour le reste de l’application, il vaut le canevas. */
export const restingField = 'data-typing-field';

/** Commandes du tableau avec Alt : elles passent avant les signes que macOS tire de la touche Option. */
const altCommands = /^(?:Key[CDHIMNR]|Digit[012]|Equal|Minus)$/u;
const modifiers = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock', 'Fn', 'FnLock', 'OS']);
const unfinished = new Set(['', 'Dead', 'Process', 'Unidentified', 'Compose']);
/** Connecteur, laser, contenu agrandi, loupe : le geste dure tant que la lettre est enfoncée. */
const heldLetters = new Set(['c', 'h', 'x', 'z']);

export function isModifierKey({ key }: Pick<PressedKey, 'key'>) {
  return modifiers.has(key);
}

/** Touche morte ou méthode de saisie : seul le champ actif connaît la suite. */
export function startsComposition({ key }: Pick<PressedKey, 'key'>) {
  return unfinished.has(key);
}

/** Espace n’en fait pas partie : il déplace la vue. */
export function isTypedKey(event: PressedKey, mac = /mac/iu.test(navigator.platform)) {
  const { key, altKey, ctrlKey, metaKey } = event;
  // « Enter » ou « F5 » est un nom, toujours en ASCII ; certaines écritures donnent un caractère en plusieurs signes.
  const character = Array.from(key).length === 1 || /[^\x20-\x7e]/u.test(key);
  if (!character || key === ' ' || metaKey || event.isComposing) return false;
  if (!altKey && !ctrlKey || event.getModifierState('AltGraph')) return true;
  return mac && altKey && !ctrlKey && !altCommands.test(event.code);
}

export function holdsGesture({ key, altKey, ctrlKey, metaKey, shiftKey }: PressedKey) {
  return heldLetters.has(key.toLowerCase()) && !altKey && !ctrlKey && !metaKey && !shiftKey;
}
