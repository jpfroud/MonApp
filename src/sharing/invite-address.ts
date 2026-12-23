import type { ApiRequest, Member } from '../model';
import type { GrantedRole } from './access';
import type { InvitationHours, InvitationsState } from './invitations';

export interface InvitedPerson { userId: string; name: string; email: string }
/** `entered` : cette personne a accès ; `invitation` : un lien l’attend, à envoyer soi-même. `replaced` : le lien précédent avait déjà servi. */
export type InvitedAddress = { entered: string; already?: boolean } | { invitation: string; token?: string; replaced: boolean };

/** Une adresse inconnue laisse une chance aux suivantes ; tout autre refus arrête la liste. */
export const onlyThisAddress = (failure: unknown) => typeof failure === 'object' && failure !== null && 'status' in failure && failure.status === 404;

/**
 * Un membre de l’espace entre aussitôt. Pour toute autre adresse, une invitation à usage unique, à transmettre soi-même :
 * une adresse n’est jamais vérifiée à l’inscription, elle ne donne donc pas d’accès. En HTTP, l’ajout direct par adresse reste possible.
 */
export function addressInviter({ boardId, accountId, request, directGrants, workspace, invitations, onMembers }: {
  boardId: string; accountId: string; request: ApiRequest; directGrants: boolean; workspace: boolean; invitations: InvitationsState; onMembers: (members: Member[]) => void;
}) {
  const path = `/boards/${encodeURIComponent(boardId)}`;
  const headers = { 'X-MonApp-Account': accountId };

  async function join(person: InvitedPerson, role: GrantedRole) {
    const result = await request<{ members: Member[]; already: boolean }>(`${path}/share/members`, 'POST', { userId: person.userId, role }, AbortSignal.timeout(8000), headers);
    onMembers(result.members);
    return result.already;
  }

  /** L’adresse exacte d’un membre de l’espace vaut le choix de son nom ; le serveur ne rapproche rien d’autre. */
  async function workspaceMember(email: string) {
    if (!workspace) return undefined;
    const { people } = await request<{ people: InvitedPerson[] }>(`${path}/share/candidates`, 'POST', { query: email }, AbortSignal.timeout(8000), headers);
    return people.find(person => person.email.toLowerCase() === email.toLowerCase());
  }

  async function invite(email: string, { role, hours, message = '' }: { role: GrantedRole; hours: InvitationHours; message?: string }): Promise<InvitedAddress> {
    if (directGrants) {
      const { members } = await request<{ members: Member[] }>(`${path}/share`, 'POST', { email, role }, AbortSignal.timeout(8000), headers);
      onMembers(members);
      return { entered: members.find(member => member.email.toLowerCase() === email.toLowerCase())?.name ?? email };
    }
    const person = await workspaceMember(email);
    if (person) return { already: await join(person, role), entered: person.name };
    // Inviter de nouveau remplace : l’ancien lien, peut-être plus permissif, ne reste pas valable à côté du nouveau.
    const former = invitations.invitations.find(item => item.email?.toLowerCase() === email.toLowerCase());
    const replaced = former !== undefined && !await invitations.cancel(former);
    const { id, token } = await invitations.create({ role, hours, email, message });
    return { invitation: id, token, replaced };
  }

  return { join, invite };
}
