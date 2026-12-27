import { createOwnershipRecovery } from './organization-ownership-recovery.mjs';
import { longestMaximumHours } from './organization-visitor-options.mjs';
import { heard, named, phrase, spoken } from './phrase.mjs';
import { emailAddress, invalid, nameText, requireRecord, RequestError } from './validation.mjs';

/** Une suspension décidée ici reste visible au journal avant de permettre de confier les espaces de la personne. */
export const reassignmentDelay = 7 * 24 * 3_600_000;
const pageSize = 50;
const visitorModes = ['closed', 'read', 'contribute'];
const missing = () => new RequestError(404, 'not_found', 'Ressource introuvable.');
const conflict = (code, message) => new RequestError(409, code, message);

function exactly(input, keys) {
  const record = requireRecord(input);
  if (Object.keys(record).length !== keys.length || !keys.every(key => Object.hasOwn(record, key))) throw invalid('Demande invalide.');
  return record;
}
const identifier = value => {
  if (typeof value !== 'string' || !value || value.length > 64) throw invalid('Identifiant invalide.');
  return value;
};

export function applicationSettingsInput(input) {
  const { visitorMode, visitorMaxHours, visitorsUnderSso, spaceCreation, expectedRevision } = exactly(input, ['visitorMode', 'visitorMaxHours', 'visitorsUnderSso', 'spaceCreation', 'expectedRevision']);
  if (!visitorModes.includes(visitorMode) || typeof visitorsUnderSso !== 'boolean' || !['everyone', 'administrators'].includes(spaceCreation)
    || !Number.isSafeInteger(visitorMaxHours) || visitorMaxHours < 1 || visitorMaxHours > longestMaximumHours
    || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= Number.MAX_SAFE_INTEGER) throw invalid('Le réglage de l’installation est invalide.');
  return { visitorMode, visitorMaxHours, visitorsUnderSso, spaceCreation, expectedRevision };
}
export const applicationOwnerInput = input => {
  const { from, to } = exactly(input, ['from', 'to']);
  return { from: identifier(from), to: identifier(to) };
};
export const applicationSpaceInput = input => {
  const { name, ownerEmail } = exactly(input, ['name', 'ownerEmail']);
  return { name: nameText(name, 'Le nom de l’espace', 120), ownerEmail: emailAddress(ownerEmail) };
};
export const applicationAccountInput = input => {
  const { suspended } = exactly(input, ['suspended']);
  if (typeof suspended !== 'boolean') throw invalid('État du compte invalide.');
  return suspended;
};
export function applicationListQuery(params) {
  if ([...params.keys()].some(key => !['q', 'page'].includes(key)) || params.getAll('q').length > 1 || params.getAll('page').length > 1) throw invalid('Recherche invalide.');
  const query = (params.get('q') ?? '').trim();
  const page = params.has('page') ? Number(params.get('page')) : 0;
  if (query.length > 120 || !Number.isSafeInteger(page) || page < 0 || page > 10_000) throw invalid('Recherche invalide.');
  return { query, page };
}

/**
 * L’administration de toute l’installation. Aucune réponse ne porte un titre de tableau, un salon ou un contenu.
 * Le rôle se donne sur le serveur (`manage-accounts.mjs administrator`), jamais ici.
 */
export function createApplicationAdministration(db, { transaction, rules, requireCurrentSession, requireVerifiedIdentity, managed, createSpace, closeAccount, reopenAccount, state, now = Date.now }) {
  const statements = new Map();
  const run = sql => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };
  const authorized = (principal, work, mode) => transaction(() => {
    requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
    // Même réponse qu’une adresse inconnue : rien ne dit à un autre compte que cette page existe.
    if (!rules.isAdministrator(principal.accountId)) throw missing();
    requireVerifiedIdentity(principal);
    return work();
  }, mode);
  const read = (principal, work) => authorized(principal, work, 'DEFERRED');
  const pattern = query => `%${query.replace(/[\\%_]/gu, '\\$&')}%`;
  const paged = (rows, page) => ({ rows: rows.slice(0, pageSize), page, more: rows.length > pageSize });
  const recovery = () => createOwnershipRecovery(db, { transaction: work => work() });

  /** Ce qui empêche de confier l’espace : son propriétaire est encore là, ou suspendu ici depuis trop peu de temps. */
  function assignableAt(ownerId) {
    if (managed(ownerId)?.active === false) return { assignable: true };
    const suspendedAt = rules.suspendedAt(ownerId);
    if (suspendedAt === null) return { assignable: false };
    const from = suspendedAt + reassignmentDelay;
    return from <= now() ? { assignable: true } : { assignable: false, assignableFrom: from };
  }
  function account(id) {
    const row = run('SELECT id, name, email FROM users WHERE id = ?').get(id);
    if (!row) throw missing();
    return row;
  }
  function stateOf(id) {
    const directory = managed(id);
    return { managed: Boolean(directory), suspended: rules.suspendedAt(id) !== null, directorySuspended: directory?.active === false, administrator: rules.isAdministrator(id) };
  }
  /** Un compte de l’annuaire se lit seulement ; un administrateur se retire d’abord sur le serveur. */
  function requireChangeable(principal, id) {
    account(id);
    if (id === principal.accountId) throw conflict('application_account_self', 'Votre propre compte se gère depuis « Mon compte ».');
    if (rules.isAdministrator(id)) throw conflict('application_account_administrator', 'Cette personne administre Canevif. La personne qui l’exploite doit d’abord lui retirer ce rôle.');
  }
  const requireLocal = id => {
    if (managed(id)) throw conflict('application_account_managed', 'Ce compte est géré par l’annuaire de l’organisation. Changez-le dans l’annuaire.');
  };

  function spaceSummary(id) {
    const { organization, owner, candidates } = recovery().inspect(id);
    const { active: _active, owned: _owned, ...person } = owner;
    return { id: organization.id, name: organization.name, owner: person, ...assignableAt(owner.id),
      members: candidates.map(({ id: userId, name, email, role, obstacle }) => ({ id: userId, name, email, role, obstacle: obstacle && String(obstacle), ...(obstacle && { obstaclePhrase: spoken(obstacle).phrase }) })) };
  }
  const requireSpace = id => { if (!run('SELECT 1 FROM organizations WHERE id = ?').get(id)) throw missing();
    if (!run("SELECT 1 FROM organization_members WHERE organization_id = ? AND role = 'owner'").get(id)) throw conflict('application_space_orphan', 'Cet espace n’a plus de propriétaire. Demandez à la personne qui exploite Canevif de restaurer une sauvegarde saine.');
  };

  return {
    isAdministrator: rules.isAdministrator,
    /** Session, rôle et identité vérifiée, pour une rubrique qui ne lit rien ici. */
    authorize: principal => read(principal, () => {}),
    settings: principal => read(principal, () => ({ settings: rules.settings(), ...state() })),
    changeSettings(principal, { expectedRevision, ...next }) {
      return authorized(principal, () => {
        const { revision, ...previous } = rules.settings();
        if (revision !== expectedRevision) throw conflict('application_settings_changed', 'Le réglage a changé entre-temps. Vérifiez-le avant d’enregistrer de nouveau.');
        const changes = Object.fromEntries(Object.entries(next).filter(([key, value]) => previous[key] !== value).map(([key, value]) => [key, [previous[key], value]]));
        if (!Object.keys(changes).length) return { settings: rules.settings(), changed: false, retiredLinks: 0 };
        run(`INSERT INTO application_settings (id, revision, visitor_mode, visitor_max_hours, visitors_under_sso, space_creation) VALUES (1, ?, ?, ?, ?, ?)
          ON CONFLICT (id) DO UPDATE SET revision = excluded.revision, visitor_mode = excluded.visitor_mode, visitor_max_hours = excluded.visitor_max_hours,
            visitors_under_sso = excluded.visitors_under_sso, space_creation = excluded.space_creation`)
          .run(revision + 1, next.visitorMode, next.visitorMaxHours, Number(next.visitorsUnderSso), next.spaceCreation);
        const retiredLinks = rules.retireVisitorLinks();
        rules.record({ type: 'application.settings.changed', actorId: principal.accountId, details: { changes, retiredLinks }, at: now() });
        return { settings: rules.settings(), changed: true, retiredLinks };
      });
    },
    spaces(principal, { query, page }) {
      return read(principal, () => {
        const { rows, ...rest } = paged(run(`SELECT o.id, o.name, u.id AS ownerId, u.name AS ownerName, u.email AS ownerEmail,
            (SELECT count(*) FROM organization_members m WHERE m.organization_id = o.id) AS members,
            (SELECT count(*) FROM organization_boards l JOIN boards b ON b.id = l.board_id WHERE l.organization_id = o.id AND b.archived = 0) AS boards,
            coalesce((SELECT p.mode FROM organization_visitor_link_policies p WHERE p.organization_id = o.id), 'closed') AS visitors
          FROM organizations o LEFT JOIN organization_members w ON w.organization_id = o.id AND w.role = 'owner' LEFT JOIN users u ON u.id = w.user_id
          WHERE o.name LIKE :pattern ESCAPE '\\' OR u.name LIKE :pattern ESCAPE '\\' OR u.email LIKE :pattern ESCAPE '\\'
          ORDER BY o.name COLLATE NOCASE, o.id LIMIT ${pageSize + 1} OFFSET :skip`).all({ pattern: pattern(query), skip: page * pageSize }), page);
        return { ...rest, spaces: rows.map(({ id, name, ownerId, ownerName, ownerEmail, members, boards, visitors }) => {
          const owner = ownerId && stateOf(ownerId);
          return { id, name, members, boards, visitors, owner: ownerId && { id: ownerId, name: ownerName, email: ownerEmail },
            state: !ownerId ? 'orphan' : owner.suspended || owner.directorySuspended ? 'owner-suspended' : 'active' };
        }) };
      });
    },
    space: (principal, id) => read(principal, () => { requireSpace(id); return { space: spaceSummary(id) }; }),
    createSpace(principal, { name, ownerEmail }) {
      return authorized(principal, () => {
        const owner = run('SELECT id, name, email FROM users WHERE email = ?').get(ownerEmail);
        const { suspended, directorySuspended } = owner ? stateOf(owner.id) : {};
        if (!owner || suspended || directorySuspended) throw conflict('application_space_owner', 'Aucun compte actif n’utilise cette adresse.');
        if (owner.id === principal.accountId) throw conflict('application_space_self', 'Pour vous-même, créez l’espace depuis l’accueil.');
        const space = createSpace(owner.id, name, principal.accountId);
        rules.record({ type: 'application.space.created', actorId: principal.accountId, subjectId: owner.id, organizationId: space.id, at: now() });
        return { space: { id: space.id, name: space.name }, ownerId: owner.id };
      });
    },
    assignSpace(principal, id, { from, to }) {
      return authorized(principal, () => {
        requireSpace(id);
        const space = spaceSummary(id);
        if (space.owner.id !== from) throw conflict('application_space_changed', 'Le propriétaire de cet espace a changé. Relisez la fiche.');
        if (to === principal.accountId) throw conflict('application_space_self', 'Vous ne pouvez pas vous confier un espace : ce rôle ne donne accès à aucun contenu.');
        if (!space.assignable) throw conflict('application_space_owner_present', space.assignableFrom
          ? 'Le compte du propriétaire est suspendu depuis moins de sept jours.' : 'Le propriétaire est toujours actif : il cède lui-même son espace.');
        const heir = space.members.find(({ id: userId }) => userId === to);
        if (!heir) throw conflict('application_space_heir', 'La personne choisie n’est pas membre de cet espace.');
        if (heir.obstacle) throw conflict('application_space_heir', phrase('Cette personne ne peut pas recevoir l’espace : {obstacle}.', { obstacle: heir.obstaclePhrase ? heard({ phrase: heir.obstaclePhrase }) : named(heir.obstacle) }));
        recovery().assign(id, { from, to, actorId: principal.accountId });
        rules.record({ type: 'application.space.assigned', actorId: principal.accountId, subjectId: to, organizationId: id, details: { from }, at: now() });
        return { space: spaceSummary(id), people: [from, to] };
      });
    },
    accounts(principal, { query, page }) {
      return read(principal, () => {
        const { rows, ...rest } = paged(run(`SELECT u.id, u.name, u.email,
            (SELECT max(d.created_at) FROM sessions s JOIN session_metadata d ON d.token_hash = s.token_hash WHERE s.user_id = u.id AND s.expires_at > :time) AS lastSession,
            (SELECT count(*) FROM organization_members m WHERE m.user_id = u.id) AS spaces
          FROM users u WHERE u.name LIKE :pattern ESCAPE '\\' OR u.email LIKE :pattern ESCAPE '\\'
          ORDER BY u.name COLLATE NOCASE, u.id LIMIT ${pageSize + 1} OFFSET :skip`).all({ time: now(), pattern: pattern(query), skip: page * pageSize }), page);
        return { ...rest, accounts: rows.map(row => ({ ...row, ...stateOf(row.id) })) };
      });
    },
    account: (principal, id) => read(principal, () => ({ account: { ...account(id), ...stateOf(id),
      memberships: run(`SELECT o.id, o.name, m.role FROM organization_members m JOIN organizations o ON o.id = m.organization_id
        WHERE m.user_id = ? ORDER BY o.name COLLATE NOCASE, o.id LIMIT 200`).all(id) } })),
    setSuspended(principal, id, suspended) {
      return authorized(principal, () => {
        requireChangeable(principal, id);
        // Lever reste possible si l’annuaire a repris le compte depuis : sinon plus personne ne le pourrait.
        if (suspended) requireLocal(id);
        if (suspended === (rules.suspendedAt(id) !== null)) return { changed: false, endedSessionHashes: [], state: stateOf(id) };
        let endedSessionHashes = [];
        if (suspended) {
          endedSessionHashes = closeAccount(id);
          run('INSERT INTO application_account_suspensions (user_id, suspended_at) VALUES (?, ?)').run(id, now());
        } else {
          run('DELETE FROM application_account_suspensions WHERE user_id = ?').run(id);
          if (managed(id)?.active !== false) reopenAccount(id);
        }
        rules.record({ type: `application.account.${suspended ? 'suspended' : 'reactivated'}`, actorId: principal.accountId, subjectId: id, at: now() });
        return { changed: true, endedSessionHashes, state: stateOf(id) };
      });
    },
    endSessions(principal, id) {
      return authorized(principal, () => {
        requireChangeable(principal, id);
        requireLocal(id);
        const ended = run('DELETE FROM sessions WHERE user_id = ? RETURNING token_hash').all(id).map(row => row.token_hash);
        if (ended.length) rules.record({ type: 'application.sessions.ended', actorId: principal.accountId, subjectId: id, details: { count: ended.length }, at: now() });
        return ended;
      });
    },
    audit(principal, { page }) {
      return read(principal, () => {
        const { rows, ...rest } = paged(run(`SELECT a.ordinal AS id, a.type, a.actor_id AS actorId, actor.name AS actorName, a.subject_id AS subjectId, subject.name AS subjectName,
            a.organization_id AS spaceId, o.name AS spaceName, a.details, a.created_at AS createdAt
          FROM application_audit a LEFT JOIN users actor ON actor.id = a.actor_id LEFT JOIN users subject ON subject.id = a.subject_id
          LEFT JOIN organizations o ON o.id = a.organization_id ORDER BY a.ordinal DESC LIMIT ${pageSize + 1} OFFSET ?`).all(page * pageSize), page);
        return { ...rest, events: rows.map(row => ({ ...row, details: row.details && JSON.parse(row.details) })) };
      });
    },
  };
}
