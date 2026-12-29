import { useEffect, useState } from 'react';

const boardIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export const visitedBoard = (value: string | null) => value !== null && boardIdPattern.test(value) ? value : null;
export const memberAddress = (boardId: string | null) => boardId ? `/?board=${boardId}` : '/';

const reader = (signal: AbortSignal) => (path: string, init?: RequestInit) => fetch(`/api${path}`, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal, ...init });

/** Le compte ouvert dans ce navigateur. */
export async function openAccount(signal: AbortSignal): Promise<VisitorAccount | null> {
  const session = await reader(signal)('/auth/me');
  if (!session.ok) throw new Error('session');
  return (await session.json()).user;
}

/** Ce compte, et s’il a déjà accès au tableau. Le serveur seul décide. */
async function memberOf(boardId: string, signal: AbortSignal) {
  const send = reader(signal);
  const user = await openAccount(signal);
  if (!user) return { account: null, admitted: false };
  const headers = { 'X-Canevif-Account': user.id };
  const opening = await send(`/boards/${boardId}?metadata=1&members=0`, { headers });
  if (opening.ok) return { account: user, admitted: true };
  // Seul un refus net retire la commande : en cas de doute, la page du tableau répondra elle-même.
  const covered = opening.status !== 404 || (await send(`/boards/${boardId}/general-access?covered=1`, { headers })).status !== 404;
  return { account: { ...user, covered }, admitted: false };
}

/** Compte ouvert dans ce navigateur, sans accès au tableau. `covered` : il peut pourtant y entrer, l’accès général l’accepte. */
export type VisitorAccount = { id: string; name: string; covered?: boolean };

/**
 * Un seul lien pour tous : une personne qui a déjà accès au tableau y entre avec son compte, les autres en visiteurs.
 * Rejoindre le tableau montre un nom à ses membres : un compte sans accès n’y entre jamais sans un geste de sa part.
 */
export function useMemberEntry(boardId: string | null) {
  const [entry, setEntry] = useState<{ asking: boolean; account: VisitorAccount | null }>({ asking: boardId !== null, account: null });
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
