import { personalInvite } from './general-access.mjs';

export function createOrganizationSsoPreflight(db, { transaction, requireOwner, requireCurrentSession }) {
  const memberships = db.prepare(`
    SELECT COUNT(*) AS activeMembers, COUNT(linked.user_id) AS linkedMembers,
      COUNT(directory.id) AS scimManagedActive
    FROM organization_members member
    LEFT JOIN oidc_identities linked ON linked.user_id = member.user_id AND linked.issuer = $issuer
    LEFT JOIN scim_directory_users managed ON managed.user_id = member.user_id
    LEFT JOIN scim_directories directory ON directory.id = managed.directory_id
      AND directory.organization_id = member.organization_id
    WHERE member.organization_id = $organizationId AND managed.active IS NOT 0
  `);
  const exposures = db.prepare(`
    WITH active_boards AS MATERIALIZED (
      SELECT placement.board_id FROM organization_boards placement
      JOIN boards board ON board.id = placement.board_id
      WHERE placement.organization_id = $organizationId AND board.archived = 0
    )
    SELECT
      (SELECT COUNT(*) FROM organization_invites WHERE organization_id = $organizationId AND expires_at > $time)
        AS pendingOrganizationInvites,
      (SELECT COUNT(*) FROM active_boards JOIN board_invites USING (board_id) WHERE expires_at > $time AND ${personalInvite})
        AS pendingBoardInvites,
      (SELECT COUNT(*) FROM active_boards JOIN board_read_grants USING (board_id) WHERE expires_at > $time)
        AS unexpiredBoardReadGrants
  `);

  return (organizationId, principal, { issuer, verificationOwner, scim }) => transaction(() => {
    const { accountId: userId, sessionHash } = principal;
    const time = Date.now();
    const session = requireCurrentSession(userId, sessionHash, time);
    requireOwner(organizationId, userId, principal);
    const owner = verificationOwner?.({ userId, sessionHash, expiresAt: session.expires_at })
      ?? { status: 'verification-required', freshUntil: null };
    const provider = { status: !issuer ? 'disabled' : owner.status === 'fresh' ? 'verified' : 'configured-https' };
    const scope = {
      ...memberships.get({ issuer, organizationId }),
      ...exposures.get({ organizationId, time }),
      guestLinks: 'personal-only',
      scimService: scim?.organizationId !== organizationId ? 'not-configured'
        : scim.expiresAt <= time ? 'expired' : 'configured',
    };
    const blockers = [];
    if (provider.status === 'disabled') blockers.push('provider_disabled');
    if (owner.status === 'verification-required') blockers.push('owner_verification_required');
    if (owner.status === 'expired') blockers.push('owner_verification_expired');
    if (scope.linkedMembers !== scope.activeMembers) blockers.push('members_unlinked');
    blockers.push('installation_preflight_only', 'rollback_missing');
    return {
      version: 1, mode: 'preview-only', provider, owner, installation: { status: 'preflight-only' },
      rollback: { status: 'missing' }, scope, blockers,
    };
  }, 'DEFERRED');
}
