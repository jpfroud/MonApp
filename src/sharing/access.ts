import type { Member, Role } from '../model';

export type GrantedRole = Exclude<Role, 'owner'>;

export const roleNames: Record<Role, string> = { owner: 'Propriétaire', editor: 'Éditeur', commenter: 'Commentateur', viewer: 'Lecteur' };
export const roleRights: Record<GrantedRole, string> = { editor: 'Peut modifier', commenter: 'Peut commenter', viewer: 'Peut voir' };
export const grantedRoles = Object.keys(roleRights) as GrantedRole[];

/** Droit accordé à la personne elle-même ; absent quand elle ne tient son accès que d’un salon ou d’un groupe. */
export function directRole(member: Member): GrantedRole | null {
  const role = member.directRole === undefined ? member.role : member.directRole;
  return role === 'owner' ? null : role;
}

/** Adresses saisies d’un coup, séparées par des virgules, sans doublon. */
export function typedAddresses(value: string) {
  const seen = new Set<string>();
  return value.split(',').map(address => address.trim()).filter(address => {
    const key = address.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function invitationMail({ email, boardName, url, message }: { email: string; boardName: string; url: string; message: string }) {
  const body = [message.trim(), `Ouvrir le tableau « ${boardName} » dans Canevif :\n${url}`,
    'Ce lien sert une seule fois, dans les 24 heures.'].filter(Boolean).join('\n\n').replaceAll('\n', '\r\n');
  return `mailto:${encodeURIComponent(email).replace('%40', '@')}?subject=${encodeURIComponent(`Invitation au tableau « ${boardName} »`)}&body=${encodeURIComponent(body)}`;
}

export function errorText(error: unknown, fallback = 'Une erreur est survenue.') {
  return error instanceof Error ? error.message : fallback;
}
