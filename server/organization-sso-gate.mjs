import { evaluateOrganizationSsoPolicy, organizationSsoProofDeadline } from './organization-sso-policy.mjs';

const sessionHashPattern = /^[0-9a-f]{64}$/u;

// Use only after ordinary authorization and scope resolution, within the caller's transaction.
// Internal jobs operate through separate methods and must never be represented as member credentials.
export function createOrganizationSsoGate({ readPolicy, readSessionEvidence, profile, ownerProblem = () => null, now = Date.now }) {
  function forPrincipal(principal) {
    let time;
    let evidence;
    return organizationId => {
      if (organizationId === null) return { allowed: true, reason: 'not-enforced', validUntil: null };
      if (typeof organizationId !== 'string' || !organizationId) {
        return { allowed: false, reason: 'policy-unavailable', validUntil: null };
      }

      const policy = readPolicy(organizationId);
      time ??= now();
      const preliminary = evaluateOrganizationSsoPolicy(policy, { profile, now: time });
      if (preliminary.reason !== 'verification-required') return { ...preliminary, validUntil: null };
      // Before any proof: a valid session does not open a space held closed since startup.
      if (ownerProblem(organizationId)) return { allowed: false, reason: 'owner-unavailable', validUntil: null };
      if (principal?.kind !== 'member' || typeof principal.accountId !== 'string' || !principal.accountId
        || typeof principal.sessionHash !== 'string' || !sessionHashPattern.test(principal.sessionHash)) {
        return { allowed: false, reason: 'member-session-required', validUntil: null };
      }

      const { accountId, accountPins, sessionHash } = principal;
      evidence ??= readSessionEvidence(accountId, sessionHash, time) ?? {};
      const { proof, linkedSubjectFingerprint } = evidence;
      const decision = evaluateOrganizationSsoPolicy(policy, { profile, now: time, accountId, accountPins, proof, linkedSubjectFingerprint });
      return decision.allowed
        ? { ...decision, validUntil: organizationSsoProofDeadline(policy, proof), policyVersion: policy.version }
        : { ...decision, validUntil: null };
    };
  }

  return { forPrincipal, check: (organizationId, principal) => forPrincipal(principal)(organizationId) };
}

// Interpolations are static SQL expressions supplied by the calling modules.
export function organizationSsoOrganizationVisibility(organizationId, allowed) {
  return `NOT EXISTS (
    SELECT 1 FROM main.organization_sso_policies sso_policy
    WHERE sso_policy.organization_id = ${organizationId} AND sso_policy.enforced IS NOT 0
      AND NOT EXISTS (SELECT 1 FROM json_each(${allowed}) WHERE value = sso_policy.organization_id)
  )`;
}


export function organizationSsoBoardVisibility(boardId, allowed) {
  return `NOT EXISTS (
    SELECT 1 FROM organization_boards sso_placement
    JOIN main.organization_sso_policies sso_policy ON sso_policy.organization_id = sso_placement.organization_id
    WHERE sso_placement.board_id = ${boardId} AND sso_policy.enforced IS NOT 0
      AND NOT EXISTS (SELECT 1 FROM json_each(${allowed}) WHERE value = sso_policy.organization_id)
  )`;
}
