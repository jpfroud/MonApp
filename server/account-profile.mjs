import { invalid, personName, RequestError } from './validation.mjs';

const byPassword = row => !row.password_hash.startsWith('!');

export function profileInput(input) {
  const { name, ...rest } = input ?? {};
  if (Object.keys(rest).length) throw invalid('Profil invalide.');
  return personName(name);
}

const providerName = issuer => { try { return new URL(issuer).host; } catch { return issuer; } };

/** `require` : la personne est membre d’un espace où la connexion de l’organisation est obligatoire. */
export function createIdentityLinks(db) {
  const ofUser = db.prepare('SELECT issuer, linked_at FROM oidc_identities WHERE user_id = ? ORDER BY linked_at, issuer');
  const remove = db.prepare('DELETE FROM oidc_identities WHERE user_id = ?');
  const registry = db.prepare("SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = 'organization_sso_policies'");
  const suspensions = db.prepare("SELECT 1 FROM main.sqlite_schema WHERE type = 'table' AND name = 'organization_member_suspensions'");
  return {
    list: userId => ofUser.all(userId).map(({ issuer, linked_at }) => ({ provider: providerName(issuer), linkedAt: linked_at })),
    remove: userId => Number(remove.run(userId).changes),
    /** 'owner', 'member' ou null : la place de la personne dans les espaces qui exigent cette connexion. */
    requiredAs(userId) {
      if (!registry.get()) return null;
      const roles = db.prepare(`SELECT m.role FROM organization_members m JOIN main.organization_sso_policies p ON p.organization_id = m.organization_id
        WHERE m.user_id = ? AND p.enforced IS NOT 0`).all(userId).map(({ role }) => role);
      if (roles.length) return roles.includes('owner') ? 'owner' : 'member';
      // Désactivée, la personne retrouvera l’espace tel quel à sa réactivation : son identité se retire aux mêmes conditions.
      return suspensions.get() && db.prepare(`SELECT 1 FROM organization_member_suspensions m JOIN main.organization_sso_policies p ON p.organization_id = m.organization_id
        WHERE m.user_id = ? AND p.enforced IS NOT 0 LIMIT 1`).get(userId) ? 'member' : null;
    },
  };
}

/**
 * Comptes à mot de passe dont rien ne prouve l’adresse : ni l’annuaire, ni une identité d’organisation. Ils la réservent, et la première connexion
 * par l’organisation de la personne qui la possède vraiment demanderait leur mot de passe. Un compte associé à une autre identité n’y paraît pas :
 * rien ne garde l’adresse que portait cette identité.
 */
export function createUnprovenAddresses(db) {
  const unproven = `FROM users u WHERE u.password_hash NOT LIKE '!%' AND u.email NOT LIKE '%.invalid'
    AND NOT EXISTS (SELECT 1 FROM oidc_identities i WHERE i.user_id = u.id) AND NOT EXISTS (SELECT 1 FROM scim_directory_users d WHERE d.user_id = u.id)`;
  return {
    count: () => Number(db.prepare(`SELECT count(*) AS total ${unproven}`).get().total),
    list: () => db.prepare(`SELECT u.id, u.name, u.email, (SELECT count(*) FROM board_members b WHERE b.user_id = u.id) AS boards,
      (SELECT count(*) FROM organization_members o WHERE o.user_id = u.id) AS organizations ${unproven} ORDER BY u.email, u.id`).all(),
    find: email => db.prepare(`SELECT u.id ${unproven} AND u.email = ?`).get(email),
  };
}

/** Ce qu’une personne change à son propre compte : son nom, son mot de passe et l’identité d’organisation associée. */
export function createAccountProfile(db, { transaction, requireCurrentSession, managed }) {
  const identities = createIdentityLinks(db);
  const account = db.prepare('SELECT id, name, email, password_hash FROM users WHERE id = ?');
  const names = db.prepare('SELECT id, name FROM users WHERE id IN (SELECT value FROM json_each(?))');
  const rename = db.prepare('UPDATE users SET name = ? WHERE id = ?');
  const setPassword = db.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?');
  const boards = db.prepare('SELECT board_id FROM board_members WHERE user_id = ?');
  // Toutes, même arrivées à échéance : rien de ce que l’ancien mot de passe a ouvert ne reste.
  const endOthers = db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ? RETURNING token_hash');
  const directory = () => new RequestError(409, 'account_managed', 'Votre compte est géré par l’annuaire de votre organisation. Demandez-lui ce changement.');

  /** Ce que demande le retrait : 'password', 'verification' (une preuve fraîche), 'operator', ou null s’il n’a pas lieu d’être. */
  function removal(userId, row, fresh) {
    if (managed(userId) || !byPassword(row)) return null; // Sans mot de passe, cette identité est la seule entrée du compte.
    const required = identities.requiredAs(userId);
    if (required === 'owner') return 'operator'; // Sans identité, son propriétaire, l’espace se fermerait à tous.
    return required && !fresh() ? 'verification' : 'password';
  }
  function removeIdentities(userId, fresh) {
    if (!identities.list(userId).length) return 0;
    const needs = removal(userId, account.get(userId), fresh);
    if (needs === 'verification') {
      throw new RequestError(403, 'identity_proof_required', 'Un de vos espaces exige la connexion de l’organisation : vérifiez d’abord votre identité, ou demandez à la personne qui exploite Canevif.');
    }
    if (needs !== 'password') {
      throw new RequestError(409, 'identity_removal_unavailable', 'Cette identité ne se retire pas d’ici. Demandez à la personne qui exploite Canevif.');
    }
    return identities.remove(userId);
  }

  return {
    /** `fresh` : cette session vient de prouver l’identité associée auprès du fournisseur. */
    read(userId, sessionHash, fresh = () => false) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const row = account.get(userId);
        const isManaged = Boolean(managed(userId));
        return { name: row.name, email: row.email, canRename: !isManaged, canChangePassword: !isManaged && byPassword(row),
          identities: identities.list(userId), identityRemoval: removal(userId, row, fresh) };
      }, 'DEFERRED');
    },
    rename(userId, sessionHash, name) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        if (managed(userId)) throw directory();
        const { id, email, name: previous } = account.get(userId);
        if (name !== previous) rename.run(name, userId);
        return { user: { id, name, email }, changed: name !== previous, boardIds: boards.all(userId).map(({ board_id }) => board_id) };
      });
    },
    /** Le nom d’une personne et ses tableaux, pour ses pages déjà ouvertes dans un autre pod (pod-echo.mjs). */
    called(userId) {
      const row = account.get(userId);
      return row && { name: row.name, boardIds: boards.all(userId).map(({ board_id }) => board_id) };
    },
    /** Une association récente se signale à la personne, sauf si son compte ne connaît que cette entrée. */
    recentIdentity(userId, since) {
      const recent = identities.list(userId).findLast(({ linkedAt }) => Date.parse(linkedAt) >= since);
      return recent && !managed(userId) && byPassword(account.get(userId)) ? recent : undefined;
    },
    /** Les noms de ces personnes, en une lecture. */
    names: userIds => names.all(JSON.stringify(userIds)),
    requirePassword(userId) {
      if (managed(userId)) throw directory();
      if (!byPassword(account.get(userId))) {
        throw new RequestError(409, 'password_unavailable', 'Ce compte se connecte par votre organisation : il n’a pas de mot de passe Canevif.');
      }
    },
    /** `verified` est l’empreinte contrôlée avant le calcul : un changement survenu entre-temps l’emporte. */
    changePassword(userId, sessionHash, verified, next, { removeIdentity = false, fresh = () => false } = {}) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        if (managed(userId)) throw directory();
        if (!setPassword.run(next, userId, verified).changes) {
          throw new RequestError(409, 'password_changed', 'Le mot de passe a changé entre-temps. Recommencez.');
        }
        if (removeIdentity) removeIdentities(userId, fresh);
        return endOthers.all(userId, sessionHash).map(({ token_hash }) => token_hash);
      });
    },
    /** Retire l’identité associée et ferme les autres sessions : ce qu’elle a ouvert ne lui survit pas. */
    removeIdentity(userId, sessionHash, verified, fresh) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        if (account.get(userId).password_hash !== verified) {
          throw new RequestError(409, 'password_changed', 'Le mot de passe a changé entre-temps. Recommencez.');
        }
        if (!removeIdentities(userId, fresh)) throw new RequestError(409, 'identity_missing', 'Aucune identité d’organisation n’est associée à ce compte.');
        return endOthers.all(userId, sessionHash).map(({ token_hash }) => token_hash);
      });
    },
  };
}
