import { encodeIcon } from '../../server/icons/png.mjs';
import { t } from '../i18n/text.ts';
import { iconPath, loadPaths } from './paths';

const id = 'face-slightly-smiling';

/** Le sourire du bouton Icônes, sans charger les noms de la bibliothèque. */
export async function drawSmile(color: string) {
  await loadPaths('personnes');
  return { label: t('Sourire'), url: encodeIcon(id, iconPath(id)!, color) };
}
