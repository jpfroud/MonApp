import { useCallback, useRef, useState, type ReactNode, type Ref } from 'react';
import { MoreVertical } from 'lucide-react';
import BoardContextMenu, { type BoardContextAction } from '../BoardContextMenu';
import type { Comment } from '../model';
import { Avatar, Icon, IconButton } from '../ui';
import CommentRevisionForm from './CommentRevisionForm';
import { commentDate, commentPlace, memberColor, sameCommentPlace, type CommentThread } from './comment-threads';
import type { BoardComments } from './use-board-comments';
import './comments.css';

const fullDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
const exactDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? undefined : fullDate.format(date);
};

/** Messages d’un fil, avec la coche et le menu ⋮ ; les mêmes dans la carte et dans le volet. */
export default function CommentMessages({ thread, comments, linkedId, linked, resolved, closeButton }: {
  thread: CommentThread;
  comments: BoardComments;
  /** Message désigné par un lien : il est souligné et reçoit le clavier. */
  linkedId?: string;
  linked?: Ref<HTMLDivElement>;
  /** Appelé après une résolution ou une réouverture. */
  resolved?: () => void;
  closeButton?: ReactNode;
}) {
  const { root, replies } = thread;
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLButtonElement }>();
  const [revision, setRevision] = useState<{ id: string; mode: 'edit' | 'delete' }>();
  const [manualLink, setManualLink] = useState<{ id: string; href: string }>();
  const [resolving, setResolving] = useState(false);
  const options = useRef(new Map<string, HTMLButtonElement>());
  const closeMenu = useCallback((restoreFocus: boolean) => {
    if (restoreFocus) menu?.anchor.focus({ preventScroll: true });
    setMenu(undefined);
  }, [menu]);

  async function toggleResolved() {
    setResolving(true);
    if (await comments.resolve(thread)) resolved?.();
    setResolving(false);
  }

  async function copyLink(id: string) {
    const href = comments.link(id);
    try {
      await navigator.clipboard.writeText(href);
      comments.notify('Lien vers le commentaire copié.');
    } catch { setManualLink({ id, href }); }
  }

  function actions(comment: Comment): BoardContextAction[] {
    const own = comments.canComment && !comment.deletedAt && comment.userId === comments.user.id;
    const isRoot = comment === root;
    const place = commentPlace(root);
    const selection = comments.selectedId ? { objectId: comments.selectedId } : undefined;
    const followed = comments.follows.follows(root.id);
    return [
      ...(own ? [{ label: 'Modifier', icon: <Icon name="edit" size={16}/>, run: () => setRevision({ id: comment.id, mode: 'edit' }) }] : []),
      ...(isRoot && comments.canMove(thread) ? [
        ...(selection && !sameCommentPlace(place, selection)
          ? [{ label: 'Déplacer vers l’objet sélectionné', icon: <Icon name="move" size={16}/>, run: () => void comments.move(root.id, selection) }] : []),
        { label: 'Déplacer au centre de la vue', icon: <Icon name="move" size={16}/>, run: () => void comments.move(root.id, { position: comments.viewCenter() }) },
      ] : []),
      { label: 'Copier le lien', icon: <Icon name="link" size={16}/>, run: () => void copyLink(comment.id) },
      ...(isRoot ? [{ label: followed ? 'Ne plus suivre le fil' : 'Suivre le fil', icon: <Icon name="bell" size={16}/>, disabled: !comments.follows.ready,
        run: () => void comments.follows.toggle(root.id) }] : []),
      ...(own ? [{ label: 'Supprimer', icon: <Icon name="trash" size={16}/>, danger: true, run: () => setRevision({ id: comment.id, mode: 'delete' }) }] : []),
    ];
  }

  function message(comment: Comment, buttons?: { before: ReactNode; after: ReactNode }) {
    const { id, authorName, userId, createdAt, editedAt, deletedAt, text } = comment;
    const revised = revision?.id === id ? revision : undefined;
    return <div className={`comment-message${id === linkedId ? ' comment-linked' : ''}`} key={id} tabIndex={id === linkedId ? -1 : undefined} ref={id === linkedId ? linked : undefined}>
      <Avatar name={authorName} color={memberColor(userId)} small decorative/>
      <div className="comment-message__head">
        <strong>{authorName}</strong>
        <span><time dateTime={createdAt} title={exactDate(createdAt)}>{commentDate(createdAt)}</time>
          {editedAt && !deletedAt && <time dateTime={editedAt} title={exactDate(editedAt)}>Modifié</time>}</span>
      </div>
      <div className="comment-message__buttons">
        {buttons?.before}
        <button type="button" className="icon-button" aria-label="Options du commentaire" title="Options du commentaire" aria-haspopup="menu" aria-expanded={menu?.id === id}
          ref={node => {
            if (node) options.current.set(id, node);
            return () => { options.current.delete(id); };
          }}
          onClick={event => setMenu(menu?.id === id ? undefined : { id, anchor: event.currentTarget })}><MoreVertical size={18} aria-hidden="true"/></button>
        {buttons?.after}
      </div>
      {revised?.mode !== 'edit' && <p className={deletedAt ? 'comment-removed' : undefined}>{deletedAt ? 'Commentaire supprimé' : text}</p>}
      {revised && <CommentRevisionForm comment={comment} mode={revised.mode} request={comments.request} onComment={comments.accept} close={() => {
        setRevision(undefined);
        options.current.get(id)?.focus({ preventScroll: true });
      }}/>}
      {manualLink?.id === id && <label className="comment-link">Lien à copier
        <input value={manualLink.href} readOnly autoFocus onFocus={event => event.currentTarget.select()} onBlur={() => setManualLink(undefined)}/></label>}
      {menu?.id === id && <BoardContextMenu anchor={menu.anchor} align="end" downward label="Options du commentaire" actions={actions(comment)} close={closeMenu}/>}
    </div>;
  }

  return <>
    {message(root, {
      before: comments.canResolve(thread) && <IconButton icon="check" label={root.resolved ? 'Rouvrir le fil' : 'Résoudre le fil'} className={root.resolved ? 'is-active' : ''}
        disabled={resolving} onClick={() => void toggleResolved()}/>,
      after: closeButton,
    })}
    {root.resolved && <p className="comment-resolved"><Icon name="check" size={13}/> Résolu</p>}
    {replies.map(reply => <div className="comment-reply" key={reply.id}>{message(reply)}</div>)}
  </>;
}
