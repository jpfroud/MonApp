import type { Comment, CommentPlace, Point } from '../model';

/** Un fil : le commentaire qui l’ouvre et ses réponses lisibles, dans l’ordre d’envoi. */
export interface CommentThread {
  root: Comment;
  replies: Comment[];
}

/** Fils à montrer. `kept` reste lisible même supprimé : un lien ou une notification y mène. */
export function commentThreads(comments: readonly Comment[], kept?: string): CommentThread[] {
  const index = new Map(comments.map(comment => [comment.id, comment]));
  const replies = new Map<string, Comment[]>();
  for (const comment of comments) {
    if (!comment.parentId || (comment.deletedAt && comment.id !== kept)) continue;
    let root = comment.parentId;
    for (let parent = index.get(root)?.parentId; parent; parent = index.get(root)?.parentId) root = parent;
    const thread = replies.get(root);
    if (thread) thread.push(comment);
    else replies.set(root, [comment]);
  }
  return comments.flatMap(root => {
    if (root.parentId) return [];
    const thread = { root, replies: replies.get(root.id) ?? [] };
    return root.deletedAt && root.id !== kept && !thread.replies.length ? [] : [thread];
  });
}

export function threadMessages({ root, replies }: CommentThread) {
  return [root, ...replies].filter(comment => !comment.deletedAt);
}

export function commentPlace(comment: Pick<Comment, 'objectId' | 'position'>): CommentPlace | undefined {
  if (comment.position) return { position: comment.position };
  return comment.objectId ? { objectId: comment.objectId } : undefined;
}

/** Point libre en coordonnées entières, ramené dans le canevas s’il est borné. */
export function commentPoint({ x, y }: Point, area?: Point & { w: number; h: number }): Point {
  if (!area) return { x: Math.round(x), y: Math.round(y) };
  return {
    x: Math.round(Math.max(area.x, Math.min(x, area.x + area.w))),
    y: Math.round(Math.max(area.y, Math.min(y, area.y + area.h))),
  };
}

export function sameCommentPlace(a: CommentPlace | undefined, b: CommentPlace | undefined) {
  if (!a || !b) return a === b;
  if ('objectId' in a) return 'objectId' in b && a.objectId === b.objectId;
  return 'position' in b && a.position.x === b.position.x && a.position.y === b.position.y;
}

/** Fil voisin dans la liste affichée ; après le dernier vient le premier. */
export function neighbourThread(threads: readonly CommentThread[], current: string | undefined, step: 1 | -1) {
  if (!threads.length) return;
  const index = threads.findIndex(({ root }) => root.id === current);
  if (index < 0) return threads[step > 0 ? 0 : threads.length - 1];
  return threads[(index + step + threads.length) % threads.length];
}

const memberColors = ['#7b4dd8', '#0f8278', '#bb496a', '#4169cc', '#bf711d', '#407536'];

/** Même couleur que le curseur et l’avatar de cette personne, aussi lorsqu’elle est absente. */
export function memberColor(userId: string) {
  return memberColors[Number.parseInt(userId.slice(0, 4), 16) % memberColors.length] ?? memberColors[0];
}

const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });
const dayOfYear = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });

/** L’heure pour aujourd’hui, le jour ensuite. */
export function commentDate(value: string, now = new Date()) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return '';
  if (date.toDateString() === now.toDateString()) return time.format(date);
  return (date.getFullYear() === now.getFullYear() ? day : dayOfYear).format(date);
}
