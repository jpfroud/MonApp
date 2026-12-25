import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createOrganizationDiscoveryExecutor } from '../../server/organization-discovery-worker.mjs';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

test('private discovery rules detect whole phrases in saved board objects without returning the rules', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const launch = () => startServer(database.path, { secureCookies: false, staticDir: null });
  let service = await launch();
  let live;
  t.after(async () => {
    try { await live?.close(); await service.close(); }
    finally { await database.close(); }
  });
  const [owner, editor, reader, outsider] = await Promise.all(['Responsable', 'Éditeur', 'Lecteur', 'Tiers']
    .map(name => account(service.url, name)));

  async function call(actor, path, { method = 'GET', body, pin = actor.id, status = 200, code } = {}) {
    const response = await fetch(service.url + path, {
      method, signal: AbortSignal.timeout(5_000),
      headers: { Cookie: actor.cookie, ...(pin && { 'X-Canevif-Account': pin }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    assert.equal(response.status, status, `${method} ${path}`);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const data = await response.json();
    if (code) assert.equal(data.code, code);
    return data;
  }

  const { organization } = await call(owner, '/api/organizations', { method: 'POST', body: { name: 'Organisation synthétique' }, status: 201 });
  const organizationPath = `/api/organizations/${organization.id}`;
  const adminPath = `${organizationPath}/data-discovery`;
  const { space } = await call(owner, `${organizationPath}/spaces`, { method: 'POST', body: { name: 'Notes de recette' }, status: 201 });
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    const { token } = await call(owner, `${organizationPath}/invites`, { method: 'POST', status: 201 });
    await call(member, '/api/organization-invites/redeem', { method: 'POST', body: { token } });
    await call(owner, `/api/spaces/${space.id}/members/${member.id}`, { method: 'PUT', body: { role } });
  }
  const { board } = await call(owner, '/api/boards', { method: 'POST', status: 201,
    body: { name: 'Dossier Étoile dans le nom du tableau', spaceId: space.id } });
  const boardPath = `/api/boards/${board.id}`;
  const scanPath = `${boardPath}/data-discovery`;
  const { draftScope } = await call(editor, boardPath);
  const { draftScope: ownerScope } = await call(owner, boardPath);
  const scan = (actor = owner, changes = {}) => call(actor, scanPath, { method: 'POST', body: { draftScope: ownerScope }, ...changes });

  assert.deepEqual(await call(owner, adminPath), { discovery: { version: 0, rules: [] } });
  assert.deepEqual(await scan(), { result: { version: 0, matchedRules: 0, matchedObjects: 0 } });
  await call(owner, adminPath, { pin: null, status: 403, code: 'discovery_account_changed' });
  await call(editor, adminPath, { status: 403 });
  await call(outsider, adminPath, { status: 404 });
  assert.equal((await call(owner, `${boardPath}/classification`)).canAnalyzeDiscovery, true);
  assert.ok(!Object.hasOwn(await call(editor, `${boardPath}/classification`), 'canAnalyzeDiscovery'));
  await scan(editor, { body: { draftScope }, status: 403, code: 'forbidden' });
  await scan(reader, { status: 403 });
  await scan(outsider, { status: 404 });
  await scan(owner, { body: { draftScope: randomUUID() }, status: 403, code: 'write_scope_changed' });

  live = connectBoard(service.url, board.id, editor.cookie);
  await live.open;
  await live.next(message => message.type === 'snapshot');
  async function act(operation) {
    const op = { id: randomUUID(), ...operation };
    live.send({ type: 'op', op, draftScope });
    const result = await live.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(result.type, 'op', result.code);
    return result;
  }
  const object = (type, text, x) => ({ id: randomUUID(), type, text, x, y: 30, w: 120, h: 80 });
  const directMatch = object('sticky', 'DOSSIER ETOILE et Confidentiel', 40);
  for (const item of [
    directMatch, object('sticky', 'Dossier étoiles non identique', 180),
    object('text', 'Dossier Étoile dans un autre type', 340), object('sticky', 'Dossier puis Étoile', 500),
  ]) await act({ kind: 'create', object: item });
  const before = await call(owner, boardPath);

  const rules = [
    { id: 'signal-a', name: 'Projet privé synthétique', phrases: ['Dossier Étoile'], objectTypes: ['sticky'] },
    { id: 'signal-b', name: 'Second signal synthétique', phrases: ['Confidentiel'], objectTypes: [] },
  ];
  const update = (actor, expectedVersion, status, code) => call(actor, adminPath, {
    method: 'PUT', body: { expectedVersion, rules }, status, code,
  });
  await update(editor, 0, 403);
  const { discovery } = await update(owner, 0, 200);
  assert.deepEqual(discovery, { version: 1, rules });
  await update(owner, 0, 409, 'discovery_changed');
  assert.deepEqual(await update(owner, 1, 200), { discovery });
  const counted = await scan();
  assert.deepEqual(counted, { result: { version: 1, matchedRules: 2, matchedObjects: 1 } });
  assert.ok(rules.every(rule => !JSON.stringify(counted).includes(rule.name) && !JSON.stringify(counted).includes(rule.phrases[0])));
  assert.equal((await call(owner, boardPath)).revision, before.revision);

  await act({ kind: 'delete', objectId: directMatch.id });
  assert.deepEqual(await scan(), { result: { version: 1, matchedRules: 0, matchedObjects: 0 } });
  const { events } = await call(owner, `${organizationPath}/audit?type=organization.discovery.changed`);
  assert.equal(events.length, 1);
  assert.equal(events[0].actorId, owner.id);
  assert.ok(rules.every(rule => !JSON.stringify(events).includes(rule.name) && !JSON.stringify(events).includes(rule.phrases[0])));

  const executor = createOrganizationDiscoveryExecutor(database.path);
  try {
    const controllers = Array.from({ length: 3 }, () => new AbortController());
    const analyses = controllers.map(controller => assert.rejects(
      executor.scan(board.id, organization.id, controller.signal), { name: 'AbortError' },
    ));
    await assert.rejects(executor.scan(board.id, organization.id), { status: 429, code: 'discovery_rate_limited' });
    controllers.forEach(controller => controller.abort());
    await Promise.all(analyses);
    await assert.rejects(executor.scan(board.id, organization.id, controllers[0].signal), { name: 'AbortError' });
    assert.deepEqual(await executor.scan(board.id, organization.id), { version: 1, matchedRules: 0, matchedObjects: 0 });
  } finally {
    await executor.close();
  }

  await live.close();
  live = undefined;
  await service.close();
  service = await launch();
  assert.deepEqual(await call(owner, adminPath), { discovery });
  assert.deepEqual(await scan(), { result: { version: 1, matchedRules: 0, matchedObjects: 0 } });
});

test('rule mapping guards catalog publication and suggests a level through the read-only worker', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const service = await startServer(database.path, { secureCookies: false, staticDir: null });
  let live;
  t.after(async () => {
    try { await live?.close(); await service.close(); }
    finally { await database.close(); }
  });
  const owner = await account(service.url, 'Direction de recette');
  async function call(path, method = 'GET', body, status = 200) {
    const response = await fetch(service.url + path, { method, signal: AbortSignal.timeout(7_000),
      headers: { Cookie: owner.cookie, 'X-Canevif-Account': owner.id, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const data = await response.json();
    assert.equal(response.status, status, `${method} ${path} ${data.code ?? ''}`);
    return data;
  }

  const { organization } = await call('/api/organizations', 'POST', { name: 'Direction synthétique' }, 201);
  const organizationPath = `/api/organizations/${organization.id}`;
  const classificationPath = `${organizationPath}/classification`;
  const discoveryPath = `${organizationPath}/data-discovery`;
  const { space } = await call(`${organizationPath}/spaces`, 'POST', { name: 'Espace contrôlé' }, 201);
  const label = (id, name, color) => ({ id, name, color, description: '', guidelineUrl: null });
  const first = label('interne', 'Interne', 'blue');
  const high = label('restreint', 'Restreint', 'red');
  const draft = (version, labels) => call(classificationPath, 'PUT', { expectedVersion: version, catalog: { labels, defaultId: first.id } });
  const publish = (version, status) => call(`${classificationPath}/publish`, 'POST', { expectedVersion: version }, status);
  const { state: initial } = await draft(0, [first, high]);
  const { state: published } = await publish(initial.version);
  const { board } = await call('/api/boards', 'POST', { name: 'Tableau contrôlé', spaceId: space.id }, 201);
  const boardPath = `/api/boards/${board.id}`;
  const { draftScope } = await call(boardPath);
  const scan = () => call(`${boardPath}/data-discovery`, 'POST', { draftScope });
  const rule = { id: 'regle-cachee', name: 'Règle synthétique privée', phrases: ['Accord Soleil'], objectTypes: ['sticky'], minimumLabelId: high.id };
  const mapped = (expectedVersion, rules, catalogVersion = published.publishedVersion, status) => call(discoveryPath, 'PUT', { expectedVersion, rules, catalogVersion }, status);

  assert.deepEqual(await scan(), { result: { version: 0, matchedRules: 0, matchedObjects: 0 } });
  const { state: pending } = await draft(published.version, [first]);
  const impactPath = `${classificationPath}/impact?version=${pending.version}`;
  const before = await call(impactPath);
  assert.equal(before.impact.blocked, false);
  const { discovery, classification } = await mapped(0, [rule]);
  assert.deepEqual(discovery, { version: 1, rules: [rule] });
  assert.deepEqual(classification, { version: 1, labels: [first, high].map(({ id, name, color }) => ({ id, name, color })) });
  const refused = await publish(pending.version, 409);
  assert.equal(refused.code, 'classification_label_in_use');
  const { impact } = await call(impactPath);
  assert.equal(impact.blocked, true);
  assert.deepEqual(impact.rows.find(row => row.id === high.id).counts, { active: 0, recoverable: 0, spaces: 0, rules: 1 });
  for (const secret of [rule.id, rule.name, rule.phrases[0]]) assert.ok(!JSON.stringify(impact).includes(secret));

  live = connectBoard(service.url, board.id, owner.cookie);
  await live.open;
  await live.next(message => message.type === 'snapshot');
  const op = { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', text: rule.phrases[0], x: 20, y: 40, w: 160, h: 100 } };
  live.send({ type: 'op', op, draftScope });
  const committed = await live.next(message => message.op?.id === op.id);
  assert.equal(committed.revision, 1);
  assert.deepEqual(await scan(), { result: { version: 1, matchedRules: 1, matchedObjects: 1,
    suggestion: { id: high.id, name: high.name, color: high.color, rank: 2, currentRank: 1, catalogVersion: 1, boardRevision: 1 } } });
  assert.equal((await call(`${boardPath}/classification`)).classification.labelId, first.id);
  assert.equal((await call(boardPath)).revision, 1);

  const { minimumLabelId: _minimum, ...countsOnly } = rule;
  assert.deepEqual((await mapped(1, [countsOnly])).discovery, { version: 2, rules: [countsOnly] });
  assert.equal((await publish(pending.version)).state.publishedVersion, 2);
  assert.equal((await mapped(2, [rule], 1, 409)).code, 'discovery_catalog_changed');
  assert.equal((await mapped(2, [rule], 2, 409)).code, 'discovery_level_unavailable');
  assert.deepEqual(await scan(), { result: { version: 2, matchedRules: 1, matchedObjects: 1 } });
});
