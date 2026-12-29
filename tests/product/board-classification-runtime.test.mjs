import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const labelDescriptor = ({ id, name }) => ({ id, name });
const label = (id, name, color) => ({ id, name, color, description: '', guidelineUrl: null });
const publicLabel = label('public', 'Diffusion autorisée', 'blue');
const internalLabel = label('internal', 'Usage interne', 'teal');
const restrictedLabel = label('restricted', 'Accès restreint', 'red');
const labels = [publicLabel, internalLabel, restrictedLabel];
const catalog = { labels, defaultId: internalLabel.id };

async function expectStatus(result, expected, code) {
  const response = await result;
  assert.equal(response.status, expected, response.data?.code);
  if (code) assert.equal(response.data?.code, code);
  return response.data;
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const start = () => startServer(database.path, { secureCookies: false, staticDir: null });
  let app;
  const sockets = [];
  const closeSockets = () => Promise.all(sockets.splice(0).map(connection => connection.close()));
  t.after(async () => {
    try { await closeSockets(); await app?.close(); }
    finally { await database.close(); }
  });

  app = await start();
  const [owner, editor, reader, outsider] = await Promise.all(['Nora Organisation', 'Alix Édition', 'Camille Lecture', 'Robin Externe']
    .map(name => account(app.url, name)));
  async function call(actor, path, method = 'GET', body, pin) {
    const headers = { ...(actor && { Cookie: actor.cookie }), ...(pin && { 'X-Canevif-Account': pin }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }) };
    const response = await fetch(`${app.url}${path}`, {
      method, headers, ...(body !== undefined && { body: JSON.stringify(body) }), signal: AbortSignal.timeout(6_000),
    });
    const raw = await response.text();
    const contentType = response.headers.get('content-type');
    return { status: response.status, data: contentType?.startsWith('text/csv') ? raw : raw ? JSON.parse(raw) : undefined };
  }

  const { organization } = await expectStatus(call(owner, '/api/organizations', 'POST', { name: 'Organisation de recette' }), 201);
  const organizationPath = `/api/organizations/${organization.id}`;
  const { space } = await expectStatus(call(owner, `${organizationPath}/spaces`, 'POST', { name: 'Espace partagé' }), 201);
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    const { token } = await expectStatus(call(owner, `${organizationPath}/invites`, 'POST'), 201);
    await expectStatus(call(member, '/api/organization-invites/redeem', 'POST', { token }), 200);
    await expectStatus(call(owner, `/api/spaces/${space.id}/members/${member.id}`, 'PUT', { role }), 200);
  }

  const catalogPath = `${organizationPath}/classification`;
  const admin = (actor = owner, method = 'GET', body, action = '', pin = actor?.id) => call(actor, `${catalogPath}${action}`, method, body, pin);
  const read = (id, actor = owner, pin = actor?.id) => call(actor, `${boardPath(id)}/classification`, 'GET', undefined, pin);
  const assign = (id, actor, body, pin = actor.id) => call(actor, `${boardPath(id)}/classification`, 'PUT', body, pin);
  async function create(name) {
    const { board } = await expectStatus(call(owner, '/api/boards', 'POST', { name, spaceId: space.id }), 201);
    return board;
  }
  async function publish(catalog, expectedVersion = 0) {
    const { state } = await expectStatus(admin(owner, 'PUT', { expectedVersion, catalog }), 200);
    return (await expectStatus(admin(owner, 'POST', { expectedVersion: state.version }, '/publish'), 200)).state;
  }
  async function observe(id, actor) {
    const live = connectBoard(app.url, id, actor.cookie);
    sockets.push(live);
    const events = [];
    live.socket.on('message', raw => {
      const event = JSON.parse(raw.toString());
      if (event.type.startsWith('board-classification-')) events.push(event);
    });
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    return { live, events, snapshot };
  }
  return { owner, editor, reader, outsider, organization, organizationPath, space, call, admin, create, publish, read, assign, observe,
    async restart() { await closeSockets(); await app.close(); app = await start(); } };
}

async function drain({ live }) {
  const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
  live.socket.ping();
  await pong;
}

test('drafts are private and optimistic, with published defaults applied only to new organization boards', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const initialState = { version: 0, publishedVersion: 0, published: null, draft: null };
  assert.deepEqual(await expectStatus(f.admin(), 200), { state: initialState });
  await expectStatus(f.admin(null), 401);
  await expectStatus(f.admin(f.outsider), 404);
  for (const member of [f.editor, f.reader]) await expectStatus(f.admin(member), 403);
  for (const pin of [null, f.editor.id]) {
    await expectStatus(f.admin(f.owner, 'GET', undefined, '', pin), 403);
    await expectStatus(f.admin(f.owner, 'PUT', { expectedVersion: 0, catalog }, '', pin), 403);
    await expectStatus(f.admin(f.owner, 'POST', { expectedVersion: 0 }, '/publish', pin), 403);
    await expectStatus(f.admin(f.owner, 'DELETE', { expectedVersion: 0 }, '/draft', pin), 403);
  }

  const legacy = await f.create('Créé avant publication');
  const readerView = await f.observe(legacy.id, f.reader);
  assert.equal(readerView.snapshot.board.role, 'viewer');
  const boardBefore = { version: 0, catalogVersion: 0, labelId: null, labels: [] };
  assert.deepEqual(await expectStatus(f.read(legacy.id, f.reader), 200), { classification: boardBefore });
  const privateNames = ['Diamant inédit', 'Corail inédit'];
  const edits = privateNames.map(name => ({ ...catalog, labels: [publicLabel, internalLabel, { ...restrictedLabel, name }] }));
  const competing = await Promise.all(edits.map(candidate => f.admin(f.owner, 'PUT', { expectedVersion: 0, catalog: candidate })));
  assert.deepEqual(competing.map(response => response.status).sort(), [200, 409]);
  const winner = competing.findIndex(response => response.status === 200);
  assert.equal(competing[1 - winner].data.code, 'classification_catalog_changed');
  const saved = competing[winner].data.state;
  assert.deepEqual(saved, { ...initialState, version: 1, draft: edits[winner] });
  assert.deepEqual(await expectStatus(f.admin(), 200), { state: saved });
  await expectStatus(f.admin(f.editor, 'POST', { expectedVersion: 1 }, '/publish'), 403);
  await expectStatus(f.admin(f.owner, 'DELETE', { expectedVersion: 0 }, '/draft'), 409);
  assert.deepEqual(await expectStatus(f.read(legacy.id, f.reader), 200), { classification: boardBefore });
  const duringDraft = await expectStatus(f.call(f.reader, boardPath(legacy.id)), 200);
  const listed = await expectStatus(f.call(f.reader, '/api/boards'), 200);
  await drain(readerView);
  assert.deepEqual(readerView.events, []);
  assert.ok(privateNames.every(name => !JSON.stringify([duringDraft, listed, readerView.snapshot]).includes(name)));

  const { state: discarded } = await expectStatus(f.admin(f.owner, 'DELETE', { expectedVersion: saved.version }, '/draft'), 200);
  assert.deepEqual(discarded, { ...initialState, version: 2 });
  const published = await f.publish(catalog, discarded.version);
  assert.deepEqual(published.published, catalog);
  assert.equal(published.draft, null);
  assert.equal(published.version, discarded.version + 2);
  assert.equal(published.publishedVersion, 1);
  await readerView.live.next(event => event.type === 'board-classification-invalidated');
  assert.deepEqual(readerView.events, [{ type: 'board-classification-invalidated', label: null }]);
  const legacyAfter = { ...boardBefore, catalogVersion: published.publishedVersion, labels };
  assert.deepEqual(await expectStatus(f.read(legacy.id, f.reader), 200), { classification: legacyAfter });
  const newBoard = await f.create('Créé pendant le catalogue initial');
  const withDefault = { ...legacyAfter, labelId: internalLabel.id };
  assert.deepEqual(await expectStatus(f.read(newBoard.id, f.reader), 200), { classification: withDefault });
  const legacyVersions = `${boardPath(legacy.id)}/versions`;
  const { version } = await expectStatus(f.call(f.owner, legacyVersions, 'POST', { name: 'Version sans niveau' }), 201);
  const { board: legacyCopy } = await expectStatus(f.call(f.owner, `${legacyVersions}/${version.id}`, 'POST'), 201);
  assert.deepEqual(await expectStatus(f.read(legacyCopy.id), 200), { classification: legacyAfter, canAnalyzeDiscovery: true });

  const classifiedView = await f.observe(newBoard.id, f.reader);
  const revokedView = await f.observe(newBoard.id, f.editor);
  const revokedClose = once(revokedView.live.socket, 'close', { signal: AbortSignal.timeout(4_000) });
  await expectStatus(f.call(f.owner, `/api/spaces/${newBoard.spaceId}/members/${f.editor.id}`, 'DELETE'), 200);
  assert.equal((await revokedClose)[0], 1008);
  const { board: personal } = await expectStatus(f.call(f.owner, '/api/boards', 'POST', { name: 'Personnel témoin' }), 201);
  const personalView = await f.observe(personal.id, f.owner);
  const { organization: foreign } = await expectStatus(f.call(f.outsider, '/api/organizations', 'POST', { name: 'Autre organisation' }), 201);
  const { space: foreignSpace } = await expectStatus(f.call(f.outsider, `/api/organizations/${foreign.id}/spaces`, 'POST', { name: 'Espace étranger' }), 201);
  const { board: foreignBoard } = await expectStatus(f.call(f.outsider, '/api/boards', 'POST', { name: 'Tableau étranger', spaceId: foreignSpace.id }), 201);
  const foreignView = await f.observe(foreignBoard.id, f.outsider);
  const revisedInternal = { ...internalLabel, description: 'Guide revu', guidelineUrl: 'https://example.test/guide' };
  const laterCatalog = { ...catalog, labels: [publicLabel, revisedInternal, restrictedLabel], defaultId: publicLabel.id };
  const { state: newDraft } = await expectStatus(f.admin(f.owner, 'PUT', { expectedVersion: published.version, catalog: laterCatalog }), 200);
  assert.equal(newDraft.publishedVersion, published.publishedVersion);
  const draftCreation = await f.create('Créé avant le nouveau défaut');
  assert.deepEqual(await expectStatus(f.read(draftCreation.id, f.reader), 200), { classification: withDefault });
  const { state: updated } = await expectStatus(f.admin(f.owner, 'POST', { expectedVersion: newDraft.version }, '/publish'), 200);
  assert.equal(updated.publishedVersion, published.publishedVersion + 1);
  const later = await f.create('Créé après le nouveau défaut');
  for (const [board, labelId] of [[legacy, null], [newBoard, internalLabel.id], [draftCreation, internalLabel.id], [later, publicLabel.id]]) {
    assert.deepEqual(await expectStatus(f.read(board.id, f.reader), 200), {
      classification: { ...legacyAfter, catalogVersion: updated.publishedVersion, labelId, labels: laterCatalog.labels },
    });
  }
  await Promise.all([readerView, classifiedView, personalView, foreignView].map(drain));
  assert.deepEqual(readerView.events, Array.from({ length: 2 }, () => ({ type: 'board-classification-invalidated', label: null })));
  assert.deepEqual(classifiedView.events, [{ type: 'board-classification-invalidated', label: revisedInternal }]);
  assert.deepEqual(revokedView.events, []);
  assert.deepEqual(personalView.events, []);
  assert.deepEqual(foreignView.events, []);
});

test('authorized assignments are audited, respect downgrade and version guards, and survive a tenant-local copy and archive', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const published = await f.publish(catalog);
  assert.equal(published.publishedVersion, 1);
  const board = await f.create('Tableau classifié de recette');
  const path = boardPath(board.id);
  const { draftScope } = await expectStatus(f.call(f.editor, path), 200);
  const { draftScope: ownerScope } = await expectStatus(f.call(f.owner, path), 200);
  assert.ok(draftScope && ownerScope && draftScope !== ownerScope);
  const { classification: before } = await expectStatus(f.read(board.id, f.reader), 200);
  assert.deepEqual(before, { version: 0, catalogVersion: published.publishedVersion, labelId: internalLabel.id, labels });
  const { version } = await expectStatus(f.call(f.owner, `${path}/versions`, 'POST', { name: 'Avant le changement de niveau' }), 201);
  const request = (state, id, reason) => ({ expectedVersion: state.version, catalogVersion: state.catalogVersion, labelId: id, draftScope,
    ...(reason !== undefined && { reason }) });
  const upgrade = request(before, restrictedLabel.id);
  await expectStatus(f.read(board.id, f.outsider), 404);
  await expectStatus(f.read(board.id, null), 401);
  await expectStatus(f.read(board.id, f.reader, null), 403, 'classification_account_changed');
  await expectStatus(f.read(board.id, f.owner, f.reader.id), 403, 'classification_account_changed');
  await expectStatus(f.assign(board.id, f.outsider, upgrade), 404);
  await expectStatus(f.assign(board.id, f.reader, upgrade), 403);
  await expectStatus(f.assign(board.id, f.editor, upgrade, null), 403);
  await expectStatus(f.assign(board.id, f.editor, upgrade, f.owner.id), 403);
  await expectStatus(f.assign(board.id, f.editor, { ...upgrade, draftScope: ownerScope }), 403, 'write_scope_changed');
  await expectStatus(f.assign(board.id, f.editor, { ...upgrade, labelId: 'introuvable' }), 409, 'classification_label_unavailable');

  const readerView = await f.observe(board.id, f.reader);
  const { classification: high } = await expectStatus(f.assign(board.id, f.editor, upgrade), 200);
  assert.deepEqual(high, { ...before, version: before.version + 1, labelId: restrictedLabel.id });
  const added = await readerView.live.next(event => event.type === 'board-classification-changed');
  assert.deepEqual(added, { type: 'board-classification-changed', label: restrictedLabel });
  assert.deepEqual(await expectStatus(f.read(board.id, f.reader), 200), { classification: high });

  const { board: copy } = await expectStatus(f.call(f.owner, `${path}/duplicate`, 'POST', { name: 'Copie dans la même organisation' }), 201);
  assert.notEqual(copy.id, board.id);
  assert.equal(copy.organizationId, f.organization.id);
  const { classification: copied } = await expectStatus(f.read(copy.id), 200);
  assert.equal(copied.labelId, restrictedLabel.id);
  assert.equal(copied.catalogVersion, published.publishedVersion);
  await expectStatus(f.read(copy.id, f.reader), 404);
  const { board: versionCopy } = await expectStatus(f.call(f.owner, `${path}/versions/${version.id}`, 'POST'), 201);
  assert.equal(versionCopy.organizationId, f.organization.id);
  assert.deepEqual(await expectStatus(f.read(versionCopy.id), 200), { classification: copied, canAnalyzeDiscovery: true });
  await expectStatus(f.read(versionCopy.id, f.reader), 404);
  await expectStatus(f.call(f.owner, `${boardPath(versionCopy.id)}/archive`, 'POST'), 200);
  await expectStatus(f.call(f.owner, `${boardPath(copy.id)}/archive`, 'POST'), 200);
  await expectStatus(f.read(copy.id), 404);

  const reason = '= Référence "Périmètre de diffusion", décision interne';
  await expectStatus(f.assign(board.id, f.editor, request(before, publicLabel.id, reason)), 409, 'board_classification_changed');
  await expectStatus(f.assign(board.id, f.editor, { ...request(high, publicLabel.id, reason), catalogVersion: 0 }), 409, 'classification_catalog_changed');
  for (const destination of [publicLabel.id, null]) {
    await expectStatus(f.assign(board.id, f.editor, request(high, destination)), 400, 'classification_reason_required');
  }
  const { classification: lowered } = await expectStatus(f.assign(board.id, f.editor, request(high, publicLabel.id, reason)), 200);
  assert.deepEqual(lowered, { ...high, version: high.version + 1, labelId: publicLabel.id });
  await drain(readerView);
  assert.deepEqual(readerView.events, [restrictedLabel, publicLabel].map(label => ({ type: 'board-classification-changed', label })));
  assert.ok(!JSON.stringify(await expectStatus(f.read(board.id, f.reader), 200)).includes(reason));

  const filter = `?type=board.classification.changed&affected=${board.id}`;
  const { events } = await expectStatus(f.call(f.owner, `${f.organizationPath}/audit${filter}`), 200);
  assert.equal(events.length, 2);
  assert.ok(events.every(event => event.type === 'board.classification.changed' && event.actorId === f.editor.id && event.boardId === board.id));
  assert.deepEqual(events.map(event => event.classification), [
    { previous: labelDescriptor(restrictedLabel), label: labelDescriptor(publicLabel), reason },
    { previous: labelDescriptor(internalLabel), label: labelDescriptor(restrictedLabel), reason: null },
  ]);
  await expectStatus(f.call(f.reader, `${f.organizationPath}/audit${filter}`), 403);
  const exportPath = `${f.organizationPath}/audit/export${filter}&details=classification`;
  const csv = await expectStatus(f.call(f.owner, exportPath, 'GET', undefined, f.owner.id), 200);
  const [header, downgrade, upgradeRow] = csv.split('\r\n');
  assert.match(header, /created_at_utc,previous_classification_id,previous_classification_name,classification_id,classification_name,classification_reason,restrictions_lifted,restriction_lifted_at_utc,restriction_lifted_by,board_withheld$/u);
  assert.ok(downgrade.endsWith(`,"restricted","${restrictedLabel.name}","public","${publicLabel.name}","'${reason.replaceAll('"', '""')}","","","",""`));
  assert.ok(upgradeRow.endsWith(`,"internal","${internalLabel.name}","restricted","${restrictedLabel.name}","","","","",""`));
  await expectStatus(f.call(f.reader, exportPath, 'GET', undefined, f.reader.id), 403);
  await expectStatus(f.call(f.owner, `${exportPath}&details=classification`, 'GET', undefined, f.owner.id), 400);
  await expectStatus(f.call(f.owner, `${f.organizationPath}/audit${filter}&details=classification`), 400);

  const reduced = { ...catalog, labels: [publicLabel, internalLabel] };
  const { state: pending } = await expectStatus(f.admin(f.owner, 'PUT', { expectedVersion: published.version, catalog: reduced }), 200);
  await expectStatus(f.admin(f.owner, 'POST', { expectedVersion: pending.version }, '/publish'), 409, 'classification_label_in_use');
  assert.deepEqual(await expectStatus(f.admin(), 200), { state: pending });
  await drain(readerView);
  assert.equal(readerView.events.length, 2);
  await f.restart();
  assert.equal(await expectStatus(f.call(f.owner, exportPath, 'GET', undefined, f.owner.id), 200), csv);
  await expectStatus(f.call(f.owner, `${boardPath(copy.id)}/restore`, 'POST', {}), 200);
  assert.deepEqual(await expectStatus(f.read(copy.id), 200), { classification: copied, canAnalyzeDiscovery: true });
  assert.deepEqual(await expectStatus(f.read(board.id, f.reader), 200), { classification: lowered });
  assert.equal((await expectStatus(f.call(f.owner, path), 200)).revision, 0);
});

test('publication impact counts scoped active boards, recoverable archives and space defaults, and rechecks live use', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const published = await f.publish(catalog);
  const active = await f.create('Scène privée active');
  const archived = await f.create('Scène privée archivée');
  await expectStatus(f.call(f.owner, `${boardPath(archived.id)}/archive`, 'POST'), 200);
  const spacePath = `/api/spaces/${f.space.id}/classification-default`;
  const spaceChange = (expectedVersion, labelId) => f.call(f.owner, spacePath, 'PUT', {
    expectedVersion, catalogVersion: published.publishedVersion, labelId,
  }, f.owner.id);
  await expectStatus(spaceChange(0, internalLabel.id), 200);

  const { organization: foreign } = await expectStatus(f.call(f.outsider, '/api/organizations', 'POST', {
    name: 'Organisation étrangère synthétique',
  }), 201);
  const foreignPath = `/api/organizations/${foreign.id}`;
  const foreignCatalog = (path, method, body) => f.call(f.outsider, `${foreignPath}/classification${path}`, method, body, f.outsider.id);
  await expectStatus(foreignCatalog('', 'PUT', { expectedVersion: 0, catalog }), 200);
  await expectStatus(foreignCatalog('/publish', 'POST', { expectedVersion: 1 }), 200);
  const foreignSpace = (await expectStatus(f.call(f.outsider, `${foreignPath}/spaces`, 'POST', { name: 'Espace étranger' }), 201)).space;
  await expectStatus(f.call(f.outsider, '/api/boards', 'POST', { name: 'Scène privée étrangère', spaceId: foreignSpace.id }), 201);

  const nextCatalog = { labels: [publicLabel, restrictedLabel], defaultId: publicLabel.id };
  const { state: draft } = await expectStatus(f.admin(f.owner, 'PUT', { expectedVersion: published.version, catalog: nextCatalog }), 200);
  const impactPath = `${f.organizationPath}/classification/impact?version=${draft.version}`;
  await expectStatus(f.call(f.owner, impactPath), 403, 'classification_account_changed');
  await expectStatus(f.call(f.editor, impactPath, 'GET', undefined, f.editor.id), 403);
  await expectStatus(f.call(f.outsider, impactPath, 'GET', undefined, f.outsider.id), 404);
  await expectStatus(f.call(f.owner, `${impactPath}&version=${draft.version}`, 'GET', undefined, f.owner.id), 400);
  await expectStatus(f.call(f.owner, `${f.organizationPath}/classification/impact?version=${published.version}`, 'GET', undefined, f.owner.id),
    409, 'classification_catalog_changed');
  const readImpact = async () => (await expectStatus(f.call(f.owner, impactPath, 'GET', undefined, f.owner.id), 200)).impact;
  const impact = await readImpact();
  const removed = result => result.rows.find(row => row.id === internalLabel.id);
  assert.equal(impact.blocked, true);
  assert.deepEqual(impact.defaultChange, {
    previous: { id: internalLabel.id, name: internalLabel.name, color: internalLabel.color, rank: 2 },
    next: { id: publicLabel.id, name: publicLabel.name, color: publicLabel.color, rank: 1 },
  });
  assert.deepEqual(removed(impact), {
    id: internalLabel.id, previous: impact.defaultChange.previous, next: null, changes: ['removed'],
    counts: { active: 1, recoverable: 1, spaces: 1 }, blocked: true,
  });
  const serialized = JSON.stringify(impact);
  for (const secret of [active.id, archived.id, active.name, archived.name, foreign.id, f.space.id, foreignSpace.id]) {
    assert.ok(!serialized.includes(secret));
  }
  const confirm = () => f.admin(f.owner, 'POST', { expectedVersion: draft.version }, '/publish');
  await expectStatus(confirm(), 409, 'classification_label_in_use');

  async function reassign(board) {
    const { draftScope } = await expectStatus(f.call(f.owner, boardPath(board.id)), 200);
    const { classification } = await expectStatus(f.read(board.id), 200);
    await expectStatus(f.assign(board.id, f.owner, {
      draftScope, expectedVersion: classification.version, catalogVersion: classification.catalogVersion,
      labelId: publicLabel.id, reason: 'Changement de catalogue validé',
    }), 200);
  }
  await reassign(active);
  await expectStatus(f.call(f.owner, `${boardPath(archived.id)}/restore`, 'POST', {}), 200);
  await reassign(archived);
  await expectStatus(spaceChange(1, null), 200);
  assert.deepEqual(removed(await readImpact()).counts, { active: 0, recoverable: 0, spaces: 0 });

  const createdAfterPreview = await f.create('Création depuis l’ancien catalogue');
  await expectStatus(confirm(), 409, 'classification_label_in_use');
  assert.deepEqual(removed(await readImpact()).counts, { active: 1, recoverable: 0, spaces: 0 });
  await reassign(createdAfterPreview);
  const { state } = await expectStatus(confirm(), 200);
  assert.deepEqual(state.published, nextCatalog);
  assert.equal((await f.create('Création après confirmation')).classification.id, publicLabel.id);
});
