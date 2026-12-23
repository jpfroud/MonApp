import { attachmentFormatOf, attachmentKinds } from './attachment-kinds.mjs';
import { invalid, requireRecord, RequestError } from './validation.mjs';

const listing = new Set(['except', 'only']);
const modes = new Set(['all', 'none', ...listing]);
const invalidPolicy = () => invalid('Le réglage des fichiers est invalide.');
const open = Object.freeze({ mode: 'all', kinds: [], revision: 0 });

/** Un type que cette version ne connaît pas encore suit le mode : fermé sous « none » et « only », ouvert sous « all » et « except ». */
const allows = ({ mode, kinds }, kind) => mode === 'all' || (mode === 'except' ? !kinds.includes(kind) : mode === 'only' && kinds.includes(kind));
const unknownKind = 'unknown';
/** Vrai si `next` autorise un type que `current` bloque, ou laisserait passer un type futur. */
const loosens = (current, next) => [...attachmentKinds, unknownKind].some(kind => allows(next, kind) && !allows(current, kind));

export function organizationFilePolicyInput(value) {
  const { mode, kinds, expectedRevision } = requireRecord(value);
  if (Object.keys(value).length !== 3 || !modes.has(mode) || !Array.isArray(kinds) || new Set(kinds).size !== kinds.length
    || !kinds.every(kind => attachmentKinds.includes(kind)) || listing.has(mode) !== kinds.length > 0
    || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= Number.MAX_SAFE_INTEGER) throw invalidPolicy();
  return { mode, kinds: attachmentKinds.filter(kind => kinds.includes(kind)), expectedRevision };
}

/**
 * Les types de fichiers qu’un invité peut télécharger dans les tableaux d’un espace. Un visiteur par lien n’atteint aucun fichier.
 * Contrat facultatif absent : rien n’est restreint, et le réglage n’existe pas.
 */
export function createOrganizationFilePolicy(db, { transaction, installed, organizations, requireCurrentSession, recordEvent, now = Date.now }) {
  const statements = new Map();
  const run = sql => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  };
  function current(organizationId) {
    const row = run('SELECT mode, kinds, revision FROM organization_file_policies WHERE organization_id = ?').get(organizationId);
    return row ? { mode: row.mode, kinds: JSON.parse(row.kinds), revision: row.revision } : open;
  }
  function authorize(organizationId, principal) {
    if (!installed()) throw new RequestError(404, 'not_found', 'Ressource introuvable.');
    requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
    organizations.requireMembership(organizationId, principal.accountId, principal, 'administrator');
    return organizations.roleOf(organizationId, principal.accountId) === 'owner';
  }

  return {
    /** À appeler dans la transaction qui rend le fichier. Rend un jugement par type vérifié (`media_type`), jamais par nom. */
    blockedFor(boardId, userId) {
      const organizationId = organizations.guestSpaceOf(boardId, userId);
      if (!organizationId) return () => false;
      const policy = current(organizationId);
      return mediaType => !allows(policy, attachmentFormatOf(mediaType)?.kind ?? unknownKind);
    },
    read(organizationId, principal) {
      return transaction(() => {
        const mayLoosen = authorize(organizationId, principal);
        return { ...current(organizationId), mayLoosen };
      }, 'DEFERRED');
    },
    change(organizationId, principal, input) {
      const { mode, kinds, expectedRevision } = organizationFilePolicyInput(input);
      return transaction(() => {
        const mayLoosen = authorize(organizationId, principal);
        const previous = current(organizationId);
        if (previous.revision !== expectedRevision) {
          throw new RequestError(409, 'file_policy_changed', 'Le réglage des fichiers a changé. Vérifiez-le avant d’enregistrer de nouveau.');
        }
        if (mode === previous.mode && JSON.stringify(kinds) === JSON.stringify(previous.kinds)) return { policy: { ...previous, mayLoosen }, boardIds: [] };
        if (!mayLoosen && loosens(previous, { mode, kinds })) {
          throw new RequestError(403, 'file_policy_owner_only', 'Seul le propriétaire de l’espace autorise de nouveau un type de fichier bloqué.');
        }
        const revision = previous.revision + 1;
        run(`INSERT INTO organization_file_policies (organization_id, revision, mode, kinds, changed_by, changed_at) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (organization_id) DO UPDATE SET revision = excluded.revision, mode = excluded.mode, kinds = excluded.kinds,
            changed_by = excluded.changed_by, changed_at = excluded.changed_at`)
          .run(organizationId, revision, mode, JSON.stringify(kinds), principal.accountId, now());
        recordEvent(organizationId, { type: 'organization.file_policy.changed', actorId: principal.accountId });
        return { policy: { mode, kinds, revision, mayLoosen },
          boardIds: run('SELECT board_id FROM organization_boards WHERE organization_id = ?').all(organizationId).map(row => row.board_id) };
      });
    },
  };
}

export const blockedFile = () => new RequestError(403, 'attachment_blocked',
  'L’espace de travail ne permet pas aux invités d’ouvrir ce type de fichier. Demandez-le à un membre.');
