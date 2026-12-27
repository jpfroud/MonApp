import type { BoardObject } from '../model';
import { readableText } from '../object-text';
import { hiddenStepLabel as writtenLabel } from '../../server/outline-covered-view.mjs';
import { t } from '../i18n/text.ts';

export const hiddenStepLabel = t('Étape masquée');
/** Le serveur pose ce nom sur le rideau qu’il envoie à la place d’une étape masquée. Une zone que quelqu’un nomme ainsi garde son titre. */
export const readHiddenSteps = <T extends Pick<BoardObject, 'id' | 'text'>>(objects: T[]) => hiddenStepLabel === writtenLabel ? objects
  : objects.map(object => object.text === writtenLabel && /^_step-\d+$/u.test(object.id) ? { ...object, text: hiddenStepLabel } : object);

const untitled: Partial<Record<BoardObject['type'], string>> = { frame: t('Zone sans titre'), text: t('Paragraphe sans texte'), sticky: t('Post-it sans texte'),
  card: t('Carte sans titre'), image: t('Image'), table: t('Grille'), pen: t('Dessin'),
  code: t('Bloc de code'), document: t('Document'), chart: t('Graphique'), video: t('Vidéo') };

export function sourceLabel(note: BoardObject) {
  const label = readableText(note) || untitled[note.type] || t('Forme sans texte');
  const excerpt = label.match(/^.{1,112}/u)?.[0] ?? label;
  return excerpt === label ? label : `${excerpt.trimEnd()}…`;
}

/** Un titre choisi reste lisible. Hors zone, le texte d’une étape masquée en est le contenu : il ne sert plus de nom. */
export function stepLabel(step: { note: BoardObject; title?: string | null }, concealed: boolean) {
  return step.title ?? (concealed && step.note.type !== 'frame' ? hiddenStepLabel : sourceLabel(step.note));
}
