import { RequestError } from './validation.mjs';

export const guestForbidden = () => new RequestError(403, 'guest_forbidden',
  'Les invités d’un espace ne peuvent pas faire cette action. Demandez-la à un membre de l’espace.');

const read = ['GET', 'HEAD'];
const every = [...read, 'POST', 'PUT', 'PATCH', 'DELETE'];
const contents = [
  'appearance', 'area-layouts', 'attachment-pages', 'attachment-previews', 'attachment-transcripts', 'attachments', 'comment-follows', 'comments',
  'connector-attachments', 'connector-steps', 'cover', 'document-export', 'document-suggestions', 'favorite', 'frame-stages', 'grid-areas', 'history', 'image-crops',
  'local-data-key', 'membership', 'note-author-clusters', 'note-clusters', 'note-color-clusters', 'note-keyword-clusters', 'note-last-editors', 'note-tag-clusters', 'note-theme-clusters',
  'object-conversion', 'object-history', 'object-lock', 'presentation-outline', 'presentation-quiz', 'presentation-sequence', 'presenter-notes', 'preview',
  'private-workshop', 'room-chat', 'scene-placements', 'start-view', 'sticky-reactions', 'table-fields', 'table-shared-view', 'timeline-milestones', 'visitor-comments',
  'voting', 'workshop',
];
/** Ce qu’un invité peut demander sur un tableau, dans la limite de son rôle. Tout le reste est refusé. */
const allowed = new Map([
  ...contents.map(section => [section, every]),
  // L’adresse du tableau lui-même : le lire, changer ses informations quand on y écrit.
  ['', [...read, 'PATCH']],
  // Demander un accès, jamais en accorder un, même si une image antérieure a laissé un tableau à un invité.
  ['access-requests', [...read, 'POST']],
  ['activities', every],
  ['classification', read],
  ['general-access', read],
  ['replays', read],
  ['share', read],
  ['space-colors', read],
  ['synced-copies', [...read, 'PATCH']],
  ['versions', read],
]);
/** Écrites pour qu’une adresse nouvelle demande un choix : `tests/product/organization-guests.test.mjs` refuse celle qui n’est nulle part. */
export const guestDeniedSections = [
  'ai', 'archive', 'data-discovery', 'duplicate', 'facilitators', 'group-grants', 'invite', 'live-embed', 'native-archive', 'note-grants', 'ownership', 'people', 'read-grants', 'restore',
  'space-move', 'version-embed', 'visitor-link',
];
export const guestAllowedSections = [...allowed.keys()].filter(Boolean);

export function guestMay(method, section = '', item) {
  // Une activité ouverte à des personnes sans compte est une invitation.
  if (section === 'activities' && item === 'audience' && !read.includes(method)) return false;
  return allowed.get(section)?.includes(method) === true;
}
