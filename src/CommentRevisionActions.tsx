import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ApiRequest, Comment } from './model';

export default function CommentRevisionActions({ comment, request, onComment }: {
  comment: Comment;
  request: ApiRequest;
  onComment: (comment: Comment) => void;
}) {
  const [mode, setMode] = useState<'edit' | 'delete' | null>(null);
  const [expected, setExpected] = useState(0);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editing = useRef<HTMLTextAreaElement>(null);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const pending = useRef<AbortController | null>(null);
  const version = comment.version ?? 0;
  const changed = mode !== null && expected !== version;
  const path = `/boards/${encodeURIComponent(comment.boardId)}/comments/${encodeURIComponent(comment.id)}`;

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (mode === 'edit') editing.current?.focus();
    else if (mode === 'delete') cancelDelete.current?.focus();
    else if (!busy && trigger.current?.isConnected) trigger.current.focus({ preventScroll: true });
  }, [busy, mode]);

  function start(next: 'edit' | 'delete', button: HTMLButtonElement) {
    if (mode) return;
    trigger.current = button;
    setExpected(version);
    setText(next === 'edit' ? comment.text : '');
    setError('');
    setMode(next);
  }

  function cancel() { setMode(null); setText(''); setError(''); }

  async function commit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mode || pending.current || changed || (mode === 'edit' && !text.trim())) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
      const data = mode === 'edit'
        ? await request<{ comment: Comment }>(path, 'PATCH', { text: text.trim(), expectedVersion: expected }, signal)
        : await request<{ comment: Comment }>(`${path}?expectedVersion=${expected}`, 'DELETE', undefined, signal);
      if (!controller.signal.aborted) { onComment(data.comment); cancel(); }
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (failure instanceof Error && 'details' in failure) {
          const latest = (failure.details as { comment?: Comment } | null)?.comment;
          if (latest?.id === comment.id && latest.boardId === comment.boardId) onComment(latest);
        }
        setError(failure instanceof Error ? failure.message : 'Le commentaire est indisponible.');
      }
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <div className="comment-revision">
    <div className="thread-actions">
      <button className="text-button" type="button" disabled={!!mode} onClick={event => start('edit', event.currentTarget)}>Modifier</button>
      <button className="text-button" type="button" disabled={!!mode} onClick={event => start('delete', event.currentTarget)}>Supprimer</button>
    </div>
    {mode && <form className="comment-revision-form" onSubmit={commit}>
      {mode === 'edit'
        ? <label>Modifier le commentaire<textarea ref={editing} value={text} maxLength={4000} required disabled={busy} onChange={event => setText(event.currentTarget.value)}/></label>
        : <p>Supprimer ce commentaire ?</p>}
      {changed && <p className="form-error" role="status">Ce commentaire a changé. Relisez le texte actuel. <button className="text-button" type="button" disabled={busy} onClick={() => { setExpected(version); setError(''); }}>Reprendre après relecture</button></p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="button-row">
        <button ref={mode === 'delete' ? cancelDelete : undefined} className="button button-secondary" type="button" disabled={busy} onClick={cancel}>Annuler</button>
        <button className={`button ${mode === 'delete' ? 'button-danger' : 'button-primary'}`} type="submit" disabled={busy || changed || mode === 'edit' && !text.trim()}>
          {mode === 'delete' ? 'Confirmer la suppression' : 'Enregistrer le commentaire'}
        </button>
      </div>
    </form>}
  </div>;
}
