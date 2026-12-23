import type { Member, Role } from '../model';

export type GrantedRole = Exclude<Role, 'owner'>;

export const roleNames: Record<Role, string> = { owner: 'Propriétaire', editor: 'Éditeur', commenter: 'Commentateur', viewer: 'Lecteur' };
export const roleRights: Record<GrantedRole, string> = { editor: 'Peut modifier', commenter: 'Peut commenter', viewer: 'Peut voir' };
export const roleOf = ({ role, facilitator }: Pick<Member, 'role' | 'facilitator'>) => facilitator ? 'Animateur' : roleNames[role];
export const grantedRoles = Object.keys(roleRights) as GrantedRole[];
/** Un animateur est un éditeur que le propriétaire a désigné. */
export type AccessRight = GrantedRole | 'facilitator';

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

export const isAddress = (value: string) => /^[^\s@,]+@[^\s@,]+$/u.test(value);

const untilFormat = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** « jusqu’au 24 déc. à 18:00 » */
export const untilText = (expiresAt: string) => `jusqu’au ${untilFormat.format(new Date(expiresAt)).replace(', ', ' à ')}`;

/** Brouillon ouvert dans la messagerie de la personne ; sans adresse connue, elle choisit le destinataire. */
export function invitationMail({ email = '', boardName, url, message = '', expiresAt }: { email?: string; boardName: string; url: string; message?: string; expiresAt: string }) {
  const body = [message.trim(), `Ouvrir le tableau « ${boardName} » dans Canevif :\n${url}`,
    `Ce lien sert une seule fois, ${untilText(expiresAt)}.`].filter(Boolean).join('\n\n').replaceAll('\n', '\r\n');
  return `mailto:${encodeURIComponent(email).replace('%40', '@')}?subject=${encodeURIComponent(`Invitation au tableau « ${boardName} »`)}&body=${encodeURIComponent(body)}`;
}
