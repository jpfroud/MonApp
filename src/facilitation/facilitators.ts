import { getApiError, type Member, type Role } from '../model';
import { t } from '../i18n/text.ts';

/** Vrai pour une personne à qui le propriétaire a donné ce rôle. Lui-même anime toujours. */
export function isFacilitator(members: readonly Member[], userId: string) {
  return members.some(member => member.userId === userId && member.facilitator);
}

/** Le serveur tranche ; la page s’en sert pour montrer ou masquer une commande. */
export function mayFacilitate(role: Role, facilitator: boolean) {
  return role === 'owner' || role === 'editor' && facilitator;
}

/** Donne ou retire le rôle, et rend la liste à jour des personnes. */
export async function designateFacilitator(boardId: string, accountId: string, userId: string, facilitator: boolean): Promise<Member[]> {
  const response = await fetch(`/api/boards/${encodeURIComponent(boardId)}/facilitators/${encodeURIComponent(userId)}`, {
    method: 'PUT', credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(8_000),
    headers: { 'Content-Type': 'application/json', 'X-Canevif-Account': accountId }, body: JSON.stringify({ facilitator }),
  });
  const data: { members: Member[] } | null = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(getApiError(data, t('Le rôle n’a pas pu être modifié. Réessayez.')));
  return data.members;
}
