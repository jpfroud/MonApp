import type { BoardObject } from '../model';
import { readableText } from '../object-text';
import { hiddenStepLabel } from '../../server/outline-covered-view.mjs';

export { hiddenStepLabel };

const untitled: Partial<Record<BoardObject['type'], string>> = { frame: 'Zone sans titre', text: 'Paragraphe sans texte', sticky: 'Post-it sans texte',
  card: 'Carte sans titre', image: 'Image', table: 'Grille', pen: 'Dessin',
  code: 'Bloc de code', document: 'Document', chart: 'Graphique', video: 'Vidéo' };

export function sourceLabel(note: BoardObject) {
  const label = readableText(note) || untitled[note.type] || 'Forme sans texte';
  const excerpt = label.match(/^.{1,112}/u)?.[0] ?? label;
  return excerpt === label ? label : `${excerpt.trimEnd()}…`;
}

/** Un titre choisi reste lisible. Hors zone, le texte d’une étape masquée en est le contenu : il ne sert plus de nom. */
export function stepLabel(step: { note: BoardObject; title?: string | null }, concealed: boolean) {
  return step.title ?? (concealed && step.note.type !== 'frame' ? hiddenStepLabel : sourceLabel(step.note));
}
