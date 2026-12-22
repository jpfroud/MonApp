import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import type { Member } from '../model';
import { IconButton } from '../ui';
import { commentPlace } from './comment-threads';
import CommentForm from './CommentForm';
import CommentMessages from './CommentMessages';
import { newComment, type BoardComments } from './use-board-comments';

const clickDistance = 4;
/** Ce qui prolonge la carte ou agit sur la vue ne la ferme pas. */
const companions = '.comment-card, .comment-pin, .board-context-menu, .comment-mention-options, .board-navigation, .toast';

/** Fil lu et commenté sur place, ou bulle d’un nouveau commentaire ; le canevas la tient à côté de sa pastille. */
export default function CommentCard({ comments, members, sheet, objectName }: {
  comments: BoardComments;
  members: Member[];
  /** Petit écran : la carte tient en bas. */
  sheet: boolean;
  /** Nom lu avec le titre de la carte. */
  objectName: (id: string) => string | undefined;
}) {
  const { card, openThread, closeCard, canComment, canEdit, drafts, setCardElement } = comments;
  const element = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = card?.kind === 'thread' ? card.id : newComment;
  const replies = openThread?.replies.length ?? 0;
  const touch = window.matchMedia('(pointer: coarse)').matches;

  useLayoutEffect(() => {
    setCardElement(element.current);
    return () => setCardElement(null);
  }, [setCardElement]);

  useEffect(() => {
    if (!element.current?.contains(document.activeElement)) element.current?.focus({ preventScroll: true });
  }, [id]);

  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [id, replies]);

  useEffect(() => {
    let pressed: { pointer: number; x: number; y: number } | undefined;
    const outside = (target: EventTarget | null) => target instanceof Element && !target.closest(companions)
      && !element.current?.querySelector('[data-unsaved]');
    // Un appui sur le tableau ferme la carte ; un glisser déplace la vue, et la carte la suit.
    const press = (event: PointerEvent) => {
      if (pressed) { pressed = undefined; return; }
      if (!outside(event.target)) return;
      if (event.target instanceof HTMLCanvasElement) pressed = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
      else closeCard(false);
    };
    const release = (event: PointerEvent) => {
      if (pressed?.pointer !== event.pointerId) return;
      const still = Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <= clickDistance;
      pressed = undefined;
      if (still && event.type === 'pointerup') closeCard(false);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented
        || !(event.target === document.body || event.target instanceof HTMLCanvasElement)) return;
      event.preventDefault();
      event.stopPropagation();
      closeCard(true);
    };
    document.addEventListener('pointerdown', press, true);
    document.addEventListener('pointerup', release, true);
    document.addEventListener('pointercancel', release, true);
    window.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('pointerup', release, true);
      document.removeEventListener('pointercancel', release, true);
      window.removeEventListener('keydown', escape, true);
    };
  }, [closeCard]);

  function keyDown(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
    event.preventDefault();
    closeCard(true);
  }

  const close = <IconButton icon="close" label="Fermer" onClick={() => closeCard(true)}/>;
  const place = card?.kind === 'new' ? card.place : openThread && commentPlace(openThread.root);
  const object = place && 'objectId' in place && objectName(place.objectId)?.replace(/\s+/gu, ' ').trim().slice(0, 60);
  return <div ref={element} className="comment-card" role="dialog" tabIndex={-1} data-block-canvas-shortcuts data-sheet={sheet ? '' : undefined}
    aria-label={(openThread ? `Fil de ${openThread.root.authorName}` : 'Nouveau commentaire') + (object ? ` sur « ${object} »` : '')} onKeyDown={keyDown}>
    {openThread ? <>
      <div className="comment-card__thread" ref={list} key={id}><CommentMessages thread={openThread} comments={comments} closeButton={close}/></div>
      {canComment && <CommentForm key={`reply:${id}`} name={id} drafts={drafts} label="Votre réponse" placeholder="Répondre…" members={members} allowBoard={canEdit}
        focus={!touch} send={async draft => { await comments.send({ parentId: id }, draft); }}/>}
    </> : <>
      <div className="comment-card__head"><h2>Nouveau commentaire</h2>{close}</div>
      <CommentForm key={newComment} name={newComment} drafts={drafts} label="Commentaire" placeholder="Écrivez un commentaire…" members={members} allowBoard={canEdit}
        focus send={comments.sendNew}/>
    </>}
  </div>;
}
