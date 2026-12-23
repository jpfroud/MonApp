import { randomUUID } from 'node:crypto';
import { centeredOnCanvas } from './canvas-area.mjs';
import { identifier, invalid, RequestError, requireRecord } from './validation.mjs';
import { isHoldTarget } from './hold-target.mjs';
import { contentDigest, createObjectHolds } from './object-holds.mjs';
import { facilitatorLockTargetSql, facilitatorLockV1, facilitatorLockV2, facilitatorLockV3, isFacilitatorLockTarget } from './facilitator-lock-contract.mjs';

const linkedRectangle = `CASE WHEN json_valid(object.payload) THEN json_extract(object.payload, '$.type') = 'rect' AND EXISTS (
        SELECT 1 FROM board_synced_copies AS copy WHERE copy.board_id = object.board_id
          AND copy.id = object.id AND copy.revision = object.created_revision) ELSE 0 END`;
const lockSchema = contract => `
CREATE TABLE IF NOT EXISTS board_facilitator_locks (
  board_id TEXT NOT NULL,
  object_id TEXT NOT NULL,
  created_revision INTEGER NOT NULL CHECK (created_revision BETWEEN -9007199254740991 AND 9007199254740991),
  token TEXT NOT NULL CHECK (length(token) BETWEEN 1 AND 128),
  PRIMARY KEY (board_id, object_id),
  FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id)
) STRICT, WITHOUT ROWID;

CREATE TRIGGER IF NOT EXISTS facilitator_lock_claim_checked
BEFORE INSERT ON board_facilitator_locks
WHEN EXISTS (SELECT 1 FROM board_facilitator_locks WHERE board_id = NEW.board_id AND object_id = NEW.object_id)
OR NOT EXISTS (
  SELECT 1 FROM board_objects AS object JOIN boards AS board ON board.id = object.board_id
  WHERE object.board_id = NEW.board_id AND object.id = NEW.object_id
    AND object.deleted = 0 AND object.created_revision = NEW.created_revision AND board.archived = 0
    AND CASE WHEN json_valid(object.payload) THEN
      ${facilitatorLockTargetSql('object.payload', contract)}${contract === facilitatorLockV3 ? `\n      AND NOT (${linkedRectangle})` : ''}
    ELSE 0 END
)
BEGIN
  SELECT RAISE(ABORT, 'monapp_facilitator_lock_target');
END;

CREATE TRIGGER IF NOT EXISTS facilitator_lock_claim_immutable
BEFORE UPDATE ON board_facilitator_locks
BEGIN
  SELECT RAISE(ABORT, 'monapp_facilitator_lock_immutable');
END;

CREATE TRIGGER IF NOT EXISTS facilitator_lock_object_update
BEFORE UPDATE ON board_objects
WHEN EXISTS (SELECT 1 FROM board_facilitator_locks WHERE board_id = OLD.board_id AND object_id = OLD.id)
  OR EXISTS (SELECT 1 FROM board_facilitator_locks WHERE board_id = NEW.board_id AND object_id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'monapp_facilitator_lock');
END;

CREATE TRIGGER IF NOT EXISTS facilitator_lock_object_delete
BEFORE DELETE ON board_objects
WHEN EXISTS (SELECT 1 FROM board_facilitator_locks WHERE board_id = OLD.board_id AND object_id = OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'monapp_facilitator_lock');
END;

CREATE TRIGGER IF NOT EXISTS facilitator_lock_object_insert
BEFORE INSERT ON board_objects
WHEN EXISTS (SELECT 1 FROM board_facilitator_locks WHERE board_id = NEW.board_id AND object_id = NEW.id)
BEGIN
  SELECT RAISE(ABORT, 'monapp_facilitator_lock');
END;
`;

export const facilitatorLockSchema = lockSchema(facilitatorLockV1);
export const facilitatorLockSchemaV2 = lockSchema(facilitatorLockV2);
export const facilitatorLockSchemaV3 = lockSchema(facilitatorLockV3);
const schemas = {
  [facilitatorLockV1]: facilitatorLockSchema,
  [facilitatorLockV2]: facilitatorLockSchemaV2,
  [facilitatorLockV3]: facilitatorLockSchemaV3,
};
const normalizeSchema = sql => sql.replace(/\bIF NOT EXISTS\s+/iu, '').replace(/;\s*$/u, '').replace(/\s+/gu, ' ').trim();
const definitions = Object.fromEntries(Object.entries(schemas).map(([contract, schema]) => [
  contract, schema.trim().split(/\n\s*\n(?=CREATE)/u).map(sql => {
    const [, type, name] = /^CREATE (TABLE|TRIGGER) IF NOT EXISTS (\w+)/u.exec(sql);
    return { type: type.toLowerCase(), name, sql, normalized: normalizeSchema(sql) };
  }),
]));
const claimTrigger = 'facilitator_lock_claim_checked';
const invalidRegistry = () => Object.assign(new Error('Registre des verrous d’animation non reconnu.'), { code: 'unknown_facilitator_lock_state' });
const validTarget = contract => `(CASE WHEN json_valid(object.payload) THEN ${facilitatorLockTargetSql('object.payload', contract)} ELSE 0 END) IS 1`;
const lockTargetRows = `FROM board_facilitator_locks AS lock
  LEFT JOIN board_objects AS object ON object.board_id = lock.board_id AND object.id = lock.object_id`;
const legacyTarget = validTarget(facilitatorLockV1);
const v2Target = validTarget(facilitatorLockV2);

export function inspectFacilitatorLocks(db) {
  const find = db.prepare('SELECT name, type, sql FROM sqlite_schema WHERE lower(name) = ?');
  const rows = definitions[facilitatorLockV1].map(({ name }) => find.get(name));
  if (rows.every(row => row === undefined)) return { contract: null, state: 'absent', requiresV2: false };
  const contract = Object.keys(definitions).find(candidate => definitions[candidate].every(({ name, type, normalized }, i) => {
    const row = rows[i];
    return row?.name === name && row.type === type && typeof row.sql === 'string' && normalizeSchema(row.sql) === normalized;
  }));
  if (!contract) throw invalidRegistry();
  if (contract === facilitatorLockV3) {
    if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE name = 'board_synced_copies' AND type = 'table'").get()) throw invalidRegistry();
    try { db.prepare('SELECT board_id, id, revision FROM board_synced_copies LIMIT 0'); }
    catch { throw invalidRegistry(); }
  }
  if (!db.prepare('SELECT 1 FROM board_facilitator_locks LIMIT 1').get()) {
    return { contract, state: 'empty', requiresV2: false, ...(contract === facilitatorLockV3 && { requiresV3: false }) };
  }

  const invalid = db.prepare(`SELECT 1 ${lockTargetRows} LEFT JOIN boards AS board ON board.id = lock.board_id
    WHERE object.deleted IS NOT 0 OR object.created_revision IS NOT lock.created_revision
      OR board.archived IS NULL OR board.archived NOT IN (0, 1)
      OR NOT (${validTarget(contract)})${contract === facilitatorLockV3 ? ` OR (${linkedRectangle})` : ''} LIMIT 1`).get();
  if (invalid) throw invalidRegistry();
  const requiresV2 = contract !== facilitatorLockV1
    && Boolean(db.prepare(`SELECT 1 ${lockTargetRows} WHERE NOT (${legacyTarget}) LIMIT 1`).get());
  const requiresV3 = contract === facilitatorLockV3
    && Boolean(db.prepare(`SELECT 1 ${lockTargetRows} WHERE NOT (${v2Target}) LIMIT 1`).get());
  return { contract, state: 'active', requiresV2, ...(contract === facilitatorLockV3 && { requiresV3 }) };
}

function requireLockTransaction(db) {
  if (!db.isTransaction) throw new Error('Facilitator lock schema change requires a transaction');
}

export function facilitatorLockClaimSchema(contract) {
  return definitions[contract].find(({ name }) => name === claimTrigger).sql;
}

function replaceClaim(db, contract) {
  db.exec(`DROP TRIGGER ${claimTrigger};\n${facilitatorLockClaimSchema(contract)}`);
}

export function initializeFacilitatorLocks(db) {
  requireLockTransaction(db);
  const { contract } = inspectFacilitatorLocks(db);
  if (contract === facilitatorLockV2 || contract === facilitatorLockV3) return;
  if (contract === null) db.exec(facilitatorLockSchemaV2);
  else replaceClaim(db, facilitatorLockV2);
  if (inspectFacilitatorLocks(db).contract !== facilitatorLockV2) throw invalidRegistry();
}

export function restoreFacilitatorLocksV1(db) {
  requireLockTransaction(db);
  const { contract, requiresV2 } = inspectFacilitatorLocks(db);
  if (contract !== facilitatorLockV2) throw Object.assign(new Error('Le schéma v2 est requis.'), { code: 'facilitator_lock_v2_required' });
  if (requiresV2) throw Object.assign(new Error('Levez les verrous des textes et ellipses.'), { code: 'facilitator_locks_require_v2' });
  replaceClaim(db, facilitatorLockV1);
  if (inspectFacilitatorLocks(db).contract !== facilitatorLockV1) throw invalidRegistry();
}

const unavailableTarget = () => new RequestError(404, 'facilitator_lock_target_unavailable', 'Choisissez un objet sans zone ni groupe.');
const objectLocked = () => new RequestError(409, 'object_locked', 'Seules les personnes qui animent le tableau peuvent lever ce verrou.');
const lockChanged = () => new RequestError(409, 'facilitator_lock_changed', 'Le verrou ou l’objet a changé. Relisez son état.');

export function requireFacilitatorLockPrincipal(userId, principal) {
  const pins = principal?.accountPins;
  if (principal?.kind !== 'member' || principal.accountId !== userId || typeof principal.sessionHash !== 'string'
      || !Array.isArray(pins) || pins.length !== 1 || pins[0] !== userId) {
    throw new RequestError(403, 'facilitator_lock_account_changed', 'Rouvrez le tableau avec le compte actif.');
  }
}

export function facilitatorLockChange(input) {
  const { operationId, draftScope, expectedGeneration, expectedToken, mode } = requireRecord(input);
  if (Object.keys(input).length !== 5 || !Number.isSafeInteger(expectedGeneration)
      || !(mode === 'facilitator' && expectedToken === null || mode === 'open' && typeof expectedToken === 'string')) {
    throw invalid('Modification du verrou facilitateur invalide.');
  }
  return { operationId: identifier(operationId), draftScope: identifier(draftScope), expectedGeneration,
    expectedToken: expectedToken === null ? null : identifier(expectedToken), mode };
}

export function createFacilitatorLocks(db) {
  const holds = createObjectHolds(db);
  const claim = db.prepare('SELECT created_revision, token FROM board_facilitator_locks WHERE board_id = ? AND object_id = ?');
  // Deux rangements, une seule réponse : la table pour les post-it, textes et ellipses, une ligne masquée pour les autres types.
  const active = { get: (boardId, objectId) => claim.get(boardId, objectId) ?? holds.get(boardId, objectId) };
  const assigneeAt = db.prepare('SELECT assignee_id FROM board_card_assignees WHERE board_id = ? AND object_id = ?');
  const objectAt = db.prepare('SELECT payload, deleted, created_revision FROM board_objects WHERE board_id = ? AND id = ?');
  const insert = db.prepare('INSERT INTO board_facilitator_locks (board_id, object_id, created_revision, token) VALUES (?, ?, ?, ?)');
  const remove = db.prepare(`DELETE FROM board_facilitator_locks
    WHERE board_id = ? AND object_id = ? AND created_revision = ? AND token = ?`);

  const newerBoardLocks = db.prepare(`SELECT 1 ${lockTargetRows}
    WHERE lock.board_id = ? AND NOT (${legacyTarget}) LIMIT 1`);
  const v3Claims = db.prepare(`SELECT lock.object_id AS id, lock.created_revision AS generation, object.payload ${lockTargetRows}
    WHERE lock.board_id = ? AND lock.object_id > ? AND object.deleted = 0
      AND object.created_revision = lock.created_revision AND json_extract(object.payload, '$.type') = 'rect'
    ORDER BY lock.object_id LIMIT 51`);

  function place(boardId, objectId, generation, contract = facilitatorLockV2) {
    const object = JSON.parse(objectAt.get(boardId, objectId).payload);
    if (isFacilitatorLockTarget(object, contract)) insert.run(boardId, objectId, generation, randomUUID());
    else holds.place(boardId, objectId, generation, randomUUID());
  }
  function release(boardId, objectId, { created_revision: generation, token }) {
    if (!remove.run(boardId, objectId, generation, token).changes) holds.release(boardId, objectId);
  }

  return {
    isHeld: (boardId, objectId) => Boolean(active.get(boardId, objectId)),
    requireArchiveAllowed(boardId) {
      if (newerBoardLocks.get(boardId)) {
        throw new RequestError(409, 'facilitator_lock_archive_blocked', 'Levez les verrous d’animation des textes et formes avant d’archiver.');
      }
    },
    requireMutable(boardId, objectId) {
      if (active.get(boardId, objectId)) {
        throw objectLocked();
      }
    },
    listV3(boardId, after, bounds) {
      const rows = v3Claims.all(boardId, after ?? '');
      const items = rows.slice(0, 50).map(({ id, generation, payload }) => {
        const object = JSON.parse(payload);
        return { id, generation, label: typeof object.text === 'string' ? object.text.trim().slice(0, 100) : '',
          x: Math.round(object.x), y: Math.round(object.y), outside: !centeredOnCanvas(bounds, object) };
      });
      return { items, nextAfter: rows.length > 50 ? items.at(-1).id : null };
    },
    state(boardId, objectId, row, contract = facilitatorLockV2, rectangleOnly = contract === facilitatorLockV3) {
      const object = row && !row.deleted ? JSON.parse(row.payload) : null;
      // Un rectangle retenu dans la table vient du registre v3 : il ne se lève que par la voie prévue pour ce registre.
      const eligible = isFacilitatorLockTarget(object, contract) || !rectangleOnly && isHoldTarget(object) && !claim.get(boardId, objectId);
      if (!eligible || rectangleOnly && object.type !== 'rect') {
        if (contract === facilitatorLockV3) throw new RequestError(404, 'facilitator_lock_v3_target_unavailable', 'Cette forme autonome n’est plus disponible.');
        throw unavailableTarget();
      }
      const generation = row.created_revision;
      const held = active.get(boardId, objectId);
      if (held && (held.created_revision !== generation || object.locked !== true)) throw lockChanged();
      return { mode: held ? 'facilitator' : object.locked === true ? 'ordinary' : 'open', generation, token: held?.token ?? null };
    },
    requireTransition(state, { expectedGeneration, expectedToken, mode }) {
      if (state.generation !== expectedGeneration || state.token !== expectedToken
          || state.mode !== (mode === 'facilitator' ? 'open' : 'facilitator')) throw lockChanged();
    },
    place,
    release(boardId, objectId, { generation, token }) {
      const held = active.get(boardId, objectId);
      if (held?.created_revision !== generation || held.token !== token) throw lockChanged();
      release(boardId, objectId, held);
    },
    /**
     * Lève les verrous le temps d’une action de l’animation, dans sa transaction. Rend de quoi les remettre tels quels : le même niveau
     * sur les objets restés, et la mémoire de ce niveau pour ceux qui partent, dont l’annulation rend le verrou.
     */
    suspend(boardId, objectIds) {
      const suspended = objectIds.flatMap(objectId => {
        const held = active.get(boardId, objectId);
        if (!held) return [];
        const inTable = Boolean(claim.get(boardId, objectId));
        release(boardId, objectId, held);
        return [{ objectId, inTable, assignee: assigneeAt.get(boardId, objectId)?.assignee_id, payload: objectAt.get(boardId, objectId).payload, ...held }];
      });
      return () => {
        for (const { objectId, inTable, payload, assignee, created_revision: generation, token } of suspended) {
          const row = objectAt.get(boardId, objectId);
          if (row.deleted) holds.remember(boardId, objectId, generation, token, payload, assignee);
          else if (inTable) insert.run(boardId, objectId, generation, token);
          else holds.place(boardId, objectId, generation, token);
        }
      };
    },
    /** Un membre verrouille un objet libre : le verrou d’animation qu’une version antérieure y aurait laissé ne renaît pas. */
    forget(boardId, objectId) { if (!active.get(boardId, objectId)) holds.release(boardId, objectId); },
    /** Un objet retiré malgré son verrou d’animation revient à l’identique, ou pas du tout. À vérifier avant la première écriture : un refus n’annule rien. */
    requireExactReturn(boardId, { cardAssigneeId, ...object }, removedGeneration) {
      const hold = holds.remembered(boardId, object.id, removedGeneration);
      if (!hold) return;
      // La personne responsable se range à part : une carte ne revient pas confiée à quelqu’un d’autre.
      const reassigned = cardAssigneeId != null && hold.assignee !== undefined && cardAssigneeId !== hold.assignee;
      if (reassigned || contentDigest(JSON.stringify(object)) !== hold.digest) throw objectLocked();
    },
    /** Il retrouve alors son niveau. La corbeille rend la copie du serveur, sans un lien vers un écran disparu : `saved` accepte cet écart. */
    restore(boardId, objectId, removedGeneration, saved = false) {
      const hold = holds.remembered(boardId, objectId, removedGeneration);
      if (!hold) return;
      holds.release(boardId, objectId);
      const { payload, created_revision: generation } = objectAt.get(boardId, objectId);
      if (!saved && contentDigest(payload) !== hold.digest) throw new Error('Un objet réservé aux animateurs est revenu changé.');
      place(boardId, objectId, generation);
    },
  };
}
