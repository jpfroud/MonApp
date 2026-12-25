import { useEffect, useState } from 'react';

const boardIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export const visitedBoard = (value: string | null) => value !== null && boardIdPattern.test(value) ? value : null;
export const memberAddress = (boardId: string | null) => boardId ? `/?board=${boardId}` : '/';

/** Le compte ouvert dans ce navigateur, et s’il a déjà accès au tableau. Le serveur seul décide. */
async function memberOf(boardId: string, signal: AbortSignal) {
  const send = (path: string, init?: RequestInit) => fetch(`/api${path}`, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal, ...init });
  const session = await send('/auth/me');
  const { user }: { user: { id: string; name: string } | null } = session.ok ? await session.json() : { user: null };
  if (!user) return { account: null, admitted: false };
  const opening = await send(`/boards/${boardId}?metadata=1&members=0`, { headers: { 'X-Canevif-Account': user.id } });
  return { account: user.name, admitted: opening.ok };
}

/**
 * Un seul lien pour tous : une personne qui a déjà accès au tableau y entre avec son compte, les autres en visiteurs.
 * Rejoindre le tableau montre un nom à ses membres : un compte sans accès n’y entre jamais sans un geste de sa part.
 */
export function useMemberEntry(boardId: string | null) {
  const [entry, setEntry] = useState<{ asking: boolean; account: string | null }>({ asking: boardId !== null, account: null });
  useEffect(() => {
    if (!boardId) return;
    const controller = new AbortController();
    void memberOf(boardId, AbortSignal.any([controller.signal, AbortSignal.timeout(6_000)])).catch(() => ({ account: null, admitted: false })).then(({ account, admitted }) => {
      if (controller.signal.aborted) return;
      if (admitted) window.location.replace(memberAddress(boardId));
      else setEntry({ asking: false, account });
    });
    return () => controller.abort();
  }, [boardId]);
  return entry;
}
