import { restingField, writesInField } from './typed-keys.ts';

/**
 * Un champ peut se fermer sans que la personne l’ait demandé : présentation, mode privé, étape masquée, objet supprimé ou verrouillé par quelqu’un.
 * Les doigts continuent un instant. Ces touches n’agissent alors nulle part, jusqu’à une pause : ni raccourci, ni texte sur le tableau commun.
 */
const pause = 700;
let last = Number.NEGATIVE_INFINITY;
let catching = false;
const pressed = new Set<string>();

/** Vrai si la personne écrivait encore dans un champ il y a moins de `delay`. */
export const typedWithin = (delay: number) => performance.now() - last < delay;

/** Un autre code recueille la suite de la frappe pour la rendre : les touches passent jusqu’à lui. */
export function setCatching(value: boolean) { catching = value; }

const list = /^(?:checkbox|radio|range|button|submit|reset|color|file|image)$/u;
function takesText(element: Element | null) {
  return writesInField(element) && !(element instanceof HTMLSelectElement) && !element!.hasAttribute(restingField)
    && !(element instanceof HTMLInputElement && list.test(element.type))
    && !((element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) && element.readOnly);
}

function forget() { last = Number.NEGATIVE_INFINITY; }

export function watchUnaskedClose() {
  window.addEventListener('keydown', event => {
    if (catching || event.isComposing) return;
    const { key } = event;
    const command = (event.ctrlKey || event.metaKey || event.altKey) && !event.getModifierState('AltGraph');
    const written = !command && ([...key].length === 1 || key === 'Backspace' || key === 'Delete');
    if (/^(?:Shift|Control|Alt|Meta|CapsLock|AltGraph|Dead)$/u.test(key)) return;
    if (takesText(document.activeElement)) {
      // Entrée, Tab, Échap et les commandes ferment un champ parce que la personne le demande.
      if (written) last = performance.now();
      else forget();
      return;
    }
    if (!typedWithin(pause)) return;
    // Coller, annuler ou avancer d’une lettre visaient aussi le champ : sur le tableau, ils colleraient, déferaient ou déplaceraient.
    if (/^(?:Escape|Tab|F\d+)$/u.test(key)) { forget(); return; }
    last = performance.now();
    pressed.add(event.code);
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  // Un bouton qui vient de recevoir le clavier s’active au relâchement de l’espace.
  window.addEventListener('keyup', event => {
    if (!pressed.delete(event.code)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  window.addEventListener('pointerdown', forget, true);
  window.addEventListener('blur', () => pressed.clear());
}
