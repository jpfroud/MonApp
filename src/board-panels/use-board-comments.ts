import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ApiRequest, CanvasCommentPin, Comment, CommentPlace, Point } from '../model';
import type { CommentDraft, CommentDrafts } from './CommentForm';
import { commentPlace, commentThreads, memberColor, neighbourThread, sameCommentPlace, threadMessages, type CommentThread } from './comment-threads';
import { useCommentFollows } from './use-comment-follows';

/** Nom du brouillon, de la carte et de la pastille du commentaire qui s’écrit sur le canevas. */
export const newComment = 'new';

type OpenCard = { kind: 'thread'; id: string } | { kind: 'new'; place: CommentPlace };

/** Pastille affichée en ce moment dans la vue. */
function shownPin(id: string) {
  const pin = document.querySelector<HTMLElement>(`[data-comment-id="${CSS.escape(id)}"]`);
  return pin && pin.tabIndex >= 0 && pin.getClientRects().length ? pin : undefined;
}

export interface BoardCommentsOptions {
  boardId: string;
  user: { id: string; name: string };
  comments: readonly Comment[];
  /** Commentaire désigné par un lien : il reste lisible même supprimé. */
  linkedId?: string;
  /** Objets repliés d’une carte mentale. */
  hiddenObjects: ReadonlySet<string>;
  /** Pastilles et carte sont permises ; faux pendant un mode privé, un vote, une présentation ou dans une zone de groupe. */
  onCanvas: boolean;
  /** Une fenêtre couvre le tableau : pastilles et carte s’effacent, l’outil reste armé. */
  covered: boolean;
  /** Faux pendant une coupure : seule la carte déjà ouverte reste, avec son texte. */
  live: boolean;
  /** Le serveur accepte les points libres et les déplacements. */
  places: boolean;
  canComment: boolean;
  /** Un éditeur résout et déplace tous les fils. */
  canEdit: boolean;
  selectedId?: string;
  /** Sur un petit écran, le volet couvre le tableau. */
  compact: boolean;
  panelOpen: boolean;
  closePanel: () => void;
  followRevision: number;
  request: ApiRequest;
  accept: (comment: Comment) => void;
  notify: (text: string) => void;
  link: (commentId: string) => string;
  /** Dernière vérification avant d’ouvrir ou d’écrire : la session et le mode privé peuvent avoir changé. */
  allowed: () => boolean;
  /** Centre de la vue, en coordonnées entières. */
  viewCenter: () => Point;
  /** Amène la vue sur la place d’un fil. */
  show: (place: CommentPlace) => boolean;
  /** Place d’un commentaire au moment de l’envoi : son objet a pu disparaître pendant la saisie. */
  landing: (id: string, place: CommentPlace) => CommentPlace;
  focusCanvas: () => void;
}

/** État et commandes des commentaires, partagés par les pastilles, la carte et le volet. */
export function useBoardComments({ boardId, user, comments, linkedId, hiddenObjects, onCanvas, covered, live, places, canComment, canEdit, selectedId,
  compact, panelOpen, closePanel, followRevision, request, accept, notify, link, allowed, viewCenter, show, landing, focusCanvas }: BoardCommentsOptions) {
  const [card, setCard] = useState<OpenCard | null>(null);
  const [cardElement, setCardElement] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState<{ id: string; focus: boolean }>();
  const [moving, setMoving] = useState<{ id: string; place: CommentPlace }>();
  const [drafts] = useState<CommentDrafts>(() => new Map());
  const pinFocus = useRef<string | null>(null);
  const boardPath = `/boards/${encodeURIComponent(boardId)}`;
  const visible = onCanvas && !covered;
  const follows = useCommentFollows({ path: `${boardPath}/comment-follows`, accountId: user.id, revision: followRevision,
    enabled: panelOpen || card?.kind === 'thread', request });

  const threads = useMemo(() => commentThreads(comments, linkedId).filter(({ root }) => !root.objectId || !hiddenObjects.has(root.objectId)),
    [comments, hiddenObjects, linkedId]);
  const openThread = card?.kind === 'thread' ? threads.find(({ root }) => root.id === card.id) : undefined;
  const draftPlace = card?.kind === 'new' ? card.place : undefined;
  const cardId = card && (card.kind === 'new' ? newComment : card.id);
  const canResolve = useCallback(({ root }: CommentThread) => canComment && (canEdit || root.userId === user.id), [canComment, canEdit, user.id]);
  const canMove = useCallback((thread: CommentThread) => places && !moving && canResolve(thread), [canResolve, moving, places]);

  const pins = useMemo(() => {
    if (!visible) return;
    const shown = threads.flatMap((thread): CanvasCommentPin[] => {
      const { root } = thread;
      const place = moving?.id === root.id ? moving.place : commentPlace(root);
      const messages = threadMessages(thread);
      if (root.resolved || !place || !messages.length || !live && root.id !== cardId) return [];
      return [{ id: root.id, place, count: messages.length, authorName: messages[0].authorName, color: memberColor(messages[0].userId),
        createdAt: messages[0].createdAt, preview: messages[0].text.replace(/\s+/gu, ' ').trim().slice(0, 280), movable: canMove(thread) }];
    });
    if (draftPlace) shown.push({ id: newComment, place: draftPlace, count: 0, authorName: user.name, color: memberColor(user.id), movable: places });
    return shown;
  }, [canMove, cardId, draftPlace, live, moving, places, threads, user.id, user.name, visible]);

  const cardPlace = useMemo(() => draftPlace ?? (openThread && commentPlace(openThread.root)), [draftPlace, openThread]);
  const canvasCard = useMemo(() => cardId ? { id: cardId, place: cardPlace, element: cardElement }
    : active ? { id: active.id, element: null } : undefined, [active, cardElement, cardId, cardPlace]);

  const keepDraft = useCallback(() => {
    if (!cardId || !drafts.get(cardId)?.text.trim()) return;
    notify(cardId === newComment ? 'Brouillon gardé : il revient au prochain commentaire.' : 'Réponse gardée en brouillon dans ce fil.');
  }, [cardId, drafts, notify]);

  /** Une modification commencée ne se perd pas en ouvrant un autre fil. */
  const holdsRevision = useCallback(() => {
    if (!cardElement?.querySelector('[data-unsaved]')) return false;
    notify('Enregistrez ou annulez d’abord votre modification.');
    return true;
  }, [cardElement, notify]);

  const focusPin = useCallback((id: string) => {
    const pin = shownPin(id);
    if (pin) { pin.focus({ preventScroll: true }); return; }
    pinFocus.current = id;
    focusCanvas();
  }, [focusCanvas]);

  const closeCard = useCallback((restoreFocus: boolean) => {
    if (!card) return;
    keepDraft();
    setCard(null);
    if (!restoreFocus) return;
    if (card.kind === 'thread') focusPin(card.id);
    else focusCanvas();
  }, [card, focusCanvas, focusPin, keepDraft]);

  // Le mode privé, une présentation ou la fin du fil ferment la carte ; son texte reste en brouillon.
  const lost = card && (!visible || card.kind === 'thread' && !openThread || card.kind === 'new' && !canComment);
  useLayoutEffect(() => {
    if (!lost) return;
    keepDraft();
    setCard(null);
    const { activeElement } = document;
    if (activeElement === document.body || cardElement?.contains(activeElement)) focusCanvas();
  }, [cardElement, focusCanvas, keepDraft, lost]);

  function open(id: string) {
    if (!visible || !live || !allowed() || holdsRevision()) return;
    keepDraft();
    setActive(undefined);
    setCard(cardId === id ? null : { kind: 'thread', id });
  }

  /** Fils voisins de la carte : ceux qui ont une pastille, dans l’ordre du volet. */
  const neighbours = card?.kind === 'thread' ? threads.filter(({ root }) => root.id === card.id || pins?.some(pin => pin.id === root.id)) : [];

  /** Passe au fil voisin ; la vue ne le rejoint que si sa pastille est hors de l’écran. */
  function step(direction: 1 | -1) {
    if (!visible || !live || !allowed() || holdsRevision()) return;
    let next = neighbourThread(neighbours, cardId ?? undefined, direction);
    for (let left = neighbours.length; next && left > 1 && next.root.id !== cardId; left--) {
      const place = commentPlace(next.root);
      if (shownPin(next.root.id) || place && show(place)) {
        keepDraft();
        setCard({ kind: 'thread', id: next.root.id });
        return;
      }
      next = neighbourThread(neighbours, next.root.id, direction);
    }
  }

  /** Un point libre demande un serveur qui l’accepte et un canevas qui le montre. */
  const canPlace = onCanvas && live && canComment && places;

  /** Ouvre la bulle de saisie à cette place ; faux si le canevas ne peut pas la montrer. */
  function compose(place: CommentPlace) {
    if (!visible || !live || !canComment || !allowed() || 'position' in place && !places) return false;
    if (holdsRevision()) return true;
    setActive(undefined);
    setCard({ kind: 'new', place });
    return true;
  }

  /** Depuis le volet : la vue rejoint la place du fil, dont la réponse s’ouvre. */
  function activate({ root }: CommentThread, reply: boolean) {
    const place = commentPlace(root);
    const shown = place && show(place);
    if (reply && compact && shown && visible && live && !root.resolved) {
      closePanel();
      setActive(undefined);
      setCard({ kind: 'thread', id: root.id });
      return;
    }
    setCard(null);
    setActive({ id: root.id, focus: reply });
  }
  const deactivate = useCallback(() => setActive(undefined), []);

  async function send(target: CommentPlace | { parentId: string } | undefined, { text, mentions }: CommentDraft) {
    const recipients = [...new Set(mentions.flatMap(mark => mark.userId ? [mark.userId] : []))];
    const { comment } = await request<{ comment: Comment }>(`${boardPath}/comments`, 'POST', { text, ...target,
      ...(recipients.length && { mentions: recipients }),
      ...(mentions.some(mark => !mark.userId) && { mentionBoard: true }),
    });
    accept(comment);
    return comment;
  }

  async function sendNew(draft: CommentDraft) {
    if (card?.kind !== 'new') return;
    const comment = await send(places ? landing(newComment, card.place) : card.place, draft);
    drafts.delete(newComment);
    setCard(null);
    focusPin(comment.id);
  }

  async function revise(comment: Comment, change: object) {
    try {
      const { comment: root, replies = [] } = await request<{ comment: Comment; replies?: Comment[] }>(
        `${boardPath}/comments/${encodeURIComponent(comment.id)}`, 'PATCH', change);
      for (const changed of [root, ...replies]) accept(changed);
      return true;
    } catch (failure) {
      const latest = failure instanceof Error && 'details' in failure ? (failure.details as { comment?: Comment } | null)?.comment : undefined;
      if (latest?.id === comment.id) accept(latest);
      notify(failure instanceof Error ? failure.message : 'Le commentaire n’a pas pu être modifié.');
      return false;
    }
  }

  async function resolve({ root }: CommentThread) {
    if (!await revise(root, { resolved: !root.resolved })) return false;
    if (!root.resolved && cardId === root.id) {
      if (drafts.has(root.id)) keepDraft();
      else notify('Fil résolu : il reste dans le volet Commentaires.');
      setCard(null);
      focusCanvas();
    }
    return true;
  }

  async function move(id: string, place: CommentPlace) {
    if (id === newComment) {
      setCard(current => current?.kind === 'new' ? { kind: 'new', place } : current);
      return;
    }
    const thread = threads.find(({ root }) => root.id === id);
    if (!thread || !canMove(thread) || !allowed() || sameCommentPlace(commentPlace(thread.root), place)) return;
    setMoving({ id, place });
    await revise(thread.root, { place, expectedVersion: thread.root.version ?? 0 });
    setMoving(undefined);
  }

  return { threads, openThread, card, pins, canvasCard, pinFocus, setCardElement, active, activate, deactivate, drafts, follows, user, canComment, canEdit, places, selectedId,
    canPlace, canResolve, canMove, open, neighbours, step, compose, closeCard, send, sendNew, resolve, move, accept, notify, request, link, viewCenter };
}

export type BoardComments = ReturnType<typeof useBoardComments>;
