type Pressed = Pick<KeyboardEvent, 'key' | 'code' | 'altKey' | 'ctrlKey' | 'metaKey'>;

/** Lettre d’un raccourci sur un clavier russe, grec ou hébreu : celle que porte la même touche sur un clavier latin. */
export function latinShortcutKey({ key, code, altKey, ctrlKey, metaKey }: Pressed) {
  if (!ctrlKey && !metaKey || altKey || !/^\p{L}$/u.test(key) || /\p{Script=Latin}/u.test(key)) return undefined;
  const letter = /^Key([A-Z])$/u.exec(code)?.[1];
  return letter?.toLowerCase();
}

const plainLetter = /^[a-z]$/iu;
// hors traduction : nom de touche du navigateur
const boardKey = 'Equal';
/**
 * Sur Mac, Option change le signe d’une touche : « µ » pour M, « ≈ » pour X. La touche voulue est celle que la personne a déjà tapée au même
 * endroit (`typed`), sinon celle d’un clavier QWERTY. Option seule écrit des signes : seules deux commandes du tableau y sont reconnues.
 */
export function optionShortcut({ key, code, altKey, ctrlKey, metaKey }: Pressed, typed: ReadonlyMap<string, string> = new Map()): { key: string; code: string } | undefined {
  if (!altKey) return undefined;
  if (!ctrlKey && !metaKey) return key === 'µ' ? { key: 'm', code: 'KeyM' } : key === '≠' ? { key: '=', code: boardKey } : undefined;
  if (plainLetter.test(key)) return undefined;
  const letter = key === 'µ' ? 'm' : typed.get(code) ?? /^Key([A-Z])$/u.exec(code)?.[1].toLowerCase();
  return letter ? { key: letter, code } : undefined;
}

/** « Ctrl+я » vaut « Ctrl+Z » partout : le nom de la touche est corrigé avant que quiconque ne le lise. Un champ écrit toujours ce qui est tapé. */
export function readShortcutsInLatin(mac = /mac/iu.test(navigator.platform)) {
  const typed = new Map<string, string>();
  const correct = (event: KeyboardEvent) => {
    const set = (name: 'key' | 'code' | 'getModifierState', value: unknown) => Object.defineProperty(event, name, { value });
    // Safari finit un mot japonais ou chinois avant d’annoncer Entrée : cette touche-là valide le mot, elle ne lance rien.
    if (event.type === 'keydown' && event.keyCode === 229 && !event.isComposing && /^(?:Enter|Tab|Escape)$/u.test(event.key)) Object.defineProperty(event, 'isComposing', { value: true });
    const cased = (key: string) => event.shiftKey ? key.toUpperCase() : key;
    const key = latinShortcutKey(event);
    if (key) set('key', cased(key));
    if (!mac) return;
    if (!event.altKey && !event.ctrlKey && !event.metaKey && plainLetter.test(event.key)) typed.set(event.code, event.key.toLowerCase());
    if (!event.altKey) return;
    const shortcut = optionShortcut(event, typed);
    if (shortcut) { set('key', cased(shortcut.key)); set('code', shortcut.code); }
    // Firefox annonce AltGr pour la touche Option, que tous les raccourcis refusent : un Mac n’a pas d’AltGr.
    const state = event.getModifierState.bind(event);
    set('getModifierState', (name: string) => name !== 'AltGraph' && state(name));
  };
  window.addEventListener('keydown', correct, true);
  window.addEventListener('keyup', correct, true);
}
