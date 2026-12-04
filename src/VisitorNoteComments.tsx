import { useId, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { VisitorRequestError, visitorRequest, type VisitorNoteComment, type VisitorNoteCommentPage } from './visitor-board-api';
import type { VisitorCommentAnchor, WatchVisitorComments } from './use-visitor-live';
import './visitor-note-comments.css';

export interface VisitorCommentTarget extends VisitorCommentAnchor { linkId: string; scope: string }
interface CommentCommand { id: string; objectId: string; expectedCreatedRevision: number; text: string }
export interface VisitorCommentDraft { target: VisitorCommentTarget; text: string; command?: CommentCommand }
interface CommentReceipt { comment: VisitorNoteComment; duplicate: boolean }

const requestTimeout = 8000;
const quotaWindow = 60000;
const commentLimit = 4000;
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

export function sameCommentTarget(left: VisitorCommentTarget, right: VisitorCommentTarget) {
  return left.linkId === right.linkId && left.scope === right.scope && left.objectId === right.objectId
    && left.createdRevision === right.createdRevision;
}

function isComment(comment: VisitorNoteComment, target: VisitorCommentTarget) {
  return Boolean(comment && typeof comment.id === 'string' && comment.objectId === target.objectId
    && comment.createdRevision === target.createdRevision && typeof comment.authorName === 'string'
    && typeof comment.text === 'string' && Number.isFinite(Date.parse(comment.createdAt)));
}

function mergeOlder(page: VisitorNoteCommentPage | null, older: VisitorNoteCommentPage): VisitorNoteCommentPage {
  if (!page) return older;
  const ids = new Set(page.comments.map(comment => comment.id));
  return { ...older, comments: [...page.comments, ...older.comments.filter(comment => !ids.has(comment.id))] };
}

function mergeHead(page: VisitorNoteCommentPage | null, head: VisitorNoteCommentPage): VisitorNoteCommentPage {
  const last = head.comments.at(-1);
  if (!page || !last) return head;
  const overlap = page.comments.findIndex(comment => comment.id === last.id);
  if (overlap < 0 || !head.nextCursor) return head;
  const tail = page.comments.slice(overlap + 1);
  return tail.length ? mergeOlder(head, { ...page, comments: tail }) : head;
}

interface ThreadRun {
  signal: AbortSignal;
  current: () => boolean;
  ready: boolean;
  reading: boolean;
  queued: boolean;
  publishing: boolean;
  published: number;
  retryAt: number;
  retryTimer?: number;
  reload: (cursor?: string | null) => Promise<void>;
  pause: (error: VisitorRequestError) => void;
  retire: () => void;
}

export default function VisitorNoteComments({ target, draft, changeDraft, epoch, readyEpoch, watch, retryUntil, isAuthorized, unavailable, close, restoreFocus }: {
  target: VisitorCommentTarget;
  draft?: VisitorCommentDraft;
  changeDraft: (draft: VisitorCommentDraft | undefined) => void;
  epoch?: symbol;
  readyEpoch: Readonly<{ current: symbol | undefined }>;
  watch: RefObject<WatchVisitorComments | null>;
  retryUntil: RefObject<number>;
  isAuthorized: (target: VisitorCommentTarget, epoch: symbol) => boolean;
  unavailable: () => void;
  close: () => void;
  restoreFocus: () => void;
}) {
  const heading = useId();
  const modal = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const run = useRef<ThreadRun | null>(null);
  const [page, setPage] = useState<VisitorNoteCommentPage | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [reading, setReading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [limited, setLimited] = useState(false);
  const [readError, setReadError] = useState('');
  const [writeMessage, setWriteMessage] = useState('');
  const [watchAttempt, setWatchAttempt] = useState(0);

  useLayoutEffect(() => {
    const dialog = modal.current;
    if (!dialog) return;
    dialog.showModal();
    input.current?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      restoreFocus();
    };
  }, [restoreFocus]);

  useLayoutEffect(() => {
    setPage(null);
    setSubscribed(false);
    setReading(false);
    setPublishing(false);
    setReadError('');
    if (!epoch) return;
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && readyEpoch.current === epoch && isAuthorized(target, epoch);
    let acknowledgementTimeout: number | undefined;

    function scheduleRetry() {
      if (session.retryTimer !== undefined) return;
      session.retryTimer = window.setTimeout(() => {
        session.retryTimer = undefined;
        if (!current()) return;
        if (session.retryAt > Date.now()) { scheduleRetry(); return; }
        setLimited(false);
        if (session.queued) void reload();
      }, Math.max(0, Math.min(2147483647, session.retryAt - Date.now())));
    }

    function pause(error: VisitorRequestError) {
      const deadline = error.retryAt ?? Date.now() + quotaWindow;
      session.retryAt = Math.max(session.retryAt, deadline);
      retryUntil.current = session.retryAt;
      if (session.retryAt <= Date.now()) return;
      setLimited(true);
      scheduleRetry();
    }

    async function reload(cursor: string | null = null) {
      if (!current() || !session.ready) return;
      if (session.reading || session.retryAt > Date.now()) {
        if (!cursor) session.queued = true;
        return;
      }
      session.reading = true;
      if (!cursor) session.queued = false;
      setReading(true);
      setReadError('');
      const posted = session.published;
      const query = new URLSearchParams({ objectId: target.objectId, createdRevision: String(target.createdRevision) });
      if (cursor) query.set('cursor', cursor);
      try {
        const data = await visitorRequest<VisitorNoteCommentPage>(`/comments?${query}`, 'GET', undefined,
          AbortSignal.any([controller.signal, AbortSignal.timeout(requestTimeout)]), target.linkId, target.scope);
        if (!current()) return;
        if (data.createdRevision !== target.createdRevision || !Array.isArray(data.comments)
          || !data.comments.every(comment => isComment(comment, target))
          || (data.nextCursor !== null && typeof data.nextCursor !== 'string')) throw new Error('Invalid comment page');
        if (!cursor && posted !== session.published) {
          session.queued = true;
          return;
        }
        setPage(previous => cursor ? mergeOlder(previous, data) : mergeHead(previous, data));
      } catch (error) {
        if (!current()) return;
        if (error instanceof VisitorRequestError && error.status === 429) {
          pause(error);
          if (!cursor) session.queued = session.retryAt > Date.now();
          setReadError('La lecture des commentaires est temporairement limitée.');
        } else if (error instanceof VisitorRequestError && [401, 403, 404, 409, 410].includes(error.status)) {
          retire();
        } else {
          setReadError('La lecture des commentaires a été interrompue.');
        }
      } finally {
        session.reading = false;
        if (current()) {
          setReading(false);
          if (session.queued && session.retryAt <= Date.now() && !session.retryTimer) void reload();
        }
      }
    }

    function retire() {
      controller.abort();
      unavailable();
    }

    const session: ThreadRun = { signal: controller.signal, current, ready: false, reading: false, queued: false,
      publishing: false, published: 0, retryAt: retryUntil.current, reload, pause, retire };
    run.current = session;
    const unwatch = watch.current?.(epoch, { objectId: target.objectId, createdRevision: target.createdRevision }, notice => {
      if (!current()) return;
      if (notice === 'unavailable') {
        retire();
        return;
      }
      if (notice === 'ready') {
        window.clearTimeout(acknowledgementTimeout);
        session.ready = true;
        setSubscribed(true);
        if (session.retryAt > Date.now()) {
          setLimited(true);
          scheduleRetry();
        } else {
          setLimited(false);
        }
      }
      void reload();
    });
    if (unwatch) acknowledgementTimeout = window.setTimeout(() => {
      if (current() && !session.ready) setReadError('Le fil de commentaires ne répond pas.');
    }, requestTimeout);
    else setReadError('Le fil de commentaires ne répond pas.');
    return () => {
      controller.abort();
      unwatch?.();
      window.clearTimeout(acknowledgementTimeout);
      window.clearTimeout(session.retryTimer);
      if (run.current === session) run.current = null;
    };
  }, [epoch, isAuthorized, readyEpoch, retryUntil, target, unavailable, watch, watchAttempt]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const session = run.current;
    if (!session?.ready || !session.current() || session.publishing || session.retryAt > Date.now()) return;
    const text = draft?.text.trim();
    if (!text || text.length > commentLimit) return;
    const command = draft?.command ?? { id: crypto.randomUUID(), objectId: target.objectId,
      expectedCreatedRevision: target.createdRevision, text };
    changeDraft({ target, text: draft?.text ?? text, command });
    session.publishing = true;
    setPublishing(true);
    setWriteMessage('');
    try {
      const received = await visitorRequest<CommentReceipt>('/comments', 'POST', command,
        AbortSignal.any([session.signal, AbortSignal.timeout(requestTimeout)]), target.linkId, target.scope);
      if (!session.current()) return;
      const { comment, duplicate } = received;
      if (typeof duplicate !== 'boolean' || !isComment(comment, target) || comment.text !== command.text) throw new Error('Invalid comment receipt');
      session.published++;
      setPage(previous => {
        if (!previous || duplicate || previous.comments.some(item => item.id === comment.id)) return previous;
        return { ...previous, comments: [comment, ...previous.comments] };
      });
      changeDraft(undefined);
      setWriteMessage('Commentaire publié.');
      if (duplicate) void session.reload();
    } catch (error) {
      if (!session.current()) return;
      if (error instanceof VisitorRequestError && [401, 403, 404, 409, 410].includes(error.status)) {
        session.retire();
      } else {
        if (error instanceof VisitorRequestError && error.status === 429) session.pause(error);
        setWriteMessage('La confirmation du commentaire est en attente.');
      }
    } finally {
      session.publishing = false;
      if (session.current()) setPublishing(false);
    }
  }

  const shown = epoch && subscribed ? page : null;
  const ready = Boolean(epoch && subscribed && shown && !limited);
  const text = draft?.text ?? '';
  return <dialog ref={modal} className="dialog visitor-note-comments" aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); close(); }}>
    <div className="dialog-content">
      <div className="dialog-heading">
        <h2 id={heading}>Commentaires de la note</h2>
        <button type="button" className="button button-secondary" onClick={close}>Fermer les commentaires</button>
      </div>
      {shown?.comments.length ? <ul className="visitor-note-comment-list">
        {[...shown.comments].reverse().map(comment => <li key={comment.id}>
          <div><strong>{comment.authorName}</strong> <time dateTime={comment.createdAt}>{dateFormat.format(new Date(comment.createdAt))}</time></div>
          <p>{comment.text}</p>
        </li>)}
      </ul> : shown && <p>Aucun commentaire.</p>}
      {shown?.nextCursor && <button type="button" className="text-button" disabled={reading || limited}
        onClick={() => void run.current?.reload(shown.nextCursor)}>Voir les commentaires précédents</button>}
      {(!shown || reading) && !readError && <p role="status">{epoch ? 'Chargement des commentaires…' : 'Reconnexion au fil…'}</p>}
      {readError && <p role="alert">{readError}</p>}
      {readError && epoch && !limited && <button type="button" className="text-button" disabled={reading}
        onClick={() => subscribed ? void run.current?.reload() : setWatchAttempt(value => value + 1)}>Réessayer la lecture</button>}
      <form className="visitor-note-comment-form" onSubmit={submit}>
        <label>Votre commentaire<textarea ref={input} value={text} maxLength={commentLimit} rows={3}
          readOnly={publishing || Boolean(draft?.command)}
          onChange={event => changeDraft({ target, text: event.currentTarget.value })}/></label>
        <div className="visitor-note-comment-controls">
          <button type="submit" className="button button-primary" disabled={!ready || publishing || !text.trim()}>
            {draft?.command ? 'Réessayer l’envoi' : 'Publier'}
          </button>
          {draft?.command && !publishing && <button type="button" className="text-button" onClick={() => {
            changeDraft({ target, text });
            setWriteMessage('');
            input.current?.focus();
          }}>Abandonner l’envoi</button>}
        </div>
      </form>
      {writeMessage && <p role="status">{writeMessage}</p>}
    </div>
  </dialog>;
}
