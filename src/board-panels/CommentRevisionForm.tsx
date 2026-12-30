import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Comment } from '../model';
import { heldRevision, refusal } from './comment-drafts';
import type { BoardComments } from './use-board-comments';
import { t } from '../i18n/text.ts';
import { rich } from '../i18n/rich';

/** Modification ou suppression de son propre message, à la place de son texte. */
export default function CommentRevisionForm({ comment, mode, comments: { drafts, request, accept, notify, user }, close }: {
  comment: Comment;
  mode: 'edit' | 'delete';
  comments: BoardComments;
  close: () => void;
}) {
  const version = comment.version ?? 0;
  const name = `edit:${comment.id}`;
  const [kept] = useState(() => mode === 'edit' ? drafts.get(name) : undefined);
  const [text, setText] = useState(kept?.text ?? comment.text);
  const [original, setOriginal] = useState(kept?.original ?? comment.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const saved = text.trim() === comment.text;
  // Un fil déplacé, ou dont l’objet disparaît, change de version : seul un autre texte demande une relecture.
  const changed = comment.text !== original && !saved;
  const unsaved = mode === 'edit' && text !== original && !saved;
  const problem = useId();
  const path = `/boards/${encodeURIComponent(comment.boardId)}/comments/${encodeURIComponent(comment.id)}`;

  useLayoutEffect(() => {
    if (mode === 'edit') drafts.set(name, unsaved ? { text, original, mentions: [] } : undefined);
  }, [drafts, mode, name, original, text, unsaved]);

  useEffect(() => {
    const element = field.current ?? cancel.current;
    element?.focus();
    if (element instanceof HTMLTextAreaElement) element.setSelectionRange(element.value.length, element.value.length);
    return () => {
      // Un enregistrement en cours va à son terme, et `commit` dit s’il échoue.
      if (mode === 'edit' && !pending.current && drafts.get(name)) notify(t('Modification gardée en brouillon : elle revient avec « Modifier ».'));
    };
  }, []);

  useEffect(() => {
    const element = form.current;
    function hold() {
      setError(t('Enregistrez ou annulez d’abord votre modification.'));
      element?.scrollIntoView({ block: 'nearest' });
      // Au doigt, le champ ouvrirait le clavier de l’écran.
      if (!window.matchMedia('(pointer: coarse)').matches) field.current?.focus({ preventScroll: true });
    }
    element?.addEventListener(heldRevision, hold);
    return () => element?.removeEventListener(heldRevision, hold);
  }, []);

  function leave() {
    if (mode === 'edit') drafts.set(name);
    close();
  }

  async function commit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || changed || (mode === 'edit' && !text.trim())) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const signal = AbortSignal.timeout(8_000);
      const data = mode === 'edit'
        ? await request<{ comment: Comment }>(path, 'PATCH', { text: text.trim(), expectedVersion: version }, signal, { 'X-Canevif-Account': user.id })
        : await request<{ comment: Comment }>(`${path}?expectedVersion=${version}`, 'DELETE', undefined, signal, { 'X-Canevif-Account': user.id });
      accept(data.comment);
      if (form.current) leave();
      // Rouvert entre-temps, un autre formulaire a pu continuer ce texte.
      else if (mode === 'edit' && drafts.get(name)?.text === text) drafts.set(name);
    } catch (failure) {
      if (failure instanceof Error && 'details' in failure) {
        const latest = (failure.details as { comment?: Comment } | null)?.comment;
        if (latest?.id === comment.id && latest.boardId === comment.boardId) accept(latest);
      }
      const reason = refusal(failure) ?? t('Le serveur n’a pas confirmé. Réessayez.');
      if (form.current) setError(reason);
      else if (mode === 'delete') notify(reason);
      // Sans brouillon, la liaison en direct a déjà montré le texte enregistré.
      else if (drafts.get(name)) notify(t('{reason} Votre modification est gardée en brouillon.', { reason }));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function keyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      // Un texte modifié ne se perd pas d’une seule touche : le clavier passe d’abord sur « Annuler ».
      if (unsaved && document.activeElement !== cancel.current) cancel.current?.focus();
      else leave();
    } else if (event.key === 'Enter' && !event.shiftKey && !event.altKey && event.target === field.current) {
      event.preventDefault();
      if (!event.repeat) event.currentTarget.requestSubmit();
    }
  }

  return <form ref={form} className="comment-revision-form" data-unsaved={unsaved && !busy || undefined} onSubmit={commit} onKeyDown={keyDown}>
    {mode === 'edit' && changed && <p>{comment.text}</p>}
    {mode === 'edit'
      ? <label>{t('Modifier le commentaire')}<textarea ref={field} value={text} maxLength={4000} required disabled={busy} enterKeyHint="send" aria-describedby={error ? problem : undefined}
        onChange={event => { setText(event.currentTarget.value); setError(''); }}/></label>
      : <p>{t('Supprimer ce commentaire ?')}</p>}
    {changed && <p className="form-error" role="status">{rich('Ce commentaire a changé. Relisez le texte actuel. <link>Reprendre après relecture</link>', { link: text => <button className="text-button" type="button" disabled={busy}
      onClick={() => { setOriginal(comment.text); setError(''); }}>{text}</button> })}</p>}
    {error && <p id={problem} className="form-error" role="alert">{error}</p>}
    <div className="button-row">
      <button ref={cancel} className="button button-secondary" type="button" disabled={busy} onClick={leave}>{t('Annuler')}</button>
      <button className={`button ${mode === 'delete' ? 'button-danger' : 'button-primary'}`} type="submit" disabled={busy || changed || mode === 'edit' && !text.trim()}
        aria-label={mode === 'delete' ? t('Supprimer le commentaire') : t('Enregistrer le commentaire')}>{mode === 'delete' ? t('Supprimer') : t('Enregistrer')}</button>
    </div>
  </form>;
}
