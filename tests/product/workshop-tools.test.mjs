import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const allowed = { active: false, images: true, drawing: true };
const prepared = { active: false, images: false, drawing: false };
const running = { ...prepared, active: true };
const object = (type, fields = {}) => ({ id: randomUUID(), x: 90, y: 120, w: 200, h: 140, type, ...fields });
const pen = () => object('pen', { points: [{ x: 0, y: 0 }, { x: 24, y: 35 }, { x: 57, y: 38 }] });
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAScARwcAAAAASUVORK5CYII=';
const create = object => ({ id: randomUUID(), kind: 'create', object });

async function fixture(t, factory = startServer) {
  const db = await temporaryDatabase();
  let app = await factory(db.path, { staticDir: null });
  const connections = new Set();
  async function stop() {
    await Promise.all([...connections].map(connection => connection.close()));
    connections.clear();
    await app?.close();
    app = undefined;
  }
  t.after(async () => { try { await stop(); } finally { await db.close(); } });
  const [owner, editor, viewer, outsider] = await Promise.all(['Lou', 'Jo', 'Ari', 'Léa'].map(name => account(app.url, name)));
  const image = object('image', { url: pixel });
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Outils de recette', objects: [image] } });
  assert.equal(imported.status, 201);
  const id = imported.data.board.id;
  const board = `/api/boards/${id}`;
  const endpoint = `${board}/workshop/tools`;
  const call = (actor, path, method = 'GET', body, headers = {}) => request(app.url, path, { cookie: actor?.cookie, method, body,
    headers: { ...(actor && { 'X-Canevif-Account': actor.id }), ...headers },
  });
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, `${board}/share`, 'POST', { email: member.email, role })).status, 200);
  }
  async function open(actor, capable = true, paste = false) {
    const connection = connectBoard(app.url, id, actor.cookie, capable ? [['account', actor.id], ['workshopTools', '1'],
      ...(capable === 'background' ? [['textBackgrounds', '1']] : []),
      ...(paste ? [['workshopShapePaste', '1']] : []),
      ...(['shapes', 'duplicate', 'duplicate-batch', 'duplicate-mixed'].includes(capable) ? [['workshopShapeTools', '1']] : []),
      ...(['duplicate', 'duplicate-batch', 'duplicate-mixed'].includes(capable)
        ? [['workshopShapeCopy', '1'], ['richText', '1'], ['richTextShapeLabels', '1']] : []),
      ...(['duplicate-batch', 'duplicate-mixed'].includes(capable)
        ? [['workshopShapeBatch', '1'], ['richTextLists', '1'], ['richTextLinks', '1'], ['richCopy', '1']] : []),
      ...(capable === 'duplicate-mixed' ? [['workshopShapeBatchMixed', '1']] : [])] : []);
    connections.add(connection);
    await connection.open;
    return { connection, snapshot: await connection.next(item => item.type === 'snapshot') };
  }
  function send(client, op, accept = item => item.op?.id === op.id || item.opId === op.id) {
    const waiting = client.connection.next(accept);
    client.connection.send({ type: 'op', draftScope: client.snapshot.draftScope, op });
    return waiting;
  }
  async function scene() {
    const { data: { revision, objects } } = await call(owner, board);
    return { revision, objects };
  }
  return { owner, editor, viewer, outsider, image, endpoint, call, open, scene, send,
    save: (actor, scope, expectedVersion, settings) => call(actor, endpoint, 'PATCH', { ...settings, expectedVersion, draftScope: scope }),
    saveShapes: (actor, scope, expectedVersion, settings) => call(actor, endpoint + '?shapeTools=1', 'PATCH', { ...settings, expectedVersion, draftScope: scope }),
    async restart(factory = startServer) { await stop(); app = await factory(db.path, { staticDir: null }); },
  };
}

test('workshop tools restrict actual writes, preserve earlier receipts and retain choices between runs', async t => {
  const f = await fixture(t);
  const [owner, editor, viewer, oldClient] = await Promise.all([f.open(f.owner), f.open(f.editor), f.open(f.viewer), f.open(f.editor, false)]);
  const scope = owner.snapshot.draftScope;
  assert.deepEqual(owner.snapshot.workshopTools, { ...allowed, version: 0 });
  assert.deepEqual(viewer.snapshot.workshopTools, { ...allowed, version: 0 });
  assert.equal(Object.hasOwn(oldClient.snapshot, 'workshopTools'), false);
  assert.equal((await f.call(null, f.endpoint)).status, 401);
  assert.equal((await f.call(f.outsider, f.endpoint)).status, 404);
  assert.equal((await f.call(f.owner, f.endpoint, 'GET', undefined, { 'X-Canevif-Account': f.editor.id })).status, 403);
  assert.equal((await f.save(f.editor, editor.snapshot.draftScope, 0, running)).status, 403);
  assert.deepEqual((await f.save(f.owner, scope, 0, prepared)).data.workshopTools, { ...prepared, version: 1 });
  const before = create(pen());
  const first = await f.send(editor, before);
  assert.equal(first.type, 'op', first.code);
  const firstScene = await f.scene();
  assert.deepEqual((await f.save(f.owner, scope, 1, running)).data.workshopTools, { ...running, version: 2 });
  assert.deepEqual(await viewer.connection.next(item => item.type === 'workshop-tools' && item.workshopTools.version === 2),
    { type: 'workshop-tools', workshopTools: { ...running, version: 2 } });
  assert.equal((await f.save(f.owner, scope, 1, allowed)).data.code, 'workshop_tools_changed');
  assert.equal((await f.send(editor, before, item => item.type === 'ack' && item.opId === before.id)).revision, first.revision);
  const rejected = create(pen());
  assert.equal((await f.send(editor, rejected)).code, 'workshop_tool_restricted');
  assert.equal((await f.send(oldClient, create(object('image', { url: pixel })))).code, 'workshop_tool_restricted');
  assert.equal((await f.send(editor, { id: randomUUID(), kind: 'update', objectId: f.image.id, patch: { url: pixel } })).code, 'workshop_tool_restricted');
  const batch = [create(object('sticky', { text: 'Doit rester absent si le lot échoue' })), create(pen())];
  editor.connection.send({ type: 'op-batch-create', id: batch[0].id, draftScope: editor.snapshot.draftScope, operations: batch });
  assert.equal((await editor.connection.next(item => item.type === 'batch-error' && item.id === batch[0].id)).code, 'workshop_tool_restricted');
  assert.deepEqual(await f.scene(), firstScene);
  const move = { id: randomUUID(), kind: 'update', objectId: f.image.id, patch: { x: 140 } };
  assert.equal((await f.send(editor, move)).type, 'op');
  assert.equal((await f.send(owner, create(pen()))).type, 'op');
  assert.equal((await f.send(editor, create(object('sticky', { text: 'Contribution autorisée' })))).type, 'op');
  await f.restart();
  assert.deepEqual((await f.call(f.viewer, f.endpoint)).data.workshopTools, { ...running, version: 2 });
  const currentOwner = await f.open(f.owner);
  const currentEditor = await f.open(f.editor);
  assert.deepEqual((await f.save(f.owner, currentOwner.snapshot.draftScope, 2, prepared)).data.workshopTools, { ...prepared, version: 3 });
  assert.equal((await f.send(currentEditor, rejected)).code, 'workshop_tool_restricted');
  assert.equal((await f.send(currentEditor, create(pen()))).type, 'op');
});

async function startPrevious(entrypoint, dbPath, options) {
  const { createCanevifServer } = await import(pathToFileURL(entrypoint).href);
  const app = createCanevifServer({ dbPath, ...options });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
}

const previous = process.env.CANEVIF_WORKSHOP_TOOLS_PREVIOUS;

test('the previous binary cannot commit restricted scene changes while an atelier is active', {
  skip: previous ? false : 'Set CANEVIF_WORKSHOP_TOOLS_PREVIOUS to server/index.mjs of the exact predecessor.',
}, async t => {
  const f = await fixture(t);
  const { snapshot } = await f.open(f.owner);
  assert.deepEqual((await f.save(f.owner, snapshot.draftScope, 0, running)).data.workshopTools, { ...running, version: 1 });
  const initial = await f.scene();
  await f.restart((dbPath, options) => startPrevious(previous, dbPath, options));
  const oldEditor = await f.open(f.editor);
  assert.equal(Object.hasOwn(oldEditor.snapshot, 'workshopTools'), false);
  assert.equal((await f.call(f.owner, f.endpoint)).status, 404);
  assert.equal((await f.send(oldEditor, create(pen()))).type, 'error');
  assert.equal((await f.send(oldEditor, create(object('image', { url: pixel })))).type, 'error');
  const batch = [create(object('sticky', { text: 'Lot historique incomplet' })), create(pen())];
  oldEditor.connection.send({ type: 'op-batch-create', id: batch[0].id, draftScope: oldEditor.snapshot.draftScope, operations: batch });
  assert.equal((await oldEditor.connection.next(item => item.type === 'batch-error' && item.id === batch[0].id)).code, 'internal_error');
  assert.deepEqual(await f.scene(), initial);
  assert.equal((await f.send(oldEditor, create(object('sticky', { text: 'Outil conservé' })))).type, 'op');
  await f.restart();
  assert.deepEqual((await f.call(f.viewer, f.endpoint)).data.workshopTools, { ...running, version: 1 });
  assert.equal((await f.scene()).objects.filter(item => item.type === 'sticky').length, 1);
});

test('shape tools are negotiated and restrict new shapes without blocking existing scene actions', async t => {
  const f = await fixture(t);
  const [owner, editor, legacy] = await Promise.all([f.open(f.owner, 'shapes'), f.open(f.editor, 'shapes'), f.open(f.editor)]);
  const shapesOn = { ...allowed, shapes: true, version: 0 };
  assert.deepEqual(owner.snapshot.workshopTools, shapesOn);
  assert.deepEqual(legacy.snapshot.workshopTools, { ...allowed, version: 0 });
  const existing = create(object('rect', { shape: 'rectangle', text: 'Repère' }));
  const receipt = await f.send(editor, existing);
  assert.equal(receipt.type, 'op');
  const disabled = { ...allowed, active: true, shapes: false };
  assert.equal((await f.save(f.owner, owner.snapshot.draftScope, 0, disabled)).status, 400);
  assert.equal((await f.saveShapes(f.owner, owner.snapshot.draftScope, 0, allowed)).status, 400);
  assert.equal((await f.call(f.owner, f.endpoint + '?shapeTools=1&shapeTools=1')).status, 404);
  assert.equal((await f.saveShapes(f.editor, editor.snapshot.draftScope, 0, disabled)).status, 403);
  assert.deepEqual((await f.saveShapes(f.owner, owner.snapshot.draftScope, 0, disabled)).data.workshopTools,
    { ...disabled, version: 1 });
  assert.deepEqual((await editor.connection.next(item => item.type === 'workshop-tools')).workshopTools, { ...disabled, version: 1 });
  assert.deepEqual((await legacy.connection.next(item => item.type === 'workshop-tools')).workshopTools, { ...allowed, active: true, version: 1 });
  assert.equal((await f.saveShapes(f.owner, owner.snapshot.draftScope, 0, disabled)).status, 409);
  assert.equal((await f.send(editor, existing, item => item.type === 'ack' && item.opId === existing.id)).revision, receipt.revision);
  const attempted = [create(object('rect')), create(object('ellipse')), create(object('line')), create(object('arrow')), create(object('connector'))];
  for (const op of attempted) assert.equal((await f.send(editor, op)).code, 'workshop_tool_restricted');
  const before = await f.scene();
  const batch = [create(object('sticky', { text: 'Lot atomique' })), create(object('ellipse'))];
  editor.connection.send({ type: 'op-batch-create', id: batch[0].id, draftScope: editor.snapshot.draftScope, operations: batch });
  assert.equal((await editor.connection.next(item => item.type === 'batch-error' && item.id === batch[0].id)).code, 'workshop_tool_restricted');
  assert.deepEqual(await f.scene(), before);
  assert.equal((await f.send(editor, { id: randomUUID(), kind: 'update', objectId: existing.object.id,
    patch: { x: 200, text: 'Modification du repère' } })).type, 'op');
  assert.equal((await f.send(editor, { id: randomUUID(), kind: 'delete', objectId: existing.object.id })).type, 'op');
  for (const type of ['sticky', 'text', 'frame']) assert.equal((await f.send(editor, create(object(type)))).type, 'op');
  assert.equal((await f.send(owner, create(object('rect')))).type, 'op');
  assert.equal((await f.save(f.owner, owner.snapshot.draftScope, 1, { ...allowed, active: true, images: false })).status, 200);
  await f.restart();
  assert.deepEqual((await f.call(f.viewer, f.endpoint + '?shapeTools=1')).data.workshopTools,
    { ...disabled, images: false, version: 2 });
  const newerOwner = await f.open(f.owner, 'shapes');
  const newerEditor = await f.open(f.editor, 'shapes');
  assert.equal((await f.saveShapes(f.owner, newerOwner.snapshot.draftScope, 2, { ...disabled, active: false })).status, 200);
  assert.equal((await f.send(newerEditor, attempted[0])).code, 'workshop_tool_restricted');
  assert.equal((await f.send(newerEditor, create(object('rect')))).type, 'op');
});

const previousShapes = process.env.CANEVIF_WORKSHOP_SHAPES_PREVIOUS;

test('the previous workshop binary still enforces shape restrictions and preserves the setting on write', {
  skip: previousShapes ? false : 'Set CANEVIF_WORKSHOP_SHAPES_PREVIOUS to server/index.mjs of the exact workshop predecessor.',
}, async t => {
  const openPrevious = (dbPath, options) => startPrevious(previousShapes, dbPath, options);
  const f = await fixture(t, openPrevious);
  const initialOwner = await f.open(f.owner);
  const beforeUpgrade = { ...allowed, images: false };
  assert.deepEqual((await f.save(f.owner, initialOwner.snapshot.draftScope, 0, beforeUpgrade)).data.workshopTools,
    { ...beforeUpgrade, version: 1 });
  await f.restart();
  const owner = await f.open(f.owner, 'shapes');
  assert.deepEqual(owner.snapshot.workshopTools, { ...beforeUpgrade, shapes: true, version: 1 });
  const disabled = { ...beforeUpgrade, active: true, shapes: false };
  assert.deepEqual((await f.saveShapes(f.owner, owner.snapshot.draftScope, 1, disabled)).data.workshopTools,
    { ...disabled, version: 2 });
  const scene = await f.scene();
  await f.restart(openPrevious);
  const [oldOwner, oldEditor] = await Promise.all([f.open(f.owner, 'shapes'), f.open(f.editor, 'shapes')]);
  assert.deepEqual(oldOwner.snapshot.workshopTools, { ...beforeUpgrade, active: true, version: 2 });
  assert.equal((await f.call(f.owner, f.endpoint + '?shapeTools=1')).status, 404);
  assert.equal((await f.send(oldEditor, create(object('rect')))).code, 'internal_error');
  const batch = [create(object('sticky')), create(object('ellipse'))];
  oldEditor.connection.send({ type: 'op-batch-create', id: batch[0].id, draftScope: oldEditor.snapshot.draftScope, operations: batch });
  assert.equal((await oldEditor.connection.next(item => item.type === 'batch-error' && item.id === batch[0].id)).code, 'internal_error');
  assert.deepEqual(await f.scene(), scene);
  assert.equal((await f.send(oldEditor, create(object('sticky', { text: 'Contribution historique' })))).type, 'op');
  const legacyChanges = { ...beforeUpgrade, active: true, drawing: false };
  assert.deepEqual((await f.save(f.owner, oldOwner.snapshot.draftScope, 2, legacyChanges)).data.workshopTools,
    { ...legacyChanges, version: 3 });
  await f.restart();
  assert.deepEqual((await f.open(f.editor, 'shapes')).snapshot.workshopTools, { ...legacyChanges, shapes: false, version: 3 });
  assert.equal((await f.scene()).objects.filter(item => item.type === 'sticky').length, 1);
});

const previousDuplicate = process.env.CANEVIF_WORKSHOP_DUPLICATE_PREVIOUS;
const previousBatch = process.env.CANEVIF_WORKSHOP_SHAPE_BATCH_PREVIOUS;
const previousMixed = process.env.CANEVIF_WORKSHOP_SHAPE_MIXED_PREVIOUS;
const previousPaste = process.env.CANEVIF_WORKSHOP_PASTE_PREVIOUS;

test('a pinned member duplicates exactly one confirmed shape and can redo its original marks', async t => {
  const f = await fixture(t);
  const [editor, viewer, owner] = await Promise.all([f.open(f.editor, 'duplicate'), f.open(f.viewer, 'duplicate'), f.open(f.owner)]);
  assert.equal(editor.snapshot.workshopShapeCopy, true);
  assert.equal(owner.snapshot.workshopShapeCopy, undefined);
  const source = object('rect', { shape: 'rectangle', text: 'Repère à dupliquer', fill: '#bde9e1' });
  const created = await f.send(editor, create(source));
  assert.equal(created.type, 'op');
  const format = { version: 1, label: { basis: source.text, runs: [{ start: 0, end: 6, bold: true }] } };
  const formattedId = randomUUID();
  const formatting = editor.connection.next(item => item.op?.id === formattedId || item.opId === formattedId);
  editor.connection.send({ type: 'op-rich-text', draftScope: editor.snapshot.draftScope, op: {
    id: formattedId, kind: 'update', objectId: source.id, observedRevision: created.revision,
    expectedText: source.text, expectedTextFormat: null, patch: {}, textFormat: format,
  } });
  const formatted = await formatting;
  assert.equal(formatted.type, 'op', formatted.code);
  assert.deepEqual(formatted.textFormat, format);
  const disabled = { ...allowed, active: true, shapes: false };
  assert.equal((await f.saveShapes(f.owner, owner.snapshot.draftScope, 0, disabled)).status, 200);
  const path = f.endpoint.replace(/tools$/, 'duplicate-shape');
  const input = {
    requestId: randomUUID(), draftScope: editor.snapshot.draftScope, sourceId: source.id,
    observedRevision: formatted.revision, objectId: randomUUID(),
  };
  const duplicate = (body, actor = f.editor, headers) => f.call(actor, path, 'POST', body, headers);
  assert.equal((await duplicate(input, f.viewer)).status, 403);
  assert.equal((await duplicate(input, f.outsider)).status, 404);
  assert.equal((await duplicate(input, f.editor, { 'X-Canevif-Account': f.owner.id })).status, 403);
  assert.equal((await duplicate({ ...input, object: { ...source, fill: '#ff1122' } })).status, 400);
  assert.equal((await duplicate({ ...input, draftScope: randomUUID() })).status, 403);
  assert.equal((await duplicate({ ...input, observedRevision: 0 })).status, 409);
  assert.equal((await f.send(editor, create(object('rect')))).code, 'workshop_tool_restricted');

  const before = await f.scene();
  const pending = viewer.connection.next(item => item.op?.id === input.requestId);
  const first = await duplicate(input);
  assert.equal(first.status, 201);
  const receipt = first.data.receipt;
  assert.deepEqual(receipt, { requestId: input.requestId, objectId: input.objectId, revision: before.revision + 1 });
  const expected = { ...before.objects.find(item => item.id === source.id), id: input.objectId, x: source.x + source.w + 24, y: source.y, locked: false };
  const copied = await pending;
  assert.deepEqual(copied.op.object, expected);
  assert.deepEqual(copied.textFormat, format);
  assert.deepEqual((await duplicate(input)).data.receipt, receipt);
  assert.equal((await duplicate({ ...input, objectId: randomUUID() })).status, 409);
  assert.equal((await f.scene()).revision, receipt.revision);

  const locked = { id: randomUUID(), kind: 'update', objectId: source.id, patch: { locked: true } };
  assert.equal((await f.send(owner, locked)).type, 'op');
  assert.equal((await duplicate({ ...input, requestId: randomUUID(), objectId: randomUUID() })).data.code, 'object_locked');
  assert.equal((await f.send(owner, { ...locked, id: randomUUID(), patch: { locked: false } })).type, 'op');

  assert.equal((await f.send(editor, { id: randomUUID(), kind: 'delete', objectId: input.objectId, expectedCreatedRevision: receipt.revision })).type, 'op');
  assert.equal((await f.send(owner, { id: randomUUID(), kind: 'update', objectId: source.id, patch: { fill: '#fd0234' } })).type, 'op');
  const redo = { ...input, requestId: randomUUID(), objectId: randomUUID(), previousId: input.requestId };
  const redoCommit = viewer.connection.next(item => item.op?.id === redo.requestId);
  const repeated = await duplicate(redo);
  assert.equal(repeated.status, 201);
  assert.deepEqual((await redoCommit).textFormat, format);
  assert.deepEqual((await f.scene()).objects.find(item => item.id === redo.objectId), { ...expected, id: redo.objectId });
  assert.equal((await duplicate({ ...redo, requestId: randomUUID(), objectId: randomUUID() })).status, 409);
  const simple = object('ellipse');
  const simpleCreation = await f.send(owner, create(simple));
  assert.equal(simpleCreation.type, 'op');
  const copiedSimple = { ...input, sourceId: simple.id, observedRevision: simpleCreation.revision,
    requestId: randomUUID(), objectId: randomUUID() };
  const simpleCopy = await duplicate(copiedSimple);
  assert.equal(simpleCopy.status, 201);
  assert.equal((await f.send(editor, { id: randomUUID(), kind: 'delete', objectId: copiedSimple.objectId,
    expectedCreatedRevision: simpleCopy.data.receipt.revision })).type, 'op');
  assert.equal((await f.send(owner, { id: randomUUID(), kind: 'delete', objectId: simple.id,
    expectedCreatedRevision: simpleCreation.revision })).type, 'op');
  const recreated = await f.send(owner, create(simple));
  assert.equal(recreated.type, 'op', recreated.code);
  assert.equal((await duplicate({ ...copiedSimple, previousId: copiedSimple.requestId, requestId: randomUUID(),
    objectId: randomUUID(), observedRevision: recreated.revision })).status, 409);

  assert.equal((await f.call(f.owner, f.endpoint.replace(/workshop\/tools$/, 'private-workshop'), 'POST',
    { action: 'start', anonymous: true, allowOthersToClose: false })).status, 200);
  assert.equal((await duplicate({ ...input, requestId: randomUUID(), objectId: randomUUID() })).data.code, 'rich_copy_private_workshop');
  assert.equal((await f.scene()).revision, recreated.revision);
});

test('the previous workshop binary retains its shape guard and the proven copy after rollback', {
  skip: previousDuplicate ? false : 'Set CANEVIF_WORKSHOP_DUPLICATE_PREVIOUS to server/index.mjs of the exact workshop predecessor.',
}, async t => {
  const historical = (dbPath, options) => startPrevious(previousDuplicate, dbPath, options);
  const f = await fixture(t, historical);
  const [owner, editor] = await Promise.all([f.open(f.owner, 'shapes'), f.open(f.editor, 'shapes')]);
  const source = object('ellipse', { text: 'Forme conservée' });
  assert.equal((await f.send(editor, create(source))).type, 'op');
  assert.equal((await f.saveShapes(f.owner, owner.snapshot.draftScope, 0, { ...allowed, active: true, shapes: false })).status, 200);
  await f.restart();
  const modern = await f.open(f.editor, 'duplicate');
  const input = {
    requestId: randomUUID(), draftScope: modern.snapshot.draftScope, sourceId: source.id,
    observedRevision: modern.snapshot.revision, objectId: randomUUID(),
  };
  const path = f.endpoint.replace(/tools$/, 'duplicate-shape');
  const write = () => f.call(f.editor, path, 'POST', input);
  const copy = await write();
  assert.equal(copy.status, 201);
  const confirmed = await f.scene();
  await f.restart(historical);
  const afterRollback = await f.open(f.editor, 'duplicate');
  assert.equal(afterRollback.snapshot.workshopShapeCopy, undefined);
  assert.equal((await write()).status, 404);
  assert.equal((await f.send(afterRollback, create(object('ellipse')))).code, 'workshop_tool_restricted');
  assert.deepEqual(await f.scene(), confirmed);
  await f.restart();
  assert.deepEqual((await write()).data.receipt, copy.data.receipt);
  assert.deepEqual(await f.scene(), confirmed);
});

test('a pinned member duplicates a complete group with an atomic receipt across restart', async t => {
  const f = await fixture(t);
  const [owner, editor, viewer] = await Promise.all([f.open(f.owner, 'duplicate'), f.open(f.editor, 'duplicate-batch'),
    f.open(f.viewer, 'duplicate-batch')]);
  assert.equal(editor.snapshot.workshopShapeBatch, true);
  assert.equal(owner.snapshot.workshopShapeBatch, undefined);
  const groupId = randomUUID();
  const rectangle = object('rect', { groupId, text: 'Repère groupé' });
  const ellipse = object('ellipse', { groupId, x: rectangle.x + 250 });
  const standalone = object('ellipse', { x: 620 });
  for (const shape of [rectangle, ellipse, standalone]) assert.equal((await f.send(owner, create(shape))).type, 'op');
  const format = { version: 1, label: { basis: rectangle.text, runs: [{ start: 0, end: 6, underline: true, link: 'https://example.test/repere' }] } };
  const formatId = randomUUID();
  const formatting = editor.connection.next(item => item.op?.id === formatId || item.opId === formatId);
  const observed = (await f.scene()).revision;
  editor.connection.send({ type: 'op-rich-text', draftScope: editor.snapshot.draftScope, op: {
    id: formatId, kind: 'update', objectId: rectangle.id, observedRevision: observed, expectedText: rectangle.text,
    expectedTextFormat: null, patch: {}, textFormat: format,
  } });
  assert.equal((await formatting).type, 'op');
  const disabled = { ...allowed, active: true, shapes: false };
  assert.equal((await f.saveShapes(f.owner, owner.snapshot.draftScope, 0, disabled)).status, 200);
  const route = f.endpoint.replace(/tools$/, 'duplicate-shapes');
  const copy = (data, actor = f.editor, headers) => f.call(actor, route, 'POST', data, headers);
  const items = shapes => shapes.map(({ id }) => ({ sourceId: id, requestId: randomUUID(), objectId: randomUUID() }));
  const before = await f.scene();
  const input = { draftScope: editor.snapshot.draftScope, observedRevision: before.revision, workshopVersion: 1, items: items([rectangle, ellipse, standalone]) };
  assert.equal((await copy(input, f.viewer)).status, 403);
  assert.equal((await copy(input, f.outsider)).status, 404);
  assert.equal((await copy(input, f.editor, { 'X-Canevif-Account': f.owner.id })).status, 403);
  assert.equal((await copy({ ...input, draftScope: randomUUID() })).status, 403);
  assert.equal((await copy({ ...input, workshopVersion: 0 })).data.code, 'workshop_tools_changed');
  assert.equal((await copy({ ...input, items: [input.items[0], input.items[0]] })).status, 400);
  assert.equal((await copy({ ...input, items: [input.items[0], { ...input.items[1], object: ellipse }] })).status, 400);
  assert.equal((await copy({ ...input, items: [input.items[0], input.items[2]] })).data.code, 'rich_copy_referenced');
  assert.equal((await f.send(owner, { id: randomUUID(), kind: 'update', objectId: ellipse.id, patch: { locked: true } })).type, 'op');
  assert.equal((await copy(input)).data.code, 'object_locked');
  assert.equal((await f.send(owner, { id: randomUUID(), kind: 'update', objectId: ellipse.id, patch: { locked: false, x: 100_000_000 } })).type, 'op');
  const atBound = await f.scene();
  assert.equal((await copy(input)).status, 400);
  assert.deepEqual(await f.scene(), atBound);
  assert.equal((await f.send(owner, { id: randomUUID(), kind: 'update', objectId: ellipse.id, patch: { x: ellipse.x } })).type, 'op');
  const ready = await f.scene();
  const collision = { ...input, items: [input.items[0], { ...input.items[1], requestId: formatId }, input.items[2]] };
  assert.equal((await copy(collision)).data.code, 'operation_id_conflict');
  assert.deepEqual(await f.scene(), ready);
  const broadcast = [];
  viewer.connection.socket.on('message', raw => broadcast.push(JSON.parse(raw.toString())));
  const posted = viewer.connection.next(item => item.op?.id === input.items.at(-1).requestId);
  const result = await copy(input);
  assert.equal(result.status, 201);
  const receipt = result.data.receipt;
  assert.deepEqual(receipt, { requestId: input.items[0].requestId, firstRevision: ready.revision + 1,
    objectIds: input.items.map(item => item.objectId) });
  await posted;
  const received = broadcast.find(item => item.type === 'ops' && item.operations[0]?.op.id === input.items[0].requestId)?.operations;
  assert.ok(received);
  assert.deepEqual(received.map(item => item.revision), receipt.objectIds.map((_, index) => receipt.firstRevision + index));
  assert.deepEqual(received[0].textFormat, format);
  const copies = received.map(({ op }) => op.object);
  assert.equal(copies[1].groupId, copies[0].groupId);
  assert.notEqual(copies[0].groupId, groupId);
  assert.equal(copies[2].groupId, undefined);
  assert.deepEqual(copies.map(({ x, y }) => [x, y]), [rectangle, ellipse, standalone].map(({ x, y }) => [x + standalone.x + standalone.w - rectangle.x + 24, y]));
  assert.equal((await copy({ ...input, items: [input.items[0], input.items[1]] })).status, 409);

  const committed = await f.scene();
  if (previousBatch) {
    await f.restart((dbPath, options) => startPrevious(previousBatch, dbPath, options));
    const old = await f.open(f.editor, 'duplicate-batch');
    assert.equal(old.snapshot.workshopShapeBatch, undefined);
    assert.equal((await copy(input)).status, 404);
    assert.equal((await f.send(old, create(object('rect')))).code, 'workshop_tool_restricted');
    assert.deepEqual(await f.scene(), committed);
  }
  await f.restart();
  const current = await f.open(f.editor, 'duplicate-batch');
  const replay = await copy(input);
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.data.receipt, receipt);
  assert.deepEqual(await f.scene(), committed);

  function undo(workshopCopyUndo = receipt.requestId) {
    const operations = receipt.objectIds.map((objectId, index) => ({
      id: randomUUID(), kind: 'delete', objectId, expectedCreatedRevision: receipt.firstRevision + index,
    }));
    const removal = current.connection.next(item => item.op?.id === operations[0].id || item.id === operations[0].id);
    current.connection.send({ type: 'op-batch-remove-with-text-formats', id: operations[0].id, operations,
      draftScope: current.snapshot.draftScope, expectedScene: { observedRevision: committed.revision, objects: copies,
        textFormats: [{ objectId: copies[0].id, format }], requireRecovery: true, workshopCopyUndo } });
    return removal;
  }
  assert.equal((await undo(randomUUID())).code, 'workshop_shape_copy_changed');
  const activeOwner = await f.open(f.owner);
  const connector = object('connector', { fromId: copies[0].id, toId: rectangle.id });
  assert.equal((await f.send(activeOwner, create(connector))).type, 'op');
  const linked = await f.scene();
  assert.equal((await undo()).code, 'rich_copy_referenced');
  assert.deepEqual(await f.scene(), linked);
  assert.equal((await f.send(activeOwner, { id: randomUUID(), kind: 'delete', objectId: connector.id })).type, 'op');
  const removed = await undo();
  assert.equal(removed.type, 'op', removed.code ?? removed.message);
  const redo = { ...input, previousId: receipt.requestId, items: items([rectangle, ellipse, standalone]) };
  assert.equal((await copy({ ...redo, items: [redo.items[1], redo.items[0], redo.items[2]] })).status, 409);
  const singleInput = { draftScope: input.draftScope, observedRevision: input.observedRevision, ...redo.items[2], previousId: input.items[2].requestId };
  assert.equal((await f.call(f.editor, route.replace(/s$/, ''), 'POST', singleInput)).status, 409);
  if (previousBatch) {
    const undone = await f.scene();
    await f.restart((dbPath, options) => startPrevious(previousBatch, dbPath, options));
    assert.equal((await f.call(f.editor, route.replace(/s$/, ''), 'POST', singleInput)).status, 409);
    assert.deepEqual(await f.scene(), undone);
    await f.restart();
  }
  assert.equal((await copy(redo)).status, 201);
  assert.equal((await copy({ ...redo, items: items([rectangle, ellipse, standalone]) })).status, 409);
  const final = await f.scene();
  const redone = redo.items.map(({ objectId }) => final.objects.find(object => object.id === objectId));
  assert.equal(redone[0].groupId, redone[1].groupId);
  assert.notEqual(redone[0].groupId, copies[0].groupId);
  assert.equal(redone[0].text, rectangle.text);
  assert.equal(final.objects.some(object => receipt.objectIds.includes(object.id)), false);
});

test('workshop duplication preserves one complete mixed group and refuses incompatible sources atomically', async t => {
  const f = await fixture(t);
  const [owner, editor, viewer, legacy] = await Promise.all([f.open(f.owner, 'duplicate-mixed'), f.open(f.editor, 'duplicate-mixed'),
    f.open(f.viewer, 'duplicate-mixed'), f.open(f.viewer, 'duplicate-batch')]);
  assert.equal(editor.snapshot.workshopShapeBatchMixed, true);
  assert.equal(legacy.snapshot.workshopShapeBatch, true);
  assert.equal(legacy.snapshot.workshopShapeBatchMixed, undefined);
  const groupId = randomUUID();
  const url = 'https://example.test/atelier';
  const rectangle = object('rect', { groupId, shape: 'rounded-rectangle', fill: '#f5e488', text: 'Repère' });
  const ellipse = object('ellipse', { groupId, x: 310 });
  const note = object('sticky', { groupId, text: 'Note', color: '#b5e3d5', textAlign: 'center', tags: ['atelier'], linkUrl: url, x: 540 });
  const paragraph = object('text', { groupId, text: 'Paragraphe', fontSize: 24, x: 780 });
  const triangle = object('rect', { groupId: randomUUID(), shape: 'triangle' });
  const triangleNote = object('sticky', { groupId: triangle.groupId });
  const sketchShape = object('ellipse', { groupId: randomUUID() });
  const sketchNote = object('sticky', { groupId: sketchShape.groupId, stickySketch: [[[200, 300], [720, 340]]] });
  const loose = object('sticky');
  const sources = [rectangle, ellipse, note, paragraph];
  for (const source of [...sources, triangle, triangleNote, sketchShape, sketchNote, loose]) {
    assert.equal((await f.send(owner, create(source))).type, 'op');
  }
  const formats = [rectangle, note, paragraph].map(({ id, text }) =>
    ({ objectId: id, format: { version: 1, label: { basis: text, runs: [{ start: 0, end: text.length, bold: true, link: url }] } } }));
  for (const { objectId, format } of formats) {
    const id = randomUUID();
    const committed = editor.connection.next(item => item.op?.id === id || item.opId === id);
    editor.connection.send({ type: 'op-rich-text', draftScope: editor.snapshot.draftScope, op: {
      id, kind: 'update', objectId, observedRevision: (await f.scene()).revision, expectedText: format.label.basis,
      expectedTextFormat: null, patch: {}, textFormat: format,
    } });
    assert.equal((await committed).type, 'op');
  }
  const disabled = { ...allowed, active: true, shapes: false };
  assert.equal((await f.saveShapes(f.owner, owner.snapshot.draftScope, 0, disabled)).status, 200);
  const route = f.endpoint.replace(/tools$/, 'duplicate-shapes');
  const copy = (data, actor = f.editor) => f.call(actor, route, 'POST', data);
  const items = objects => objects.map(({ id }) => ({ sourceId: id, requestId: randomUUID(), objectId: randomUUID() }));
  const before = await f.scene();
  const input = { draftScope: editor.snapshot.draftScope, observedRevision: before.revision, workshopVersion: 1, mixed: true, items: items(sources) };
  const { mixed, ...shapesOnly } = input;
  assert.equal((await copy(shapesOnly)).data.code, 'workshop_shape_copy_unavailable');
  assert.equal((await copy({ ...input, mixed: false })).status, 400);
  assert.equal((await copy(input, f.viewer)).status, 403);
  assert.equal((await copy(input, f.outsider)).status, 404);
  assert.equal((await copy({ ...input, observedRevision: 0 })).data.code, 'workshop_shape_copy_changed');
  assert.equal((await copy({ ...input, items: items([rectangle, note]) })).data.code, 'rich_copy_referenced');
  assert.equal((await copy({ ...input, items: items([note, paragraph]) })).data.code, 'workshop_shape_copy_unavailable');
  assert.equal((await copy({ ...input, items: items([rectangle, loose]) })).data.code, 'rich_copy_referenced');
  assert.equal((await copy({ ...input, items: items([triangle, triangleNote]) })).data.code, 'workshop_shape_copy_unavailable');
  assert.equal((await copy({ ...input, items: items([sketchShape, sketchNote]) })).data.code, 'workshop_shape_copy_unavailable');
  assert.deepEqual(await f.scene(), before);

  const updateNote = patch => f.send(owner, { id: randomUUID(), kind: 'update', objectId: note.id, patch });
  assert.equal((await updateNote({ locked: true })).type, 'op');
  const locked = await f.scene();
  assert.equal((await copy(input)).data.code, 'object_locked');
  assert.deepEqual(await f.scene(), locked);
  assert.equal((await updateNote({ locked: false, x: note.x + 14 })).type, 'op');
  const ready = await f.scene();
  const copyReceived = [viewer, legacy].map(client => {
    const frames = [];
    client.connection.socket.on('message', raw => frames.push(JSON.parse(raw.toString())));
    return client.connection.next(item => item.op?.id === input.items.at(-1).requestId)
      .then(() => frames.find(({ type, operations }) => type === 'ops' && operations[0]?.op.id === input.items[0].requestId)?.operations);
  });
  const copied = await copy(input);
  assert.equal(copied.status, 201);
  const receipt = copied.data.receipt;
  assert.equal(receipt.firstRevision, ready.revision + 1);
  const [received, legacyReceived] = await Promise.all(copyReceived);
  assert.deepEqual(legacyReceived, received);
  const objects = received.map(({ op }) => op.object);
  const copiedFormats = received.flatMap(({ op, textFormat }) => textFormat ? [{ objectId: op.object.id, format: textFormat }] : []);
  assert.deepEqual(copiedFormats.map(({ format }) => format), formats.map(({ format }) => format));
  assert.ok(objects[0].groupId && objects[0].groupId !== groupId);
  assert.deepEqual(objects, sources.map(({ id }, index) => {
    const source = ready.objects.find(item => item.id === id);
    return { ...source, id: receipt.objectIds[index], groupId: objects[0].groupId, x: source.x + paragraph.x + paragraph.w - rectangle.x + 24, y: source.y, locked: false };
  }));
  const confirmed = await f.scene();
  if (previousMixed) {
    await f.restart((dbPath, options) => startPrevious(previousMixed, dbPath, options));
    const old = await f.open(f.editor, 'duplicate-mixed');
    assert.equal(old.snapshot.workshopShapeBatch, true);
    assert.equal(old.snapshot.workshopShapeBatchMixed, undefined);
    assert.equal((await copy(input)).status, 400);
    assert.equal((await f.send(old, create(object('rect')))).code, 'workshop_tool_restricted');
    assert.deepEqual(await f.scene(), confirmed);
  }
  await f.restart();
  assert.deepEqual((await copy(input)).data.receipt, receipt);
  const current = await f.open(f.editor, 'duplicate-mixed');
  assert.deepEqual(current.snapshot.textFormats.filter(item => receipt.objectIds.includes(item.objectId)), copiedFormats);
  const operations = objects.map(({ id }, index) => ({
    id: randomUUID(), kind: 'delete', objectId: id, expectedCreatedRevision: receipt.firstRevision + index,
  }));
  const removal = current.connection.next(item => item.op?.id === operations[0].id || item.id === operations[0].id);
  current.connection.send({ type: 'op-batch-remove-with-text-formats', id: operations[0].id, operations,
    draftScope: current.snapshot.draftScope, expectedScene: { observedRevision: confirmed.revision, objects,
      textFormats: copiedFormats, requireRecovery: true, workshopCopyUndo: receipt.requestId } });
  assert.equal((await removal).type, 'op');
  assert.deepEqual((await f.scene()).objects, ready.objects);
  const redo = { ...input, items: items(sources), previousId: receipt.requestId };
  assert.equal((await copy({ ...redo, items: items([rectangle, note, ellipse, paragraph]) })).status, 409);
  assert.equal((await f.saveShapes(f.owner, owner.snapshot.draftScope, 1, { ...disabled, shapes: true })).status, 200);
  assert.equal((await copy(redo)).data.code, 'workshop_tools_changed');
  const restored = await copy({ ...redo, workshopVersion: 2 });
  assert.equal(restored.status, 201);
  const final = await f.scene();
  const restoredObjects = restored.data.receipt.objectIds.map(id => final.objects.find(item => item.id === id));
  assert.ok(restoredObjects[0].groupId && restoredObjects[0].groupId !== objects[0].groupId);
  assert.deepEqual(restoredObjects, objects.map((item, index) => ({
    ...item, id: restoredObjects[index].id, groupId: restoredObjects[0].groupId,
  })));
});

test('workshop duplication and undo refuse to discard the separate text background even for a legacy client', async t => {
  const f = await fixture(t);
  const [owner, editor] = await Promise.all([f.open(f.owner, 'background'), f.open(f.editor, 'duplicate-mixed')]);
  assert.equal(editor.snapshot.textBackgroundEdits, undefined);
  const sources = [object('rect'), object('text', { text: 'Texte sur fond' })];
  for (const source of sources) assert.equal((await f.send(owner, create(source))).type, 'op');
  assert.equal((await f.saveShapes(f.owner, owner.snapshot.draftScope, 0, { ...allowed, active: true, shapes: false })).status, 200);
  async function background(objectId, expectedColor, color) {
    const id = randomUUID();
    const committed = owner.connection.next(item => item.op?.id === id || item.opId === id);
    owner.connection.send({ type: 'op-text-background', draftScope: owner.snapshot.draftScope,
      op: { id, kind: 'update', objectId, patch: {}, expectedTextBackground: { observedRevision: (await f.scene()).revision, expectedColor, color } } });
    assert.equal((await committed).textBackground, color);
  }
  const input = { draftScope: editor.snapshot.draftScope, observedRevision: (await f.scene()).revision, workshopVersion: 1, mixed: true,
    items: sources.map(({ id }) => ({ sourceId: id, requestId: randomUUID(), objectId: randomUUID() })) };
  const copy = () => f.call(f.editor, f.endpoint.replace(/tools$/, 'duplicate-shapes'), 'POST', input);
  await background(sources[1].id, null, '#bde9e1');
  const before = await f.scene();
  assert.equal((await copy()).data.code, 'workshop_text_background');
  const preparation = { draftScope: input.draftScope, observedRevision: before.revision, mixed: true, preparePaste: sources.map(({ id }) => id) };
  assert.equal((await f.call(f.editor, f.endpoint.replace(/tools$/, 'duplicate-shapes'), 'POST', preparation)).data.code, 'workshop_text_background');
  assert.deepEqual(await f.scene(), before);
  await background(sources[1].id, '#bde9e1', null);
  const { data: { receipt } } = await copy();
  await background(receipt.objectIds[1], null, '#bde9e1');
  const after = await f.scene();
  const operations = receipt.objectIds.map((objectId, index) => ({
    id: randomUUID(), kind: 'delete', objectId, expectedCreatedRevision: receipt.firstRevision + index,
  }));
  const removal = editor.connection.next(item => item.op?.id === operations[0].id || item.id === operations[0].id);
  editor.connection.send({ type: 'op-batch-remove-with-text-formats', id: operations[0].id, operations,
    draftScope: input.draftScope, expectedScene: { observedRevision: receipt.firstRevision + 1,
      objects: receipt.objectIds.map(id => after.objects.find(item => item.id === id)), textFormats: [],
      requireRecovery: true, workshopCopyUndo: receipt.requestId } });
  assert.equal((await removal).code, 'workshop_text_background');
  assert.deepEqual(await f.scene(), after);
});

test('a mixed workshop selection keeps loose objects and distinct complete groups in a single transaction', async t => {
  const f = await fixture(t);
  const [owner, editor] = await Promise.all([f.open(f.owner, 'duplicate-mixed'), f.open(f.editor, 'duplicate-mixed')]);
  const groupA = randomUUID();
  const groupB = randomUUID();
  const loose = [object('rect'), object('sticky', { text: 'Note libre', tags: ['idée'] }), object('text', { text: 'Texte libre' })];
  const groupedNote = object('sticky', { groupId: groupB });
  const sources = [...loose, object('ellipse', { groupId: groupA }), object('text', { groupId: groupA }),
    object('rect', { groupId: groupB }), groupedNote,
    ...Array.from({ length: 25 }, (_, i) => object('sticky', { x: 400 * (i + 1) }))];
  const incompatible = [object('line'), object('rect', { shape: 'triangle' }), object('rect', { rotation: 20 }),
    object('sticky', { stickySketch: [[[200, 300], [720, 340]]] })];
  for (const source of [...sources, ...incompatible]) assert.equal((await f.send(owner, create(source))).type, 'op');
  const original = object('sticky', { text: 'Source externe' });
  const imported = await f.call(f.owner, '/api/boards/import', 'POST', { name: 'Source privée de recette', objects: [original] });
  assert.equal(imported.status, 201);
  const linked = await f.call(f.owner, f.endpoint.replace(/workshop\/tools$/, 'synced-copies'), 'POST', {
    id: randomUUID(), draftScope: owner.snapshot.draftScope, sourceBoardId: imported.data.board.id, sourceObjectId: original.id, x: 120, y: 440,
  });
  assert.equal(linked.status, 201);
  const disabled = { ...allowed, active: true, shapes: false };
  assert.equal((await f.saveShapes(f.owner, owner.snapshot.draftScope, 0, disabled)).status, 200);
  const before = await f.scene();
  const command = objects => ({ draftScope: editor.snapshot.draftScope, observedRevision: before.revision, workshopVersion: 1,
    mixed: true, items: objects.map(({ id }) => ({ sourceId: id, requestId: randomUUID(), objectId: randomUUID() })) });
  const copy = (data, actor = f.editor) => f.call(actor, f.endpoint.replace(/tools$/, 'duplicate-shapes'), 'POST', data);
  const input = command(sources);
  assert.equal((await copy(input, f.viewer)).status, 403);
  assert.equal((await copy(command([...sources, f.image]))).status, 400);
  assert.equal((await copy(command(sources.filter(source => source !== groupedNote)))).data.code, 'rich_copy_referenced');
  for (const source of [...incompatible, f.image, { id: linked.data.copyId }]) {
    assert.equal((await copy(command([...loose, source]))).data.code, 'workshop_shape_copy_unavailable');
  }
  assert.deepEqual(await f.scene(), before);

  const result = await copy(input);
  assert.equal(result.status, 201);
  const { receipt } = result.data;
  const after = await f.scene();
  assert.equal(after.revision, before.revision + 32);
  const copies = receipt.objectIds.map(id => after.objects.find(item => item.id === id));
  const groups = new Map([groupA, groupB].map(groupId => [groupId, copies[sources.findIndex(item => item.groupId === groupId)].groupId]));
  assert.ok(groups.get(groupA) && groups.get(groupB));
  assert.equal(new Set([groupA, groupB, ...groups.values()]).size, 4);
  assert.deepEqual(copies, sources.map(({ id, groupId }, i) => {
    const source = before.objects.find(item => item.id === id);
    return { ...source, id: input.items[i].objectId, x: source.x + 400 * 25 + sources.at(-1).w - loose[0].x + 24, y: source.y, locked: false,
      ...(groupId && { groupId: groups.get(groupId) }) };
  }));
  await f.restart();
  assert.deepEqual((await copy(input)).data.receipt, receipt);
  assert.deepEqual(await f.scene(), after);
});

test('workshop paste checks the confirmed sources, placement, rights and receipt without accepting clipboard content', async t => {
  const f = await fixture(t);
  const [owner, editor] = await Promise.all([f.open(f.owner, 'duplicate-mixed'), f.open(f.editor, 'duplicate-mixed', true)]);
  assert.equal(editor.snapshot.workshopShapePaste, true);
  assert.equal(owner.snapshot.workshopShapePaste, undefined);
  const shape = object('rect', { x: -220, y: -70, text: 'Source' });
  const note = object('sticky', { x: 20, y: -70, text: 'Idée' });
  for (const source of [shape, note]) assert.equal((await f.send(owner, create(source))).type, 'op');
  const before = await f.scene();
  const post = (body, actor = f.editor) => f.call(actor, f.endpoint.replace(/tools$/, 'duplicate-shapes'), 'POST', body);
  const base = { draftScope: editor.snapshot.draftScope, observedRevision: before.revision, mixed: true };
  const prepare = { ...base, preparePaste: [shape.id, note.id] };
  assert.equal((await post(prepare, f.viewer)).status, 403);
  assert.equal((await post({ ...prepare, draftScope: randomUUID() })).status, 403);
  assert.equal((await post({ ...prepare, object: shape })).status, 400);
  const confirmation = await post(prepare);
  assert.equal(confirmation.status, 200);
  const { proof } = confirmation.data;
  assert.match(proof, /^[a-f0-9]{64}$/u);
  const items = () => [shape, note].map(({ id }) => ({ sourceId: id, requestId: randomUUID(), objectId: randomUUID() }));
  const paste = { x: 85, y: -100, proof };
  const input = { ...base, workshopVersion: 1, items: items(), paste };
  assert.equal((await post(input)).data.code, 'workshop_tools_changed');
  assert.equal((await f.saveShapes(f.owner, owner.snapshot.draftScope, 0, { ...allowed, active: true, shapes: false })).status, 200);
  assert.equal((await f.call(f.owner, f.endpoint.replace(/workshop\/tools$/, 'appearance/canvas-bounds'), 'PATCH',
    { draftScope: owner.snapshot.draftScope, expectedVersion: 0, bounds: { width: 640, height: 480 } })).status, 200);
  assert.equal((await post(input, f.viewer)).status, 403);
  assert.equal((await post({ ...input, paste: true })).status, 400);
  assert.equal((await post({ ...input, paste: { ...paste, object: shape } })).status, 400);
  assert.equal((await post({ ...input, paste: { ...paste, proof: '0'.repeat(64) } })).data.code, 'workshop_paste_changed');
  assert.equal((await post({ ...input, items: items().reverse() })).data.code, 'workshop_paste_changed');
  assert.equal((await post({ ...input, paste: { ...paste, x: 101 } })).status, 400);
  assert.deepEqual(await f.scene(), before);

  const accepted = await post(input);
  assert.equal(accepted.status, 201);
  const after = await f.scene();
  assert.equal(after.revision, before.revision + 2);
  const copies = accepted.data.receipt.objectIds.map(id => after.objects.find(obj => obj.id === id));
  assert.deepEqual(copies.map(({ x, y, text }) => [x, y, text]), [[-135, -170, shape.text], [105, -170, note.text]]);
  assert.equal((await post({ ...input, paste: { ...paste, y: 0 } })).status, 409);
  const update = x => f.send(owner, { id: randomUUID(), kind: 'update', objectId: shape.id, patch: { x } });
  assert.equal((await update(shape.x + 10)).type, 'op');
  assert.equal((await update(shape.x)).type, 'op');
  const changed = await f.scene();
  assert.equal((await post({ ...input, items: items() })).data.code, 'workshop_paste_changed');
  assert.equal((await post(prepare)).data.code, 'workshop_paste_changed');
  assert.deepEqual(await f.scene(), changed);
  const fresh = await post({ ...prepare, observedRevision: changed.revision });
  assert.equal(fresh.status, 200);
  const next = { ...input, observedRevision: changed.revision, items: items(), paste: { ...paste, proof: fresh.data.proof } };
  if (previousPaste) {
    await f.restart((dbPath, options) => startPrevious(previousPaste, dbPath, options));
    const old = await f.open(f.editor, 'duplicate-mixed', true);
    assert.equal(old.snapshot.workshopShapeBatchMixed, true);
    assert.equal(old.snapshot.workshopShapePaste, undefined);
    assert.equal((await post(prepare)).status, 400);
    assert.equal((await post(next)).status, 400);
    assert.deepEqual(await f.scene(), changed);
  }
  await f.restart();
  assert.deepEqual((await post(input)).data, accepted.data);
  assert.equal((await post(next)).data.code, 'workshop_paste_changed');
  assert.deepEqual(await f.scene(), changed);
  assert.equal((await f.call(f.owner, f.endpoint.replace(/workshop\/tools$/, 'private-workshop'), 'POST',
    { action: 'start', anonymous: true, allowOthersToClose: false })).status, 200);
  assert.equal((await post(prepare)).data.code, 'rich_copy_private_workshop');
  assert.equal((await post(input)).data.code, 'rich_copy_private_workshop');
});
