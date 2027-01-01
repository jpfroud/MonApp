import { inspectApplicationAdministrationObjects } from './application-administration-schema.mjs';
import { createOrganizationAudit } from './organization-audit.mjs';
import { createAdministratorRegister } from './organization-administrators.mjs';
import { organizationSsoOwnerReady } from './organization-sso-runtime.mjs';
import { organizationLimits } from './organizations.mjs';
import { inspectWorkspaceAdministrationObjects, workspaceAdministrationContract } from './workspace-administration-schema.mjs';
import { inEnglish } from './english.mjs';
import { phrase } from './phrase.mjs';

/** Auteur écrit dans le journal : aucun compte n’a décidé, et aucun identifiant de compte ne peut valoir ce mot. */
export const operatorActor = 'exploitation';

/**
 * Remplacer le propriétaire d’un espace quand il est parti pour de bon. Réservé à une commande lancée sur le serveur et à
 * l’administration générale, qui vérifie d’abord son rôle et l’absence du propriétaire : ne l’appeler d’aucune autre route.
 */
export function createOwnershipRecovery(db, { transaction }) {
  const contract = inspectWorkspaceAdministrationObjects(db);
  if (contract === 'invalid') throw new Error('The administration contract of this database is incomplete or modified. Nothing was changed.');
  const installed = contract === workspaceAdministrationContract;
  const administrators = createAdministratorRegister(db, () => installed);
  const audit = createOrganizationAudit(db, { transaction, administrators });
  const ssoRegistry = Boolean(db.prepare("SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = 'organization_sso_policies'").get());
  const people = db.prepare(`SELECT u.id, u.name, u.email, m.role,
      NOT EXISTS (SELECT 1 FROM scim_directory_users d WHERE d.user_id = u.id AND d.active = 0) AS active,
      (SELECT count(*) FROM organization_members o WHERE o.user_id = u.id AND o.role = 'owner') AS owned
    FROM organization_members m JOIN users u ON u.id = m.user_id WHERE m.organization_id = ? ORDER BY m.role <> 'owner', u.name COLLATE NOCASE, u.id`);
  const applicationContract = inspectApplicationAdministrationObjects(db);
  if (applicationContract === 'invalid') throw new Error('The general administration contract of this database is incomplete or modified. Nothing was changed.');
  const applicationSuspended = applicationContract !== 'absent' && db.prepare('SELECT 1 FROM application_account_suspensions WHERE user_id = ?');
  const guest = installed && db.prepare('SELECT 1 FROM organization_guests WHERE organization_id = ? AND user_id = ?');

  function obstacle(organizationId, person) {
    if (!person.active) return phrase('compte suspendu par l’annuaire');
    if (applicationSuspended && applicationSuspended.get(person.id)) return phrase('compte suspendu par l’administration générale');
    if (guest && guest.get(organizationId, person.id)) return phrase('invité de l’espace');
    if (person.owned >= organizationLimits.owned) return phrase('possède déjà {max} espaces', { max: organizationLimits.owned });
    return organizationSsoOwnerReady(db, ssoRegistry, organizationId, person.id) ? null : phrase('pas encore connecté avec le compte de l’organisation');
  }

  function inspect(organizationId) {
    const organization = db.prepare('SELECT id, name FROM organizations WHERE id = ?').get(organizationId);
    if (!organization) throw new Error('No workspace has this identifier.');
    const [owner, ...others] = people.all(organizationId);
    if (owner?.role !== 'owner') throw new Error('This workspace has no owner. Restore a sound backup.');
    return { organization, owner, candidates: others.map(person => ({ ...person,
      role: administrators.roleOf(organizationId, person.id, person.role), obstacle: obstacle(organizationId, person) })) };
  }

  return {
    inspect: organizationId => transaction(() => inspect(organizationId), 'DEFERRED'),
    /** `from` est le propriétaire que l’exploitant a lu : si l’espace a changé de mains depuis, rien ne bouge. */
    assign(organizationId, { from, to, actorId = operatorActor }) {
      return transaction(() => {
        const { organization, owner, candidates } = inspect(organizationId);
        if (owner.id !== from) throw new Error('The owner of this workspace is not the one you gave. Read the list again.');
        const heir = candidates.find(({ id }) => id === to);
        if (!heir) throw new Error('The chosen person is not an active member of this workspace.');
        if (heir.obstacle) throw new Error(`The chosen person cannot receive the workspace: ${inEnglish(heir.obstacle)}.`);
        if (installed) {
          db.prepare('DELETE FROM organization_ownership_offers WHERE organization_id = ?').run(organizationId);
          db.prepare('DELETE FROM organization_admins WHERE organization_id = ? AND user_id = ?').run(organizationId, to);
        }
        // L’index unique refuse deux propriétaires : l’ancien rend son rôle d’abord.
        const setRole = db.prepare('UPDATE organization_members SET role = ? WHERE organization_id = ? AND user_id = ? AND role = ?');
        if (setRole.run('member', organizationId, from, 'owner').changes !== 1 || setRole.run('owner', organizationId, to, 'member').changes !== 1) {
          throw new Error('Organization ownership changed inside its transfer');
        }
        const type = 'organization.ownership.assigned', createdAt = new Date().toISOString();
        audit.record(organizationId, { type, actorId, subjectId: from, previousRole: 'owner', role: 'member', createdAt });
        audit.record(organizationId, { type, actorId, subjectId: to, previousRole: heir.role, role: 'owner', createdAt });
        return { organization, from: owner, to: heir };
      });
    },
  };
}
