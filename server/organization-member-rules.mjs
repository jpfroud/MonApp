import { invalid, requireRecord, RequestError } from './validation.mjs';

/**
 * Ce que l’espace laisse à ses membres : inviter sur un tableau que l’on peut modifier, créer un salon.
 * Étape 0007, sans lien vers les tables existantes : une version plus ancienne ignore cette table et la laisse intacte.
 */
export const organizationMemberRulesSchema = `
  CREATE TABLE IF NOT EXISTS organization_member_rules (
    organization_id TEXT PRIMARY KEY NOT NULL,
    revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
    editors_invite INTEGER NOT NULL CHECK (editors_invite IN (0, 1)),
    members_create_rooms INTEGER NOT NULL CHECK (members_create_rooms IN (0, 1)),
    changed_by TEXT NOT NULL,
    changed_at INTEGER NOT NULL CHECK (changed_at >= 0)
  ) STRICT, WITHOUT ROWID;
`;

const open = Object.freeze({ editorsInvite: true, membersCreateRooms: true, revision: 0 });

export function organizationMemberRulesInput(value) {
  const { editorsInvite, membersCreateRooms, expectedRevision } = requireRecord(value);
  if (Object.keys(value).length !== 3 || typeof editorsInvite !== 'boolean' || typeof membersCreateRooms !== 'boolean'
    || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= Number.MAX_SAFE_INTEGER) throw invalid('Le réglage des membres est invalide.');
  return { editorsInvite, membersCreateRooms, expectedRevision };
}

/** `requireMembership` arrive avec les espaces, qui lisent eux-mêmes ces règles. */
export function createOrganizationMemberRules(db, { transaction, requireMembership, requireCurrentSession, recordEvent, invitesClosed, now = Date.now }) {
  const select = db.prepare('SELECT editors_invite, members_create_rooms, revision FROM organization_member_rules WHERE organization_id = ?');
  const save = db.prepare(`INSERT INTO organization_member_rules (organization_id, revision, editors_invite, members_create_rooms, changed_by, changed_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (organization_id) DO UPDATE SET revision = excluded.revision, editors_invite = excluded.editors_invite,
      members_create_rooms = excluded.members_create_rooms, changed_by = excluded.changed_by, changed_at = excluded.changed_at`);

  function current(organizationId) {
    const row = select.get(organizationId);
    return row ? { editorsInvite: row.editors_invite === 1, membersCreateRooms: row.members_create_rooms === 1, revision: row.revision } : open;
  }
  function authorize(organizationId, principal) {
    requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
    requireMembership(organizationId, principal.accountId, principal, 'administrator');
  }

  return {
    /** À lire dans la transaction du geste. */
    current,
    read(organizationId, principal) {
      return transaction(() => { authorize(organizationId, principal); return current(organizationId); }, 'DEFERRED');
    },
    change(organizationId, principal, input) {
      const { editorsInvite, membersCreateRooms, expectedRevision } = organizationMemberRulesInput(input);
      return transaction(() => {
        authorize(organizationId, principal);
        const previous = current(organizationId);
        if (previous.revision !== expectedRevision) {
          throw new RequestError(409, 'member_rules_changed', 'Le réglage des membres a changé. Vérifiez-le avant d’enregistrer de nouveau.');
        }
        if (previous.editorsInvite === editorsInvite && previous.membersCreateRooms === membersCreateRooms) return previous;
        const revision = previous.revision + 1;
        save.run(organizationId, revision, Number(editorsInvite), Number(membersCreateRooms), principal.accountId, now());
        if (!editorsInvite) invitesClosed(organizationId);
        // Une ligne par règle, dans son sens : « les droits des membres ont changé » n’apprenait rien.
        for (const [name, before, after] of [['editor_invites', previous.editorsInvite, editorsInvite], ['member_rooms', previous.membersCreateRooms, membersCreateRooms]]) {
          if (before !== after) recordEvent(organizationId, { type: `organization.${name}.${after ? 'opened' : 'closed'}`, actorId: principal.accountId });
        }
        return { editorsInvite, membersCreateRooms, revision };
      });
    },
  };
}
