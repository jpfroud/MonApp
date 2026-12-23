import { isOrganizationSsoFingerprint, organizationSsoHttpsUrl, organizationSsoSubjectFingerprint } from './organization-sso-proof.mjs';

export function organizationSsoStartupError(code) {
  return Object.assign(new Error('MonApp organization SSO startup blocked: ' + code), { code });
}

export function organizationSsoRuntimeEnabled(env, profile) {
  const setting = env.MONAPP_ORGANIZATION_SSO_RUNTIME;
  if (setting === undefined || setting === '0') return false;
  const publicOrigin = organizationSsoHttpsUrl(env.MONAPP_PUBLIC_ORIGIN);
  if (setting !== '1' || publicOrigin?.pathname !== '/' || !organizationSsoHttpsUrl(profile?.issuer)
    || !isOrganizationSsoFingerprint(profile?.fingerprint)) {
    throw organizationSsoStartupError('organization_sso_runtime_config_invalid');
  }
  return true;
}

// The caller reads the active policies and the current owner bindings in the same boot transaction.
// This check intentionally requires current durable bindings without requiring an unexpired login.
export function requireOrganizationSsoRuntimeRegistry(db, registry, profile) {
  if (!registry?.hasEnforcedPolicies) throw organizationSsoStartupError('organization_sso_active_registry_required');
  if (!organizationSsoHttpsUrl(profile?.issuer) || !isOrganizationSsoFingerprint(profile?.fingerprint)) {
    throw organizationSsoStartupError('organization_sso_runtime_config_invalid');
  }
  const differentProfile = db.prepare(`
    SELECT 1 FROM main.organization_sso_policies
    WHERE enforced = 1 AND (issuer IS NOT ? OR profile_fingerprint IS NOT ?) LIMIT 1
  `).get(profile.issuer, profile.fingerprint);
  if (differentProfile) throw organizationSsoStartupError('organization_sso_runtime_profile_mismatch');

  const ownerUnavailable = () => organizationSsoStartupError('organization_sso_runtime_owner_unavailable');
  try {
    const owners = db.prepare(`
      SELECT count(member.user_id) AS ownerCount, max(identity.subject) AS subject,
        count(account.id) FILTER (WHERE managed.user_id IS NULL OR managed.active = 1) AS activeCount
      FROM main.organization_sso_policies policy
      LEFT JOIN main.organization_members member ON member.organization_id = policy.organization_id AND member.role = 'owner'
      LEFT JOIN main.users account ON account.id = member.user_id
      LEFT JOIN main.oidc_identities identity ON identity.user_id = account.id AND identity.issuer = policy.issuer
      LEFT JOIN main.scim_directory_users managed ON managed.user_id = account.id
      WHERE policy.enforced = 1 GROUP BY policy.organization_id
    `);
    for (const { ownerCount, activeCount, subject } of owners.iterate()) {
      if (ownerCount !== 1 || activeCount !== 1 || !organizationSsoSubjectFingerprint(profile.issuer, subject)) throw ownerUnavailable();
    }
  } catch (error) {
    if (error.code === 'ERR_SQLITE_ERROR') throw ownerUnavailable();
    throw error;
  }
}

/** La même exigence qu’au démarrage, avant de changer de propriétaire : sans elle, la prochaine relance serait refusée. */
export function organizationSsoOwnerReady(db, registry, organizationId, userId) {
  if (!registry) return true;
  const policy = db.prepare('SELECT issuer FROM main.organization_sso_policies WHERE organization_id = ? AND enforced = 1').get(organizationId);
  if (!policy) return true;
  const subject = db.prepare('SELECT subject FROM main.oidc_identities WHERE user_id = ? AND issuer = ?').get(userId, policy.issuer)?.subject;
  return Boolean(organizationSsoSubjectFingerprint(policy.issuer, subject));
}
