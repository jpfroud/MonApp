import { useCallback, useRef, useState, type ReactNode, type Ref } from 'react';
import { MoreVertical } from 'lucide-react';
import BoardContextMenu, { type BoardContextAction } from '../BoardContextMenu';
import type { Comment } from '../model';
import { Avatar, Icon, IconButton } from '../ui';
import CommentRevisionForm from './CommentRevisionForm';
import { commentDate, commentPlace, sameCommentPlace, type CommentThread } from './comment-threads';
import { hideAction, readAction } from './comment-actions';
import type { BoardComments } from './use-board-comments';
import './comments.css';
import { locale, t } from '../i18n/text.ts';

const fullDate = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' });
const exactDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? undefined : fullDate.format(date);
};

/** Messages d’un fil, avec la coche et le menu ⋮ ; les mêmes dans la carte et dans le volet. */
export default function CommentMessages({ thread, comments, linkedId, linked, resolved, card }: {
  thread: CommentThread;
  comments: BoardComments;
  /** Message désigné par un lien : il est souligné et reçoit le clavier. */
  linkedId?: string;
  linked?: Ref<HTMLDivElement>;
  /** Appelé après une résolution ou une réouverture. */
  resolved?: () => void;
  /** Dans la carte, l’auteur, la coche, ⋮ et ✕ restent au-dessus des messages qui défilent. */
  card?: { closeButton: ReactNode; list: Ref<HTMLDivElement> };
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
    if (await comments.resolve(thread, Boolean(card))) resolved?.();
    setResolving(false);
  }

  async function copyLink(id: string) {
    const href = comments.link(id);
    try {
      await navigator.clipboard.writeText(href);
      comments.notify(t('Lien vers le commentaire copié.'));
    } catch { setManualLink({ id, href }); }
  }

  function actions(comment: Comment): BoardContextAction[] {
    const own = comments.canComment && !comment.deletedAt && comment.userId === comments.user.id;
    const isRoot = comment === root;
    const place = commentPlace(root);
    const selection = comments.selectedId ? { objectId: comments.selectedId } : undefined;
    const followed = comments.follows.follows(root.id);
    return [
      ...(own ? [{ label: t('Modifier'), icon: <Icon name="edit" size={16}/>, run: () => setRevision({ id: comment.id, mode: 'edit' }) }] : []),
      ...(isRoot && comments.canMove(thread) ? [
        ...(selection && !sameCommentPlace(place, selection)
          ? [{ label: t('Déplacer vers l’objet sélectionné'), icon: <Icon name="move" size={16}/>, run: () => void comments.move(root.id, selection) }] : []),
        { label: t('Déplacer au centre de la vue'), icon: <Icon name="move" size={16}/>, run: () => void comments.move(root.id, { position: comments.viewCenter() }) },
      ] : []),
      { label: t('Copier le lien'), icon: <Icon name="link" size={16}/>, run: () => void copyLink(comment.id) },
      ...(isRoot ? [{ label: followed ? t('Ne plus suivre le fil') : t('Suivre le fil'), icon: <Icon name="bell" size={16}/>, disabled: !comments.follows.ready,
        run: () => void comments.follows.toggle(root.id) }] : []),
      ...(isRoot ? [...readAction(thread, comments), ...hideAction(comments)] : []),
      ...(own ? [{ label: t('Supprimer'), icon: <Icon name="trash" size={16}/>, danger: true, run: () => setRevision({ id: comment.id, mode: 'delete' }) }] : []),
    ];
  }

  function head({ id, authorName, userId, createdAt, editedAt, deletedAt }: Comment, buttons?: { before: ReactNode; after: ReactNode }) {
    return <>
      <Avatar name={authorName} color={comments.colorOf(userId)} small decorative/>
      <div className="comment-message__head">
        <strong>{authorName}</strong>
        <span><time dateTime={createdAt} title={exactDate(createdAt)}>{commentDate(createdAt)}</time>
          {editedAt && !deletedAt && <time dateTime={editedAt} title={exactDate(editedAt)}>{t('Modifié')}</time>}</span>
      </div>
      <div className="comment-message__buttons">
        {buttons?.before}
        <button type="button" className="icon-button" aria-label={t('Options du commentaire')} title={t('Options du commentaire')} aria-haspopup="menu" aria-expanded={menu?.id === id}
          ref={node => {
            if (node) options.current.set(id, node);
            return () => { options.current.delete(id); };
          }}
          onClick={event => setMenu(menu?.id === id ? undefined : { id, anchor: event.currentTarget })}><MoreVertical size={18} aria-hidden="true"/></button>
        {buttons?.after}
      </div>
    </>;
  }

  function body(comment: Comment) {
    const { id, deletedAt, text } = comment;
    const revised = revision?.id === id ? revision : undefined;
    return <>
      {revised?.mode !== 'edit' && <p dir="auto" className={deletedAt ? 'comment-removed' : undefined}>{deletedAt ? t('Commentaire supprimé') : text}</p>}
      {revised && <CommentRevisionForm key={revised.mode} comment={comment} mode={revised.mode} comments={comments} close={() => {
        const { activeElement } = document;
        setRevision(undefined);
        if (activeElement === document.body || activeElement?.closest('.comment-revision-form')) options.current.get(id)?.focus({ preventScroll: true });
      }}/>}
      {manualLink?.id === id && <label className="comment-link">{t('Lien à copier')}
        <input value={manualLink.href} readOnly autoFocus onFocus={event => event.currentTarget.select()} onBlur={() => setManualLink(undefined)}/></label>}
      {menu?.id === id && <BoardContextMenu anchor={menu.anchor} align="end" downward label={t('Options du commentaire')} actions={actions(comment)} close={closeMenu}/>}
    </>;
  }

  const message = (comment: Comment, content: ReactNode) => <div className={`comment-message${comment.id === linkedId ? ' comment-linked' : ''}`}
    tabIndex={comment.id === linkedId ? -1 : undefined} ref={comment.id === linkedId ? linked : undefined}>{content}</div>;
  const rootHead = head(root, {
    before: comments.canResolve(thread) && <IconButton icon="check" label={root.resolved ? t('Rouvrir le fil') : t('Résoudre le fil')} className={root.resolved ? 'is-active' : ''}
      disabled={resolving} onClick={() => void toggleResolved()}/>,
    after: card?.closeButton,
  });
  const following = <>
    {root.resolved && <p className="comment-resolved"><Icon name="check" size={13}/>{' '}{t('Résolu')}</p>}
    {replies.map(reply => <div className="comment-reply" key={reply.id}>{message(reply, <>{head(reply)}{body(reply)}</>)}</div>)}
  </>;
  if (!card) return <>{message(root, <>{rootHead}{body(root)}</>)}{following}</>;
  return <>
    <div className="comment-message comment-card__head">{rootHead}</div>
    <div className="comment-card__thread" ref={card.list} onScroll={event => event.currentTarget.toggleAttribute('data-scrolled', event.currentTarget.scrollTop > 0)}>
      <div className="comment-message comment-card__text">{body(root)}</div>
      {following}
    </div>
  </>;
}
