export type IdentityVerificationIntent = { accountId: string; boardId?: string };
export const identityVerificationLifetime = 6 * 60_000;
const boardPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u;

export function isVerificationBoardId(value: unknown): value is string {
  return typeof value === 'string' && boardPattern.test(value);
}

export function readIdentityVerificationIntent(raw: string, now: number): IdentityVerificationIntent | null {
  try {
    const { accountId, boardId, expiresAt } = JSON.parse(raw);
    if (typeof accountId !== 'string' || !Number.isSafeInteger(expiresAt)
      || expiresAt <= now || expiresAt > now + identityVerificationLifetime
      || (boardId !== undefined && !isVerificationBoardId(boardId))) return null;
    return { accountId, ...(boardId !== undefined && { boardId }) };
  } catch { return null; }
}

export function verifiedBoardDestination(intent: IdentityVerificationIntent | null | undefined, accountId: string | undefined,
  verified: boolean, origin: string): URL | undefined {
  if (verified !== true || !intent || intent.accountId !== accountId || !isVerificationBoardId(intent.boardId)) return;
  const destination = new URL('/', origin);
  destination.searchParams.set('board', intent.boardId);
  return destination;
}

export function isOrganizationSsoDenial(status: number, details: unknown): boolean {
  return status === 403 && typeof details === 'object' && details !== null &&
    'code' in details && details.code === 'organization_sso_required';
}

/** Une lecture du tableau ouvert vient d’être refusée faute de preuve : il se cache sans attendre la fermeture du direct. */
export const organizationProofMissing = 'canevif-proof-missing';

export function isOrganizationSsoClosure(code: number, reason: string): boolean {
  return code === 1008 && reason === 'Organization verification required';
}


export type IdentityInvitation = { kind: 'board' | 'organization'; token: string };
/** `confirm` : l’invitation attendait encore l’accord de la personne au départ chez le fournisseur ; elle l’attend toujours au retour. */
export type IdentityInvitationIntent = { accountId: string; invitation: IdentityInvitation; action: 'link' | 'verify'; confirm?: true };

export function isIdentityInvitation(value: unknown): value is IdentityInvitation {
  return typeof value === 'object' && value !== null && 'kind' in value && 'token' in value
    && (value.kind === 'board' || value.kind === 'organization') && typeof value.token === 'string' && /^[a-f0-9]{64}$/u.test(value.token);
}

export function sameInvitation(left?: IdentityInvitation | null, right?: IdentityInvitation | null) {
  return left?.kind === right?.kind && left?.token === right?.token;
}

export function readIdentityInvitationIntent(raw: string, now: number): IdentityInvitationIntent | null {
  try {
    const { accountId, invitation, action, confirm, expiresAt } = JSON.parse(raw);
    if (typeof accountId !== 'string' || !accountId || (action !== 'link' && action !== 'verify') || !isIdentityInvitation(invitation)
      || !Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + identityVerificationLifetime) return null;
    return { accountId, action, invitation: { kind: invitation.kind, token: invitation.token }, ...(confirm !== undefined && { confirm: true }) };
  } catch { return null; }
}

export function identityInvitationForReturn(intent: IdentityInvitationIntent | null | undefined, accountId: string | undefined,
  outcome: 'linked' | 'verify' | 'error'): IdentityInvitation | undefined {
  if (!intent || intent.accountId !== accountId || !isIdentityInvitation(intent.invitation)) return;
  if (outcome === 'error' || (outcome === 'linked' ? intent.action === 'link' : intent.action === 'verify')) return intent.invitation;
}

export function invitationDestination(invitation: IdentityInvitation, origin: string): URL {
  const destination = new URL('/', origin);
  destination.hash = new URLSearchParams({ [invitation.kind === 'board' ? 'invite' : 'organization-invite']: invitation.token }).toString();
  return destination;
}
