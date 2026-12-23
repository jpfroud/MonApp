import { useCallback, useEffect, useState } from 'react';
import type { ApiRequest } from '../model';
import type { GrantedRole } from './access';

export type InvitationHours = 24 | 168;
/** `token` et `email` ne sont connus que de l’onglet qui a créé l’invitation : le serveur ne garde ni l’un ni l’autre. */
export interface Invitation { id: string; role: GrantedRole; expiresAt: string; token?: string; email?: string; message?: string }
interface Prepared { token: string; email?: string; message?: string }

/** En mémoire de l’onglet et pour ce compte seulement, jamais dans le stockage du navigateur : fermer Partager ne perd pas un lien. */
const prepared = { accountId: '', links: new Map<string, Prepared>() };
function remember(accountId: string, id: string, link: Prepared) {
  if (prepared.accountId !== accountId) { prepared.accountId = accountId; prepared.links.clear(); }
  prepared.links.set(id, link);
}
const known = (accountId: string, id: string) => prepared.accountId === accountId ? prepared.links.get(id) : undefined;

/** Adresse d’une invitation à usage unique : le jeton reste dans le fragment, jamais envoyé au serveur par le navigateur. */
export function invitationUrl(token: string) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = `invite=${token}`;
  return url.href;
}

/** Invitations du tableau qui n’ont pas servi. */
export function useInvitations({ boardId, accountId, request, enabled, members }: { boardId: string; accountId: string; request: ApiRequest; enabled: boolean;
  /** Une personne qui arrive a pu employer son invitation : la liste se relit. */
  members?: number }) {
  const path = `/boards/${encodeURIComponent(boardId)}/invite`;
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    if (!enabled) { setInvitations([]); return; }
    const controller = new AbortController();
    void request<{ invitations: Invitation[] }>(path, 'GET', undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]), { 'X-MonApp-Account': accountId })
      .then(result => {
        if (controller.signal.aborted) return;
        setInvitations(result.invitations.map(item => ({ ...item, ...known(accountId, item.id) })));
        setFailed(false);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [accountId, enabled, members, path, request, revision]);

  // Une invitation employée ou échue disparaît quand on revient sur la page.
  useEffect(() => {
    if (!enabled) return;
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [enabled, refresh]);

  const send = <T,>(method: string, body?: unknown) => request<T>(path, method, body, AbortSignal.timeout(8000), { 'X-MonApp-Account': accountId });
  return {
    invitations, failed, refresh,
    async create({ role, hours, email, message }: { role: GrantedRole; hours: InvitationHours; email?: string; message?: string }) {
      const { token, expiresAt, ...created } = await send<{ token: string; id?: string; expiresAt: string }>('POST', { role, durationHours: hours });
      // Pendant une mise à jour, l’ancien serveur ne donne pas de repère.
      const id = created.id ?? token;
      remember(accountId, id, { token, email, message });
      const invitation = { id, role, expiresAt, token, email, message };
      // Une relecture partie avant la réponse a pu la rapporter déjà.
      setInvitations(current => [...current.filter(item => item.id !== id), invitation]);
      refresh();
      return invitation;
    },
    /** Rend leur nombre : 0 quand elles ont déjà servi ou expiré. Sans invitation indiquée, toutes celles du tableau. */
    async cancel(invitation?: Invitation) {
      const { cancelled } = await send<{ cancelled: number }>('DELETE', invitation && (invitation.token ? { token: invitation.token } : { id: invitation.id }));
      setInvitations(current => invitation ? current.filter(item => item.id !== invitation.id) : []);
      refresh();
      return cancelled;
    },
  };
}
export type InvitationsState = ReturnType<typeof useInvitations>;
