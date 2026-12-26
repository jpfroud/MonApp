import { invalid, requireRecord, RequestError } from './validation.mjs';

/** Sept jours : ce qu’un propriétaire de tableau pouvait donner avant ce réglage, et tant que personne ne l’a changé. */
export const standardMaximumHours = 168;
/** Un an, et le maximum d’un tableau personnel. « Sans date de fin » attend une décision du propriétaire de Canevif. */
export const longestMaximumHours = 8_760;
const closed = Object.freeze({ revision: 0, ssoVersion: null, changedBy: null, maxHours: standardMaximumHours });

export function organizationVisitorOptionsInput(value) {
  const { visitorsUnderSso, maxHours, expectedRevision } = requireRecord(value);
  if (Object.keys(value).length !== 3 || typeof visitorsUnderSso !== 'boolean'
    || !Number.isSafeInteger(maxHours) || maxHours < 1 || maxHours > longestMaximumHours
    || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= Number.MAX_SAFE_INTEGER) {
    throw invalid('Le réglage des visiteurs est invalide.');
  }
  return { visitorsUnderSso, maxHours, expectedRevision };
}

/**
 * Deux réglages d’un espace pour ses liens visiteurs : les permettre quand la connexion de l’organisation est obligatoire, et leur durée maximale.
 * Contrat facultatif absent, ou réglage jamais touché : fermés sous connexion obligatoire, sept jours au plus.
 */
export function createOrganizationVisitorOptions(db, { transaction, installed, rules, readSsoPolicy, ssoGuarded, ownerProblem, authorizeOwner, authorizeReader, retireLinks, recordEvent, now = Date.now }) {
  const statements = new Map();
  const run = sql => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };
  function current(organizationId) {
    if (!installed()) return closed;
    return run('SELECT revision, sso_version AS ssoVersion, max_hours AS maxHours, changed_by AS changedBy FROM organization_visitor_options WHERE organization_id = ?').get(organizationId) ?? closed;
  }
  const ownedBy = (organizationId, accountId) => run("SELECT 1 FROM main.organization_members WHERE organization_id = ? AND user_id = ? AND role = 'owner'").get(organizationId, accountId) !== undefined;
  /**
   * La permission vaut pour la version de la connexion en vigueur au moment du geste : la régler de nouveau referme.
   * Elle vaut aussi pour la personne propriétaire qui l’a donnée : après une cession, la suivante l’accorde à son tour.
   * Un espace fermé à ses membres, faute de propriétaire en règle, l’est aussi à ses visiteurs.
   */
  const permits = (organizationId, policy) => policy.enforced === 1 && Number.isSafeInteger(policy.version) && policy.version > 0
    && current(organizationId).ssoVersion === policy.version && ownedBy(organizationId, current(organizationId).changedBy) && !ownerProblem(organizationId);
  function state(organizationId) {
    const { revision, maxHours } = current(organizationId);
    const policy = readSsoPolicy?.(organizationId);
    const ssoEnforced = Boolean(policy) && policy.enforced !== 0;
    const ceiling = rules.settings();
    return { installed: installed(), revision, maxHours, ssoEnforced,
      ...(ceiling.revision > 0 && { application: { maxHours: ceiling.visitorMaxHours, visitorsUnderSso: ceiling.visitorsUnderSso } }), visitorsUnderSso: ssoEnforced && permits(organizationId, policy) };
  }

  return {
    installed,
    current,
    permits,
    /** La personne qui a permis les visiteurs est suspendue : les liens donnés sous son accord ne rouvrent pas à son retour. */
    retireGivenBy(accountId) {
      if (!installed()) return;
      for (const { id } of run('SELECT organization_id AS id FROM organization_visitor_options WHERE changed_by = ? AND sso_version IS NOT NULL').all(accountId)) retireLinks(id);
    },
    read(organizationId, principal) {
      return transaction(() => {
        authorizeReader(principal, organizationId);
        return state(organizationId);
      }, 'DEFERRED');
    },
    change(organizationId, principal, input) {
      const { visitorsUnderSso, maxHours, expectedRevision } = organizationVisitorOptionsInput(input);
      return transaction(() => {
        authorizeOwner(principal, organizationId);
        if (!installed()) {
          throw new RequestError(409, 'visitor_options_not_installed', 'La personne qui exploite Canevif doit d’abord installer cette option.');
        }
        const previous = state(organizationId);
        if (previous.revision !== expectedRevision) {
          throw new RequestError(409, 'visitor_options_changed', 'Le réglage des visiteurs a changé. Vérifiez-le avant d’enregistrer de nouveau.');
        }
        if (visitorsUnderSso && !previous.ssoEnforced) {
          throw new RequestError(409, 'visitor_options_sso_inactive', 'La connexion de l’organisation n’est pas obligatoire : il n’y a rien à autoriser.');
        }
        if (visitorsUnderSso && !rules.settings().visitorsUnderSso) {
          throw new RequestError(409, 'visitor_options_application', 'L’administration générale de Canevif n’autorise pas les visiteurs sous connexion obligatoire.');
        }
        // Sans le contrôle d’identité, posé au démarrage, rien ne prouverait celle de la personne propriétaire.
        if (visitorsUnderSso && !ssoGuarded()) {
          throw new RequestError(409, 'visitor_options_restart_required', 'La connexion obligatoire vient d’être réglée : ce serveur doit d’abord être relancé.');
        }
        if (visitorsUnderSso === previous.visitorsUnderSso && maxHours === previous.maxHours) return previous;
        run(`INSERT INTO organization_visitor_options (organization_id, revision, sso_version, max_hours, changed_by, changed_at) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (organization_id) DO UPDATE SET revision = excluded.revision, sso_version = excluded.sso_version, max_hours = excluded.max_hours,
            changed_by = excluded.changed_by, changed_at = excluded.changed_at`)
          .run(organizationId, previous.revision + 1, visitorsUnderSso ? readSsoPolicy(organizationId).version : null, maxHours, principal.accountId, now());
        retireLinks(organizationId);
        const record = type => recordEvent(organizationId, { type, actorId: principal.accountId });
        if (visitorsUnderSso !== previous.visitorsUnderSso) record(`organization.visitor_sso.${visitorsUnderSso ? 'allowed' : 'closed'}`);
        if (maxHours !== previous.maxHours) record('organization.visitor_duration.changed');
        return state(organizationId);
      });
    },
  };
}
