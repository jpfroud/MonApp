import { activityAudienceSessionsTable, activityAudienceTable } from './activity-audience.mjs';

const stages = [
  ['board_activities', 'ordinal, board_id, id, kind, prompt, settings, opened_at, closed_at, results, correct_option, quiz_started_by'],
  ['board_activity_responses', 'ordinal, board_id, activity_id, user_id, version, value'],
  ['board_activity_guest_responses', 'ordinal, board_id, activity_id, participant_id, version, value'],
  ['board_activity_audiences', 'id, board_id, activity_id, owner_id, code_hash, created_at, expires_at'],
  ['board_activity_audience_sessions', 'token_hash, audience_id, scope, participant_id'],
].map(([table, columns]) => ({ table, columns, staging: `${table}_poll_upgrade` }));

const stageNames = stages.map(({ table }) => `'${table}'`).join(', ');
const pollKind = /\bkind\s+IN\s*\([^)]*'poll'/iu;

export function migratePollStorage(db, {
  activitiesTable, responsesTable, guestResponsesTable, activityIndexes, ballotGuards, guestBallotsSchema, activityAudienceSchema,
}) {
  if (db.prepare('PRAGMA foreign_keys').get().foreign_keys !== 1) {
    throw new Error('Poll migration requires foreign keys');
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const tableSchema = db.prepare("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = ?");
    const before = stages.map(({ table }) => Boolean(tableSchema.get(table)));
    if (!pollKind.test(tableSchema.get('board_activities')?.sql ?? '')) {
      // Fail before the swap if a later schema added a foreign-key dependent outside this graph.
      if (db.prepare(`SELECT 1 FROM sqlite_schema AS child
        CROSS JOIN pragma_foreign_key_list(child.name) AS fk
        WHERE child.type = 'table' AND lower(child.name) NOT IN (${stageNames})
        AND lower(fk."table") IN (${stageNames}) LIMIT 1`).get()) {
        throw new Error('Poll migration found an unsupported foreign-key dependent');
      }

      const [activities, responses, guests, audiences, sessions] = stages.map(({ staging }) => staging);
      db.exec(activitiesTable(activities) + responsesTable(responses, activities) + guestResponsesTable(guests, activities)
        + activityAudienceTable(audiences, activities) + activityAudienceSessionsTable(sessions, audiences));
      stages.forEach(({ table, columns, staging }, index) => {
        if (before[index]) db.exec(`INSERT INTO ${staging} (${columns}) SELECT ${columns} FROM ${table};`);
      });

      // Remove the parent trigger before removing its ballot tables, then drop the old graph leaf-first.
      db.exec('DROP TRIGGER IF EXISTS board_activity_close_guest_count');
      for (let index = stages.length - 1; index >= 0; index--) {
        if (before[index]) db.exec(`DROP TABLE ${stages[index].table};`);
      }
      for (const { table, staging } of stages) db.exec(`ALTER TABLE ${staging} RENAME TO ${table};`);

      db.exec(activityIndexes + ballotGuards + guestBallotsSchema + activityAudienceSchema);
      for (const { table } of stages) {
        if (db.prepare(`PRAGMA foreign_key_check('${table}')`).get()) {
          throw new Error('Poll migration violated foreign keys');
        }
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}
