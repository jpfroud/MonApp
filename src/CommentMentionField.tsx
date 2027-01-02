import { foldText as searchKey } from '../server/fold-text.mjs';
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Member } from './model';
import { locale, t } from './i18n/text.ts';

export interface CommentMention {
  userId?: string;
  start: number;
  end: number;
}

interface Choice { label: string; userId?: string; detail?: string }

interface Props {
  label: string;
  placeholder: string;
  value: string;
  mentions: CommentMention[];
  members: Member[];
  allowBoard: boolean;
  readOnly: boolean;
  onChange: (value: string, mentions: CommentMention[]) => void;
}

const textLimit = 4000;
const listGap = 4;
const windowEdge = 8;

function adjustedMarks(before: string, after: string, marks: CommentMention[]) {
  if (!marks.length || before === after) return marks;
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (beforeEnd > start && afterEnd > start && before[beforeEnd - 1] === after[afterEnd - 1]) {
    beforeEnd--;
    afterEnd--;
  }
  const shift = afterEnd - beforeEnd;
  return marks.flatMap(mark => mark.end <= start ? [mark]
    : mark.start >= beforeEnd ? [{ ...mark, start: mark.start + shift, end: mark.end + shift }] : []);
}

/** Écritures sans espaces : « 请@王芳看一下 » mentionne une personne au milieu d’une phrase. */
const unspaced = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]/u;

function mentionAt(value: string, cursor: number, marks: CommentMention[]) {
  if (cursor <= 0) return null;
  const start = value.lastIndexOf('@', cursor - 1);
  // Une lettre ou un chiffre juste avant : c’est une adresse, pas une mention.
  if (start < 0 || (start > 0 && /[\p{L}\p{N}\p{M}._%+\-@/]/u.test(value[start - 1]) && !unspaced.test(value[start - 1]))) return null;
  if (marks.some(mark => mark.start === start)) return null;
  const query = value.slice(start + 1, cursor);
  if (query.length > 80 || !/^[\p{L}\p{M}\p{N} ._’'-]*$/u.test(query)) return null;
  // La fin d’un nom déjà écrit part avec lui. Sans espaces entre les mots, ce qui suit est la phrase.
  const following = value.slice(cursor);
  const remaining = unspaced.test(following[0] ?? '') ? 0 : /^[\p{L}\p{M}\p{N}_’'-]*/u.exec(following)?.[0].length ?? 0;
  return { start, end: cursor + remaining, query: searchKey(query.trim()) };
}

export default function CommentMentionField({ label, placeholder, value, mentions, members, allowBoard, readOnly, onChange }: Props) {
  const editor = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const activeOption = useRef<HTMLLIElement>(null);
  const pendingCursor = useRef<number | undefined>(undefined);
  const listId = useId();
  const [cursor, setCursor] = useState(0);
  const [focused, setFocused] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [selected, setSelected] = useState(0);
  const activeTag = focused && !dismissed ? mentionAt(value, cursor, mentions) : null;
  const matchingMembers = activeTag ? members.filter(member => searchKey(member.name).includes(activeTag.query)) : [];
  const nameCounts = new Map<string, number>();
  for (const member of matchingMembers) {
    const name = searchKey(member.name);
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  const choices: Choice[] = activeTag ? [
    ...(allowBoard ? [{ label: t('tableau') }] : []),
    ...matchingMembers.map(member => ({ label: member.name, userId: member.userId,
      detail: (nameCounts.get(searchKey(member.name)) ?? 0) > 1 ? member.email || t('Compte {id}', { id: member.userId.slice(0, 6) }) : undefined,
    })),
  ].filter(choice => searchKey(choice.label).includes(activeTag.query)).slice(0, 8) : [];
  const open = choices.length > 0;
  const index = Math.min(selected, choices.length - 1);

  useLayoutEffect(() => {
    if (pendingCursor.current === undefined || !editor.current) return;
    editor.current.setSelectionRange(pendingCursor.current, pendingCursor.current);
    pendingCursor.current = undefined;
  }, [value]);

  useLayoutEffect(() => { activeOption.current?.scrollIntoView({ block: 'nearest' }); }, [open, index, activeTag?.query]);

  // La liste sort du volet ou de la carte, qui la couperaient, et suit le champ : au-dessus, ou au-dessous si la place manque.
  useLayoutEffect(() => {
    if (!open) return;
    let frame = 0;
    const follow = () => {
      frame = requestAnimationFrame(follow);
      if (!editor.current || !list.current) return;
      const field = editor.current.getBoundingClientRect();
      const { offsetHeight: height, style } = list.current;
      const above = field.top - height - listGap;
      const top = above >= windowEdge ? above : Math.min(field.bottom + listGap, window.innerHeight - height - windowEdge);
      Object.assign(style, { left: `${field.left}px`, top: `${top}px`, width: `${field.width}px` });
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [open]);

  function choose(choice: Choice) {
    if (!activeTag || readOnly) return;
    const token = `@${choice.label}`;
    const selectionEnd = editor.current?.selectionEnd ?? activeTag.end;
    const next = `${value.slice(0, activeTag.start)}${token} ${value.slice(Math.max(activeTag.end, selectionEnd))}`;
    if (next.length > textLimit) return;
    const end = activeTag.start + token.length;
    pendingCursor.current = end + 1;
    setCursor(end + 1);
    setDismissed(true);
    onChange(next, [...adjustedMarks(value, next, mentions), { userId: choice.userId, start: activeTag.start, end }]);
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!open || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') { event.preventDefault(); setDismissed(true); }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setSelected((index + (event.key === 'ArrowDown' ? 1 : choices.length - 1)) % choices.length);
    }
    if (event.key === 'Enter') { event.preventDefault(); choose(choices[index]); }
  }

  return <div className="comment-mention-field">
    <label><span className="sr-only">{label}</span><textarea
      ref={editor} placeholder={placeholder} rows={2} maxLength={textLimit} value={value} readOnly={readOnly} enterKeyHint="send"
      aria-autocomplete="list" aria-controls={open ? listId : undefined} aria-activedescendant={open ? `${listId}-${index}` : undefined}
      onFocus={event => { setFocused(true); setDismissed(false); setCursor(event.currentTarget.selectionStart); }}
      onBlur={() => setFocused(false)} onSelect={event => setCursor(event.currentTarget.selectionStart)} onKeyDown={keyDown}
      onChange={event => {
        const next = event.currentTarget.value;
        setCursor(event.currentTarget.selectionStart);
        setDismissed(false);
        setSelected(0);
        onChange(next, adjustedMarks(value, next, mentions));
      }}
    /></label>
    {open && createPortal(<ul id={listId} ref={list} className="comment-mention-options" role="listbox" aria-label={t('Suggestions de mention')}>
      {choices.map((choice, option) => <li id={`${listId}-${option}`} key={choice.userId ?? 'board'} role="option" aria-selected={option === index} ref={option === index ? activeOption : undefined}
        onPointerDown={event => event.preventDefault()} onClick={() => choose(choice)}>
        {choice.userId ? <>{choice.label}{choice.detail && <span>{choice.detail}</span>}</> : <><strong>{t('@tableau')}</strong> <span>{t('Tous les membres')}</span></>}
      </li>)}
    </ul>, document.body)}
  </div>;
}
