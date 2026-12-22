import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import CommentMentionField, { type CommentMention } from '../CommentMentionField';
import type { Member } from '../model';

export interface CommentDraft {
  text: string;
  mentions: CommentMention[];
}
/** Textes commencés, gardés en mémoire tant que le tableau est ouvert. */
export type CommentDrafts = Map<string, CommentDraft>;

/** Champ d’un commentaire : Entrée envoie, Maj+Entrée va à la ligne. */
export default function CommentForm({ name, drafts, label, placeholder, members, allowBoard, focus, hint, send }: {
  /** Clé du brouillon : un fil, ou le nouveau commentaire. */
  name: string;
  drafts: CommentDrafts;
  label: string;
  placeholder: string;
  members: Member[];
  /** `@tableau` prévient tous les membres. */
  allowBoard: boolean;
  /** Place le curseur dans le champ, à l’ouverture puis à chaque nouvelle valeur. */
  focus?: object | boolean;
  hint?: ReactNode;
  send: (draft: CommentDraft) => Promise<void>;
}) {
  const [{ text, mentions }, setDraft] = useState<CommentDraft>(() => drafts.get(name) ?? { text: '', mentions: [] });
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const field = () => form.current?.querySelector('textarea');

  useEffect(() => {
    const element = focus && field();
    // Les flèches de la carte gardent le clavier d’un fil au suivant.
    if (!element || element.closest('.comment-card')?.querySelector('.comment-card__steps')?.contains(document.activeElement)) return;
    element.focus({ preventScroll: true });
    element.setSelectionRange(element.value.length, element.value.length);
  }, [focus]);

  function change(next: CommentDraft) {
    if (next.text) drafts.set(name, next);
    else drafts.delete(name);
    setDraft(next);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || working) return;
    const available = new Set(members.map(member => member.userId));
    const valid = mentions.filter(mark => mark.userId ? available.has(mark.userId) : allowBoard);
    if (valid.length !== mentions.length) {
      change({ text, mentions: valid });
      setError('Les destinataires d’une mention ont changé. Relisez le commentaire avant de l’envoyer.');
      return;
    }
    setWorking(true);
    setError('');
    try {
      await send({ text: text.trim(), mentions });
      change({ text: '', mentions: [] });
      const { activeElement } = document;
      if (activeElement === document.body || form.current?.contains(activeElement)) field()?.focus({ preventScroll: true });
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Le commentaire n’a pas pu être envoyé.'); }
    finally { setWorking(false); }
  }

  function sendWithEnter(event: KeyboardEvent<HTMLFormElement>) {
    // `keyCode` 229 : Safari termine la composition d’un mot avant d’annoncer la touche.
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229
      || !(event.target instanceof HTMLTextAreaElement)) return;
    event.preventDefault();
    if (!event.repeat) event.currentTarget.requestSubmit();
  }

  return <form className="comment-form" ref={form} onSubmit={submit} onKeyDown={sendWithEnter}>
    <CommentMentionField label={label} placeholder={placeholder} value={text} mentions={mentions} members={members} allowBoard={allowBoard} readOnly={working}
      onChange={(next, marks) => change({ text: next, mentions: marks })}/>
    <div className="comment-form__actions">
      {hint && <span>{hint}</span>}
      <button className="button button-primary" disabled={!text.trim() || working}>Envoyer</button>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
  </form>;
}
