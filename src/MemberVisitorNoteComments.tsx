import { useEffect, useRef, useState } from 'react';
import { mergeVisitorCommentHead, mergeVisitorCommentOlder, type VisitorNoteCommentPage } from './visitor-board-api';
import './room-chat.css';

const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const unavailable = 'Le fil de cette note n’est plus disponible.';

export default function MemberVisitorNoteComments({ boardId, accountId, objectId, connection }: {
  boardId: string; accountId: string; objectId: string; connection: WebSocket | null;
}) {
  const [pageByConnection, setPage] = useState<{ connection: WebSocket; page: VisitorNoteCommentPage }>();
  const page = pageByConnection?.connection === connection ? pageByConnection?.page : undefined;
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState('');
  const next = useRef<() => void>(() => {});
  const firstSocket = useRef<WebSocket | null>(null);
  const pinnedGeneration = useRef<number | undefined>(undefined);

  useEffect(() => {
    setPage(undefined);
    setFailure('');
    setLoading(true);
    if (!connection) return;
    const socket = connection;
    if (firstSocket.current && firstSocket.current !== connection && pinnedGeneration.current === undefined) {
      setLoading(false);
      setFailure(unavailable);
      return;
    }
    firstSocket.current = connection;
    const lifetime = new AbortController();
    const watchId = crypto.randomUUID();
    let active = true;
    let createdRevision = pinnedGeneration.current;
    let cursor: string | null = null;
    let currentPage: VisitorNoteCommentPage | null = null;
    let ready = false;
    let reading = false;
    let refreshPending = false;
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
      setFailure(message);
      setLoading(false);
    }

    function subscribe(revision: number) {
      if (socket.readyState !== WebSocket.OPEN) return;
      send({ type: 'visitor-comments-watch', watchId, objectId, createdRevision: revision });
      awaitingWatch = window.setTimeout(() => clear('La connexion du fil est indisponible.'), 8000);
    }

    async function read(older = false) {
      if (!active || retryTimer !== undefined || (createdRevision !== undefined && !ready)) return;
      if (reading) { if (!older) refreshPending = true; return; }
      if (older && !cursor) return;
      const query = new URLSearchParams({ objectId });
      if (createdRevision !== undefined) query.set('createdRevision', String(createdRevision));
      if (older && cursor) query.set('cursor', cursor);
      reading = true;
      setLoading(true);
      setFailure('');
      try {
        const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}/visitor-comments?${query}`, {
          credentials: 'same-origin', cache: 'no-store', headers: { 'X-MonApp-Account': accountId },
          signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(8000)]),
        });
        if (!active) return;
        if ([401, 403, 404, 409].includes(response.status)) { clear(unavailable); return; }
        if (response.status === 429) {
          const value = response.headers.get('Retry-After');
          const date = value && /^\d+$/u.test(value) ? Date.now() + Number(value) * 1000 : Date.parse(value ?? '');
          const delay = Number.isFinite(date) ? Math.min(2147483647, Math.max(0, date - Date.now())) : 60000;
          setFailure('La lecture du fil reprendra dans un instant.');
          retryTimer = window.setTimeout(() => {
            retryTimer = undefined;
            const resumeOlder = older && !refreshPending;
            refreshPending = false;
            void read(resumeOlder);
          }, delay);
          return;
        }
        if (!response.ok) throw new Error('Comment page unavailable');
        const result = await response.json() as VisitorNoteCommentPage;
        if (!active) return;
        if (!Number.isSafeInteger(result.createdRevision) || !Array.isArray(result.comments)
          || (createdRevision !== undefined && result.createdRevision !== createdRevision)) { clear(unavailable); return; }
        if (createdRevision === undefined) {
          // Resolve the current incarnation once, then read the page after the exact watch is acknowledged.
          createdRevision = result.createdRevision;
          pinnedGeneration.current = createdRevision;
          subscribe(createdRevision);
          return;
        }
        const merged = older ? mergeVisitorCommentOlder(currentPage, result) : mergeVisitorCommentHead(currentPage, result);
        currentPage = merged;
        cursor = merged.nextCursor;
        setPage({ connection: socket, page: merged });
      } catch {
        if (active) setFailure('Le fil n’a pas pu être chargé.');
      } finally {
        reading = false;
        if (active && (ready || createdRevision === undefined)) setLoading(false);
        if (active && refreshPending && retryTimer === undefined) {
          refreshPending = false;
          void read();
        }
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
        void read();
      } else if (message.type === 'visitor-comments-changed' && ready) {
        if (retryTimer !== undefined) refreshPending = true;
        else void read();
      }
    }

    next.current = () => void read(true);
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
      next.current = () => {};
    };
  }, [accountId, boardId, connection, objectId]);

  if (!connection) return <p role="status">Reconnexion au fil…</p>;
  return <section aria-label="Fil des invités" aria-busy={loading}>
    {failure && <p className="form-error" role="alert">{failure}</p>}
    {!page && loading && <p role="status">Chargement des commentaires…</p>}
    {page?.comments.length === 0 && <p className="dialog-subtitle">Aucun commentaire invité.</p>}
    {Boolean(page?.comments.length) && <ul className="room-chat-messages">
      {page?.comments.map(comment => <li key={comment.id} className="room-chat-message">
        <div><strong>{comment.authorName}</strong> <time dateTime={comment.createdAt}>{dateFormat.format(new Date(comment.createdAt))}</time></div>
        <p>{comment.text}</p>
      </li>)}
    </ul>}
    {page?.nextCursor && <button className="button button-secondary" type="button" disabled={loading} onClick={() => next.current()}>
      Afficher les commentaires précédents
    </button>}
  </section>;
}
