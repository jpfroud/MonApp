import { createHash, randomBytes } from 'node:crypto';
import { RequestError } from './validation.mjs';

const lifetime = 24 * 60 * 60 * 1000;
export const identityLinkReserved = () => new RequestError(403, 'identity_link_reserved',
  'Votre espace exige la connexion de l’organisation : une personne qui l’administre doit d’abord autoriser cette association.');
/** Désactivée, la personne n’attend plus d’autorisation : personne ne peut la lui donner avant de la réactiver. */
export const identityLinkSuspended = () => new RequestError(403, 'identity_link_suspended',
  'Votre compte est désactivé dans un espace qui exige la connexion de l’organisation. Demandez d’abord votre réactivation à une personne qui l’administre.');

/**
 * Associer une identité à un compte déjà membre d’un espace à SSO obligatoire ouvrirait cet espace : le mot de passe du compte n’y suffit pas.
 * Il faut que le fournisseur certifie l’adresse même du compte, ou qu’une personne qui administre chacun de ces espaces l’ait autorisé.
 * Qui n’en est pas encore membre s’associe librement : l’espace ne s’ouvrira que sur son invitation.
 */
export function createIdentityLinkGuard(db, { transaction, requireAdministrator, requireCurrentSession, managed, accountActive, recordEvent }) {
  const registry = db.prepare("SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = 'organization_sso_policies'");
  const statements = new Map();
  const run = sql => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };
  const unlinked = `JOIN main.organization_sso_policies p ON p.organization_id = m.organization_id AND p.enforced IS NOT 0
    WHERE NOT EXISTS (SELECT 1 FROM oidc_identities i WHERE i.user_id = m.user_id AND i.issuer = p.issuer)`;
  const suspensions = db.prepare("SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = 'organization_member_suspensions'");
  const reservedIn = (table, userId) => run(`SELECT m.organization_id AS id FROM ${table} m ${unlinked} AND m.user_id = ? ORDER BY 1`).all(userId).map(({ id }) => id);
  /** Une réactivation rendra l’espace tel quel : d’ici là, aucune autorisation n’y vaut. */
  const suspendedIn = userId => registry.get() && suspensions.get() ? reservedIn('organization_member_suspensions', userId) : [];
  /** Espaces à SSO obligatoire dont ce compte est membre, même désactivé, sans identité associée. */
  const reservedBy = userId => registry.get() ? [...reservedIn('organization_members', userId), ...suspendedIn(userId)] : [];
  const waiting = organizationId => registry.get()
    ? run(`SELECT m.user_id AS id FROM organization_members m ${unlinked} AND m.organization_id = ?`).all(organizationId).map(({ id }) => id).filter(id => !managed(id)) : [];

  return {
    reservedBy,
    suspended: userId => suspendedIn(userId).length > 0,
    /** Membres de l’espace qui attendent cette autorisation, hors annuaire. */
    waiting: organizationId => new Set(waiting(organizationId)),
    /** Dans la transaction qui associe : `cleared` a été établi avant, et l’appartenance a pu changer depuis. */
    allows: (userId, cleared) => cleared === true || !suspendedIn(userId).length && reservedBy(userId).every(id => cleared?.has(id)),
    stillWaits: (organizationId, userId) => waiting(organizationId).includes(userId),
    /** Le geste de l’administration, inscrit au journal. L’autorisation elle-même se garde hors du stockage (`createIdentityLinkGrants`). */
    authorize(organizationId, userId, principal, { standing = false } = {}) {
      return transaction(() => {
        requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
        requireAdministrator(organizationId, principal.accountId, principal);
        if (userId === principal.accountId || !accountActive(userId) || !waiting(organizationId).includes(userId)) {
          throw new RequestError(409, 'identity_link_unneeded', 'Cette personne n’attend aucune autorisation dans cet espace.');
        }
        // Répéter une autorisation qui court encore n’ajoute rien au journal.
        if (!standing) recordEvent(organizationId, { type: 'organization.identity_link.allowed', actorId: principal.accountId, subjectId: userId });
      });
    },
  };
}

/**
 * Autorisations en attente, communes à tous les pods, un jour au plus : une ligne vide dans la table des connexions commencées. Un arrêt brutal
 * de la base les efface ; l’administration recommence alors.
 */
export function createIdentityLinkGrants(state, { now = Date.now } = {}) {
  const key = (organizationId, userId) => createHash('sha256').update(`canevif:identity-link:v1:${JSON.stringify([organizationId, userId])}`).digest('hex');
  return {
    async allow(organizationId, userId) {
      const expiresAt = now() + lifetime;
      await state.removeFlow(key(organizationId, userId));
      await state.claimStart({ key: key(organizationId, userId), turn: randomBytes(16).toString('hex'), expiresAt });
      return expiresAt;
    },
    /** L’échéance d’une autorisation qui court. La demander de nouveau ne la prolonge pas : elle deviendrait permanente sans trace. */
    until: async (organizationId, userId) => (await state.readFlow(key(organizationId, userId), now()))?.expiresAt,
    async standing(organizationIds, userId) {
      const found = await Promise.all(organizationIds.map(async id => await state.readFlow(key(id, userId), now()) ? id : null));
      return new Set(found.filter(Boolean));
    },
    /** Vient après un geste déjà enregistré : une panne ici ne le fait pas échouer, et l’autorisation s’éteint à son échéance. */
    async spend(organizationIds, userId) {
      try { await Promise.all([...organizationIds].map(id => state.removeFlow(key(id, userId)))); }
      catch (error) { console.error('Canevif identity links cleanup:', error?.code ?? error?.name); }
    },
  };
}
