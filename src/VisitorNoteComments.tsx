import { useId, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { VisitorRequestError, visitorRequest,
  type VisitorNoteComment, type VisitorNoteCommentPage } from './visitor-board-api';
import { visitorCommentPages } from './visitor-comment-pages';
import type { VisitorCommentAnchor, WatchVisitorComments } from './use-visitor-live';
import './visitor-note-comments.css';
import { locale, t } from './i18n/text.ts';
import { readName } from './visitor/visitor-names.ts';

export interface VisitorCommentTarget extends VisitorCommentAnchor { linkId: string; scope: string }
interface CommentCommand { id: string; objectId: string; expectedCreatedRevision: number; text: string }
export interface VisitorCommentDraft { target: VisitorCommentTarget; text: string; command?: CommentCommand }
interface CommentReceipt { comment: VisitorNoteComment; duplicate: boolean }

const requestTimeout = 8000;
const quotaWindow = 60000;
const commentLimit = 4000;
const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });

/** Un commentaire commencé par fil : en écrire un autre n’efface pas celui qui n’a pas pu partir. Vidé, il n’a plus rien à garder. */
export function withCommentDraft(drafts: readonly VisitorCommentDraft[], target: VisitorCommentTarget, draft: VisitorCommentDraft | undefined) {
  const place = drafts.findIndex(item => sameCommentTarget(item.target, target));
  if (!draft?.text && !draft?.command) return place < 0 ? drafts : drafts.filter((_, index) => index !== place);
  return place < 0 ? [...drafts, draft] : drafts.map((item, index) => index === place ? draft : item);
}

export function sameCommentTarget(left: VisitorCommentTarget, right: VisitorCommentTarget) {
  return left.linkId === right.linkId && left.scope === right.scope && left.objectId === right.objectId
    && left.createdRevision === right.createdRevision;
}

function isComment(comment: VisitorNoteComment, target: VisitorCommentTarget) {
  return Boolean(comment && typeof comment.id === 'string' && comment.objectId === target.objectId
    && comment.createdRevision === target.createdRevision && typeof comment.authorName === 'string'
    && typeof comment.text === 'string' && Number.isFinite(Date.parse(comment.createdAt)));
}

interface ThreadRun {
  signal: AbortSignal;
  current: () => boolean;
  ready: boolean;
  reading: boolean;
  publishing: boolean;
  retryAt: number;
  retryTimer?: number;
  refresh: () => void;
  loadOlder: () => void;
  retryRead: () => void;
  confirm: (commentId: string) => void;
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
    const pages = visitorCommentPages();
    let acknowledgementTimeout: number | undefined;

    function scheduleRetry() {
      if (session.retryTimer !== undefined) return;
      session.retryTimer = window.setTimeout(() => {
        session.retryTimer = undefined;
        if (!current()) return;
        if (session.retryAt > Date.now()) { scheduleRetry(); return; }
        setLimited(false);
        void read();
      }, Math.max(1, Math.min(2147483647, session.retryAt - Date.now())));
    }

    function pause(error: VisitorRequestError) {
      const deadline = error.retryAt ?? Date.now() + quotaWindow;
      session.retryAt = Math.max(session.retryAt, deadline);
      retryUntil.current = session.retryAt;
      setLimited(true);
      scheduleRetry();
    }

    async function read() {
      if (!current() || !session.ready || session.reading || session.retryTimer !== undefined || session.retryAt > Date.now()) return;
      const step = pages.next();
      if (!step) return;
      session.reading = true;
      setReading(true);
      setReadError('');
      let completed = false;
      const query = new URLSearchParams({ objectId: target.objectId, createdRevision: String(target.createdRevision) });
      if (step.cursor !== null) query.set('cursor', step.cursor);
      try {
        const data = await visitorRequest<VisitorNoteCommentPage>(`/comments?${query}`, 'GET', undefined,
          AbortSignal.any([controller.signal, AbortSignal.timeout(requestTimeout)]), target.linkId, target.scope);
        if (!current()) return;
        if (data.createdRevision !== target.createdRevision || !Array.isArray(data.comments)
          || !data.comments.every(comment => isComment(comment, target))
          || (data.nextCursor !== null && (typeof data.nextCursor !== 'string' || data.nextCursor.length === 0))) throw new Error('Invalid comment page'); // hors traduction : erreur interne, jamais affichée
        const merged = pages.complete(step, data);
        if (merged) setPage(merged);
        completed = true;
      } catch (error) {
        if (!current()) return;
        if (error instanceof VisitorRequestError && error.status === 429) {
          pause(error);
          setReadError(t('La lecture des commentaires est temporairement limitée.'));
        } else if (error instanceof VisitorRequestError && [401, 403, 404, 409, 410].includes(error.status)) {
          retire();
        } else {
          setReadError(t('La lecture des commentaires a été interrompue.'));
        }
      } finally {
        session.reading = false;
        if (current()) {
          setReading(false);
          if (completed) void read();
        }
      }
    }

    function retire() {
      controller.abort();
      unavailable();
    }

    const refresh = () => { pages.refresh(); void read(); };
    const session: ThreadRun = { signal: controller.signal, current, ready: false, reading: false,
      publishing: false, retryAt: retryUntil.current, refresh, retryRead: () => void read(), pause, retire,
      loadOlder: () => { pages.older(); void read(); },
      confirm(commentId) { if (!pages.contains(commentId)) refresh(); },
    };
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
      session.refresh();
    });
    if (unwatch) acknowledgementTimeout = window.setTimeout(() => {
      if (current() && !session.ready) setReadError(t('Le fil de commentaires ne répond pas.'));
    }, requestTimeout);
    else setReadError(t('Le fil de commentaires ne répond pas.'));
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
    if (!text) return;
    if (text.length > commentLimit) {
      setWriteMessage(t('Ce commentaire dépasse {limit} caractères. Raccourcissez-le avant de le publier.', { limit: commentLimit.toLocaleString(locale) }));
      return;
    }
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
      if (typeof duplicate !== 'boolean' || !isComment(comment, target) || comment.text !== command.text) throw new Error('Invalid comment receipt'); // hors traduction : erreur interne, jamais affichée
      changeDraft(undefined);
      setWriteMessage(t('Commentaire publié.'));
      session.confirm(comment.id);
    } catch (error) {
      if (!session.current()) return;
      if (error instanceof VisitorRequestError && [401, 403, 404, 409, 410].includes(error.status)) {
        session.retire();
      } else {
        if (error instanceof VisitorRequestError && error.status === 429) session.pause(error);
        setWriteMessage(t('La confirmation du commentaire est en attente.'));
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
        <h2 id={heading}>{t('Commentaires du post-it')}</h2>
        <button type="button" className="button button-secondary" onClick={close}>{t('Fermer les commentaires')}</button>
      </div>
      {shown?.comments.length ? <ul className="visitor-note-comment-list">
        {[...shown.comments].reverse().map(comment => <li key={comment.id}>
          <div><strong>{readName(comment.authorName)}</strong> <time dateTime={comment.createdAt}>{dateFormat.format(new Date(comment.createdAt))}</time></div>
          <p>{comment.text}</p>
        </li>)}
      </ul> : shown && <p>{t('Aucun commentaire.')}</p>}
      {shown?.nextCursor && <button type="button" className="text-button" disabled={reading || limited}
        onClick={() => run.current?.loadOlder()}>{t('Voir les commentaires précédents')}</button>}
      {(!shown || reading) && !readError && <p role="status">{epoch ? t('Chargement des commentaires…') : t('Reconnexion au fil…')}</p>}
      {readError && <p role="alert">{readError}</p>}
      {readError && epoch && !limited && <button type="button" className="text-button" disabled={reading}
        onClick={() => subscribed ? run.current?.retryRead() : setWatchAttempt(value => value + 1)}>{t('Réessayer la lecture')}</button>}
      <form className="visitor-note-comment-form" onSubmit={submit}>
        <label>{t('Votre commentaire')}<textarea ref={input} value={text} maxLength={commentLimit} rows={3}
          readOnly={publishing || Boolean(draft?.command)}
          onChange={event => changeDraft({ target, text: event.currentTarget.value })}/></label>
        <div className="visitor-note-comment-controls">
          <button type="submit" className="button button-primary" disabled={!ready || publishing || !text.trim()}>
            {publishing ? t('Envoi…') : draft?.command ? t('Réessayer l’envoi') : t('Publier')}
          </button>
          {draft?.command && !publishing && <button type="button" className="text-button" onClick={() => {
            changeDraft({ target, text });
            setWriteMessage('');
            input.current?.focus();
          }}>{t('Abandonner l’envoi')}</button>}
        </div>
      </form>
      {writeMessage && <p role="status">{writeMessage}</p>}
    </div>
  </dialog>;
}
