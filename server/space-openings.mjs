import { phrase } from './phrase.mjs';
import { invalid, requireRecord, RequestError } from './validation.mjs';

/** Une demande reste trente jours, refusée ou non : la personne n’apprend pas un refus, et ne la refait qu’après. */
const requestLifetime = 30 * 24 * 60 * 60 * 1000;
const pendingPerSpace = 100;
const pendingPerAccount = 10;
const mostListed = 200;
/** Une personne peut posséder bien plus d’espaces : elle ne remplit pas la liste à elle seule. */
const listedPerOwner = 5;
const hidden = Object.freeze({ revision: 0, listed: false, openEntry: false });

/** La même réponse pour un espace absent, invisible, fermé à cette personne, ou quand le contrat manque. */
const unavailable = () => new RequestError(404, 'space_opening_not_found', 'Cet espace n’est pas ouvert à la demande.');
const changed = () => new RequestError(409, 'space_opening_changed', 'Le réglage de cet espace a changé. Relisez la liste avant de recommencer.');

export function spaceOpeningInput(value) {
  const { listed, openEntry, expectedRevision } = requireRecord(value);
  if (Object.keys(value).length !== 3 || typeof listed !== 'boolean' || typeof openEntry !== 'boolean' || openEntry && !listed
    || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= Number.MAX_SAFE_INTEGER) {
    throw invalid('Le réglage de visibilité est invalide.');
  }
  return { listed, openEntry, expectedRevision };
}

function oneOf(value, allowed, message) {
  const { action } = requireRecord(value);
  if (Object.keys(value).length !== 1 || !allowed.includes(action)) throw invalid(message);
  return action;
}
export const spaceEntryInput = value => oneOf(value, ['join', 'ask'], 'Choisissez de rejoindre ou de demander.');
export const spaceRequestInput = value => oneOf(value, ['accept', 'decline'], 'Acceptez ou refusez la demande.');

/** Qui ne peut plus profiter d’une entrée libre. Sans le contrat, rien ne se garde. */
export function createJoinRegister(db, installed) {
  const statements = new Map();
  const run = sql => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };
  return {
    /** Entrée par n’importe quel chemin : la demande et l’exclusion n’ont plus d’objet. */
    entered(organizationId, userId) {
      if (installed()) run('DELETE FROM organization_join_requests WHERE organization_id = ? AND user_id = ?').run(organizationId, userId);
    },
    /** Retirée par quelqu’un d’autre : une entrée libre la ferait revenir aussitôt. */
    expelled(organizationId, userId) {
      if (installed()) run(`INSERT INTO organization_join_requests (organization_id, user_id, pending, barred, requested_at) VALUES (?, ?, 0, 1, NULL)
        ON CONFLICT (organization_id, user_id) DO UPDATE SET pending = 0, barred = 1, requested_at = NULL`).run(organizationId, userId);
    },
  };
}

/**
 * Espaces à rejoindre. Fermé au départ. Qui administre rend l’espace visible des comptes de l’installation, puis choisit si l’on y entre
 * librement ou sur demande. Un espace invisible, inconnu ou fermé à cette personne reçoit la même réponse.
 */
export function createSpaceOpenings(db, { transaction, installed, organizations, audit, accountActive, requireCurrentSession, organizationVisible, now = Date.now }) {
  const statements = new Map();
  const run = sql => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };
  const settingOf = organizationId => {
    if (!installed()) return hidden;
    const row = run('SELECT revision, listed, open_entry FROM organization_openings WHERE organization_id = ?').get(organizationId);
    return row ? { revision: row.revision, listed: row.listed === 1, openEntry: row.open_entry === 1 } : hidden;
  };
  const oldest = () => now() - requestLifetime;

  /** Le journal retient les retraits antérieurs au contrat, ou faits sous une image qui l’ignore. Il les oublie après 10 000 autres. */
  const excluded = `a.organization_id = ? AND (a.type = 'organization.member.converted'
    OR a.type = 'organization.member.removed' AND (a.actor_id <> a.subject_id OR a.previous_role = 'guest'))`;
  const wasExcluded = (organizationId, userId) => Boolean(run(`SELECT 1 FROM organization_audit a WHERE ${excluded} AND a.subject_id = ? LIMIT 1`).get(organizationId, userId));

  /** Une seule requête décide de ce qui se voit, pour la liste comme pour le geste. */
  const openTo = `SELECT o.id, o.name, p.open_entry AS openEntry, coalesce(r.barred, 0) AS barred, r.requested_at AS requestedAt,
      (SELECT count(*) FROM organization_members m WHERE m.organization_id = o.id) AS members,
      (SELECT u.name FROM organization_members m JOIN users u ON u.id = m.user_id WHERE m.organization_id = o.id AND m.role = 'owner') AS administrator
    FROM organization_openings p JOIN organizations o ON o.id = p.organization_id
    LEFT JOIN organization_join_requests r ON r.organization_id = o.id AND r.user_id = :user
    WHERE p.listed = 1
      AND NOT EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id = o.id AND m.user_id = :user)
      AND NOT EXISTS (SELECT 1 FROM organization_member_suspensions s WHERE s.organization_id = o.id AND s.user_id = :user)`;
  const requested = row => row.requestedAt !== null && row.requestedAt > oldest();
  const entryOf = row => row.openEntry === 1 && row.barred === 0 ? 'join' : 'ask';
  const summary = row => ({ id: row.id, name: row.name, members: row.members, administrator: row.administrator, entry: entryOf(row),
    requested: entryOf(row) === 'ask' && requested(row) });

  function requireSession(principal) {
    requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
  }
  function requireAdministrator(organizationId, principal) {
    requireSession(principal);
    organizations.requireMembership(organizationId, principal.accountId, principal, 'administrator');
  }
  const pendingOf = organizationId => run(`SELECT r.user_id AS userId, u.name, u.email, r.requested_at AS requestedAt
    FROM organization_join_requests r JOIN users u ON u.id = r.user_id
    WHERE r.organization_id = ? AND r.pending = 1 AND r.requested_at > ?
      AND NOT EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id = r.organization_id AND m.user_id = r.user_id)
    ORDER BY r.requested_at, r.user_id`).all(organizationId, oldest()).filter(({ userId }) => accountActive(userId));
  function state(organizationId) {
    return { installed: installed(), ...settingOf(organizationId), requests: !installed() ? [] : pendingOf(organizationId)
      .map(({ requestedAt, ...person }) => ({ ...person, requestedAt: new Date(requestedAt).toISOString() })) };
  }
  const administratorsOf = organizationId => run('SELECT user_id AS id FROM organization_members WHERE organization_id = ?').all(organizationId)
    .map(({ id }) => id).filter(id => organizations.administers(organizationId, id));

  return {
    /** Espaces visibles dont ce compte n’est pas membre. Un espace en connexion obligatoire ne paraît qu’avec la preuve d’identité. */
    list(principal) {
      if (!installed()) return { installed: false, spaces: [] };
      return transaction(() => {
        requireSession(principal);
        const spaces = [];
        for (const row of run(`${openTo} ORDER BY o.name COLLATE NOCASE, o.id`).iterate({ user: principal.accountId })) {
          if (!organizationVisible(row.id, principal)) continue;
          spaces.push(summary(row));
          if (spaces.length === mostListed) break;
        }
        return { installed: true, spaces };
      }, 'DEFERRED');
    },
    /** `action` est celle que la page montrait : un réglage changé entre-temps ne fait pas entrer sans l’avoir dit. */
    enter(organizationId, principal, action) {
      if (!installed()) throw unavailable();
      const result = transaction(() => {
        requireSession(principal);
        const { accountId } = principal;
        const row = run(`${openTo} AND o.id = :id`).get({ user: accountId, id: organizationId });
        if (!row || !organizationVisible(organizationId, principal)) throw unavailable();
        if (entryOf(row) !== action) throw changed();
        if (action === 'join' && wasExcluded(organizationId, accountId)) {
          run(`INSERT INTO organization_join_requests (organization_id, user_id, pending, barred, requested_at) VALUES (?, ?, 0, 1, NULL)
            ON CONFLICT (organization_id, user_id) DO UPDATE SET barred = 1`).run(organizationId, accountId);
          return null;
        }
        if (action === 'join') {
          const change = organizations.admitFreely(organizationId, accountId);
          audit.record(organizationId, { type: 'organization.member.joined', actorId: accountId, subjectId: accountId, role: 'member' });
          return { ...change, entered: true, administrators: [] };
        }
        if (requested(row)) return { entered: false, administrators: [] };
        if (pendingOf(organizationId).length >= pendingPerSpace) {
          throw new RequestError(409, 'space_requests_full', 'Cet espace a déjà trop de demandes en attente. Réessayez plus tard.');
        }
        if (run('SELECT count(*) AS count FROM organization_join_requests WHERE user_id = ? AND requested_at > ?').get(accountId, oldest()).count >= pendingPerAccount) {
          throw new RequestError(409, 'space_requests_limit', phrase('Vous avez déjà {count} demandes récentes. Attendez une réponse avant d’en faire d’autres.', { count: pendingPerAccount }));
        }
        run(`INSERT INTO organization_join_requests (organization_id, user_id, pending, barred, requested_at) VALUES (?, ?, 1, 0, ?)
          ON CONFLICT (organization_id, user_id) DO UPDATE SET pending = 1, requested_at = excluded.requested_at`).run(organizationId, accountId, now());
        return { entered: false, administrators: administratorsOf(organizationId) };
      });
      // L’exclusion retrouvée reste écrite : la liste relue propose de demander.
      if (!result) throw changed();
      return result;
    },
    read(organizationId, principal) {
      return transaction(() => {
        requireAdministrator(organizationId, principal);
        return state(organizationId);
      }, 'DEFERRED');
    },
    change(organizationId, principal, { listed, openEntry, expectedRevision }) {
      return transaction(() => {
        requireAdministrator(organizationId, principal);
        if (!installed()) throw new RequestError(409, 'space_openings_not_installed', 'La personne qui exploite Canevif doit d’abord installer cette option.');
        const previous = settingOf(organizationId);
        if (previous.revision !== expectedRevision) throw changed();
        if (previous.listed === listed && previous.openEntry === openEntry) return state(organizationId);
        // Fermer ne se refuse jamais ; seule l’ouverture se compte, ce qui borne aussi les allers et retours.
        if (listed && !previous.listed || openEntry && !previous.openEntry) audit.admitReversible(organizationId, principal.accountId, 2);
        if (listed && !previous.listed && run(`SELECT count(*) AS count FROM organization_openings p JOIN organization_members m ON m.organization_id = p.organization_id AND m.role = 'owner'
          WHERE p.listed = 1 AND m.user_id = (SELECT user_id FROM organization_members WHERE organization_id = ? AND role = 'owner')`).get(organizationId).count >= listedPerOwner) {
          throw new RequestError(409, 'space_openings_limit', phrase('Le propriétaire a déjà {count} espaces visibles. Cachez-en un d’abord.', { count: listedPerOwner }));
        }
        if (openEntry) run(`INSERT INTO organization_join_requests (organization_id, user_id, pending, barred, requested_at)
          SELECT DISTINCT a.organization_id, a.subject_id, 0, 1, NULL FROM organization_audit a JOIN users u ON u.id = a.subject_id
          WHERE ${excluded} AND NOT EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id = a.organization_id AND m.user_id = a.subject_id)
          ON CONFLICT (organization_id, user_id) DO UPDATE SET barred = 1`).run(organizationId);
        run(`INSERT INTO organization_openings (organization_id, revision, listed, open_entry, changed_by, changed_at) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (organization_id) DO UPDATE SET revision = excluded.revision, listed = excluded.listed, open_entry = excluded.open_entry,
            changed_by = excluded.changed_by, changed_at = excluded.changed_at`)
          .run(organizationId, previous.revision + 1, Number(listed), Number(openEntry), principal.accountId, now());
        if (!listed) run('UPDATE organization_join_requests SET pending = 0, requested_at = NULL WHERE organization_id = ? AND pending = 1').run(organizationId);
        const record = type => audit.record(organizationId, { type, actorId: principal.accountId });
        if (listed !== previous.listed) record(`organization.opening.${listed ? 'listed' : 'hidden'}`);
        if (openEntry !== previous.openEntry) record(`organization.entry.${openEntry ? 'opened' : 'closed'}`);
        return state(organizationId);
      });
    },
    decide(organizationId, principal, userId, action) {
      if (!installed()) throw new RequestError(404, 'not_found', 'Ressource introuvable.');
      return transaction(() => {
        requireAdministrator(organizationId, principal);
        if (!pendingOf(organizationId).some(person => person.userId === userId)) {
          throw new RequestError(409, 'space_request_closed', 'Cette demande est déjà traitée ou a expiré.');
        }
        const record = type => audit.record(organizationId, { type, actorId: principal.accountId, subjectId: userId, ...(action === 'accept' && { role: 'member' }) });
        if (action === 'decline') {
          run('UPDATE organization_join_requests SET pending = 0, barred = 1 WHERE organization_id = ? AND user_id = ?').run(organizationId, userId);
          record('organization.join.declined');
          return { change: null, opening: state(organizationId) };
        }
        audit.admitAccess(organizationId, principal.accountId);
        const change = organizations.admitFreely(organizationId, userId, { decided: true });
        record('organization.join.accepted');
        return { change, opening: state(organizationId) };
      });
    },
    /** Pour la cloche : un nombre par espace que l’on administre, sans nom. */
    waiting(principal) {
      if (!installed()) return [];
      return transaction(() => {
        requireSession(principal);
        return run(`SELECT o.id, o.name FROM organization_members m JOIN organizations o ON o.id = m.organization_id
          WHERE m.user_id = ? AND EXISTS (SELECT 1 FROM organization_join_requests r WHERE r.organization_id = o.id AND r.pending = 1)
          ORDER BY o.name COLLATE NOCASE, o.id`).all(principal.accountId)
        .filter(({ id }) => organizations.administers(id, principal.accountId) && organizationVisible(id, principal))
        .map(({ id, name }) => ({ organizationId: id, organizationName: name, count: pendingOf(id).length })).filter(({ count }) => count > 0);
      }, 'DEFERRED');
    },
  };
}
