import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import CommentMentionField from '../CommentMentionField';
import type { Member } from '../model';
import { newComment, ReturnedToAuthor, unconfirmed, type CommentDraft } from './comment-drafts';
import type { BoardComments } from './use-board-comments';
import { t } from '../i18n/text.ts';

const nothing: CommentDraft = { text: '', mentions: [] };

/** Champ d’un commentaire : Entrée envoie, Maj+Entrée va à la ligne. */
export default function CommentForm({ name, comments, label, placeholder, members, focus, hint, send }: {
  /** Clé du brouillon : un fil, ou le nouveau commentaire. */
  name: string;
  comments: BoardComments;
  label: string;
  placeholder: string;
  members: Member[];
  /** Place le curseur dans le champ, à l’ouverture puis à chaque nouvelle valeur. */
  focus?: object | boolean;
  hint?: ReactNode;
  send: (draft: CommentDraft) => Promise<void>;
}) {
  const { drafts, notify, canEdit: allowBoard } = comments;
  const draft = useSyncExternalStore(drafts.subscribe, () => drafts.get(name)) ?? nothing;
  /** Texte parti. Une réponse laisse le champ ouvert à la suite ; la bulle d’un nouveau commentaire, qui va se fermer, le montre jusqu’à la réponse. */
  const [sent, setSent] = useState<CommentDraft>();
  /** Entrée pendant cet envoi : le commentaire suivant part à son tour. */
  const next = useRef(false);
  const shown = name === newComment ? sent : undefined;
  const { text, mentions } = shown ?? draft;
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const field = () => form.current?.querySelector('textarea');
  const problem = error || (!sent && draft.attempt?.text === text.trim() ? unconfirmed : '');

  useEffect(() => drafts.resume(name), [drafts, name]);

  useEffect(() => {
    const element = focus && field();
    // Les flèches de la carte gardent le clavier d’un fil au suivant.
    if (!element || element.closest('.comment-card')?.querySelector('.comment-card__steps')?.contains(document.activeElement)) return;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, [focus]);

  useEffect(() => {
    if (sent || !next.current) return;
    next.current = false;
    form.current?.requestSubmit();
  }, [sent]);

  function change(changed: Pick<CommentDraft, 'text' | 'mentions'>) {
    next.current = false;
    drafts.set(name, { ...draft, ...changed });
    setError('');
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    if (sent) { next.current = true; return; }
    const available = new Set(members.map(member => member.userId));
    const valid = mentions.filter(mark => mark.userId ? available.has(mark.userId) : allowBoard);
    if (valid.length !== mentions.length) {
      change({ text, mentions: valid });
      setError(t('Les destinataires d’une mention ont changé. Relisez le commentaire avant de l’envoyer.'));
      return;
    }
    setSent(draft);
    setError('');
    try {
      await send(draft);
      const { activeElement } = document;
      if (activeElement === document.body || form.current?.contains(activeElement)) field()?.focus({ preventScroll: true });
    } catch (failure) {
      next.current = false;
      if (failure instanceof ReturnedToAuthor) return;
      const reason = failure instanceof Error ? failure.message : t('Le commentaire n’a pas pu être envoyé.');
      if (form.current && drafts.get(name)?.text === text) setError(reason);
      else notify(t('{reason} Le texte est gardé en brouillon.', { reason }));
    } finally { setSent(undefined); }
  }

  function sendWithEnter(event: KeyboardEvent<HTMLFormElement>) {
    // `keyCode` 229 : Safari termine la composition d’un mot avant d’annoncer la touche.
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229
      || !(event.target instanceof HTMLTextAreaElement)) return;
    event.preventDefault();
    if (!event.repeat) event.currentTarget.requestSubmit();
  }

  return <form className="comment-form" ref={form} onSubmit={submit} onKeyDown={sendWithEnter}>
    <CommentMentionField label={label} placeholder={placeholder} value={text} mentions={mentions} members={members} allowBoard={allowBoard} readOnly={Boolean(shown)}
      onChange={(written, marks) => change({ text: written, mentions: marks })}/>
    <div className="comment-form__actions">
      {hint && <span>{hint}</span>}
      <button className="button button-primary" disabled={!text.trim() || Boolean(sent)}>{t('Envoyer')}</button>
    </div>
    {problem && <p className="form-error" role="alert">{problem}</p>}
  </form>;
}
