import { useEffect, useState } from 'react';
import { announceArrival } from '../sharing/enter-board';

const boardIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export const visitedBoard = (value: string | null) => value !== null && boardIdPattern.test(value) ? value : null;
export const memberAddress = (boardId: string | null) => boardId ? `/?board=${boardId}` : '/';

/** Vrai si la session ouverte dans ce navigateur donne déjà accès au tableau, ou si l’accès général couvre ce compte. Le serveur seul décide. */
async function entersAsMember(boardId: string, signal: AbortSignal) {
  const send = (path: string, init?: RequestInit) => fetch(`/api${path}`, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal, ...init });
  const session = await send('/auth/me');
  const { user }: { user: { id: string } | null } = session.ok ? await session.json() : { user: null };
  if (!user) return false;
  const headers = { 'X-MonApp-Account': user.id };
  const opening = await send(`/boards/${boardId}?metadata=1&members=0`, { headers });
  if (opening.ok) return true;
  if (opening.status !== 404) return false;
  const entry = await send(`/boards/${boardId}/general-access`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: '{}' });
  if (!entry.ok) return false;
  const { arrived }: { arrived?: boolean } = await entry.json();
  if (arrived) announceArrival(`${user.id}:${boardId}`);
  return true;
}

/** Un seul lien pour tous : une personne qui a accès au tableau y entre avec son compte, les autres en visiteurs. Rend vrai tant que la question se pose. */
export function useMemberEntry(boardId: string | null) {
  const [asking, setAsking] = useState(boardId !== null);
  useEffect(() => {
    if (!boardId) return;
    const controller = new AbortController();
    void entersAsMember(boardId, AbortSignal.any([controller.signal, AbortSignal.timeout(6_000)])).catch(() => false).then(member => {
      if (controller.signal.aborted) return;
      if (member) window.location.replace(memberAddress(boardId));
      else setAsking(false);
    });
    return () => controller.abort();
  }, [boardId]);
  return asking;
}
