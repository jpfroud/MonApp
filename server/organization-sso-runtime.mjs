import { isOrganizationSsoFingerprint, organizationSsoHttpsUrl, organizationSsoSubjectFingerprint } from './organization-sso-proof.mjs';

export function organizationSsoStartupError(code) {
  return Object.assign(new Error('Canevif organization SSO startup blocked: ' + code), { code });
}

export function organizationSsoRuntimeEnabled(env, profile) {
  const setting = env.CANEVIF_ORGANIZATION_SSO_RUNTIME;
  if (setting === undefined || setting === '0') return false;
  const publicOrigin = organizationSsoHttpsUrl(env.CANEVIF_PUBLIC_ORIGIN);
  if (setting !== '1' || publicOrigin?.pathname !== '/' || !organizationSsoHttpsUrl(profile?.issuer)
    || !isOrganizationSsoFingerprint(profile?.fingerprint)) {
    throw organizationSsoStartupError('organization_sso_runtime_config_invalid');
  }
  return true;
}

/** Pourquoi le propriétaire d’un espace où le SSO est obligatoire ne peut pas y entrer ; `null` quand tout va bien. */
export function createOrganizationSsoOwnerCheck(db) {
  const owners = db.prepare(`
    SELECT policy.issuer, member.user_id AS ownerId, identity.subject, managed.active
    FROM main.organization_sso_policies policy
    LEFT JOIN main.organization_members member ON member.organization_id = policy.organization_id AND member.role = 'owner'
    LEFT JOIN main.oidc_identities identity ON identity.user_id = member.user_id AND identity.issuer = policy.issuer
    LEFT JOIN main.scim_directory_users managed ON managed.user_id = member.user_id
    WHERE policy.organization_id = ? AND policy.enforced = 1 LIMIT 2
  `);
  return organizationId => {
    const rows = owners.all(organizationId);
    if (!rows.length) return null;
    const [{ issuer, ownerId, subject, active }] = rows;
    if (rows.length !== 1 || ownerId === null) return 'owner_missing';
    if (active !== null && active !== 1) return 'owner_suspended';
    return organizationSsoSubjectFingerprint(issuer, subject) ? null : 'owner_unlinked';
  };
}

/**
 * À lire dans la transaction du démarrage. Une configuration ou un registre invalide arrête l’installation.
 * Un propriétaire indisponible ne concerne que son espace : il est rendu dans la liste, et l’appelant le garde fermé.
 */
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

  try {
    const check = createOrganizationSsoOwnerCheck(db);
    return db.prepare('SELECT organization_id AS organizationId FROM main.organization_sso_policies WHERE enforced = 1 ORDER BY organization_id').all()
      .map(({ organizationId }) => ({ organizationId, reason: check(organizationId) })).filter(({ reason }) => reason);
  } catch (error) {
    // Une base illisible n’est pas un propriétaire suspendu : elle arrête toujours le démarrage.
    if (error.code === 'ERR_SQLITE_ERROR') throw organizationSsoStartupError('organization_sso_runtime_owner_unavailable');
    throw error;
  }
}

const ownerProblems = {
  owner_suspended: 'son propriétaire est suspendu par l’annuaire. Le réactiver dans l’annuaire',
  owner_unlinked: 'son propriétaire n’est pas lié au fournisseur d’identité. Rétablir cette association',
  owner_missing: 'il n’a pas de propriétaire. Restaurer cette donnée',
};

/** Une ligne par espace resté fermé, pour le journal du serveur : un identifiant, jamais un nom. */
export function closedOrganizationReport({ organizationId, reason }) {
  return `Canevif organization SSO: organization_sso_${reason} · espace ${organizationId} fermé à tous ses membres : ${ownerProblems[reason]}. `
    + 'L’espace rouvrira alors sans redémarrage. Les autres espaces sont servis.';
}

/** La même exigence qu’au démarrage, avant de changer de propriétaire : sans elle, l’espace resterait fermé à la prochaine relance. */
export function organizationSsoOwnerReady(db, registry, organizationId, userId) {
  if (!registry) return true;
  const policy = db.prepare('SELECT issuer FROM main.organization_sso_policies WHERE organization_id = ? AND enforced = 1').get(organizationId);
  if (!policy) return true;
  const subject = db.prepare('SELECT subject FROM main.oidc_identities WHERE user_id = ? AND issuer = ?').get(userId, policy.issuer)?.subject;
  return Boolean(organizationSsoSubjectFingerprint(policy.issuer, subject));
}
