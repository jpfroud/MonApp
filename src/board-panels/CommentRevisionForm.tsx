import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { ApiRequest, Comment } from '../model';

/** Modification ou suppression de son propre message, à la place de son texte. */
export default function CommentRevisionForm({ comment, mode, request, onComment, close }: {
  comment: Comment;
  mode: 'edit' | 'delete';
  request: ApiRequest;
  onComment: (comment: Comment) => void;
  close: () => void;
}) {
  const version = comment.version ?? 0;
  const [text, setText] = useState(comment.text);
  const [original, setOriginal] = useState(comment.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const pending = useRef<AbortController | null>(null);
  // Un fil déplacé, ou dont l’objet disparaît, change de version : seul un autre texte demande une relecture.
  const changed = comment.text !== original;
  const unsaved = mode === 'edit' && text !== original;
  const path = `/boards/${encodeURIComponent(comment.boardId)}/comments/${encodeURIComponent(comment.id)}`;

  useEffect(() => {
    const element = field.current ?? cancel.current;
    element?.focus();
    if (element instanceof HTMLTextAreaElement) element.setSelectionRange(element.value.length, element.value.length);
    return () => pending.current?.abort();
  }, []);

  async function commit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || changed || (mode === 'edit' && !text.trim())) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]);
      const data = mode === 'edit'
        ? await request<{ comment: Comment }>(path, 'PATCH', { text: text.trim(), expectedVersion: version }, signal)
        : await request<{ comment: Comment }>(`${path}?expectedVersion=${version}`, 'DELETE', undefined, signal);
      if (!controller.signal.aborted) { onComment(data.comment); close(); }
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

  function keyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      // Un texte modifié ne se perd pas d’une seule touche : le clavier passe d’abord sur « Annuler ».
      if (unsaved && document.activeElement !== cancel.current) cancel.current?.focus();
      else close();
    } else if (event.key === 'Enter' && !event.shiftKey && !event.altKey && event.target === field.current) {
      event.preventDefault();
      if (!event.repeat) event.currentTarget.requestSubmit();
    }
  }

  return <form className="comment-revision-form" data-unsaved={unsaved || undefined} onSubmit={commit} onKeyDown={keyDown}>
    {mode === 'edit' && changed && <p>{comment.text}</p>}
    {mode === 'edit'
      ? <label>Modifier le commentaire<textarea ref={field} value={text} maxLength={4000} required disabled={busy} enterKeyHint="send" onChange={event => setText(event.currentTarget.value)}/></label>
      : <p>Supprimer ce commentaire ?</p>}
    {changed && <p className="form-error" role="status">Ce commentaire a changé. Relisez le texte actuel. <button className="text-button" type="button" disabled={busy}
      onClick={() => { setOriginal(comment.text); setError(''); }}>Reprendre après relecture</button></p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="button-row">
      <button ref={cancel} className="button button-secondary" type="button" disabled={busy} onClick={close}>Annuler</button>
      <button className={`button ${mode === 'delete' ? 'button-danger' : 'button-primary'}`} type="submit" disabled={busy || changed || mode === 'edit' && !text.trim()}>
        {mode === 'delete' ? 'Confirmer la suppression' : 'Enregistrer le commentaire'}
      </button>
    </div>
  </form>;
}
