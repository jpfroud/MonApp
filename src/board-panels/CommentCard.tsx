import { useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import type { Member } from '../model';
import { IconButton } from '../ui';
import { canAnswer, commentPlace } from './comment-threads';
import CommentForm from './CommentForm';
import CommentMessages from './CommentMessages';
import { newComment, type BoardComments } from './use-board-comments';
import { t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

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
  const { card, openThread, closeCard, neighbours, step, canComment, setCardElement } = comments;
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

  const reading = useRef<{ id: string; atEnd: boolean }>({ id: '', atEnd: true });
  const ownReply = openThread?.replies.at(-1)?.userId === comments.user.id;
  useLayoutEffect(() => {
    const messages = list.current;
    if (!messages) return;
    // La réponse d’une autre personne ne déplace pas celle qui relit le début du fil, ou qui modifie un message.
    if (reading.current.id !== id || ownReply || reading.current.atEnd && !messages.querySelector('form')) messages.scrollTop = messages.scrollHeight;
    reading.current = { id, atEnd: messages.scrollHeight - messages.scrollTop - messages.clientHeight < 24 };
    const scrolled = () => { reading.current.atEnd = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 24; };
    messages.addEventListener('scroll', scrolled, { passive: true });
    return () => messages.removeEventListener('scroll', scrolled);
  }, [id, ownReply, replies]);

  useEffect(() => {
    let pressed: { pointer: number; x: number; y: number; focused: Element | null } | undefined;
    const outside = (target: EventTarget | null) => target instanceof Element && !target.closest(companions)
      && !element.current?.querySelector('[data-unsaved]');
    // Un appui sur le tableau ferme la carte ; un glisser déplace la vue, et la carte la suit.
    const press = (event: PointerEvent) => {
      pressed = undefined;
      // Un second doigt annonce un pincement, pas un appui.
      if (!event.isPrimary || !outside(event.target)) return;
      if (event.target instanceof HTMLCanvasElement) {
        pressed = { pointer: event.pointerId, x: event.clientX, y: event.clientY, focused: document.activeElement };
      } else closeCard(false);
    };
    const release = (event: PointerEvent) => {
      if (pressed?.pointer !== event.pointerId) return;
      const still = event.type === 'pointerup' && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <= clickDistance;
      if (still && event.button === 0) return;
      pressed = undefined;
      if (still) closeCard(false);
    };
    const click = (event: MouseEvent) => {
      if (!pressed) return;
      const { focused } = pressed;
      pressed = undefined;
      // Le second appui d’un double-clic ne ferme pas la bulle que le premier vient d’ouvrir.
      if (event.detail === 1) closeCard(false);
      else if (focused instanceof HTMLElement && element.current?.contains(focused)) focused.focus({ preventScroll: true });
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
    document.addEventListener('click', click, true);
    window.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('pointerup', release, true);
      document.removeEventListener('pointercancel', release, true);
      document.removeEventListener('click', click, true);
      window.removeEventListener('keydown', escape, true);
    };
  }, [closeCard]);

  function keyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    closeCard(true);
  }

  const close = <IconButton icon="close" label={t('Fermer')} onClick={() => closeCard(true)}/>;
  const rank = neighbours.findIndex(({ root }) => root.id === id) + 1;
  const place = card?.kind === 'new' ? card.place : openThread && commentPlace(openThread.root);
  const object = place && 'objectId' in place && objectName(place.objectId)?.replace(/\s+/gu, ' ').trim().slice(0, 60);
  const title = openThread ? t('Fil de {authorName}', { authorName: openThread.root.authorName }) : t('Nouveau commentaire');
  return <div ref={element} className="comment-card" role="dialog" tabIndex={-1} data-block-canvas-shortcuts="plain" data-sheet={sheet ? '' : undefined}
    aria-label={object ? t('{thread} sur « {object} »', { thread: title, object }) : title} onKeyDown={keyDown}>
    {openThread ? <>
      {neighbours.length > 1 && <div className="comment-card__steps">
        <IconButton icon="chevron" label={t('Fil précédent')} className="comment-card__previous" onClick={() => step(-1)}/>
        <span role="status">{rich('{rank} sur {count}<hidden> : fil de {name}</hidden>', { rank, count: neighbours.length, name: openThread.root.authorName, hidden: text => <span className="sr-only">{text}</span> })}</span>
        <IconButton icon="chevron" label={t('Fil suivant')} onClick={() => step(1)}/>
        {close}
      </div>}
      <CommentMessages key={id} thread={openThread} comments={comments} card={{ closeButton: neighbours.length > 1 ? undefined : close, list }}/>
      {canComment && canAnswer(openThread) && <CommentForm key={`reply:${id}`} name={id} comments={comments} label={t('Votre réponse')} placeholder={t('Répondre…')} members={members}
        focus={!touch} send={async draft => { await comments.send(id, { parentId: id }, draft); }}/>}
    </> : <>
      <div className="comment-card__title"><h2>{t('Nouveau commentaire')}</h2>{close}</div>
      <CommentForm key={card?.opening} name={newComment} comments={comments} label={t('Commentaire')} placeholder={t('Écrivez un commentaire…')} members={members}
        focus send={comments.sendNew}/>
    </>}
  </div>;
}
