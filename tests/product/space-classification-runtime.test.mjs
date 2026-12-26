import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, startServer, temporaryDatabase } from './support.mjs';

const spaceDefaultPath = id => `/api/spaces/${id}/classification-default`;
const boardPath = id => `/api/boards/${id}`;
const label = (id, name, color) => ({ id, name, color, description: '', guidelineUrl: null });
const describe = ({ id, name }) => ({ id, name });
const publicLabel = label('public', 'Diffusion libre', 'blue');
const internal = label('internal', 'Diffusion interne', 'teal');
const restricted = label('restricted', 'Accès restreint', 'amber');
const reserved = label('reserved', 'Accès réservé', 'red');
const labels = [publicLabel, internal, restricted, reserved];
const catalog = { labels, defaultId: internal.id };

async function expectStatus(result, status, code) {
  const response = await result;
  assert.equal(response.status, status, response.data?.code);
  if (code) assert.equal(response.data?.code, code);
  return response.data;
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const start = () => startServer(database.path, { secureCookies: false, staticDir: null });
  let app;
  t.after(async () => {
    try { await app?.close(); }
    finally { await database.close(); }
  });
  app = await start();
  const [owner, editorA, editorB, outsider] = await Promise.all([
    'Nora Organisation', 'Alix Atelier', 'Camille Projets', 'Robin Externe',
  ].map(name => account(app.url, name)));

  async function call(actor, path, method = 'GET', body, pin = actor?.id) {
    const headers = { ...(actor && { Cookie: actor.cookie }), ...(pin && { 'X-Canevif-Account': pin }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }) };
    const response = await fetch(`${app.url}${path}`, { method, headers,
      ...(body !== undefined && { body: JSON.stringify(body) }), signal: AbortSignal.timeout(6_000) });
    const raw = await response.text();
    return { status: response.status, data: raw ? JSON.parse(raw) : undefined };
  }

  const { organization } = await expectStatus(call(owner, '/api/organizations', 'POST', { name: 'Organisation de recette' }), 201);
  const org = `/api/organizations/${organization.id}`;
  const catalogPath = `${org}/classification`;
  const { space: first } = await expectStatus(call(owner, `${org}/spaces`, 'POST', { name: 'Atelier' }), 201);
  const { space: second } = await expectStatus(call(owner, `${org}/spaces`, 'POST', { name: 'Projets' }), 201);
  for (const [actor, space] of [[editorA, first], [editorB, second]]) {
    const { token } = await expectStatus(call(owner, `${org}/invites`, 'POST'), 201);
    await expectStatus(call(actor, '/api/organization-invites/redeem', 'POST', { token }), 200);
    await expectStatus(call(owner, `/api/spaces/${space.id}/members/${actor.id}`, 'PUT', { role: 'editor' }), 200);
  }

  const readDefault = (space, actor = owner, pin = actor?.id) => call(actor, spaceDefaultPath(space.id), 'GET', undefined, pin);
  const setDefault = (space, body, actor = owner, pin = actor?.id) => call(actor, spaceDefaultPath(space.id), 'PUT', body, pin);
  const saveCatalog = (value, expectedVersion) => call(owner, catalogPath, 'PUT', { expectedVersion, catalog: value });
  const publishCatalog = expectedVersion => call(owner, `${catalogPath}/publish`, 'POST', { expectedVersion });
  async function publish(value, expectedVersion) {
    const { state } = await expectStatus(saveCatalog(value, expectedVersion), 200);
    return (await expectStatus(publishCatalog(state.version), 200)).state;
  }
  async function create(space, actor, name, expectedLabelId) {
    const { board } = await expectStatus(call(actor, '/api/boards', 'POST', { name, spaceId: space.id }), 201);
    assert.equal(board.organizationId, organization.id);
    assert.equal(board.spaceId, space.id);
    assert.equal(board.classification?.id ?? null, expectedLabelId);
    return board;
  }
  async function readBoard(actor, board, expectedLabelId) {
    const { classification } = await expectStatus(call(actor, `${boardPath(board.id)}/classification`), 200);
    assert.equal(classification.labelId, expectedLabelId);
    return classification;
  }
  const audit = (space, actor = owner) => call(actor, `${org}/audit?type=space.classification.default_changed&affected=${space.id}`);
  return { owner, editorA, editorB, outsider, first, second, call, readDefault, setDefault, saveCatalog, publishCatalog, publish,
    create, readBoard, audit, async restart() { await app.close(); app = await start(); } };
}

const change = (state, labelId) => ({ expectedVersion: state.version, catalogVersion: state.catalogVersion, labelId });

test('only an account-pinned organization owner can select one space default and competing writes commit once', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const old = await f.create(f.first, f.editorA, 'Tableau avant catalogue', null);
  const empty = (await expectStatus(f.readDefault(f.first), 200)).classification;
  assert.deepEqual(empty, { version: 0, catalogVersion: 0, overrideId: null, organizationDefaultId: null, labels: [] });

  const published = await f.publish(catalog, 0);
  const initial = { ...empty, catalogVersion: published.publishedVersion, organizationDefaultId: internal.id, labels };
  for (const space of [f.first, f.second]) assert.deepEqual(await expectStatus(f.readDefault(space), 200), { classification: initial });
  const api = change(initial, restricted.id);
  await expectStatus(f.readDefault(f.first, null), 401);
  await expectStatus(f.setDefault(f.first, api, null), 401);
  await expectStatus(f.readDefault(f.first, f.outsider), 404);
  await expectStatus(f.setDefault(f.first, api, f.outsider), 404);
  for (const [space, editor] of [[f.first, f.editorA], [f.second, f.editorB]]) {
    await expectStatus(f.readDefault(space, editor), 403);
    await expectStatus(f.setDefault(space, api, editor), 403);
  }
  for (const pin of [null, f.editorA.id]) {
    await expectStatus(f.readDefault(f.first, f.owner, pin), 403);
    await expectStatus(f.setDefault(f.first, api, f.owner, pin), 403);
  }
  await expectStatus(f.readDefault({ id: randomUUID() }), 404);
  await expectStatus(f.setDefault(f.first, { ...api, spaceId: f.second.id }), 400);
  await expectStatus(f.setDefault(f.first, { expectedVersion: 0, catalogVersion: initial.catalogVersion }), 400);
  await expectStatus(f.setDefault(f.first, change(initial, 'unknown')), 409, 'classification_label_unavailable');

  const inherited = await f.create(f.first, f.editorA, 'Tableau sous défaut de l’organisation', internal.id);
  const choices = [restricted, publicLabel];
  const raced = await Promise.all(choices.map(choice => f.setDefault(f.first, change(initial, choice.id))));
  assert.deepEqual(raced.map(result => result.status).sort(), [200, 409]);
  const winnerIndex = raced.findIndex(result => result.status === 200);
  const selected = choices[winnerIndex];
  assert.equal(raced[1 - winnerIndex].data.code, 'space_classification_changed');
  const current = { ...initial, version: initial.version + 1, overrideId: selected.id };
  assert.deepEqual(raced[winnerIndex].data, { classification: current });
  assert.deepEqual(await expectStatus(f.readDefault(f.first), 200), { classification: current });
  assert.deepEqual(await expectStatus(f.readDefault(f.second), 200), { classification: initial });

  const local = await f.create(f.first, f.editorA, 'Tableau sous défaut d’Atelier', selected.id);
  const neighbor = await f.create(f.second, f.editorB, 'Tableau sous défaut de Projets', internal.id);
  for (const [actor, board, expected] of [[f.editorA, old, null], [f.editorA, inherited, internal.id],
    [f.editorA, local, selected.id], [f.editorB, neighbor, internal.id]]) {
    const classification = await f.readBoard(actor, board, expected);
    assert.equal(classification.version, 0);
    assert.equal((await expectStatus(f.call(actor, boardPath(board.id)), 200)).revision, 0);
  }
  await expectStatus(f.call(f.editorB, `${boardPath(local.id)}/classification`), 404);
  await expectStatus(f.call(f.editorA, `${boardPath(neighbor.id)}/classification`), 404);

  const { events } = await expectStatus(f.audit(f.first), 200);
  assert.equal(events.length, 1);
  const [event] = events;
  assert.equal(event.actorId, f.owner.id);
  assert.equal(event.type, 'space.classification.default_changed');
  assert.equal(event.spaceId, f.first.id);
  assert.equal(event.boardId, null);
  assert.deepEqual(event.classification, { previous: null, label: describe(selected), reason: null });
  assert.deepEqual((await expectStatus(f.audit(f.second), 200)).events, []);
  await expectStatus(f.audit(f.first, f.editorA), 403);
});

test('publication protects referenced labels and restart preserves explicit defaults until an owner restores inheritance', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const published = await f.publish(catalog, 0);
  const internalBoard = await f.create(f.second, f.editorB, 'Tableau interne avant publication', internal.id);
  const { classification: initial } = await expectStatus(f.readDefault(f.first), 200);
  const futureLabel = label('future', 'Mention non publiée', 'violet');
  const draftOnly = { labels: [...labels, futureLabel], defaultId: internal.id };
  const { state: draft } = await expectStatus(f.saveCatalog(draftOnly, published.version), 200);
  assert.deepEqual(await expectStatus(f.readDefault(f.first), 200), { classification: initial });
  await expectStatus(f.setDefault(f.first, change(initial, futureLabel.id)), 409, 'classification_label_unavailable');

  const { classification: explicit } = await expectStatus(f.setDefault(f.first, change(initial, reserved.id)), 200);
  const removeOverride = { labels: labels.filter(item => item.id !== reserved.id), defaultId: publicLabel.id };
  const { state: pendingWithoutOverride } = await expectStatus(f.saveCatalog(removeOverride, draft.version), 200);
  await expectStatus(f.publishCatalog(pendingWithoutOverride.version), 409, 'classification_label_in_use');
  assert.deepEqual(await expectStatus(f.readDefault(f.first), 200), { classification: explicit });

  const renamed = { ...reserved, name: 'Accès réservé après publication' };
  const nextLabels = labels.map(item => item.id === reserved.id ? renamed : item);
  const nextCatalog = { labels: nextLabels, defaultId: publicLabel.id };
  const next = await f.publish(nextCatalog, pendingWithoutOverride.version);
  await expectStatus(f.setDefault(f.first, change(explicit, restricted.id)), 409, 'classification_catalog_changed');
  const afterPublish = { ...explicit, catalogVersion: next.publishedVersion, organizationDefaultId: publicLabel.id, labels: nextLabels };
  assert.deepEqual(await expectStatus(f.readDefault(f.first), 200), { classification: afterPublish });
  const removeBoardLabel = { ...nextCatalog, labels: nextLabels.filter(item => item.id !== internal.id) };
  const { state: pendingWithoutBoardLabel } = await expectStatus(f.saveCatalog(removeBoardLabel, next.version), 200);
  await expectStatus(f.publishCatalog(pendingWithoutBoardLabel.version), 409, 'classification_label_in_use');

  await f.restart();
  assert.deepEqual(await expectStatus(f.readDefault(f.first), 200), { classification: afterPublish });
  assert.deepEqual(await expectStatus(f.readDefault(f.second), 200), { classification: { ...afterPublish, version: 0, overrideId: null } });
  await f.readBoard(f.editorB, internalBoard, internal.id);
  const reservedBoard = await f.create(f.first, f.editorA, 'Tableau réservé après relance', reserved.id);
  await f.create(f.second, f.editorB, 'Tableau public après relance', publicLabel.id);
  await expectStatus(f.readDefault(f.first, f.editorA), 403);
  await expectStatus(f.setDefault(f.first, change(afterPublish, null), f.outsider), 404);

  const { classification: inherited } = await expectStatus(f.setDefault(f.first, change(afterPublish, null)), 200);
  assert.deepEqual(inherited, { ...afterPublish, version: afterPublish.version + 1, overrideId: null });
  await f.create(f.first, f.editorA, 'Tableau public après retrait du défaut', publicLabel.id);
  await f.readBoard(f.editorA, reservedBoard, reserved.id);
  const { events } = await expectStatus(f.audit(f.first), 200);
  assert.equal(events.length, 2);
  assert.ok(events.every(event => event.actorId === f.owner.id && event.spaceId === f.first.id));
  assert.deepEqual(events.map(event => event.classification), [
    { previous: describe(renamed), label: null, reason: null },
    { previous: null, label: describe(reserved), reason: null },
  ]);
});
