import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { archiveRecoveryWindow } from '../server/board-archive.mjs';
import { beginTransaction, openDatabase } from '../server/database.mjs';

const scope = 'release-before-automatic-classification';
const coreTables = {
  users: ['id', 'name', 'email', 'password_hash'],
  boards: ['id', 'name', 'owner_id', 'revision', 'created_at', 'updated_at', 'thumbnail_color', 'archived'],
  board_members: ['board_id', 'user_id', 'role'],
  board_objects: ['board_id', 'id', 'payload', 'created_revision', 'deleted'],
};
const automationTables = {
  organization_classification_automation: ['organization_id', 'version', 'published_version', 'enabled', 'draft_enabled'],
  board_automatic_classifications: ['board_id', 'organization_id', 'base_label_id'],
  board_classification_manual_overrides: ['board_id', 'organization_id', 'basis'],
};

function requireTables(db, tables, required) {
  const columns = db.prepare('SELECT name FROM pragma_table_info(?)');
  for (const [table, fields] of Object.entries(required)) {
    if (!tables.has(table)) throw new Error('Table MonApp absente.');
    const available = new Set(columns.all(table).map(({ name }) => name));
    if (!fields.every((field) => available.has(field))) throw new Error('Colonnes MonApp incomplètes.');
  }
}

export function checkClassificationRollback(path, now = Date.now()) {
  if (!path || !Number.isSafeInteger(now) || now < 0 || !statSync(path).isFile()) {
    throw new Error('Base MonApp invalide.');
  }

  const db = openDatabase(path, { readOnly: true });
  try {
    beginTransaction(db, 'DEFERRED');
    if (db.prepare('PRAGMA quick_check(1)').get()?.quick_check !== 'ok') {
      throw new Error('Contrôle SQLite en échec.');
    }
    const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(({ name }) => name));
    requireTables(db, tables, coreTables);

    let enabledAutomationPolicies = 0;
    let activeOrRecoverableAutomaticAssignments = 0;
    if (Object.keys(automationTables).some((table) => tables.has(table))) {
      requireTables(db, tables, {
        ...automationTables,
        board_archive_dates: ['board_id', 'owner_id', 'archived_at'],
        organizations: ['id'],
        organization_boards: ['board_id', 'organization_id'],
      });
      enabledAutomationPolicies = db.prepare(`
        SELECT count(*) AS count FROM organization_classification_automation WHERE enabled = 1
      `).get().count;
      // Missing or inconsistent archive records keep the automatic assignment in scope.
      activeOrRecoverableAutomaticAssignments = db.prepare(`
        SELECT count(*) AS count FROM board_automatic_classifications automatic
        LEFT JOIN boards board ON board.id = automatic.board_id
        LEFT JOIN board_archive_dates archive ON archive.board_id = board.id
        WHERE board.archived IS NOT 1 OR archive.owner_id IS NOT board.owner_id
          OR typeof(archive.archived_at) <> 'integer' OR archive.archived_at < 0 OR archive.archived_at > ?
      `).get(now - archiveRecoveryWindow).count;
    }

    return {
      scope,
      safe: enabledAutomationPolicies === 0 && activeOrRecoverableAutomaticAssignments === 0,
      counts: { enabledAutomationPolicies, activeOrRecoverableAutomaticAssignments },
    };
  } finally {
    db.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let path;
  try {
    const paths = parseArgs({ options: { db: { type: 'string', multiple: true } } }).values.db;
    if (paths?.length === 1) [path] = paths;
  } catch {
    // Invalid arguments are reported without echoing any values.
  }

  let report;
  try {
    report = path ? checkClassificationRollback(path) : { scope, safe: false, error: 'database_argument_required' };
  } catch {
    report = { scope, safe: false, error: 'invalid_or_unreadable_database' };
  }
  console.log(JSON.stringify(report));
  process.exitCode = report.safe ? 0 : 1;
}
