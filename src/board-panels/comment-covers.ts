import type { BoardObject, Comment, CommentPlace } from '../model';
import { coveredView, type CoveredView, type OutlineCover } from '../outline/covers';
import { commentPlace } from './comment-threads';
import { commentCurtain, curtainHolds } from '../../server/comment-curtains.mjs';

/** Dit si les étapes masquées de cette scène cachent un commentaire posé là ; rien s’il n’y en a pas. */
export function commentCovers(objects: readonly BoardObject[], covers: readonly OutlineCover[] | undefined, { hidden }: Pick<CoveredView, 'hidden'>) {
  if (!hidden.size) return undefined;
  const steps = new Set(covers?.map(({ id }) => id));
  const curtains = objects.filter(({ id }) => steps.has(id)).map(commentCurtain);
  return (place: CommentPlace) => 'objectId' in place ? hidden.has(place.objectId) : curtains.some(curtain => curtainHolds(curtain, place.position));
}

/** Supprimer ces objets rend-il visibles des commentaires ? Ceux d’une étape masquée perdent son rideau avec elle. */
export function removalUncoversComments(comments: readonly Comment[], objects: BoardObject[], covers: readonly OutlineCover[] | undefined, removed: ReadonlySet<string>) {
  const before = commentCovers(objects, covers, coveredView(objects, covers));
  if (!before) return false;
  const left = objects.filter(({ id }) => !removed.has(id));
  const after = commentCovers(left, covers, coveredView(left, covers));
  return comments.some(comment => {
    const place = commentPlace(comment);
    return place !== undefined && before(place) && !after?.(place);
  });
}
