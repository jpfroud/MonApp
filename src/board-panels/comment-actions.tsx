import { Bell, Check, EyeOff, Link, MailOpen, Mail } from 'lucide-react';
import type { BoardContextAction } from '../BoardContextMenu';
import type { CommentThread } from './comment-threads';
import type { BoardComments } from './use-board-comments';
import { t } from '../i18n/text.ts';

/** Commandes d’un fil, les mêmes au clic droit sur sa pastille et dans son menu ⋮. */
export function readAction(thread: CommentThread, comments: BoardComments): BoardContextAction[] {
  const { root } = thread;
  if (root.resolved) return [];
  const unread = comments.unread.has(root.id);
  return [{ label: unread ? t('Marquer comme lu') : t('Marquer comme non lu'), icon: unread ? <MailOpen size={16} aria-hidden="true"/> : <Mail size={16} aria-hidden="true"/>,
    run: () => unread ? comments.markRead(thread) : comments.markUnread(root.id) }];
}

export function hideAction(comments: BoardComments): BoardContextAction[] {
  return comments.canHide ? [{ label: t('Masquer les commentaires'), shortcut: 'Shift+C', icon: <EyeOff size={16} aria-hidden="true"/>, run: comments.toggleHidden }] : [];
}

export function pinActions(thread: CommentThread, comments: BoardComments, copyLink: (id: string) => void): BoardContextAction[] {
  const { root } = thread;
  return [
    ...(comments.canResolve(thread) ? [{ label: t('Résoudre le fil'), icon: <Check size={16} aria-hidden="true"/>, run: () => void comments.resolve(thread, true) }] : []),
    ...readAction(thread, comments),
    { label: t('Copier le lien'), icon: <Link size={16} aria-hidden="true"/>, run: () => copyLink(root.id) },
    ...(comments.follows.ready ? [{ label: comments.follows.follows(root.id) ? t('Ne plus suivre le fil') : t('Suivre le fil'), icon: <Bell size={16} aria-hidden="true"/>,
      run: () => void comments.follows.toggle(root.id) }] : []),
    ...hideAction(comments),
  ];
}
