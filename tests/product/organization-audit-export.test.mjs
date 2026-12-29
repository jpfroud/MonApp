import { createAdministratorRegister } from '../../server/organization-administrators.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { auditQuery, createOrganizationAudit, organizationAuditSchema } from '../../server/organization-audit.mjs';
import { organizationSchema } from '../../server/organizations.mjs';

const csvHeader = 'id,type,actor_id,subject_id,board_id,space_id,previous_role,role,created_at_utc,board_withheld';
const query = (input = '', exportFile = false) => auditQuery(new URLSearchParams(input), { exportFile });

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL) STRICT;
    CREATE TABLE boards (id TEXT PRIMARY KEY, name TEXT NOT NULL) STRICT;
    CREATE TABLE board_members (board_id TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (board_id, user_id)) STRICT;
    ${organizationSchema}
    ${organizationAuditSchema}
    CREATE TABLE board_ownership_transfers (id INTEGER PRIMARY KEY, board_id TEXT, actor_id TEXT, target_id TEXT, created_at TEXT) STRICT;
  `);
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
  const audit = createOrganizationAudit(db, { transaction, administrators: createAdministratorRegister(db, () => false) });
  const addUser = db.prepare('INSERT INTO users VALUES (?, ?, ?)');
  const addOrganization = db.prepare('INSERT INTO organizations VALUES (?, ?)');
  const addMember = db.prepare('INSERT INTO organization_members VALUES (?, ?, ?)');
  const last = db.prepare('SELECT id FROM organization_audit WHERE organization_id = ? ORDER BY ordinal DESC LIMIT 1');
  const [owner, member, outsider, organization, secondary] = Array.from({ length: 5 }, () => randomUUID());
  for (const id of [owner, member, outsider]) addUser.run(id, `test-${id}@example.test`, 'Nom privé de recette');
  addOrganization.run(organization, 'Organisation privée de recette');
  addOrganization.run(secondary, 'Autre organisation de recette');
  addMember.run(organization, owner, 'owner');
  addMember.run(organization, member, 'member');
  addMember.run(secondary, outsider, 'owner');

  return {
    db, owner, member, outsider, organization, secondary, audit,
    event(details, organizationId = organization) {
      return transaction(() => {
        if (details.boardId) db.prepare('INSERT OR IGNORE INTO board_members VALUES (?, ?)').run(details.boardId, owner); // Un tableau que le lecteur ouvre.
        audit.record(organizationId, { actorId: owner, ...details });
        return last.get(organizationId).id;
      });
    },
  };
}

test('audit filters accept validated UTC days and bound exact repeated terms', () => {
  const id = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const params = new URLSearchParams([
    ['from', '2028-02-29'], ['to', '2028-02-29'], ['actor', id.toUpperCase()], ['actor', id],
    ['type', 'board.group.role_changed'], ['type', 'board.renamed'], ['affected', id.toUpperCase()],
  ]);
  const filters = {
    from: '2028-02-29', to: '2028-02-29', actor: [id], type: ['board.group.role_changed', 'board.renamed'], affected: [id],
  };
  assert.deepEqual(query(params, true), filters);
  assert.deepEqual(query(params), { ...filters, limit: 50, cursor: null });
  params.append('limit', '100');
  params.append('cursor', id.toUpperCase());
  assert.deepEqual(query(params), { ...filters, limit: 100, cursor: id });

  const invalid = [
    'from=2026-02-29', 'to=2026-02-30', 'from=2028-2-29', 'to=2028-02-29T00:00:00Z', 'to=', 'from=2028-01-02&to=2028-01-01',
    'from=2028-01-01&from=2028-01-02', 'to=2028-01-01&to=2028-01-02', 'limit=2&limit=3', `cursor=${id}&cursor=${id}`,
    'limit=0', 'limit=101', 'cursor=wrong', 'type=board.*', 'type=', 'actor=not-a-uuid', `affected=${id}x`, 'actorr=wrong',
  ];
  for (const input of invalid) assert.throws(() => query(input), { status: 400, code: 'invalid_request' });
  for (const key of ['actor', 'type', 'affected']) {
    const value = key === 'type' ? 'board.renamed' : id;
    assert.doesNotThrow(() => query(Array.from({ length: 10 }, () => [key, value])));
    assert.throws(() => query(Array.from({ length: 11 }, () => [key, value])), { status: 400 });
  }
  for (const input of ['limit=', 'limit=100', 'cursor=', `cursor=${id}`]) {
    assert.throws(() => query(input, true), { status: 400, code: 'invalid_request' });
  }
});

test('preview and CSV use the same private filtered journal and keyset order', t => {
  const { db, audit, event, owner, member, outsider, organization, secondary } = fixture(t);
  const board = randomUUID();
  const space = randomUUID();
  db.prepare('INSERT INTO boards VALUES (?, ?)').run(board, 'Titre confidentiel de recette');
  const before = '2028-02-28T23:59:59.999Z';
  const firstTick = '2028-02-29T00:00:00.000Z';
  const midday = '2028-02-29T12:00:00.000Z';
  const lastTick = '2028-02-29T23:59:59.999Z';
  const after = '2028-03-01T00:00:00.000Z';
  const first = event({ type: 'board.group.role_changed', subjectId: space, previousRole: 'viewer', role: 'editor', createdAt: firstTick });
  const second = event({ type: 'board.renamed', actorId: member, boardId: board, createdAt: lastTick });
  event({ type: 'board.renamed', boardId: board, createdAt: before });
  event({ type: 'board.renamed', boardId: board, createdAt: after });
  event({ type: 'board.renamed', actorId: outsider, boardId: board, createdAt: midday });
  event({ type: 'board.created', boardId: board, createdAt: midday });
  event({ type: 'board.renamed', boardId: randomUUID(), createdAt: midday });
  const third = event({ type: 'board.renamed', spaceId: space, createdAt: midday });
  const foreign = event({ type: 'board.renamed', boardId: board, createdAt: midday }, secondary);

  const params = new URLSearchParams([
    ['from', '2028-02-29'], ['to', '2028-02-29'], ['actor', owner], ['actor', member],
    ['type', 'board.renamed'], ['type', 'board.group.role_changed'], ['affected', board], ['affected', space],
  ]);
  const fileQuery = query(params, true);
  params.set('limit', '2');
  const firstPage = audit.list(organization, owner, query(params));
  assert.deepEqual(firstPage.events.map(entry => entry.id), [third, second]);
  assert.equal(firstPage.nextCursor, second);
  params.set('cursor', firstPage.nextCursor);
  const finalPage = audit.list(organization, owner, query(params));
  assert.deepEqual(finalPage.events.map(entry => entry.id), [first]);
  assert.equal(finalPage.nextCursor, null);

  const csv = audit.exportCsv(organization, owner, fileQuery);
  const orderedFields = ['id', 'type', 'actorId', 'subjectId', 'boardId', 'spaceId', 'previousRole', 'role', 'createdAt', 'boardWithheld'];
  assert.equal(csv, [
    `\uFEFF${csvHeader}`,
    ...[...firstPage.events, ...finalPage.events].map(entry => orderedFields.map(key => `"${entry[key] ?? ''}"`).join(',')),
    '',
  ].join('\r\n'));
  assert.ok(!csv.includes(foreign));
  for (const privateValue of ['@example.test', 'Nom privé', 'Titre confidentiel', 'Organisation privée']) {
    assert.ok(!csv.includes(privateValue));
  }
  assert.equal(audit.exportCsv(organization, owner, query('type=organization.created', true)), `\uFEFF${csvHeader}\r\n`);
  assert.throws(() => audit.exportCsv(organization, member, fileQuery), { status: 403, code: 'forbidden' });
  assert.throws(() => audit.exportCsv(organization, outsider, fileQuery), { status: 404, code: 'organization_not_found' });
  params.set('cursor', foreign);
  assert.throws(() => audit.list(organization, owner, query(params)), { code: 'audit_cursor_changed' });
});

test('CSV escapes spreadsheet formulas in legacy metadata and both views respect retention', t => {
  const { db, audit, event, owner, organization } = fixture(t);
  const old = event({ type: 'space.deleted', createdAt: '2026-01-01T00:00:00.000Z' });
  const fill = db.prepare(`WITH RECURSIVE rows(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM rows WHERE n < 10000)
    INSERT INTO organization_audit (id, organization_id, type, actor_id, created_at)
    SELECT printf('00000000-0000-4000-8000-%012d', n), ?, 'organization.created', ?, '2028-01-01T00:00:00.000Z' FROM rows`);
  fill.run(organization, owner);
  const all = audit.exportCsv(organization, owner, query('', true));
  const lines = all.split('\r\n');
  assert.equal(lines.length, 10_002);
  assert.match(lines[1], /^"00000000-0000-4000-8000-000000010000",/u);
  assert.match(lines.at(-2), /^"00000000-0000-4000-8000-000000000001",/u);
  assert.ok(!all.includes(old));
  assert.deepEqual(audit.list(organization, owner, query('type=space.deleted')).events, []);
  assert.throws(() => audit.list(organization, owner, query(`cursor=${old}`)), { code: 'audit_cursor_changed' });

  event({
    type: 'board.renamed', subjectId: ' \u200B＝1,"cellule"', boardId: '\tLocal', createdAt: '2028-01-01T00:00:01.000Z',
  });
  const csv = audit.exportCsv(organization, owner, query('type=board.renamed', true));
  assert.ok(csv.includes(`,"' \u200B＝1,""cellule""","'\tLocal",`));
});

test('no loop of edits, shares or settings pushes out the removal of someone', t => {
  const { db, audit, event, owner, member, organization } = fixture(t);
  const removal = event({ type: 'organization.member.removed', actorId: owner, subjectId: member });
  const after = audit.changes(organization, owner, { start: null, after: null, through: null, limit: 50 }).through;
  const share = event({ type: 'board.member.role_changed', role: 'viewer' });
  const lowered = event({ type: 'board.classification.changed', actorId: member, classification: { reason: 'Diffusion validée' } });
  const flood = (type, prefix) => {
    db.prepare(`WITH RECURSIVE rows(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM rows WHERE n < 20000)
      INSERT INTO organization_audit (id, organization_id, type, actor_id, created_at)
      SELECT printf('%s-0000-4000-8000-%012d', ?, n), ?, ?, ?, '2028-01-01T00:00:00.000Z' FROM rows`).run(prefix, organization, type, member);
    event({ type, actorId: member });
  };
  const count = () => db.prepare('SELECT count(*) AS count FROM organization_audit WHERE organization_id = ?').get(organization).count;
  const lines = () => audit.exportCsv(organization, owner, query('', true)).split('\r\n').length - 2;
  flood('board.details_changed', '10000000');
  assert.ok(count() < 10_200, 'les contenus sont ramenés à leur réserve');
  for (const kept of [removal, share, lowered]) {
    assert.ok(audit.list(organization, owner, query('type=organization.member.removed&type=board.member.role_changed&type=board.classification.changed')).events.some(({ id }) => id === kept));
    assert.ok(audit.exportCsv(organization, owner, query('', true)).includes(kept));
  }
  const cursor = new URLSearchParams({ cursor: share, limit: '1' });
  assert.equal(audit.list(organization, owner, query(cursor)).events[0].id, removal, 'la lecture à l’écran passe de l’un à l’autre');
  // Des contenus ont disparu depuis ce repère : la lecture par programme le dit, au lieu de rendre une suite incomplète.
  assert.throws(() => audit.changes(organization, owner, { start: null, after, through: null, limit: 50 }), { status: 409, code: 'audit_checkpoint_changed' });
  const fresh = audit.changes(organization, owner, { start: null, after: null, through: null, limit: 50 });
  assert.equal(audit.changes(organization, owner, { start: fresh.start, after: null, through: fresh.through, limit: 50 }).events.length, 50);

  flood('board.member.role_changed', '20000000');
  assert.deepEqual(audit.list(organization, owner, query('type=organization.member.removed')).events.map(({ id }) => id), [removal]);
  assert.ok(!audit.exportCsv(organization, owner, query('type=board.member.role_changed', true)).includes(share), 'chaque réserve a sa limite');
  const deleted = event({ type: 'space.deleted', actorId: owner });
  flood('space.renamed', '30000000');
  flood('space.described', '31000000');
  assert.deepEqual(audit.list(organization, owner, query('type=space.deleted')).events.map(({ id }) => id), [deleted], 'ni la suppression d’un salon');
  assert.equal(lines(), 30_003, 'trois réserves pleines ; la classification, le retrait et la suppression intacts');
  assert.deepEqual(audit.list(organization, owner, query('type=organization.member.removed')).events.map(({ id }) => id), [removal],
    'renommer des salons en boucle n’efface ni un retrait ni une nomination');
  flood('organization.administrator.added', '40000000');
  assert.deepEqual(audit.list(organization, owner, query('type=organization.member.removed')).events.map(({ id }) => id), [removal],
    'nommer et retirer en boucle n’efface pas un retrait');
  const transfer = event({ type: 'organization.ownership.transferred', actorId: owner, subjectId: member });
  flood('organization.member.removed', '50000000');
  assert.deepEqual(audit.list(organization, owner, query('type=organization.ownership.transferred')).events.map(({ id }) => id), [transfer],
    'entrer et ressortir en boucle n’efface pas une cession');
});
