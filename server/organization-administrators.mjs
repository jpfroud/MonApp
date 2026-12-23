import { identifier, invalid, requireRecord, RequestError } from './validation.mjs';

const offerLifetime = 7 * 24 * 60 * 60 * 1000;
const administratorLimit = 20;
const unavailable = () => new RequestError(404, 'not_found', 'Ressource introuvable.');
const changed = message => new RequestError(409, 'organization_role_changed', message);
export const selfAdvantage = () => new RequestError(403, 'administrator_self_advantage',
  'Un administrateur ne se donne pas d’accès à lui-même. Demandez-le au propriétaire ou à un autre administrateur.');

/**
 * Seule source du droit d’administrer un espace : son propriétaire unique, ou une personne nommée dans organization_admins.
 * Sans le contrat facultatif, personne d’autre que le propriétaire n’administre.
 */
export function createAdministratorRegister(db, installed) {
  let named;
  const roleOf = (organizationId, userId, storedRole) => {
    if (storedRole !== 'member' || !installed()) return storedRole;
    named ??= db.prepare('SELECT 1 FROM organization_admins WHERE organization_id = ? AND user_id = ?');
    return named.get(organizationId, userId) ? 'administrator' : 'member';
  };
  return { installed, roleOf, administers: role => role === 'owner' || role === 'administrator' };
}

/** Nommer, retirer un administrateur ; céder l’espace, avec l’accord de la personne choisie. */
export function createOrganizationAdministrators(db, {
  transaction, installed, organizations, audit, accountActive, requireCurrentSession, ownerReady, now = Date.now,
}) {
  const statements = new Map();
  const run = sql => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };
  const offerOf = organizationId => run(`SELECT o.from_user_id AS fromId, o.to_user_id AS toId, o.expires_at AS expiresAt, giver.name AS fromName, taker.name AS toName
    FROM organization_ownership_offers o JOIN users giver ON giver.id = o.from_user_id JOIN users taker ON taker.id = o.to_user_id
    WHERE o.organization_id = ? AND o.expires_at > ?`).get(organizationId, now());
  const clearOffer = organizationId => run('DELETE FROM organization_ownership_offers WHERE organization_id = ?').run(organizationId).changes;

  function authorize(organizationId, principal, level) {
    if (!installed()) throw unavailable();
    requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
    return organizations.requireMembership(organizationId, principal.accountId, principal, level);
  }

  function requireMember(organizationId, userId) {
    const role = organizations.roleOf(organizationId, userId);
    if (!role) throw new RequestError(404, 'organization_member_not_found', 'Cette personne n’est plus membre de l’espace.');
    return role;
  }

  /** Ce qui empêcherait cette personne de posséder l’espace, ou `null`. */
  function obstacle(organizationId, userId) {
    if (!accountActive(userId)) return 'Le compte de cette personne est suspendu.';
    if (!organizations.canOwnAnother(userId)) return 'Cette personne possède déjà autant d’espaces que possible.';
    // Sous connexion obligatoire, un propriétaire non lié laisserait l’espace fermé à la prochaine relance.
    return ownerReady(organizationId, userId) ? null : 'Cette personne ne s’est pas encore connectée avec le compte de l’organisation.';
  }

  function requireEligible(organizationId, userId) {
    const reason = obstacle(organizationId, userId);
    if (reason) throw new RequestError(409, 'organization_owner_unavailable', reason);
  }

  const offerSummary = (offer, userId) => offer && ({ from: offer.fromName, to: offer.toName, toId: offer.toId, mine: offer.toId === userId,
    expiresAt: new Date(offer.expiresAt).toISOString() });

  return {
    /** Nomme (`administrator`) ou retire (`member`). `expectedRole` est le rôle affiché : deux personnes administrent peut-être en même temps. */
    setRole(organizationId, principal, userId, { role, expectedRole }) {
      return transaction(() => {
        authorize(organizationId, principal, 'administrator');
        const current = requireMember(organizationId, userId);
        if (current === 'owner') throw new RequestError(403, 'forbidden', 'Le rôle du propriétaire ne se modifie pas. Il peut céder l’espace.');
        if (role === 'administrator' && userId === principal.accountId && current !== 'administrator') throw selfAdvantage();
        if (current !== expectedRole) throw changed('Le rôle de cette personne a changé. Actualisez la liste des membres.');
        if (current === role) return { role, changed: false };
        audit.admitReversible(organizationId, principal.accountId);
        if (role === 'administrator') {
          if (!accountActive(userId)) throw new RequestError(409, 'organization_member_suspended', 'Le compte de cette personne est suspendu.');
          if (run('SELECT count(*) AS count FROM organization_admins WHERE organization_id = ?').get(organizationId).count >= administratorLimit) {
            throw new RequestError(409, 'organization_limit', `Un espace compte ${administratorLimit} administrateurs au plus, en plus de son propriétaire.`);
          }
          run('INSERT INTO organization_admins (organization_id, user_id, granted_by, granted_at) VALUES (?, ?, ?, ?)')
            .run(organizationId, userId, principal.accountId, now());
        } else run('DELETE FROM organization_admins WHERE organization_id = ? AND user_id = ?').run(organizationId, userId);
        audit.record(organizationId, { type: role === 'administrator' ? 'organization.administrator.added' : 'organization.administrator.removed',
          actorId: principal.accountId, subjectId: userId, previousRole: current, role });
        return { role, changed: true };
      });
    },
    /** La proposition en cours : visible du propriétaire qui l’a faite et de la personne choisie, de personne d’autre. */
    readOffer(organizationId, principal) {
      return transaction(() => {
        authorize(organizationId, principal);
        const offer = offerOf(organizationId);
        return offer && [offer.fromId, offer.toId].includes(principal.accountId) ? offerSummary(offer, principal.accountId) : null;
      }, 'DEFERRED');
    },
    offer(organizationId, principal, userId) {
      return transaction(() => {
        authorize(organizationId, principal, 'owner');
        if (requireMember(organizationId, userId) === 'owner') throw changed('Cette personne possède déjà cet espace.');
        requireEligible(organizationId, userId);
        const time = now();
        run(`INSERT INTO organization_ownership_offers (organization_id, from_user_id, to_user_id, offered_at, expires_at) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (organization_id) DO UPDATE SET from_user_id = excluded.from_user_id, to_user_id = excluded.to_user_id,
            offered_at = excluded.offered_at, expires_at = excluded.expires_at`)
          .run(organizationId, principal.accountId, userId, time, time + offerLifetime);
        audit.record(organizationId, { type: 'organization.ownership.offered', actorId: principal.accountId, subjectId: userId });
        return offerSummary(offerOf(organizationId), principal.accountId);
      });
    },
    /** Le propriétaire annule, ou la personne choisie refuse. */
    withdraw(organizationId, principal) {
      return transaction(() => {
        authorize(organizationId, principal);
        const offer = offerOf(organizationId);
        if (!offer || ![offer.fromId, offer.toId].includes(principal.accountId)) return { people: [] };
        clearOffer(organizationId);
        audit.record(organizationId, { type: 'organization.ownership.declined', actorId: principal.accountId, subjectId: offer.toId });
        return { people: [offer.fromId, offer.toId] };
      });
    },
    /** Tout est revérifié à cet instant : la proposition a pu attendre plusieurs jours. */
    accept(organizationId, principal) {
      return transaction(() => {
        authorize(organizationId, principal);
        const offer = offerOf(organizationId);
        if (offer?.toId !== principal.accountId || organizations.roleOf(organizationId, offer.fromId) !== 'owner') {
          throw new RequestError(409, 'organization_offer_unavailable', 'Cette proposition a expiré ou a été annulée.');
        }
        requireEligible(organizationId, offer.toId);
        const previousRole = organizations.roleOf(organizationId, offer.toId);
        clearOffer(organizationId);
        run('DELETE FROM organization_admins WHERE organization_id = ? AND user_id = ?').run(organizationId, offer.toId);
        // L’index unique refuse deux propriétaires : l’ancien rend son rôle d’abord, dans la même transaction.
        const setStoredRole = run('UPDATE organization_members SET role = ? WHERE organization_id = ? AND user_id = ? AND role = ?');
        if (setStoredRole.run('member', organizationId, offer.fromId, 'owner').changes !== 1
          || setStoredRole.run('owner', organizationId, offer.toId, 'member').changes !== 1) throw new Error('Organization ownership changed inside its transfer');
        run('INSERT INTO organization_admins (organization_id, user_id, granted_by, granted_at) VALUES (?, ?, ?, ?)')
          .run(organizationId, offer.fromId, offer.toId, now());
        audit.record(organizationId, { type: 'organization.ownership.transferred', actorId: offer.toId, subjectId: offer.fromId, previousRole, role: 'owner' });
        return { people: [offer.fromId, offer.toId] };
      });
    },
  };
}

export function administratorRoleInput(value) {
  const { role, expectedRole } = requireRecord(value);
  const known = ['member', 'administrator'];
  if (Object.keys(value).length !== 2 || !known.includes(role) || !known.includes(expectedRole)) throw invalid('Rôle dans l’espace invalide.');
  return { role, expectedRole };
}

export function ownershipOfferInput(value) {
  const { userId } = requireRecord(value);
  if (Object.keys(value).length !== 1) throw invalid('Proposition invalide.');
  return identifier(userId);
}
