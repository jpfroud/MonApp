import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createOrganizationAudit } from '../../server/organization-audit.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const route = org => '/api/organizations/' + org.id;
const journal = org => route(org) + '/audit';
const changes = (org, params = {}) => journal(org) + '/changes?' + new URLSearchParams(params);
const pin = user => ({ 'X-MonApp-Account': user.id });

async function read(url, path, user, headers = user ? pin(user) : {}) {
  const response = await fetch(url + path, { headers: { ...headers, ...(user && { Cookie: user.cookie }) } });
  const raw = await response.text();
  return { status: response.status, cache: response.headers.get('cache-control'), raw };
}

function duplicatePin(url, path, user) {
  return new Promise((resolve, reject) => {
    const pending = httpRequest(url + path, {
      headers: ['Host', new URL(url).host, 'Cookie', user.cookie, 'X-MonApp-Account', user.id, 'X-MonApp-Account', user.id],
    }, response => {
      response.setEncoding('utf8');
      let raw = '';
      response.on('data', chunk => { raw += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, cache: response.headers['cache-control'], raw }));
      response.on('error', reject);
    });
    pending.on('error', reject);
    pending.end();
  });
}

function result(response, status = 200, code) {
  assert.equal(response.status, status, response.raw);
  assert.equal(response.cache, 'no-store');
  const data = JSON.parse(response.raw);
  if (code) {
    assert.equal(data.code, code);
    assert.deepEqual(Object.keys(data).sort(), ['code', 'message']);
  }
  return data;
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const options = { secureCookies: true };
  let app = await startServer(database.path, options);
  t.after(async () => { await app?.close(); await database.close(); });
  const owner = await account(app.url, 'Propriétaire de recette');
  const call = (user, path, method, body) => request(app.url, path, { cookie: user.cookie, method, body, headers: pin(user) });
  return {
    database, owner, call, account: name => account(app.url, name),
    read: (path, user = owner, headers) => read(app.url, path, user, headers),
    duplicatePin: path => duplicatePin(app.url, path, owner),
    async create(path, body) {
      const response = await call(owner, path, 'POST', body);
      assert.equal(response.status, 201);
      return response.data;
    },
    async restart(dbPath = database.path) {
      await app.close();
      app = undefined;
      app = await startServer(dbPath, options);
    },
  };
}

function withDatabase(path, run) {
  const db = new DatabaseSync(path);
  try {
    return run(db);
  } finally {
    db.close();
  }
}

test('an audit window stays byte-stable after interleaved writes, restart and an older database restore', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const witness = 'Libellé privé de gouvernance';
  const { organization: a } = await f.create('/api/organizations', { name: witness });
  const { organization: b } = await f.create('/api/organizations', { name: 'Autre organisation' });
  const single = result(await f.read(changes(a)));
  assert.equal(single.start, single.through);
  const { events: [first], through, nextAfter } = result(await f.read(changes(a, single)));
  assert.equal(first.id, through);
  assert.equal(nextAfter, null);
  const tail = result(await f.read(changes(a, { after: single.through })));
  assert.deepEqual(tail, { after: single.through, through: single.through });
  assert.deepEqual(result(await f.read(changes(a, tail))), { events: [], through, nextAfter: null });

  const { space: originalSpace } = await f.create(route(a) + '/spaces', { name: witness });
  await f.create(route(b) + '/spaces', { name: 'Espace isolé' });
  const { space: newSpace } = await f.create(route(a) + '/spaces', { name: 'Destination privée' });
  const { board } = await f.create('/api/boards', { name: witness, spaceId: originalSpace.id });
  const fixedDate = '2025-01-02T03:04:05.000Z';
  withDatabase(f.database.path, db => {
    db.prepare('UPDATE organization_audit SET created_at = ?').run(fixedDate);
    const insert = db.prepare(`INSERT INTO organization_audit (id, organization_id, type, actor_id, board_id, space_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    const classification = randomUUID();
    insert.run(classification, a.id, 'board.classification.changed', f.owner.id, board.id, originalSpace.id, fixedDate);
    db.prepare('INSERT INTO organization_classification_audit (event_id, details) VALUES (?, ?)')
      .run(classification, JSON.stringify({ previous: null, label: { id: randomUUID(), name: 'Interne' }, reason: null }));
    const move = randomUUID();
    insert.run(move, a.id, 'board.moved', f.owner.id, board.id, newSpace.id, fixedDate);
    db.prepare('INSERT INTO organization_board_move_audit (event_id, previous_space_id) VALUES (?, ?)').run(move, originalSpace.id);
  });
  const current = result(await f.read(changes(a)));
  assert.equal(current.start, single.start);
  const descending = result(await f.read(journal(a))).events;
  const ascending = [...descending].reverse();
  assert.deepEqual(ascending.map(event => event.type), [
    'organization.created', 'space.created', 'space.created', 'board.created', 'board.classification.changed', 'board.moved',
  ]);
  assert.equal(ascending[4].classification.label.name, 'Interne');
  assert.deepEqual(ascending[5].placement, { previousSpaceId: originalSpace.id, spaceId: newSpace.id });
  assert.ok(ascending.every(event => event.createdAt === fixedDate));

  const pagePath = changes(a, { ...current, limit: 2 });
  const firstPage = await f.read(pagePath);
  const page1 = result(firstPage);
  assert.deepEqual(page1, { events: ascending.slice(0, 2), through: current.through, nextAfter: ascending[1].id });
  assert.doesNotMatch(firstPage.raw, /ordinal|position|Libellé privé/u);
  const page2 = result(await f.read(changes(a, { after: page1.nextAfter, through: current.through, limit: 1 })));
  assert.deepEqual(page2, { events: ascending.slice(2, 3), through: current.through, nextAfter: ascending[2].id });
  const page3 = result(await f.read(changes(a, { after: page2.nextAfter, through: current.through, limit: 100 })));
  assert.deepEqual(page3, { events: ascending.slice(3), through: current.through, nextAfter: null });

  const olderPath = join(dirname(f.database.path), 'older.sqlite');
  const source = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    await backup(source, olderPath);
  } finally {
    source.close();
  }
  const writes = [
    f.create(route(a) + '/spaces', { name: 'Première écriture privée' }),
    f.create(route(b) + '/spaces', { name: 'Espace annexé' }),
    f.create(route(a) + '/spaces', { name: 'Deuxième écriture privée' }),
  ];
  const [replay] = await Promise.all([f.read(pagePath), ...writes]);
  assert.deepEqual(replay, firstPage);
  assert.deepEqual(await f.read(pagePath), firstPage);
  const next = result(await f.read(changes(a, { after: current.through.toUpperCase() })));
  assert.equal(next.after, current.through);
  const appended = result(await f.read(changes(a, next)));
  assert.deepEqual(appended.events.map(event => event.type), ['space.created', 'space.created']);
  assert.ok(appended.events.every(event => event.actorId === f.owner.id));
  const historicalJson = await f.read(journal(a));
  const historicalCsv = await f.read(journal(a) + '/export?details=classification');

  await f.restart();
  assert.deepEqual(await f.read(pagePath), firstPage);
  assert.deepEqual(await f.read(journal(a)), historicalJson);
  assert.deepEqual(await f.read(journal(a) + '/export?details=classification'), historicalCsv);
  await f.restart(olderPath);
  assert.deepEqual(await f.read(pagePath), firstPage);
  const lost = await f.read(changes(a, next));
  result(lost, 409, 'audit_checkpoint_changed');
  assert.deepEqual(lost, await f.read(changes(a, { after: randomUUID() })));
});

test('each HTTP window request validates session, exact pin and owner before checkpoint lookup', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const member = await f.account('Membre de recette');
  const outsider = await f.account('Visiteur de recette');
  const { organization: org } = await f.create('/api/organizations', { name: 'Organisation contrôlée' });
  const { token } = await f.create(route(org) + '/invites', {});
  assert.equal((await f.call(member, '/api/organization-invites/redeem', 'POST', { token })).status, 200);
  const window = result(await f.read(changes(org)));
  const valid = changes(org, window);
  const missing = changes(org, { after: randomUUID(), through: window.through });
  for (const path of [changes(org), valid, missing]) {
    result(await f.read(path, null), 401, 'unauthorized');
    result(await f.read(path, f.owner, {}), 403, 'audit_account_changed');
    result(await f.read(path, f.owner, pin(outsider)), 403, 'audit_account_changed');
    result(await f.duplicatePin(path), 403, 'audit_account_changed');
    result(await f.read(path, outsider), 404, 'organization_not_found');
    result(await f.read(path, member), 403, 'forbidden');
  }
  result(await f.read(valid));
  result(await f.read(missing), 409, 'audit_checkpoint_changed');

  const invalid = [
    'cursor=' + window.start, 'from=2025-01-01', 'after=bad', 'limit=0', 'start=' + window.start,
    'through=' + window.through, 'after=' + window.start + '&limit=50',
    'after=' + window.start + '&after=' + window.start, 'after=' + window.start + '&' + new URLSearchParams(window),
    new URLSearchParams({ ...window, limit: 101 }), new URLSearchParams({ ...window, limit: '1.0' }),
    new URLSearchParams({ start: window.through, through: window.start }),
    new URLSearchParams(window) + '&limit=2&limit=2',
  ];
  for (const query of invalid) {
    result(await f.read(changes(org) + query), 400, 'invalid_request');
  }
  const write = await f.call(f.owner, changes(org), 'POST');
  assert.equal(write.status, 404);
  assert.equal((await f.call(f.owner, route(org) + '/members/' + member.id, 'DELETE')).status, 200);
  result(await f.read(valid, member), 404, 'organization_not_found');
  result(await f.read(missing, member), 404, 'organization_not_found');
  assert.equal((await f.call(f.owner, '/api/auth/logout', 'POST')).status, 200);
  result(await f.read(valid), 401, 'unauthorized');
  result(await f.read(missing), 401, 'unauthorized');
});

test('the 10,001st real audited write invalidates only pruned checkpoints and leaves indexed pages', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { organization: a } = await f.create('/api/organizations', { name: 'Organisation à rétention' });
  const { organization: b } = await f.create('/api/organizations', { name: 'Organisation voisine' });
  const prefill = `WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 9999)
    INSERT INTO organization_audit (id, organization_id, type, actor_id, created_at)
    SELECT printf('%s-0000-4000-8000-%012d', ?, n), ?, 'space.created', ?, '2025-01-01T00:00:00.000Z' FROM seq`;
  withDatabase(f.database.path, db => {
    db.prepare(prefill).run('00000000', a.id, f.owner.id);
    db.prepare(prefill).run('10000000', b.id, f.owner.id);
    const body = [];
    createOrganizationAudit({
      prepare(sql) {
        if (sql.includes('@lower')) {
          const { firstRetained, lower, upper } = db.prepare(`SELECT min(ordinal) AS firstRetained, min(ordinal) AS lower, max(ordinal) AS upper
            FROM organization_audit WHERE organization_id = ?`).get(a.id);
          body.push(db.prepare('EXPLAIN QUERY PLAN ' + sql)
            .all({ organizationId: a.id, firstRetained, lower, upper, limit: 101 }).map(row => row.detail).join('\n'));
        }
        return db.prepare(sql);
      },
    }, {});
    assert.equal(body.length, 2);
    for (const plan of body) {
      assert.match(plan, /SEARCH organization_audit USING INDEX organization_audit_by_org.*organization_id=\?/);
      assert.doesNotMatch(plan, /SCAN organization_audit|TEMP B-TREE/);
    }
  });
  const window = result(await f.read(changes(a)));
  const foreign = result(await f.read(changes(b)));
  const defaultPage = result(await f.read(changes(a, window)));
  assert.equal(defaultPage.events.length, 50);
  const fullPage = result(await f.read(changes(a, { ...window, limit: 100 })));
  assert.equal(fullPage.events.length, 100);
  assert.deepEqual(fullPage.events.slice(0, 50), defaultPage.events);
  const retained = fullPage.events[1].id;
  const retainedPagePath = changes(a, { start: retained, through: window.through, limit: 2 });
  const retainedPage = await f.read(retainedPagePath);

  await f.create(route(a) + '/spaces', { name: 'Écriture numéro 10 001' });
  withDatabase(f.database.path, db => {
    const query = db.prepare('SELECT count(*) AS count FROM organization_audit WHERE organization_id = ?');
    assert.equal(query.get(a.id).count, 10_000);
    assert.equal(query.get(b.id).count, 10_000);
    assert.equal(db.prepare('SELECT id FROM organization_audit WHERE id = ?').get(window.start), undefined);
  });
  const pruned = await f.read(changes(a, window));
  result(pruned, 409, 'audit_checkpoint_changed');
  for (const query of [
    { after: window.start },
    { after: randomUUID() },
    { after: foreign.start },
    { after: retained, through: window.start },
    { start: retained, through: randomUUID() },
    { start: retained, through: foreign.through },
  ]) assert.deepEqual(await f.read(changes(a, query)), pruned);
  assert.deepEqual(await f.read(retainedPagePath), retainedPage);
  const fresh = result(await f.read(changes(a)));
  assert.equal(fresh.start, retained);
  assert.notEqual(fresh.through, window.through);
  assert.deepEqual(result(await f.read(changes(b))), foreign);

  withDatabase(f.database.path, db => {
    db.prepare('DELETE FROM organization_audit WHERE organization_id = ?').run(b.id);
  });
  assert.deepEqual(result(await f.read(changes(b))), { start: null, through: null });
  assert.deepEqual(await f.read(changes(b, { after: foreign.start })), pruned);
});
