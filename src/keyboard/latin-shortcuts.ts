/** Lettre d’un raccourci sur un clavier russe, grec ou hébreu : celle que porte la même touche sur un clavier latin. */
export function latinShortcutKey({ key, code, altKey, ctrlKey, metaKey }: Pick<KeyboardEvent, 'key' | 'code' | 'altKey' | 'ctrlKey' | 'metaKey'>) {
  if (!ctrlKey && !metaKey || altKey || !/^\p{L}$/u.test(key) || /\p{Script=Latin}/u.test(key)) return undefined;
  const letter = /^Key([A-Z])$/u.exec(code)?.[1];
  return letter?.toLowerCase();
}

/** « Ctrl+я » vaut « Ctrl+Z » partout : le nom de la touche est corrigé avant que quiconque ne le lise. */
export function readShortcutsInLatin() {
  const correct = (event: KeyboardEvent) => {
    const key = latinShortcutKey(event);
    if (key) Object.defineProperty(event, 'key', { value: event.shiftKey ? key.toUpperCase() : key });
  };
  window.addEventListener('keydown', correct, true);
  window.addEventListener('keyup', correct, true);
}
