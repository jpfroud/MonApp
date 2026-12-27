import { setCatching } from '../typing/unasked-close.ts';

/**
 * La manche se termine au milieu d’une phrase : le champ se ferme, mais les touches continuent. Jusqu’à une pause, elles s’ajoutent au texte
 * rendu à leur auteur, au lieu d’agir sur le tableau commun comme des raccourcis. Un clic, Échap ou une commande arrêtent aussitôt.
 */
export function catchTypedTail(written: string, give: (text: string) => void, pause = 1500) {
  let tail = '';
  setCatching(true);
  let timer = window.setTimeout(finish, pause);
  function finish() {
    setCatching(false);
    window.clearTimeout(timer);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('pointerdown', finish, true);
    if (tail) give(written + tail);
  }
  function key(event: KeyboardEvent) {
    if (event.isComposing) return;
    const command = (event.ctrlKey || event.metaKey) && !event.getModifierState('AltGraph');
    if (command || event.key === 'Escape' || event.key === 'Tab') { finish(); return; }
    if (event.key === 'Backspace') tail = tail ? [...tail].slice(0, -1).join('') : tail;
    else if (event.key === 'Enter') tail += '\n';
    else if ([...event.key].length === 1) tail += event.key;
    else return;
    event.preventDefault();
    event.stopImmediatePropagation();
    window.clearTimeout(timer);
    timer = window.setTimeout(finish, pause);
  }
  window.addEventListener('keydown', key, true);
  window.addEventListener('pointerdown', finish, true);
  return finish;
}
