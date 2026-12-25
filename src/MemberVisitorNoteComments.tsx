import { useEffect, useRef, useState } from 'react';
import type { VisitorNoteCommentPage } from './visitor-board-api';
import { visitorCommentPages } from './visitor-comment-pages';
import './room-chat.css';
import { locale, t } from './i18n/text.ts';
import { readName } from './visitor/visitor-names.ts';

const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
const unavailable = t('Le fil de cette note n’est plus disponible.');

export default function MemberVisitorNoteComments({ boardId, accountId, objectId, connection }: {
  boardId: string; accountId: string; objectId: string; connection: WebSocket | null;
}) {
  const [pageByConnection, setPage] = useState<{ connection: WebSocket; page: VisitorNoteCommentPage }>();
  const page = pageByConnection?.connection === connection ? pageByConnection?.page : undefined;
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<{ message: string; retry?: true } | null>(null);
  const controls = useRef<{ older: () => void; retry: () => void } | null>(null);
  const firstSocket = useRef<WebSocket | null>(null);
  const pinnedGeneration = useRef<number | undefined>(undefined);
  const retryUntil = useRef(0);

  useEffect(() => {
    setPage(undefined);
    setFailure(null);
    setLoading(true);
    if (!connection) return;
    const socket = connection;
    if (firstSocket.current && firstSocket.current !== connection && pinnedGeneration.current === undefined) {
      setLoading(false);
      setFailure({ message: unavailable });
      return;
    }
    firstSocket.current = connection;
    const lifetime = new AbortController();
    const watchId = crypto.randomUUID();
    let active = true;
    let createdRevision = pinnedGeneration.current;
    const pages = visitorCommentPages();
    let ready = false;
    let reading = false;
    let retryTimer: number | undefined;
    let awaitingWatch: number | undefined;

    function send(message: object) {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    }

    function clear(message: string) {
      active = false;
      lifetime.abort();
      window.clearTimeout(retryTimer);
      window.clearTimeout(awaitingWatch);
      setPage(undefined);
      setFailure({ message });
      setLoading(false);
    }

    function subscribe(revision: number) {
      if (socket.readyState !== WebSocket.OPEN) return;
      send({ type: 'visitor-comments-watch', watchId, objectId, createdRevision: revision });
      awaitingWatch = window.setTimeout(() => clear(t('La connexion du fil est indisponible.')), 8000);
    }

    function scheduleRetry() {
      if (retryTimer !== undefined) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = undefined;
        if (active) void read();
      }, Math.max(1, Math.min(2147483647, retryUntil.current - Date.now())));
    }

    async function read() {
      if (!active || reading || retryTimer !== undefined || (createdRevision !== undefined && !ready)) return;
      const step = createdRevision === undefined ? undefined : pages.next();
      if (createdRevision !== undefined && !step) return;
      if (retryUntil.current > Date.now()) { scheduleRetry(); return; }
      const query = new URLSearchParams({ objectId });
      if (createdRevision !== undefined) query.set('createdRevision', String(createdRevision));
      if (step?.cursor) query.set('cursor', step.cursor);
      reading = true;
      setLoading(true);
      setFailure(null);
      let completed = false;
      try {
        const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}/visitor-comments?${query}`, {
          credentials: 'same-origin', cache: 'no-store', headers: { 'X-Canevif-Account': accountId },
          signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(8000)]),
        });
        if (!active) return;
        if ([401, 403, 404, 409].includes(response.status)) { clear(unavailable); return; }
        if (response.status === 429) {
          const value = response.headers.get('Retry-After');
          const date = value && /^\d+$/u.test(value) ? Date.now() + Number(value) * 1000 : Date.parse(value ?? '');
          retryUntil.current = Number.isFinite(date) ? date : Date.now() + 60000;
          setFailure({ message: t('La lecture du fil reprendra dans un instant.') });
          scheduleRetry();
          return;
        }
        if (!response.ok) throw new Error('Comment page unavailable'); // hors traduction : erreur interne, jamais affichée
        const result = await response.json() as VisitorNoteCommentPage;
        if (!active) return;
        if (!Number.isSafeInteger(result.createdRevision) || !Array.isArray(result.comments)
          || (createdRevision !== undefined && result.createdRevision !== createdRevision)
          || (result.nextCursor !== null && (typeof result.nextCursor !== 'string' || result.nextCursor.length === 0))) {
          clear(unavailable);
          return;
        }
        if (!step) {
          // Resolve the current incarnation once, then read the page after the exact watch is acknowledged.
          createdRevision = result.createdRevision;
          pinnedGeneration.current = createdRevision;
          subscribe(createdRevision);
          return;
        }
        const merged = pages.complete(step, result);
        if (merged) setPage({ connection: socket, page: merged });
        completed = true;
      } catch {
        if (active) setFailure({ message: t('Le fil n’a pas pu être chargé.'), retry: true });
      } finally {
        reading = false;
        if (active && (ready || createdRevision === undefined)) setLoading(false);
        if (active && completed) void read();
      }
    }

    function receive(event: MessageEvent) {
      if (!active || typeof event.data !== 'string') return;
      let message: { type?: string; watchId?: string };
      try { message = JSON.parse(event.data); } catch { return; }
      if (message?.watchId !== watchId) return;
      if (message.type === 'visitor-comments-unavailable') { clear(unavailable); return; }
      if (message.type === 'visitor-comments-ready' && !ready && createdRevision !== undefined) {
        window.clearTimeout(awaitingWatch);
        ready = true;
        pages.refresh();
        void read();
      } else if (message.type === 'visitor-comments-changed' && ready) {
        pages.refresh();
        void read();
      }
    }

    controls.current = {
      older() { pages.older(); void read(); },
      retry() { void read(); },
    };
    socket.addEventListener('message', receive);
    if (createdRevision === undefined) void read();
    else subscribe(createdRevision);
    return () => {
      active = false;
      lifetime.abort();
      window.clearTimeout(retryTimer);
      window.clearTimeout(awaitingWatch);
      if (createdRevision !== undefined) send({ type: 'visitor-comments-unwatch', watchId });
      socket.removeEventListener('message', receive);
      controls.current = null;
    };
  }, [accountId, boardId, connection, objectId]);

  if (!connection) return <p role="status">{t('Reconnexion au fil…')}</p>;
  return <section aria-label={t('Fil des invités')} aria-busy={loading}>
    {failure && <p className="form-error" role="alert">{failure.message}</p>}
    {failure?.retry && <button className="button button-secondary" type="button" disabled={loading}
      onClick={() => controls.current?.retry()}>{t('Réessayer la lecture')}</button>}
    {!page && loading && <p role="status">{t('Chargement des commentaires…')}</p>}
    {page?.comments.length === 0 && <p className="dialog-subtitle">{t('Aucun commentaire invité.')}</p>}
    {Boolean(page?.comments.length) && <ul className="room-chat-messages">
      {page?.comments.map(comment => <li key={comment.id} className="room-chat-message">
        <div><strong>{readName(comment.authorName)}</strong> <time dateTime={comment.createdAt}>{dateFormat.format(new Date(comment.createdAt))}</time></div>
        <p>{comment.text}</p>
      </li>)}
    </ul>}
    {page?.nextCursor && <button className="button button-secondary" type="button" disabled={loading}
      onClick={() => controls.current?.older()}>
      {t('Afficher les commentaires précédents')}
    </button>}
  </section>;
}
