import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { boardClassificationSchema } from '../../server/board-classification.mjs';
import { createOrganizationClassificationAutomation, organizationClassificationAutomationSchema } from '../../server/organization-classification-automation.mjs';
import { organizationDiscoveryScheduleSchema } from '../../server/organization-discovery-schedule.mjs';
import { organizationDiscoverySchema } from '../../server/organization-discovery.mjs';
import { organizationSchema } from '../../server/organizations.mjs';

const disabled = { version: 0, publishedVersion: 0, enabled: false, draftEnabled: null };
const dependencies = { catalogVersion: 2, discoveryVersion: 3, scheduleVersion: 0 };

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE users (id TEXT PRIMARY KEY) STRICT;
    CREATE TABLE boards (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, archived INTEGER NOT NULL) STRICT;
    CREATE TABLE board_members (board_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (board_id, user_id)) STRICT;
    ${organizationSchema}
    ${boardClassificationSchema}
    ${organizationDiscoverySchema}
    ${organizationDiscoveryScheduleSchema}
    ${organizationClassificationAutomationSchema}
    INSERT INTO organizations VALUES ('org-a', 'Organisation A'), ('org-b', 'Organisation B');
    INSERT INTO organization_discovery VALUES ('org-a', 3, '[]');`);
  const catalog = { labels: ['low', 'middle', 'high'].map(id => ({ id, name: `Niveau ${id}`, color: 'neutral' })), defaultId: null };
  db.prepare('INSERT INTO organization_classifications VALUES (?, 2, 2, ?, NULL)').run('org-a', JSON.stringify(catalog));
  const automation = createOrganizationClassificationAutomation(db);

  function transaction(action, mode = 'IMMEDIATE') {
    db.exec(`BEGIN ${mode}`);
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  return {
    db, automation, transaction,
    schedule(version, enabled) {
      db.prepare(`INSERT INTO organization_discovery_schedule VALUES ('org-a', ?, ?)
        ON CONFLICT (organization_id) DO UPDATE SET version = excluded.version, enabled = excluded.enabled`).run(version, Number(enabled));
    },
    save: (expectedVersion, enabled) => transaction(() => automation.save('org-a', { expectedVersion, enabled })),
    discard: expectedVersion => transaction(() => automation.discard('org-a', { expectedVersion })),
    impact: expectedVersion => transaction(() => automation.impact('org-a', { expectedVersion }, 'lectrice'), 'DEFERRED'),
    publish: (expectedVersion, versions) => transaction(() => automation.publish('org-a', { expectedVersion, ...dependencies, ...versions })),
  };
}

test('activation is explicitly drafted and published with CAS on policy and all reviewed prerequisites', t => {
  const f = fixture(t);
  assert.deepEqual(f.automation.read('org-a'), disabled);
  assert.deepEqual(f.automation.read('org-b'), disabled);
  assert.throws(() => f.automation.read('missing-org'), { status: 404, code: 'organization_not_found' });
  assert.throws(() => f.automation.save('org-a', { expectedVersion: 0, enabled: false }), /SQLite transaction/u);
  assert.throws(() => f.save(0, true), { status: 409, code: 'automation_schedule_required' });
  assert.deepEqual(f.save(0, false), disabled);
  f.schedule(1, true);
  assert.throws(() => f.transaction(() => {
    f.automation.save('org-a', { expectedVersion: 0, enabled: true });
    throw new Error('Rollback fixture.');
  }), /Rollback fixture/u);
  assert.deepEqual(f.automation.read('org-a'), disabled);

  const activeDraft = { ...disabled, version: 1, draftEnabled: true };
  assert.deepEqual(f.save(0, true), activeDraft);
  assert.deepEqual(f.save(1, true), activeDraft);
  assert.throws(() => f.discard(0), { status: 409, code: 'automation_changed' });
  for (const dependency of ['catalogVersion', 'discoveryVersion', 'scheduleVersion']) {
    assert.throws(() => f.publish(1, { ...dependencies, scheduleVersion: 1, [dependency]: 9 }),
      { status: 409, code: 'automation_changed' });
  }
  f.schedule(2, false);
  assert.throws(() => f.publish(1, { scheduleVersion: 2 }), { status: 409, code: 'automation_schedule_required' });
  assert.deepEqual(f.automation.read('org-a'), activeDraft);
  f.schedule(3, true);
  const active = { version: 2, publishedVersion: 1, enabled: true, draftEnabled: null };
  assert.deepEqual(f.publish(1, { scheduleVersion: 3 }), { automation: active, changed: true });
  assert.deepEqual(f.publish(2, { scheduleVersion: 3 }), { automation: active, changed: false });
  assert.deepEqual(f.save(2, false), { ...active, version: 3, draftEnabled: false });
  assert.deepEqual(f.save(3, true), { ...active, version: 4 });
  assert.deepEqual(f.save(4, false), { ...active, version: 5, draftEnabled: false });
  assert.deepEqual(f.discard(5), { ...active, version: 6 });
  assert.deepEqual(f.discard(6), { ...active, version: 6 });
  assert.deepEqual(f.automation.read('org-b'), disabled);
});

test('only current scoped scans contribute to aggregate impact and an explicit empty floor can demote', t => {
  const f = fixture(t);
  const { db } = f;
  f.schedule(1, true);
  const board = db.prepare('INSERT INTO boards VALUES (?, 7, ?)');
  const placement = db.prepare('INSERT INTO organization_boards(organization_id, board_id) VALUES (?, ?)');
  const classify = db.prepare('INSERT INTO board_classifications VALUES (?, ?, 2, ?)');
  const floor = db.prepare('INSERT INTO board_automatic_classifications VALUES (?, ?, ?)');
  const scan = db.prepare(`INSERT INTO board_discovery_jobs
    (board_id, organization_id, available_at, checked_at, board_revision, catalog_version, discovery_version, classification_version, result)
    VALUES (?, 'org-a', 3, 1, ?, ?, ?, ?, ?)`);
  function seed(id, label, options = {}) {
    const { orgId = 'org-a', archived = false, result, base, revision = 7, catalog = 2, discovery = 3, assignment = 2 } = options;
    board.run(id, Number(archived));
    if (options.closed !== true) db.prepare("INSERT INTO board_members VALUES (?, 'lectrice')").run(id);
    placement.run(orgId, id);
    classify.run(id, orgId, label);
    if (base !== undefined) floor.run(id, orgId, base);
    if (result !== undefined) {
      const aggregate = { version: discovery, matchedRules: 1, matchedObjects: 3 };
      if (result !== null) aggregate.suggestion = { id: result, name: 'Libellé interne au calcul' };
      scan.run(id, revision, catalog, discovery, assignment, JSON.stringify(aggregate));
    }
  }
  seed('promotion', 'low', { result: 'high' });
  seed('demotion', 'high', { base: 'middle', result: null });
  seed('empty-floor', 'high', { base: null, result: null });
  seed('kept-floor', 'middle', { base: 'middle', result: 'low' });
  seed('stale-scene', 'low', { result: 'high', revision: 6 });
  seed('stale-catalog', 'low', { result: 'high', catalog: 1 });
  seed('stale-rules', 'low', { result: 'high', discovery: 2 });
  seed('stale-assignment', 'low', { result: 'high', assignment: 1 });
  seed('never-scanned', 'low');
  seed('archived', 'low', { archived: true, result: 'high' });
  seed('other-organization', 'low', { orgId: 'org-b' });
  // A newly published activation supersedes manual overrides stamped by an older activation.
  db.prepare('INSERT INTO board_classification_manual_overrides VALUES (?, ?, ?)').run('promotion', 'org-a', 'previous-policy');

  f.save(0, true);
  const impact = { ...dependencies, scheduleVersion: 1, version: 1, scheduleEnabled: true, draftEnabled: true,
    total: 9, current: 4, promotions: 1, demotions: 2, unchanged: 1, pending: 5 };
  assert.deepEqual(f.impact(1), impact);
  const assignments = db.prepare('SELECT * FROM board_classifications ORDER BY board_id');
  const original = assignments.all();
  assert.equal(f.publish(1, { scheduleVersion: 1 }).changed, true);
  f.save(2, false);
  assert.deepEqual(f.impact(3), { ...impact, version: 3, draftEnabled: false, promotions: 0, demotions: 0, unchanged: 4 });
  assert.deepEqual(f.publish(3, { scheduleVersion: 1 }), {
    automation: { version: 4, publishedVersion: 2, enabled: false, draftEnabled: null }, changed: true,
  });
  assert.deepEqual(assignments.all(), original);
  // Un tableau que la lectrice n’ouvre pas ne compte qu’en bloc.
  seed('closed', 'low', { closed: true, result: 'high' });
  const { closed, promotions, current } = f.impact(4);
  assert.deepEqual([closed, promotions, current], [1, 0, 4]);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});
