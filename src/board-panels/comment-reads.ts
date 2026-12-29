import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { Comment } from '../model';
import { commentThreads, threadMessages, type CommentThread } from './comment-threads.ts';

/** Lecture des fils, par compte et par tableau, dans ce navigateur : le serveur ne la garde pas. */
type Reads = {
  /** Dernier message présent à la première ouverture : ce qui précède compte comme lu. */
  since: string;
  read: Record<string, string>;
  /** Fils remis « non lus » à la main. */
  unread: string[];
  /** La lecture des fils résolus se suit aussi. Absent d’un repère d’avant la 1.0.6. */
  resolved?: true;
};

const storageKey = (accountId: string, boardId: string) => `canevif:comment-reads:${accountId}:${boardId}`;
const later = (a: string, b: string) => a > b ? a : b;
const lastDate = (comments: readonly Comment[]) => comments.reduce((last, { createdAt }) => later(last, createdAt), '');

function stored(key: string): Reads | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Reads> | null;
    if (typeof value?.since !== 'string' || !value.read || typeof value.read !== 'object' || !Array.isArray(value.unread)) return;
    return { since: value.since, read: Object.fromEntries(Object.entries(value.read).filter(([, date]) => typeof date === 'string')),
      unread: value.unread.filter(id => typeof id === 'string'), ...(value.resolved === true && { resolved: true as const }) };
  } catch { return undefined; }
}

function store(key: string, reads: Reads) {
  try { localStorage.setItem(key, JSON.stringify(reads)); } catch { /* Le repère vaut pour cet onglet seulement. */ }
}

/** Un message d’une autre personne, plus récent que la dernière lecture, rend le fil « non lu ». */
export function isUnread(thread: CommentThread, reads: Reads, userId: string) {
  const { id } = thread.root;
  // Un fil résolu garde ce repère : une réponse écrite après sa résolution n’a pas d’autre signal.
  const seen = reads.read[id] ?? reads.since;
  return reads.unread.includes(id) || threadMessages(thread).some(message => message.userId !== userId && message.createdAt > seen);
}

/** Ses propres messages n’avancent pas la lecture : une réponse écrite juste avant peut arriver après. */
export function markedRead(reads: Reads, thread: CommentThread, userId: string): Reads {
  const { id } = thread.root;
  const last = later(reads.read[id] ?? '', lastDate([thread.root, ...thread.replies].filter(message => message.userId !== userId)));
  if (reads.read[id] === last && !reads.unread.includes(id)) return reads;
  return { ...reads, read: { ...reads.read, [id]: last }, unread: reads.unread.filter(entry => entry !== id) };
}

export const markedUnread = (reads: Reads, id: string): Reads => reads.unread.includes(id) ? reads : { ...reads, unread: [...reads.unread, id] };

/** Avant, un fil résolu ne se disait jamais « non lu » : à la reprise de ces repères, ce qu’il contient déjà compte comme lu. Une seule fois. */
export function withResolvedReads(reads: Reads, comments: readonly Comment[], userId: string): Reads {
  if (reads.resolved) return reads;
  return { ...commentThreads(comments).reduce((next, thread) => thread.root.resolved && !next.unread.includes(thread.root.id) ? markedRead(next, thread, userId) : next, reads), resolved: true };
}

/** Un onglet resté sur la version d’avant récrit ces repères sans dire que les fils résolus y sont suivis : ce qu’on en savait reste. */
function received(current: Reads, kept: Reads | undefined): Reads {
  if (!kept) return current;
  if (kept.resolved || !current.resolved) return kept;
  return { ...kept, read: Object.fromEntries([...new Set([...Object.keys(current.read), ...Object.keys(kept.read)])].map(id => [id, later(current.read[id] ?? '', kept.read[id] ?? '')])), resolved: true };
}

/** `loaded` : les commentaires du tableau sont arrivés ; avant, leur absence ne dit rien. */
export function useCommentReads(accountId: string, boardId: string, comments: readonly Comment[], loaded: boolean) {
  const key = storageKey(accountId, boardId);
  const [reads, setReads] = useState(() => stored(key));
  useLayoutEffect(() => {
    if (!loaded) return;
    setReads(current => {
      const ids = new Set(comments.map(({ id }) => id));
      // Un fil supprimé n’a plus de repère à garder.
      const known = current && withResolvedReads(current, comments, accountId);
      const next: Reads = known ? { ...known, read: Object.fromEntries(Object.entries(known.read).filter(([id]) => ids.has(id))), unread: known.unread.filter(id => ids.has(id)) }
        : { since: lastDate(comments), read: {}, unread: [], resolved: true };
      store(key, next);
      return next;
    });
  }, [key, loaded]);
  // Un fil lu, ou remis « non lu », dans un autre onglet l’est aussi dans celui-ci.
  useEffect(() => {
    const changed = (event: StorageEvent) => { if (event.key === key) setReads(current => current ? received(current, stored(key)) : stored(key)); };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [key]);
  const change = useCallback((next: (current: Reads) => Reads) => setReads(current => {
    if (!current) return current;
    // Un autre onglet a pu lire des fils entre-temps : partir de ce qui est enregistré garde ses repères.
    const latest = received(current, stored(key));
    const changed = next(latest);
    if (changed !== latest) store(key, changed);
    return changed;
  }), [key]);
  const unread = useMemo(() => new Set((reads ? commentThreads(comments) : []).filter(thread => reads && isUnread(thread, reads, accountId)).map(({ root }) => root.id)),
    [accountId, comments, reads]);
  const read = useCallback((thread: CommentThread) => change(current => markedRead(current, thread, accountId)), [accountId, change]);
  const forget = useCallback((id: string) => change(current => markedUnread(current, id)), [change]);
  return { unread, read, forget };
}
