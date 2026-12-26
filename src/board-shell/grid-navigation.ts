import type { KeyboardEvent } from 'react';

/** Flèches dans plusieurs grilles à la suite : gauche et droite suivent l’ordre, haut et bas la position à l’écran. */
export function navigateByPlace(event: KeyboardEvent<HTMLElement>, choices = 'button:enabled') {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(choices));
  const index = buttons.findIndex(button => button === event.target);
  if (index < 0) return;
  const vertical = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  let next: HTMLButtonElement | undefined;
  if (vertical) {
    const from = buttons[index].getBoundingClientRect();
    const rest = buttons.map(button => ({ button, box: button.getBoundingClientRect() })).filter(({ box }) => (box.top - from.top) * vertical > 1);
    const row = Math.min(...rest.map(({ box }) => (box.top - from.top) * vertical));
    next = rest.filter(({ box }) => (box.top - from.top) * vertical < row + 1)
      .reduce<typeof rest[number] | undefined>((best, item) => best && Math.abs(best.box.left - from.left) <= Math.abs(item.box.left - from.left) ? best : item, undefined)?.button;
  } else if (event.key === 'ArrowRight') next = buttons[index + 1];
  else if (event.key === 'ArrowLeft') next = buttons[index - 1];
  else if (event.key === 'Home') next = buttons[0];
  else if (event.key === 'End') next = buttons.at(-1);
  else return;
  event.preventDefault();
  event.stopPropagation();
  next?.focus({ preventScroll: false });
}

/** Flèches dans une grille de choix : la largeur suit la mise en page réelle, quel que soit le nombre de colonnes. */
export function navigateChoiceGrid(event: KeyboardEvent<HTMLElement>, choices = 'button:enabled') {
  const horizontal = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
  const vertical = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
  if (!horizontal && !vertical || event.altKey || event.ctrlKey || event.metaKey) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(choices));
  const index = buttons.findIndex(button => button === event.target);
  if (index < 0) return;
  event.preventDefault();
  event.stopPropagation();
  const columns = Math.max(1, buttons.filter(button => button.offsetTop === buttons[0].offsetTop).length);
  buttons[index + horizontal + vertical * columns]?.focus({ preventScroll: false });
}
