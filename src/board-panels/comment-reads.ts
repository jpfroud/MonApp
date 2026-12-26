import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import type { Comment } from '../model';
import { commentThreads, threadMessages, type CommentThread } from './comment-threads.ts';

/** Lecture des fils, par compte et par tableau, dans ce navigateur : le serveur ne la garde pas. */
type Reads = {
  /** Dernier message présent à la première ouverture : ce qui précède compte comme lu. */
  since: string;
  read: Record<string, string>;
  /** Fils remis « non lus » à la main. */
  unread: string[];
};

const storageKey = (accountId: string, boardId: string) => `canevif:comment-reads:${accountId}:${boardId}`;
const later = (a: string, b: string) => a > b ? a : b;
const lastDate = (comments: readonly Comment[]) => comments.reduce((last, { createdAt }) => later(last, createdAt), '');

function stored(key: string): Reads | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Reads> | null;
    if (typeof value?.since !== 'string' || !value.read || typeof value.read !== 'object' || !Array.isArray(value.unread)) return;
    return { since: value.since, read: Object.fromEntries(Object.entries(value.read).filter(([, date]) => typeof date === 'string')),
      unread: value.unread.filter(id => typeof id === 'string') };
  } catch { return undefined; }
}

function store(key: string, reads: Reads) {
  try { localStorage.setItem(key, JSON.stringify(reads)); } catch { /* Le repère vaut pour cet onglet seulement. */ }
}

/** Un message d’une autre personne, plus récent que la dernière lecture, rend le fil « non lu ». */
export function isUnread(thread: CommentThread, reads: Reads, userId: string) {
  const { id, resolved } = thread.root;
  if (resolved) return false;
  const seen = reads.read[id] ?? reads.since;
  return reads.unread.includes(id) || threadMessages(thread).some(message => message.userId !== userId && message.createdAt > seen);
}

export function markedRead(reads: Reads, thread: CommentThread): Reads {
  const { id } = thread.root;
  const last = lastDate([thread.root, ...thread.replies]);
  if (reads.read[id] === last && !reads.unread.includes(id)) return reads;
  return { ...reads, read: { ...reads.read, [id]: last }, unread: reads.unread.filter(entry => entry !== id) };
}

export const markedUnread = (reads: Reads, id: string): Reads => reads.unread.includes(id) ? reads : { ...reads, unread: [...reads.unread, id] };

/** `loaded` : les commentaires du tableau sont arrivés ; avant, leur absence ne dit rien. */
export function useCommentReads(accountId: string, boardId: string, comments: readonly Comment[], loaded: boolean) {
  const key = storageKey(accountId, boardId);
  const [reads, setReads] = useState(() => stored(key));
  useLayoutEffect(() => {
    if (!loaded) return;
    setReads(current => {
      const ids = new Set(comments.map(({ id }) => id));
      // Un fil supprimé n’a plus de repère à garder.
      const next = current ? { ...current, read: Object.fromEntries(Object.entries(current.read).filter(([id]) => ids.has(id))), unread: current.unread.filter(id => ids.has(id)) }
        : { since: lastDate(comments), read: {}, unread: [] };
      store(key, next);
      return next;
    });
  }, [key, loaded]);
  const change = useCallback((next: (current: Reads) => Reads) => setReads(current => {
    if (!current) return current;
    // Un autre onglet a pu lire des fils entre-temps : partir de ce qui est enregistré garde ses repères.
    const latest = stored(key) ?? current;
    const changed = next(latest);
    if (changed !== latest) store(key, changed);
    return changed;
  }), [key]);
  const unread = useMemo(() => new Set((reads ? commentThreads(comments) : []).filter(thread => reads && isUnread(thread, reads, accountId)).map(({ root }) => root.id)),
    [accountId, comments, reads]);
  const read = useCallback((thread: CommentThread) => change(current => markedRead(current, thread)), [change]);
  const forget = useCallback((id: string) => change(current => markedUnread(current, id)), [change]);
  return { unread, read, forget };
}
