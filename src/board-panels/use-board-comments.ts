import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ApiRequest, CanvasCommentPin, Comment, CommentPlace, Point } from '../model';
import { underCoverNotice } from '../outline/covers';
import { catchTypedTail, typedWithin } from '../typing/unasked-close.ts';
import { holdsRevision, newComment, refusal, ReturnedToAuthor, unconfirmed, type CommentDraft, type CommentDrafts } from './comment-drafts';
import { commentPlace, commentThreads, neighbourThread, sameCommentPlace, threadMessages, type CommentThread } from './comment-threads';
import { useCommentFollows } from './use-comment-follows';
import { useCommentReads } from './comment-reads';
import { t } from '../i18n/text.ts';

/** Nom du brouillon, de la carte et de la pastille du commentaire qui s’écrit sur le canevas. */
export { newComment };

type CardSubject = { kind: 'thread'; id: string } | { kind: 'new'; place: CommentPlace };
/** `opening` distingue deux ouvertures : une réponse du serveur n’agit que sur la carte qui l’a demandée. */
type OpenCard = CardSubject & { opening: number };

const sendTimeout = 8_000;

/** Pastille affichée en ce moment dans la vue. */
function shownPin(id: string) {
  const pin = document.querySelector<HTMLElement>(`[data-comment-id="${CSS.escape(id)}"]`);
  return pin && pin.tabIndex >= 0 && pin.getClientRects().length ? pin : undefined;
}

export interface BoardCommentsOptions {
  boardId: string;
  user: { id: string; name: string };
  /** Couleur portée en direct par une personne présente, sinon la sienne. */
  colorOf: (userId: string) => string;
  comments: readonly Comment[];
  /** Tous les commentaires, y compris sous une étape masquée : leur lecture se garde. */
  known: readonly Comment[];
  drafts: CommentDrafts;
  /** Commentaire désigné par un lien : il reste lisible même supprimé. */
  linkedId?: string;
  /** Objets repliés d’une carte mentale. */
  hiddenObjects: ReadonlySet<string>;
  /** Vrai sous une étape masquée du plan : aucun commentaire ne s’y pose. */
  underCover: (place: CommentPlace) => boolean;
  /** Pastilles et carte sont permises ; faux pendant un mode privé, un vote, une présentation ou dans une zone de groupe. */
  onCanvas: boolean;
  /** Une fenêtre couvre le tableau : pastilles et carte s’effacent, l’outil reste armé. */
  covered: boolean;
  /** Faux pendant une coupure : seule la carte déjà ouverte reste, avec son texte. */
  live: boolean;
  /** Le serveur accepte les points libres et les déplacements. */
  places: boolean;
  /** Mode privé en cours : un commentaire du volet ne dit pas où la personne regarde. */
  privateRound: boolean;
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
  /** Rend à son auteur un texte que son fil, disparu, ne peut plus garder. */
  giveBack: (text: string, reason: string) => void;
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
export function useBoardComments({ boardId, user, colorOf, comments, known, drafts, linkedId, hiddenObjects, underCover, onCanvas, covered, live, places, privateRound, canComment, canEdit, selectedId,
  compact, panelOpen, closePanel, followRevision, request, accept, notify, giveBack, link, allowed, viewCenter, show, landing, focusCanvas }: BoardCommentsOptions) {
  const [card, setCard] = useState<OpenCard | null>(null);
  const shownCard = useRef(card);
  shownCard.current = card;
  // Tableau quitté : une réponse tardive ne prend plus le clavier.
  useEffect(() => () => { shownCard.current = null; }, []);
  // Un message supprimé, ou qui porte déjà ce texte, n’a plus de modification à rendre.
  useEffect(() => {
    for (const { id, text, deletedAt } of comments) {
      const draft = drafts.get(`edit:${id}`);
      if (!draft || !deletedAt && draft.text.trim() !== text) continue;
      const left = drafts.take([`edit:${id}`]);
      if (deletedAt) for (const written of left) giveBack(written, t('Ce message a été supprimé.'));
    }
  }, [comments, drafts, giveBack]);
  /** Fils encore ouverts à une réponse. Une liste vide est une page qui se relit, pas un fil supprimé. */
  const openRoots = useMemo(() => new Set(commentThreads(known).map(({ root }) => root.id)), [known]);
  const gone = useCallback((id: string) => known.length > 0 && !openRoots.has(id), [known, openRoots]);
  useLayoutEffect(() => {
    for (const text of drafts.take(drafts.replies().filter(gone))) giveBack(text, t('Ce fil a été supprimé. Votre réponse n’est pas partie.'));
  }, [drafts, giveBack, gone]);
  const isGone = useRef(gone);
  isGone.current = gone;
  const openings = useRef(0);
  const [cardElement, setCardElement] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState<{ id: string; focus: boolean }>();
  const [moving, setMoving] = useState<{ id: string; place: CommentPlace }>();
  const pinFocus = useRef<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [pinMenu, setPinMenu] = useState<{ id: string; anchor: HTMLButtonElement }>();
  const { unread, read, forget } = useCommentReads(user.id, boardId, known, live);
  const boardPath = `/boards/${encodeURIComponent(boardId)}`;
  const visible = onCanvas && !covered;
  const follows = useCommentFollows({ path: `${boardPath}/comment-follows`, accountId: user.id, revision: followRevision,
    enabled: panelOpen || card?.kind === 'thread' || Boolean(pinMenu), request });

  const threads = useMemo(() => commentThreads(comments, linkedId).filter(({ root }) => !root.objectId || !hiddenObjects.has(root.objectId)),
    [comments, hiddenObjects, linkedId]);
  const openThread = card?.kind === 'thread' ? threads.find(({ root }) => root.id === card.id) : undefined;
  // Un fil ouvert, sur le tableau ou dans le volet, se lit au fur et à mesure.
  const readThread = openThread ?? (active && threads.find(({ root }) => root.id === active.id));
  useEffect(() => { if (readThread) read(readThread); }, [read, readThread]);
  const draftPlace = card?.kind === 'new' ? card.place : undefined;
  const cardId = card && (card.kind === 'new' ? newComment : card.id);
  const canResolve = useCallback(({ root }: CommentThread) => canComment && (canEdit || root.userId === user.id), [canComment, canEdit, user.id]);
  const canMove = useCallback((thread: CommentThread) => places && !privateRound && !moving && canResolve(thread), [canResolve, moving, places, privateRound]);

  const pins = useMemo(() => {
    if (!visible) return;
    const shown = threads.flatMap((thread): CanvasCommentPin[] => {
      const { root } = thread;
      const place = moving?.id === root.id ? moving.place : commentPlace(root);
      const messages = threadMessages(thread);
      if (root.resolved || !place || !messages.length || (hidden || !live) && root.id !== cardId) return [];
      return [{ id: root.id, place, count: messages.length, authorName: messages[0].authorName, color: colorOf(messages[0].userId),
        createdAt: messages[0].createdAt, preview: messages[0].text.replace(/\s+/gu, ' ').trim().slice(0, 280), movable: canMove(thread),
        ...(unread.has(root.id) && { unread: true }) }];
    });
    if (draftPlace) shown.push({ id: newComment, place: draftPlace, count: 0, authorName: user.name, color: colorOf(user.id), movable: places });
    return shown;
  }, [canMove, cardId, colorOf, draftPlace, hidden, live, moving, places, threads, unread, user.id, user.name, visible]);

  const cardPlace = useMemo(() => draftPlace ?? (openThread && commentPlace(openThread.root)), [draftPlace, openThread]);
  const canvasCard = useMemo(() => cardId ? { id: cardId, place: cardPlace, element: cardElement }
    : active ? { id: active.id, element: null } : undefined, [active, cardElement, cardId, cardPlace]);

  const keepDraft = useCallback((id = cardId) => {
    if (!id || !drafts.get(id)?.text.trim()) return;
    notify(id === newComment ? t('Brouillon gardé : il revient au prochain commentaire.')
      : comments.some(comment => comment.id === id && comment.deletedAt) ? t('Ce fil a été supprimé. Votre réponse n’est pas partie.')
        : t('Réponse gardée en brouillon dans ce fil.'));
  }, [cardId, comments, drafts, notify]);

  const focusPin = useCallback((id: string) => {
    const pin = shownPin(id);
    if (pin) { pin.focus({ preventScroll: true }); return; }
    pinFocus.current = id;
    focusCanvas();
  }, [focusCanvas]);

  const closeCard = useCallback((restoreFocus: boolean) => {
    if (!card || holdsRevision()) return;
    keepDraft();
    setCard(null);
    if (!restoreFocus) return;
    if (card.kind === 'thread') focusPin(card.id);
    else focusCanvas();
  }, [card, focusCanvas, focusPin, keepDraft]);

  // Le mode privé, une présentation, une étape masquée ou la fin du fil ferment la carte ; son texte reste en brouillon.
  const lost = card && (!visible || (card.kind === 'thread' ? !openThread : !canComment || underCover(card.place)));
  useLayoutEffect(() => {
    if (!lost) return;
    keepDraft();
    const draft = cardId ? drafts.get(cardId) : undefined;
    // Fermée au milieu d’une phrase : la suite rejoint le brouillon, au lieu d’agir sur le tableau.
    if (cardId && draft && typedWithin(1500)) {
      catchTypedTail(draft.text, text => { if (drafts.get(cardId)?.text === draft.text) drafts.set(cardId, { ...draft, text }); });
    }
    setCard(null);
    const { activeElement } = document;
    if (activeElement === document.body || cardElement?.contains(activeElement)) focusCanvas();
  }, [cardElement, cardId, drafts, focusCanvas, keepDraft, lost]);
  // Une carte perdue ne se dessine plus : privée de son fil, elle montrerait un champ neuf qui prendrait le clavier.
  const shown = lost ? null : card;

  // Le fil ouvert dans le volet peut disparaître aussi : à son retour, il ne reprend pas le clavier.
  useLayoutEffect(() => setActive(current => current && threads.some(({ root }) => root.id === current.id) ? current : undefined), [threads]);

  function openCard(subject: CardSubject) {
    // Écrire ou lire un fil rend les autres : une pastille posée ne doit pas disparaître aussitôt.
    setHidden(false);
    setActive(undefined);
    setCard({ ...subject, opening: ++openings.current });
  }

  function open(id: string) {
    if (!visible || !live || !allowed() || holdsRevision()) return;
    keepDraft();
    if (cardId === id) setCard(null);
    else openCard({ kind: 'thread', id });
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
        openCard({ kind: 'thread', id: next.root.id });
        return;
      }
      next = neighbourThread(neighbours, next.root.id, direction);
    }
  }

  /** Un point libre demande un serveur qui l’accepte et un canevas qui le montre. */
  const canPlace = onCanvas && live && canComment && places;

  function refuseUnderCover(place: CommentPlace) {
    if (!underCover(place)) return false;
    notify(underCoverNotice);
    return true;
  }

  /** Ouvre la bulle de saisie à cette place ; faux si le canevas ne peut pas la montrer. */
  function compose(place: CommentPlace) {
    if (!visible || !live || !canComment || !allowed() || 'position' in place && !places) return false;
    if (holdsRevision() || refuseUnderCover(place)) return true;
    openCard({ kind: 'new', place });
    return true;
  }

  /** Depuis le volet : la vue rejoint la place du fil, dont la réponse s’ouvre. */
  function activate({ root }: CommentThread, reply: boolean) {
    const inCard = reply && compact && visible && live && !root.resolved;
    // Sur un petit écran, le volet cache la carte retenue : il s’efface pour la montrer.
    if (holdsRevision()) { if (compact) closePanel(); return; }
    if (inCard && holdsRevision('.comments-panel')) return;
    if (root.id !== cardId) keepDraft();
    const place = commentPlace(root);
    if (place && show(place) && inCard) {
      closePanel();
      openCard({ kind: 'thread', id: root.id });
      return;
    }
    setHidden(false);
    setCard(null);
    setActive({ id: root.id, focus: reply });
  }
  const closePinMenu = useCallback(() => setPinMenu(undefined), []);
  function openPinMenu(id: string, anchor: HTMLButtonElement) {
    if (visible && live && allowed() && id !== newComment) setPinMenu({ id, anchor });
  }

  /** Le fil se ferme : ouvert, il se relirait aussitôt. */
  function markUnread(id: string) {
    if (cardId === id) {
      if (holdsRevision()) return;
      closeCard(true);
    }
    setActive(current => current?.id === id ? undefined : current);
    forget(id);
  }

  const canHide = onCanvas;
  function toggleHidden() {
    if (!canHide) return;
    if (!hidden && card) {
      if (holdsRevision()) return;
      keepDraft();
      setCard(null);
    }
    setHidden(!hidden);
    notify(hidden ? t('Commentaires affichés.') : t('Commentaires masqués pour vous. Maj+C les affiche de nouveau.'));
    if (!hidden) focusCanvas();
  }

  /** Rend le fil ouvert dans le volet ; avec un nom, seulement si c’est encore celui-là. */
  const deactivate = useCallback((id?: string) => setActive(current => id && current?.id !== id ? current : undefined), []);

  /** Le brouillon part avec l’envoi et ne revient que s’il échoue : entre-temps, la carte a pu se fermer ou en ouvrir une autre. */
  async function send(name: string, target: CommentPlace | { parentId: string } | undefined, { text: written, mentions, attempt: last }: CommentDraft) {
    const text = written.trim();
    const attempt = last?.text === text ? last : { id: crypto.randomUUID(), text };
    const recipients = [...new Set(mentions.flatMap(mark => mark.userId ? [mark.userId] : []))];
    drafts.depart(name);
    try {
      // Le serveur reconnaît un envoi rejoué. L’identifiant part aussi pendant une coupure : c’est là qu’une réponse se perd.
      const { comment, withheld } = await request<{ comment: Comment; withheld?: string[] }>(`${boardPath}/comments`, 'POST', { text, ...target, requestId: attempt.id,
        ...(recipients.length && { mentions: recipients }),
        ...(mentions.some(mark => !mark.userId) && { mentionBoard: true }),
      }, AbortSignal.timeout(sendTimeout), { 'X-Canevif-Account': user.id }); // Un envoi rejoué ne part pas sous un autre compte, connecté entre-temps.
      accept(comment);
      if (withheld?.length) notify(t('Commentaire envoyé, sans nouvel avis pour une personne déjà mentionnée dix fois en dix minutes.'));
      drafts.settle(name);
      return comment;
    } catch (failure) {
      if (target && 'parentId' in target && isGone.current(name)) {
        drafts.settle(name);
        giveBack(written, t('Ce fil a été supprimé. Votre réponse n’est pas partie.'));
        throw new ReturnedToAuthor();
      }
      drafts.restore(name, { text: written, mentions, attempt });
      throw new Error(refusal(failure) ?? unconfirmed);
    }
  }

  /** Depuis le volet : lié à l’objet choisi, sinon au centre de la vue, ou sans repère pendant un mode privé. */
  function sendFromPanel(draft: CommentDraft) {
    const place: CommentPlace | undefined = selectedId ? { objectId: selectedId } : places && !privateRound ? { position: viewCenter() } : undefined;
    if (place && underCover(place)) throw new Error(underCoverNotice);
    return send('panel', place, draft);
  }

  async function sendNew(draft: CommentDraft) {
    if (card?.kind !== 'new') return;
    const comment = await send(newComment, places ? landing(newComment, card.place) : card.place, draft);
    if (shownCard.current?.opening !== card.opening) return;
    setCard(null);
    focusPin(comment.id);
  }

  async function revise(comment: Comment, change: object) {
    try {
      const { comment: root, replies = [] } = await request<{ comment: Comment; replies?: Comment[] }>(
        `${boardPath}/comments/${encodeURIComponent(comment.id)}`, 'PATCH', change, AbortSignal.timeout(sendTimeout), { 'X-Canevif-Account': user.id });
      for (const changed of [root, ...replies]) accept(changed);
      return true;
    } catch (failure) {
      const latest = failure instanceof Error && 'details' in failure ? (failure.details as { comment?: Comment } | null)?.comment : undefined;
      if (latest?.id === comment.id) accept(latest);
      notify(refusal(failure) ?? t('Le commentaire n’a pas pu être modifié. Réessayez.'));
      return false;
    }
  }

  /** Résout ou rouvre un fil. `fromCard` : la coche de la carte, dont le clavier retourne au canevas. */
  async function resolve({ root }: CommentThread, fromCard: boolean) {
    const opening = cardId === root.id ? card?.opening : undefined;
    if (opening !== undefined && holdsRevision() || holdsRevision(`[data-thread-id="${CSS.escape(root.id)}"]`)) return false;
    if (!await revise(root, { resolved: !root.resolved })) return false;
    if (!root.resolved) read({ root, replies: threads.find(thread => thread.root.id === root.id)?.replies ?? [] });
    if (!root.resolved && opening !== undefined && shownCard.current?.opening === opening) {
      if (drafts.get(root.id)) keepDraft();
      else notify(t('Fil résolu : il reste dans le volet Commentaires.'));
      setCard(null);
      if (fromCard) focusCanvas();
    }
    return true;
  }

  async function move(id: string, place: CommentPlace) {
    if (refuseUnderCover(place)) return;
    if (id === newComment) {
      setCard(current => current?.kind === 'new' ? { ...current, place } : current);
      return;
    }
    const thread = threads.find(({ root }) => root.id === id);
    if (!thread || !canMove(thread) || !allowed() || sameCommentPlace(commentPlace(thread.root), place)) return;
    setMoving({ id, place });
    await revise(thread.root, { place, expectedVersion: thread.root.version ?? 0 });
    setMoving(undefined);
  }

  return { threads, openThread, card: shown, pins, canvasCard, pinFocus, setCardElement, active, activate, deactivate, drafts, keepDraft, follows, user, colorOf, canComment, canEdit, places, privateRound, selectedId,
    unread, markRead: read, markUnread, hidden, canHide, toggleHidden, pinMenu, openPinMenu, closePinMenu,
    canPlace, canResolve, canMove, open, neighbours, step, compose, closeCard, send, sendFromPanel, sendNew, resolve, move, accept, notify, request, link, viewCenter };
}

export type BoardComments = ReturnType<typeof useBoardComments>;
