/**
 * À l’ouverture d’un volet d’outil, la recherche est prête à recevoir la frappe. Au doigt, elle est laissée de côté :
 * le clavier de l’écran s’ouvrirait par-dessus le contenu. Sans recherche, seul le clavier entre dans le volet.
 */
export function focusPanel(host: HTMLElement | null, byKeyboard: boolean) {
  const search = matchMedia('(pointer: coarse)').matches ? null : host?.querySelector<HTMLElement>('.tool-panel__search input');
  if (!search && !byKeyboard) return;
  // Le contenu d’abord : le bouton de fermeture le précède dans le document.
  (search ?? host?.querySelector<HTMLElement>('.tool-panel__body button:enabled')
    ?? host?.querySelector<HTMLElement>('.tool-panel button:enabled'))?.focus({ preventScroll: true });
}
