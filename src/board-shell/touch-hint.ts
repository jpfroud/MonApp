import type { Tool } from '../model';
import { t } from '../i18n/text.ts';

/** Consigne d’un outil armé, au doigt : ni clic, ni touche Échap. */
export function touchHint(tool: Tool) {
  switch (tool) {
    case 'laser': return t('Tracez sur le tableau');
    case 'connector': return t('Tracez d’un objet à l’autre');
    case 'comment': return t('Touchez un objet ou un endroit libre');
    default: return t('Touchez le tableau ou tracez');
  }
}
