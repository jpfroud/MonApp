import { useCallback, useEffect } from 'react';
import BoardContextMenu from '../BoardContextMenu';
import { pinActions } from './comment-actions';
import type { BoardComments } from './use-board-comments';

/** Clic droit sur une pastille : résoudre, non lu, lien et masquage, sans ouvrir le fil. */
export default function CommentPinMenu({ comments }: { comments: BoardComments }) {
  const { pinMenu, closePinMenu, notify, link } = comments;
  const thread = pinMenu && comments.threads.find(({ root }) => root.id === pinMenu.id);
  const present = Boolean(thread);
  useEffect(() => { if (pinMenu && !present) closePinMenu(); }, [closePinMenu, pinMenu, present]);
  const close = useCallback((restoreFocus: boolean) => {
    if (restoreFocus) pinMenu?.anchor.focus({ preventScroll: true });
    closePinMenu();
  }, [closePinMenu, pinMenu]);
  if (!pinMenu || !thread) return null;
  const copyLink = (id: string) => void navigator.clipboard.writeText(link(id))
    .then(() => notify('Lien vers le commentaire copié.'), () => notify('La copie est refusée par le navigateur. Ouvrez le fil, puis « Copier le lien ».'));
  return <BoardContextMenu anchor={pinMenu.anchor} label={`Fil de ${thread.root.authorName}`} actions={pinActions(thread, comments, copyLink)} close={close}/>;
}
