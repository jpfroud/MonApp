/**
 * Safari termine la composition d’un mot (japonais, chinois, coréen) avant d’annoncer la touche qui l’a validé : `isComposing` y est déjà
 * faux, et seul le code 229 la distingue. Sans cela, l’Entrée qui choisit un mot fermerait aussi le titre où il s’écrit.
 * Marquée ici une fois pour toute la page, elle se lit partout comme dans les autres navigateurs.
 */
const endingKeys = new Set(['Enter', 'Escape', 'Tab', ' ']);

export function watchCompositionEnd() {
  window.addEventListener('keydown', event => {
    if (event.keyCode === 229 && !event.isComposing && endingKeys.has(event.key)) Object.defineProperty(event, 'isComposing', { value: true });
    // Échap abandonne le mot en cours : elle ne ferme ni la fenêtre ni le champ où il s’écrit.
    if (event.isComposing && event.key === 'Escape') event.stopImmediatePropagation();
  }, true);
}
