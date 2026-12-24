import { stickyReactionCounterTable } from './sticky-reaction-counter-schema.mjs';

export const stickyReactionCompensationContract = 'sqlite-sticky-reaction-compensation-v1';
export const stickyReactionCompensationReceipts = 'board_sticky_clear_reaction_receipts';
export const stickyReactionCompensationNotes = 'board_sticky_clear_reaction_notes';
export const stickyReactionCompensationEntries = 'board_sticky_clear_reaction_entries';

const receipts = stickyReactionCompensationReceipts;
const notes = stickyReactionCompensationNotes;
const entries = stickyReactionCompensationEntries;
const safeInteger = 9007199254740991;
const sameReceipt = (left, right) => `${left}.board_id = ${right}.board_id AND ${left}.actor_id = ${right}.actor_id AND ${left}.receipt_id = ${right}.receipt_id`;
// L’alias `n` est inscrit dans les déclencheurs déjà posés ; une requête dont la ligne s’appelle aussi `n` doit en donner un autre.
const activeNote = (row, alias = 'n') => `EXISTS (SELECT 1 FROM board_objects ${alias} WHERE ${alias}.board_id = ${row}.board_id AND ${alias}.id = ${row}.object_id
  AND ${alias}.created_revision = ${row}.created_revision AND ${alias}.deleted = 0 AND json_extract(${alias}.payload, '$.type') = 'sticky')`;
const currentCounter = row => `coalesce((SELECT c.counter FROM ${stickyReactionCounterTable} c
  WHERE c.board_id = ${row}.board_id AND c.object_id = ${row}.object_id AND c.created_revision = ${row}.created_revision), 0)`;
const matchingScope = row => `EXISTS (SELECT 1 FROM board_draft_scopes s WHERE s.board_id = ${row}.board_id AND s.user_id = ${row}.actor_id AND s.draft_scope = ${row}.draft_scope)`;
const receiptRevision = (row, column) => `(SELECT o.revision FROM board_operations o WHERE o.board_id = ${row}.board_id AND o.user_id = ${row}.actor_id AND o.operation_id = ${row}.${column})`;
const unchanged = columns => columns.map(column => `NEW.${column} IS OLD.${column}`).join(' AND ');

const definitions = [
  { type: 'table', name: receipts, sql: `CREATE TABLE IF NOT EXISTS ${receipts} (
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    receipt_id TEXT NOT NULL,
    head_operation_id TEXT NOT NULL,
    draft_scope TEXT NOT NULL REFERENCES board_draft_scopes(draft_scope) ON DELETE CASCADE,
    state TEXT NOT NULL CHECK (state IN ('cleared', 'restored')),
    note_count INTEGER NOT NULL CHECK (note_count BETWEEN 1 AND 200),
    reaction_count INTEGER NOT NULL CHECK (reaction_count BETWEEN 0 AND 8192),
    created_at INTEGER NOT NULL CHECK (created_at BETWEEN 0 AND ${safeInteger - 1_800_000}),
    expires_at INTEGER NOT NULL CHECK (expires_at = created_at + 1800000),
    PRIMARY KEY (board_id, actor_id, receipt_id),
    FOREIGN KEY (board_id, actor_id) REFERENCES board_draft_scopes(board_id, user_id) ON DELETE CASCADE,
    FOREIGN KEY (board_id, actor_id, receipt_id) REFERENCES board_operations(board_id, user_id, operation_id) ON DELETE CASCADE,
    FOREIGN KEY (board_id, actor_id, head_operation_id) REFERENCES board_operations(board_id, user_id, operation_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;` },
  { type: 'table', name: notes, sql: `CREATE TABLE IF NOT EXISTS ${notes} (
    board_id TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    receipt_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    created_revision INTEGER NOT NULL CHECK (created_revision BETWEEN -${safeInteger} AND ${safeInteger}),
    expected_counter INTEGER NOT NULL CHECK (expected_counter BETWEEN 0 AND ${safeInteger}),
    PRIMARY KEY (board_id, actor_id, receipt_id, object_id),
    FOREIGN KEY (board_id, actor_id, receipt_id) REFERENCES ${receipts}(board_id, actor_id, receipt_id) ON DELETE CASCADE,
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;` },
  { type: 'table', name: entries, sql: `CREATE TABLE IF NOT EXISTS ${entries} (
    board_id TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    receipt_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    reactor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('approve', 'love', 'laugh', 'surprise', 'think', 'celebrate')),
    PRIMARY KEY (board_id, actor_id, receipt_id, object_id, reactor_id, kind),
    FOREIGN KEY (board_id, actor_id, receipt_id, object_id) REFERENCES ${notes}(board_id, actor_id, receipt_id, object_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;` },
  { type: 'index', name: 'board_sticky_clear_reaction_expiry', sql: `CREATE INDEX IF NOT EXISTS board_sticky_clear_reaction_expiry ON ${receipts}(expires_at);` },
  { type: 'index', name: 'board_sticky_clear_reaction_actor', sql: `CREATE INDEX IF NOT EXISTS board_sticky_clear_reaction_actor ON ${receipts}(actor_id);` },
  { type: 'index', name: 'board_sticky_clear_reaction_scope', sql: `CREATE INDEX IF NOT EXISTS board_sticky_clear_reaction_scope ON ${receipts}(draft_scope);` },
  { type: 'index', name: 'board_sticky_clear_reaction_head', sql: `CREATE UNIQUE INDEX IF NOT EXISTS board_sticky_clear_reaction_head ON ${receipts}(board_id, actor_id, head_operation_id);` },
  { type: 'index', name: 'board_sticky_clear_reaction_object', sql: `CREATE INDEX IF NOT EXISTS board_sticky_clear_reaction_object ON ${notes}(board_id, object_id);` },
  { type: 'index', name: 'board_sticky_clear_reaction_reactor', sql: `CREATE INDEX IF NOT EXISTS board_sticky_clear_reaction_reactor ON ${entries}(reactor_id);` },
  { type: 'trigger', name: 'board_sticky_clear_reaction_receipt_insert', sql: `CREATE TRIGGER IF NOT EXISTS board_sticky_clear_reaction_receipt_insert
    BEFORE INSERT ON ${receipts}
    WHEN NEW.state <> 'cleared' OR NEW.head_operation_id <> NEW.receipt_id OR NOT ${matchingScope('NEW')}
    BEGIN SELECT RAISE(ABORT, 'sticky_reaction_compensation_receipt_required'); END;` },
  { type: 'trigger', name: 'board_sticky_clear_reaction_receipt_update', sql: `CREATE TRIGGER IF NOT EXISTS board_sticky_clear_reaction_receipt_update
    BEFORE UPDATE ON ${receipts}
    WHEN NOT (${unchanged(['board_id', 'actor_id', 'receipt_id', 'draft_scope', 'note_count', 'reaction_count', 'created_at', 'expires_at'])})
      OR NEW.state = OLD.state OR NOT (${receiptRevision('NEW', 'head_operation_id')} > ${receiptRevision('OLD', 'head_operation_id')})
    BEGIN SELECT RAISE(ABORT, 'sticky_reaction_compensation_step_required'); END;` },
  { type: 'trigger', name: 'board_sticky_clear_reaction_note_insert', sql: `CREATE TRIGGER IF NOT EXISTS board_sticky_clear_reaction_note_insert
    BEFORE INSERT ON ${notes}
    WHEN NOT ${activeNote('NEW')} OR NEW.expected_counter <> ${currentCounter('NEW')}
    BEGIN SELECT RAISE(ABORT, 'sticky_reaction_compensation_incarnation_required'); END;` },
  { type: 'trigger', name: 'board_sticky_clear_reaction_note_update', sql: `CREATE TRIGGER IF NOT EXISTS board_sticky_clear_reaction_note_update
    BEFORE UPDATE ON ${notes}
    WHEN NOT (${unchanged(['board_id', 'actor_id', 'receipt_id', 'object_id', 'created_revision'])})
      OR NOT ${activeNote('NEW')} OR NEW.expected_counter < OLD.expected_counter OR NEW.expected_counter <> ${currentCounter('NEW')}
    BEGIN SELECT RAISE(ABORT, 'sticky_reaction_compensation_incarnation_required'); END;` },
  { type: 'trigger', name: 'board_sticky_clear_reaction_entry_update', sql: `CREATE TRIGGER IF NOT EXISTS board_sticky_clear_reaction_entry_update
    BEFORE UPDATE ON ${entries}
    BEGIN SELECT RAISE(ABORT, 'sticky_reaction_compensation_entry_immutable'); END;` },
  // Invalidate the entire cohort when a captured identity is removed. If a parent
  // receipt is already being deleted, the targeted delete simply has no effect.
  ...[notes, entries].map(table => ({ type: 'trigger', name: `${table}_discard_receipt`, sql: `CREATE TRIGGER IF NOT EXISTS ${table}_discard_receipt
    AFTER DELETE ON ${table}
    BEGIN DELETE FROM ${receipts} WHERE ${sameReceipt(receipts, 'OLD')}; END;` })),
  { type: 'trigger', name: 'board_sticky_clear_reaction_end_incarnation', sql: `CREATE TRIGGER IF NOT EXISTS board_sticky_clear_reaction_end_incarnation
    AFTER UPDATE OF deleted, created_revision, payload ON board_objects
    WHEN NEW.deleted <> 0 OR NEW.created_revision <> OLD.created_revision OR json_extract(NEW.payload, '$.type') IS NOT 'sticky'
    BEGIN DELETE FROM ${receipts} WHERE (board_id, actor_id, receipt_id) IN
      (SELECT board_id, actor_id, receipt_id FROM ${notes} WHERE board_id = OLD.board_id AND object_id = OLD.id); END;` },
];

export const stickyReactionCompensationObjects = definitions.map(definition => definition.name);
export const stickyReactionCompensationSchemaIncrement = definitions.length;
export const stickyReactionCompensationSchema = definitions.map(definition => definition.sql).join('\n');

export function inspectStickyReactionCompensationObjects(db) {
  const query = db.prepare('SELECT name, type, sql FROM sqlite_schema WHERE lower(name) = ?');
  const storedSql = sql => sql.trim().replace(/^CREATE ((?:UNIQUE )?INDEX|TABLE|TRIGGER) IF NOT EXISTS /u, 'CREATE $1 ').replace(/;$/u, '');
  const observed = definitions.map(definition => query.get(definition.name));
  if (observed.every(row => !row)) return 'absent';
  return definitions.every((definition, index) => {
    const row = observed[index];
    return row?.name === definition.name && row.type === definition.type && typeof row.sql === 'string'
      && storedSql(row.sql) === storedSql(definition.sql);
  }) ? stickyReactionCompensationContract : 'invalid';
}

// A later live service must finish each new receipt and advance its witnesses in
// one transaction. At startup and in maintenance, reject incomplete private
// cohorts, incorrect scope/incarnation and impossible counter witnesses.
export function stickyReactionCompensationConsistent(db) {
  return [receipts, notes, entries].every(table => !db.prepare(`PRAGMA foreign_key_check('${table}')`).get())
    && !db.prepare(`SELECT 1 FROM ${receipts} r WHERE NOT ${matchingScope('r')}
      OR ${receiptRevision('r', 'head_operation_id')} < ${receiptRevision('r', 'receipt_id')}
      OR (r.head_operation_id = r.receipt_id AND r.state <> 'cleared')
      OR r.note_count <> (SELECT count(*) FROM ${notes} n WHERE ${sameReceipt('n', 'r')})
      OR r.reaction_count <> (SELECT count(*) FROM ${entries} e WHERE ${sameReceipt('e', 'r')}) LIMIT 1`).get()
    && !db.prepare(`SELECT 1 FROM ${notes} n WHERE n.expected_counter > ${currentCounter('n')}
      OR NOT EXISTS (SELECT 1 FROM board_objects target WHERE target.id = n.object_id AND target.deleted = 0 AND json_extract(target.payload, '$.type') = 'sticky') LIMIT 1`).get();
}

/**
 * Reçus dont une note n’est plus la création retenue. Le contrôle ci-dessus ne l’a jamais vu : longtemps, son alias comparait la table à
 * elle-même. Ces bases sont servies et le restent. Un tel reçu ne peut plus rien rétablir ; il ne porte que l’annulation d’un effacement
 * de réactions, valable trente minutes.
 */
const ended = `FROM ${receipts} WHERE EXISTS (SELECT 1 FROM ${notes} n WHERE ${sameReceipt('n', receipts)} AND NOT ${activeNote('n', 'target')})`;
export const endedStickyReactionReceipts = db => db.prepare(`SELECT count(*) AS count ${ended}`).get().count;
/** À jouer dans une transaction ; rend le nombre de reçus retirés. */
export function discardEndedStickyReactionReceipts(db) {
  return endedStickyReactionReceipts(db) ? Number(db.prepare(`DELETE ${ended}`).run().changes) : 0;
}
