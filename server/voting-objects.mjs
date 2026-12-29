import { decodeBoardChart } from './board-chart.mjs';
import { boardDocumentText, decodeBoardDocument } from './board-document.mjs';
import { parseTableText } from './table-text.mjs';

/** Règles d’un vote communes au serveur et au navigateur : objets votables, texte montré, limites. */
export const votesPerPersonLimit = 20;
export const votingSelectionLimit = 200;
export const votingNameLimit = 80;
/** Familles proposées au réglage, dans l’ordre d’affichage. Les lignes et les cartes mentales suivent leurs objets. */
export const votableKinds = ['sticky', 'text', 'shape', 'image', 'card', 'table', 'frame', 'other'];

/** Famille votable d’un objet, ou `null` pour une ligne ou un tracé, trop fins pour être visés. */
export function votableKind(object) {
  switch (object.type) {
    case 'sticky': case 'text': case 'image': case 'card': case 'table': case 'frame': return object.type;
    case 'rect': case 'ellipse': return 'shape';
    case 'line': case 'arrow': case 'connector': case 'pen': return null;
    default: return 'other';
  }
}

export function acceptsVote({ kinds, objectIds }, object) {
  const kind = votableKind(object);
  return kind !== null && (objectIds === null ? kinds.includes(kind) : objectIds.includes(object.id));
}

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
/** Au plus `limit` unités, sans jamais couper un émoji ni un accent en deux. */
export function cutText(text, limit) {
  if (text.length <= limit) return text;
  const cut = graphemes.segment(text).containing(limit);
  return text.slice(0, cut && cut.index > 0 ? cut.index : limit);
}

/** Texte d’un objet sur une seule ligne, pour les listes et les résultats. */
export function voteText(object) {
  let text = (object.type === 'image' ? object.imageAlt : undefined) ?? object.text ?? '';
  if (object.type === 'table') text = parseTableText(text).flat().filter(Boolean).join(' · ');
  if (object.type === 'document') {
    const document = decodeBoardDocument(text);
    text = document ? boardDocumentText(document) : '';
  }
  if (object.type === 'chart') text = decodeBoardChart(text)?.title ?? '';
  return text.replace(/\s+/gu, ' ').trim();
}
