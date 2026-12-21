export const stickyReactionCounterTable = 'board_sticky_reaction_counters';
export const stickyReactionCounterContract = 'sqlite-sticky-reaction-counters-v1';

const activeNote = row => `EXISTS (
  SELECT 1 FROM board_objects n
  WHERE n.board_id = ${row}.board_id AND n.id = ${row}.object_id
    AND n.created_revision = ${row}.created_revision AND n.deleted = 0 AND json_extract(n.payload, '$.type') = 'sticky'
)`;

const increment = row => `
  INSERT INTO ${stickyReactionCounterTable} (board_id, object_id, created_revision, counter)
  VALUES (${row}.board_id, ${row}.object_id, ${row}.created_revision, 1)
  ON CONFLICT (board_id, object_id, created_revision) DO UPDATE SET counter = counter + 1;
`;

// An absent counter means zero mutations since activation for this incarnation.
// The old reaction DELETE trigger may run before or after our end-incarnation
// trigger. Counting removals only while the matching note is live makes the
// final state independent of that order.
const counterSql = `CREATE TABLE IF NOT EXISTS ${stickyReactionCounterTable} (
    board_id TEXT NOT NULL,
    object_id TEXT NOT NULL,
    created_revision INTEGER NOT NULL CHECK (created_revision BETWEEN -9007199254740991 AND 9007199254740991),
    counter INTEGER NOT NULL CHECK (counter BETWEEN 1 AND 9007199254740991),
    PRIMARY KEY (board_id, object_id, created_revision),
    FOREIGN KEY (board_id, object_id) REFERENCES board_objects(board_id, id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;`;
const insertedSql = `CREATE TRIGGER IF NOT EXISTS board_sticky_reaction_counter_inserted
  AFTER INSERT ON board_sticky_reactions
  BEGIN
    SELECT RAISE(ABORT, 'sticky_reaction_incarnation_required') WHERE NOT ${activeNote('NEW')};
    ${increment('NEW')}
  END;`;
const removedSql = `CREATE TRIGGER IF NOT EXISTS board_sticky_reaction_counter_removed
  AFTER DELETE ON board_sticky_reactions
  WHEN ${activeNote('OLD')}
  BEGIN
    ${increment('OLD')}
  END;`;
const updatesForbiddenSql = `CREATE TRIGGER IF NOT EXISTS board_sticky_reaction_counter_updates_forbidden
  BEFORE UPDATE ON board_sticky_reactions
  BEGIN
    SELECT RAISE(ABORT, 'sticky_reaction_update_forbidden');
  END;`;
const endIncarnationSql = `CREATE TRIGGER IF NOT EXISTS board_sticky_reaction_counter_end_incarnation
  AFTER UPDATE OF deleted, created_revision, payload ON board_objects
  WHEN NEW.deleted <> 0 OR NEW.created_revision <> OLD.created_revision OR json_extract(NEW.payload, '$.type') IS NOT 'sticky'
  BEGIN
    DELETE FROM ${stickyReactionCounterTable} WHERE board_id = OLD.board_id AND object_id = OLD.id;
  END;`;

const definitions = [
  { type: 'table', name: stickyReactionCounterTable, sql: counterSql },
  { type: 'trigger', name: 'board_sticky_reaction_counter_inserted', sql: insertedSql },
  { type: 'trigger', name: 'board_sticky_reaction_counter_removed', sql: removedSql },
  { type: 'trigger', name: 'board_sticky_reaction_counter_updates_forbidden', sql: updatesForbiddenSql },
  { type: 'trigger', name: 'board_sticky_reaction_counter_end_incarnation', sql: endIncarnationSql },
];
export const stickyReactionCounterObjects = definitions.map(definition => definition.name);
export const stickyReactionCounterSchemaIncrement = definitions.length;
export const stickyReactionCounterSchema = definitions.map(definition => definition.sql).join('\n');

export function inspectStickyReactionCounterObjects(db) {
  const query = db.prepare('SELECT name, type, sql FROM sqlite_schema WHERE lower(name) = ?');
  const storedSql = sql => sql.trim().replace(/^CREATE (TABLE|TRIGGER) IF NOT EXISTS /u, 'CREATE $1 ').replace(/;$/u, '');
  const observed = definitions.map(definition => query.get(definition.name));
  if (observed.every(row => !row)) return 'absent';
  return definitions.every((definition, index) => {
    const row = observed[index];
    return row?.name === definition.name && row.type === definition.type && typeof row.sql === 'string'
      && storedSql(row.sql) === storedSql(definition.sql);
  }) ? stickyReactionCounterContract : 'invalid';
}

export function stickyReactionIncarnationsCurrent(db, includeCounters) {
  const tables = includeCounters ? ['board_sticky_reactions', stickyReactionCounterTable] : ['board_sticky_reactions'];
  return tables.every(table => !db.prepare(`SELECT 1 FROM ${table} r
    WHERE NOT EXISTS (SELECT 1 FROM board_objects n
      WHERE n.board_id = r.board_id AND n.id = r.object_id AND n.created_revision = r.created_revision
        AND n.deleted = 0 AND json_extract(n.payload, '$.type') = 'sticky') LIMIT 1`).get());
}
