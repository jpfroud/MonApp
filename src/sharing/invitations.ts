import type { ApiRequest } from '../model';
import type { GrantedRole } from './access';

export interface Invitation { email: string; role: GrantedRole; token: string; message: string }

/** Adresse d’une invitation à usage unique : le jeton reste dans le fragment, jamais envoyé au serveur par le navigateur. */
export function invitationUrl(token: string) {
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = `invite=${token}`;
  return url.href;
}

/** Annule une invitation, ou toutes celles du tableau. Rend leur nombre : 0 quand elles ont déjà servi ou expiré. */
export async function cancelInvitations(request: ApiRequest, { boardId, accountId }: { boardId: string; accountId: string }, token?: string) {
  const { cancelled } = await request<{ cancelled: number }>(`/boards/${encodeURIComponent(boardId)}/invite`, 'DELETE',
    token === undefined ? undefined : { token }, AbortSignal.timeout(8000), { 'X-MonApp-Account': accountId });
  return cancelled;
}
