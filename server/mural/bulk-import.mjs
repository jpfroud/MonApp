import { createHash } from 'node:crypto';
import { normalizeNativeRichTextFormats } from '../board-native-rich-text.mjs';
import { normalizeMindMapArchive } from '../mind-map.mjs';
import { archiveRecoveryWindow } from '../board-archive.mjs';
import { RequestError } from '../validation.mjs';

/**
 * Import en masse des tableaux de Mural dans un espace, réservé à son propriétaire.
 *
 * Le reçu vit dans `board_import_requests`. Son identifiant contient « / », qu’une demande ne peut pas envoyer comme
 * `importId` : personne ne fabrique un reçu de ce type par l’import ordinaire. Son empreinte porte le passage et la
 * version du tableau dans Mural.
 */
const receiptPrefix = 'mural/';
const digest = value => createHash('sha256').update(value).digest('hex');
const receiptId = (organizationId, muralId) => receiptPrefix + digest(`${organizationId}\n${muralId}`);
const versionOf = updatedOn => digest(String(updatedOn ?? '')).slice(0, 32);

const undone = ' annulé';

/**
 * Tables que l’import, l’ouverture d’un tableau ou l’analyse de l’espace remplissent sans geste de personne. Toute autre
 * table liée au tableau compte comme un usage, y compris celle qu’une version future ajoutera : l’annulation garde alors
 * le tableau, plutôt que d’effacer un vote, une note privée ou une réponse que la restauration ne rendrait pas.
 */
const unattended = new Set(['board_import_requests', 'board_members', 'board_draft_scopes', 'board_objects', 'organization_boards', 'organization_audit',
  'board_classifications', 'board_automatic_classifications', 'board_discovery_jobs', 'library_search_documents', 'library_search_object_generations',
  'board_rich_text', 'board_appearance', 'board_canvas_bounds', 'board_local_data_keys', 'board_archive_dates', 'board_retention_holds']);

function untouchedQuery(db) {
  const usage = db.prepare(`SELECT m.name AS tableName, c.name AS columnName FROM sqlite_schema m JOIN pragma_table_info(m.name) c
    WHERE m.type = 'table' AND (c.name = 'board_id' OR c.name LIKE '%\\_board\\_id' ESCAPE '\\') ORDER BY m.name, c.cid`).all().filter(({ tableName }) => !unattended.has(tableName));
  return db.prepare(`SELECT 1 FROM boards b WHERE b.id = ? AND b.archived = 0 AND b.revision = 0 AND b.updated_at = b.created_at
    AND NOT EXISTS (SELECT 1 FROM board_retention_holds h WHERE h.board_id = b.id AND h.held_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.user_id <> b.owner_id)
    ${usage.map(({ tableName, columnName }) => `AND NOT EXISTS (SELECT 1 FROM "${tableName}" t WHERE t."${columnName}" = b.id)`).join('\n    ')}`);
}

/** Qui verrait un tableau rangé dans ce salon : les personnes et leur rôle, pas seulement leur nombre. */
const accessOf = people => digest(JSON.stringify(people.map(({ userId, role }) => [userId, role]).sort(([left], [right]) => left < right ? -1 : 1))).slice(0, 32);
const nobody = accessOf([]);

export function createMuralBulkImport(db, { transaction, requireOwner, requireCurrentSession, accountActive, organizations, spacePeople, createFilledBoard, archiveBoard, now = Date.now }) {
  const receipts = `FROM organization_boards l JOIN board_import_requests r ON r.board_id = l.board_id JOIN boards b ON b.id = l.board_id
    LEFT JOIN board_archive_dates a ON a.board_id = b.id
    WHERE l.organization_id = ? AND r.request_id`;
  const everyReceipt = `${receipts} >= '${receiptPrefix}' AND r.request_id < 'mural0'`;
  const columns = 'r.user_id, r.request_id, r.request_digest, b.id, b.owner_id, b.archived, b.created_at, a.archived_at';
  const statement = Object.fromEntries(Object.entries({
    receipts: `SELECT ${columns} ${everyReceipt}`,
    receipt: `SELECT ${columns} ${receipts} = ?`,
    record: `INSERT INTO board_import_requests (user_id, request_id, request_digest, board_id) VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, request_id) DO UPDATE SET request_digest = excluded.request_digest, board_id = excluded.board_id`,
    forget: 'DELETE FROM board_import_requests WHERE user_id = ? AND request_id = ?',
    mark: 'UPDATE board_import_requests SET request_digest = ? WHERE user_id = ? AND request_id = ?',
    account: 'SELECT id, name FROM users WHERE email = ?',
    spaces: `SELECT s.id, s.name, (SELECT count(*) FROM organization_boards l JOIN boards b ON b.id = l.board_id
      WHERE l.space_id = s.id AND b.archived = 0) AS boards FROM private_spaces s WHERE s.organization_id = ? ORDER BY s.name COLLATE NOCASE, s.id`,
    activeBoards: `SELECT count(*) AS count FROM organization_boards l JOIN boards b ON b.id = l.board_id
      WHERE l.organization_id = ? AND b.archived = 0`,
  }).map(([name, sql]) => [name, db.prepare(sql)]));

  const [passOf, savedVersion] = [0, 1].map(part => row => row.request_digest.split(' ')[part]);
  /** Archivé par une annulation, ou plus récupérable : il peut revenir de Mural. Restauré, il compte de nouveau comme importé. */
  const gone = row => Boolean(row.archived) && (row.request_digest.endsWith(undone) || !(row.archived_at > now() - archiveRecoveryWindow));
  // Préparée au premier usage : toutes les tables existent alors.
  let untouched;
  const isUntouched = row => !row.archived && Boolean((untouched ??= untouchedQuery(db)).get(row.id));

  function requireImporter(organizationId, principal) {
    requireCurrentSession(principal.accountId, principal.sessionHash, Date.now());
    requireOwner(organizationId, principal.accountId, principal);
  }

  /** Propriétaire seulement s’il est déjà membre de l’espace, avec un compte actif : aucun compte ni aucune place n’est créé. */
  function knownOwner(organizationId, emails) {
    for (const email of emails) {
      const account = statement.account.get(email);
      if (account && organizations.roleOf(organizationId, account.id) && accountActive(account.id)) return { id: account.id, name: account.name };
    }
    return null;
  }

  function passes(rows) {
    const found = new Map();
    for (const row of rows) {
      if (row.archived) continue;
      const id = passOf(row);
      const pass = found.get(id) ?? { id, startedAt: row.created_at, boards: 0, untouched: 0 };
      if (row.created_at < pass.startedAt) pass.startedAt = row.created_at;
      pass.boards += 1;
      pass.untouched += Number(isUntouched(row));
      found.set(id, pass);
    }
    return [...found.values()].sort((left, right) => left.startedAt < right.startedAt ? 1 : -1);
  }

  return {
    /** Vérifié avant de lire un corps de plusieurs mégaoctets, puis de nouveau dans chaque transaction. */
    authorize(organizationId, principal) { transaction(() => requireImporter(organizationId, principal), 'DEFERRED'); },
    /** Essai à blanc : rien n’est écrit. */
    plan(organizationId, principal, murals) {
      return transaction(() => {
        requireImporter(organizationId, principal);
        const rows = statement.receipts.all(organizationId);
        const known = new Map(rows.map(row => [row.request_id, row]));
        return {
          murals: murals.map(({ id, updatedOn, emails }) => {
            const row = known.get(receiptId(organizationId, id));
            const state = !row || gone(row) ? 'new' : row.archived ? 'archived' : savedVersion(row) === versionOf(updatedOn) ? 'imported' : 'changed';
            return { id, state, owner: knownOwner(organizationId, emails) };
          }),
          spaces: statement.spaces.all(organizationId).map(({ id, name, boards }) => {
            const people = spacePeople(id);
            return { id, name, boards, people: people.length, access: accessOf(people) };
          }),
          activeBoards: statement.activeBoards.get(organizationId).count,
          passes: passes(rows),
        };
      }, 'DEFERRED');
    },

    importOne(organizationId, principal, { passId, mural, ownerId, spaceId, spaceAccess, name, objects, textFormats, background, stickyTags }, parts) {
      const formats = normalizeNativeRichTextFormats(textFormats, objects, { shapeLabels: true });
      const requestId = receiptId(organizationId, mural.id);
      const earlier = () => statement.receipt.get(organizationId, requestId);
      return createFilledBoard({ check() {
        requireImporter(organizationId, principal);
        const previous = earlier();
        if (previous && !gone(previous)) return { created: false, already: passOf(previous) !== passId };

        if (!organizations.roleOf(organizationId, ownerId) || !accountActive(ownerId)) {
          throw new RequestError(409, 'mural_owner_unavailable', 'Le propriétaire retrouvé n’est plus membre de cet espace. Refaites l’essai à blanc.');
        }
        if (spaceId) {
          if (organizations.boardPlacement(spaceId, principal.accountId).organizationId !== organizationId) {
            throw new RequestError(404, 'space_not_found', 'Salon introuvable.');
          }
          // Les personnes du salon verront le tableau : ce sont celles que l’essai à blanc a montrées, ou personne dans un salon neuf.
          if (accessOf(spacePeople(spaceId)) !== (spaceAccess ?? nobody)) {
            throw new RequestError(409, 'mural_space_changed', 'Les personnes d’un des salons choisis ont changé. Refaites l’essai à blanc.');
          }
        }
        return undefined;
      }, content: () => [ownerId, name, normalizeMindMapArchive(objects).map(object => JSON.stringify(object)), {
          placement: { organizationId, spaceId }, auditType: 'board.created', auditActorId: principal.accountId, allowMissingBranches: false,
          background, stickyTags, ...(formats.length && { richTextFormats: new Map(formats.map(({ objectId, format }) => [objectId, format])) }),
        }], after(board) {
        const previous = earlier();
        if (previous) statement.forget.run(previous.user_id, requestId);
        statement.record.run(principal.accountId, requestId, `${passId} ${versionOf(mural.updatedOn)}`, board.id);
        return { created: true, already: false };
      } }, parts);
    },

    /** Archive les tableaux d’un passage que personne n’a touchés. Chacun reste récupérable par son propriétaire. */
    undo(organizationId, principal, passId) {
      return transaction(() => {
        requireImporter(organizationId, principal);
        const rows = statement.receipts.all(organizationId).filter(row => !row.archived && passOf(row) === passId);
        const removed = rows.filter(isUntouched).map(row => {
          const recipients = archiveBoard(row.id, row.owner_id, principal.accountId);
          statement.mark.run(row.request_digest.replace(undone, '') + undone, row.user_id, row.request_id);
          return { boardId: row.id, recipients };
        });
        return { removed, kept: rows.length - removed.length };
      });
    },
  };
}
