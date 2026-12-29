import { createHash } from 'node:crypto';
import { RequestError } from './validation.mjs';

/** Un second hachage de l’empreinte : il désigne l’invitation dans une page ou un journal, sans permettre de l’utiliser. */
export function organizationInviteId(tokenHash) {
  const digest = createHash('sha256').update(`organization-invite-id:${tokenHash}`).digest('hex');
  return digest.slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/u, '$1-$2-$3-$4-$5');
}

/** Qui a créé cette invitation de membre, d’après le journal. */
export const inviteAuthor = (db, organizationId, tokenHash) => db.prepare(`SELECT actor_id FROM organization_audit
  WHERE organization_id = ? AND type = 'organization.invite.created' AND subject_id = ? LIMIT 1`).get(organizationId, organizationInviteId(tokenHash))?.actor_id;

/**
 * Retirer quelqu’un ferme les invitations qu’il avait créées : il reviendrait seul par l’une d’elles. L’auteur d’une invitation
 * de membre n’est connu que du journal, dont les lignes anciennes partent : sans auteur connu, elle se ferme aussi.
 * Une suspension par l’annuaire touche tout compte, sans geste d’un administrateur : elle ne ferme que ce dont l’auteur est connu.
 * À appeler dans la transaction du retrait.
 */
export function revokeInvitesFrom(db, { organizationId, authorId, actorId, guests, audit, unknownAuthor = true }) {
  const members = db.prepare('SELECT token_hash FROM organization_invites WHERE organization_id = ? AND expires_at > ?').all(organizationId, Date.now());
  // Une seule lecture du journal pour toutes les invitations : une désactivation groupée appelle ceci pour chaque personne.
  const authors = new Map(!members.length ? [] : db.prepare(`SELECT subject_id, actor_id FROM organization_audit
    WHERE organization_id = ? AND type = 'organization.invite.created' AND subject_id IN (SELECT value FROM json_each(?))`)
    .all(organizationId, JSON.stringify(members.map(row => organizationInviteId(row.token_hash)))).map(row => [row.subject_id, row.actor_id]));
  for (const [rows, role, table] of [[members, 'member', 'organization_invites'], [guests, 'guest', 'organization_guest_invites']]) {
    for (const { token_hash: tokenHash, invited_by: invitedBy } of rows) {
      const inviteId = organizationInviteId(tokenHash);
      const author = invitedBy ?? authors.get(inviteId);
      if (author ? author !== authorId : !unknownAuthor) continue;
      db.prepare(`DELETE FROM ${table} WHERE token_hash = ?`).run(tokenHash);
      audit.record(organizationId, { type: 'organization.invite.revoked', actorId, subjectId: inviteId, previousRole: role });
    }
  }
}

/** Lire et révoquer les invitations en attente d’un espace de travail. Le lien n’est gardé nulle part : il ne peut plus être montré. */
export function createOrganizationInvites(db, { transaction, organizations, audit }) {
  const pending = db.prepare('SELECT token_hash, expires_at FROM organization_invites WHERE organization_id = ? AND expires_at > ? ORDER BY expires_at, token_hash');
  // L’auteur et la date viennent du journal : une invitation plus ancienne que son identifiant n’en a pas.
  const creations = db.prepare(`SELECT a.subject_id AS id, a.created_at, u.name FROM organization_audit a JOIN users u ON u.id = a.actor_id
    WHERE a.organization_id = ? AND a.type = 'organization.invite.created' AND a.subject_id IN (SELECT value FROM json_each(?))`);
  const revoked = db.prepare("SELECT 1 FROM organization_audit WHERE organization_id = ? AND type = 'organization.invite.revoked' AND subject_id = ? LIMIT 1");
  const removeGuest = tokenHash => db.prepare('DELETE FROM organization_guest_invites WHERE token_hash = ?').run(tokenHash);
  const waiting = organizationId => [...pending.all(organizationId, Date.now()).map(row => ({ ...row, role: 'member' })),
    ...organizations.guestInvites(organizationId).map(row => ({ ...row, role: 'guest' }))]
    .sort((a, b) => a.expires_at - b.expires_at || (a.token_hash < b.token_hash ? -1 : 1));
  const remove = db.prepare('DELETE FROM organization_invites WHERE token_hash = ? AND organization_id = ?');

  return {
    list(organizationId, userId, principal) {
      return transaction(() => {
        organizations.requireMembership(organizationId, userId, principal, 'administrator');
        const invites = waiting(organizationId).map(row => ({ id: organizationInviteId(row.token_hash), ...(row.role === 'guest' && { role: 'guest' }), expiresAt: new Date(row.expires_at).toISOString() }));
        const known = new Map(creations.all(organizationId, JSON.stringify(invites.map(({ id }) => id))).map(row => [row.id, row]));
        return invites.map(invite => {
          const origin = known.get(invite.id);
          return { ...invite, ...(origin && { createdAt: origin.created_at, createdBy: origin.name }) };
        });
      }, 'DEFERRED');
    },
    /** Révoquer deux fois ne se plaint pas ; une invitation déjà utilisée ou expirée se dit, car la personne est peut-être entrée. */
    revoke(organizationId, userId, inviteId, principal) {
      return transaction(() => {
        organizations.requireMembership(organizationId, userId, principal, 'administrator');
        const invite = waiting(organizationId).find(row => organizationInviteId(row.token_hash) === inviteId);
        if (!invite) {
          if (revoked.get(organizationId, inviteId)) return;
          throw new RequestError(404, 'organization_invite_unavailable', 'Cette invitation a expiré ou a déjà été utilisée.');
        }
        if (invite.role === 'guest') removeGuest(invite.token_hash);
        else remove.run(invite.token_hash, organizationId);
        audit.record(organizationId, { type: 'organization.invite.revoked', actorId: userId, subjectId: inviteId, previousRole: invite.role });
      });
    },
  };
}
