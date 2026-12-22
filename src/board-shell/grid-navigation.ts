import type { KeyboardEvent } from 'react';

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
