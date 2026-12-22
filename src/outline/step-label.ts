import type { BoardObject } from '../model';
import { hiddenStepLabel } from '../../server/outline-covered-view.mjs';

export { hiddenStepLabel };

export function sourceLabel(note: BoardObject) {
  const label = note.text?.trim().replace(/\s+/gu, ' ') || (note.type === 'frame' ? 'Zone sans titre'
    : note.type === 'text' ? 'Paragraphe sans texte' : 'Post-it sans texte');
  const excerpt = label.match(/^.{1,112}/u)?.[0] ?? label;
  return excerpt === label ? label : `${excerpt.trimEnd()}…`;
}

/** Un titre choisi reste lisible. Le texte d’un post-it ou d’un paragraphe masqué en est le contenu : il ne sert plus de nom. */
export function stepLabel(step: { note: BoardObject; title?: string | null }, concealed: boolean) {
  return step.title ?? (concealed && step.note.type !== 'frame' ? hiddenStepLabel : sourceLabel(step.note));
}
