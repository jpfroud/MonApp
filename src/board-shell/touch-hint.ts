import type { Tool } from '../model';

/** Consigne d’un outil armé, au doigt : ni clic, ni touche Échap. */
export function touchHint(tool: Tool) {
  switch (tool) {
    case 'laser': return 'Tracez sur le tableau';
    case 'connector': return 'Tracez d’un objet à l’autre';
    case 'comment': return 'Touchez un objet ou un endroit libre';
    default: return 'Touchez le tableau ou tracez';
  }
}
