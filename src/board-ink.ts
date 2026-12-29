import { boardBackgrounds, defaultBoardBackground, type BoardBackground } from './board-background.ts';
import { creationInk } from './canvas-object-style.ts';

/**
 * Traits que le tableau peint sur son propre fond : repères de sélection, et encre d’un trait neuf. Sur un fond foncé, leur bleu et leur
 * ardoise d’origine ne se verraient presque pas. Le canevas affiché dit son fond avant de peindre ; un trait garde ensuite sa couleur.
 */
export let selectionColor = '#2f66e8';
/** Trait sous la souris. */
export let hoveredLineColor = '#1b46a8';
/** Encre d’une ligne, d’une flèche ou d’un connecteur neuf. */
export let newLineInk: string = creationInk;

/** Encre claire du fond, s’il est foncé. */
export function darkPaperInk(background: BoardBackground = defaultBoardBackground): string | undefined {
  const paper = boardBackgrounds[background];
  return 'ink' in paper ? paper.ink : undefined;
}

export function paintOn(background?: BoardBackground) {
  const ink = darkPaperInk(background);
  selectionColor = ink ? '#a9c1ff' : '#2f66e8';
  hoveredLineColor = ink ? '#d3e0ff' : '#1b46a8';
  newLineInk = ink ?? creationInk;
}
