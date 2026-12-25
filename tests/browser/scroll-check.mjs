/**
 * Fenêtres et panneaux à deux ascenseurs. À passer tel quel à `page.evaluate` : rien d’extérieur n’y est lu.
 * Rend une ligne par défaut : une zone défile alors que l’une de ses parties défile déjà, ou un élément hors flux
 * échappe à la zone qui défile et allonge la fenêtre qui la porte.
 */
export function doubleScrolls() {
  const name = element => `${element.localName}${element.id && !/[:«\d]/u.test(element.id) ? `#${element.id}` : ''}${[...element.classList].map(value => `.${value}`).join('')}`;
  const shown = element => element.checkVisibility({ visibilityProperty: true });
  const scrolls = element => /auto|scroll/u.test(getComputedStyle(element).overflowY);
  const moves = element => scrolls(element) && element.scrollHeight > element.clientHeight + 1 && element.clientHeight > 0;
  const found = new Set();
  const root = document.scrollingElement;
  for (const element of document.body.querySelectorAll('*')) {
    if (!(element instanceof HTMLElement) || !shown(element)) continue;
    // Un champ de texte garde sa propre barre : son contenu n’a pas de hauteur prévisible.
    if (element.localName !== 'textarea' && moves(element)) {
      for (let outer = element.parentElement; outer; outer = outer.parentElement) {
        if (outer !== document.body && outer !== root && moves(outer)) found.add(`${name(outer)} défile autour de ${name(element)}`);
        // Une fenêtre, un panneau ou un menu fixe ne fait pas défiler ce qui est derrière lui.
        if (outer.matches('dialog, [popover]') || getComputedStyle(outer).position === 'fixed') break;
      }
    }
    if (getComputedStyle(element).position !== 'absolute' || !element.offsetParent) continue;
    for (let scroller = element.parentElement; scroller && scroller !== element.offsetParent; scroller = scroller.parentElement) {
      if (scrolls(scroller)) found.add(`${name(element)} échappe à ${name(scroller)}`);
    }
  }
  return [...found];
}
