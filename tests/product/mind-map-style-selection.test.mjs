import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { applyOperation } from '../../src/model.ts';
import { atomicUpdateMessageLimit } from '../../server/validation.mjs';
import { withMindMapFamily, mindMapRichFontBatchType, stickyRichFontBatchType, objectRichFontBatchType } from '../../server/mind-map-rich-font.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const node = (text, fields = {}) => ({ id: randomUUID(), type: 'rect', mindMapParentId: null, text, x: -180, y: 0, w: 176, h: 56, ...fields });
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const capability = ['mindMapStyleBatches', '1'];
const richRead = [['richText', '1'], ['richTextLists', '1'], ['richTextLinks', '1']];
const richShape = [...richRead, ['richTextShapeLabels', '1']];
const richFont = [...richShape, ['mindMapRichFontBatches', '1']];
const stickyFont = [...richRead, ['stickyRichFontBatches', '1']];
const objectFont = [...richShape, ['objectRichFontBatches', '1']];
const note = (text, fields = {}) => ({ id: randomUUID(), type: 'sticky', text, x: -180, y: 0, w: 132, h: 107, ...fields });
const label = (type, text, fields = {}) => ({ id: randomUUID(), type, text, x: -180, y: 0, w: 160, h: 100, ...fields });

function objectFontCommand(scene, objects, formats, family) {
  return { type: objectRichFontBatchType, id: randomUUID(), draftScope: scene.draftScope,
    operations: objects.map(object => update(object.id, {})), objectRichFont: { observedRevision: scene.revision,
      items: objects.map(object => {
        const text = object.text ?? null, before = formats.get(object.id) ?? null;
        return { objectId: object.id, text, before, after: withMindMapFamily(text, before, family),
          x: object.x, y: object.y, w: object.w, h: object.h, parentId: object.frameParentId ?? null, groupId: object.groupId ?? null,
          labelType: object.type, shape: object.shape ?? null, rotation: object.rotation ?? null, rotationActive: object.rotationActive ?? null };
      }) } };
}

function reverseObjectFont(scene, batch) {
  return { ...batch, id: randomUUID(), operations: batch.operations.map(op => update(op.objectId, {})),
    objectRichFont: { observedRevision: scene.revision, items: batch.objectRichFont.items.map(item => ({ ...item, before: item.after, after: item.before })) } };
}

function stickyFontCommand(scene, objects, formats, family) {
  return { type: stickyRichFontBatchType, id: randomUUID(), draftScope: scene.draftScope,
    operations: objects.map(object => update(object.id, {})), stickyRichFont: { observedRevision: scene.revision,
      items: objects.map(object => {
        const text = object.text ?? null, before = formats.get(object.id) ?? null;
        return { objectId: object.id, text, before, after: withMindMapFamily(text, before, family),
          x: object.x, y: object.y, w: object.w, h: object.h, parentId: object.frameParentId ?? null, groupId: object.groupId ?? null };
      }) } };
}

function reverseStickyFont(scene, batch) {
  return { ...batch, id: randomUUID(), operations: batch.operations.map(op => update(op.objectId, {})),
    stickyRichFont: { observedRevision: scene.revision, items: batch.stickyRichFont.items.map(item => ({ ...item, before: item.after, after: item.before })) } };
}

function fontCommand(scene, objects, formats, family) {
  return { type: mindMapRichFontBatchType, id: randomUUID(), draftScope: scene.draftScope,
    operations: objects.map(object => update(object.id, {})), mindMapRichFont: { observedRevision: scene.revision,
      items: objects.map(object => {
        const text = object.text ?? null, before = formats.get(object.id) ?? null;
        return { objectId: object.id, text, before, after: withMindMapFamily(text, before, family),
          x: object.x, y: object.y, w: object.w, h: object.h, parentId: object.frameParentId ?? null,
          mindMapParentId: object.mindMapParentId, groupId: object.groupId ?? null };
      }) } };
}

function reverseFont(scene, batch) {
  return { ...batch, id: randomUUID(), operations: batch.operations.map(op => update(op.objectId, {})),
    mindMapRichFont: { observedRevision: scene.revision, items: batch.mindMapRichFont.items.map(item => ({ ...item, before: item.after, after: item.before })) } };
}

function command(scene, field, choices) {
  return { type: 'op-batch', id: randomUUID(), draftScope: scene.draftScope, operations: choices.map(([object, value]) => ({
    ...update(object.id, { [field]: value }), expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null,
      mindMapStyle: { observedRevision: scene.revision, w: object.w, h: object.h, mindMapParentId: object.mindMapParentId,
        groupId: object.groupId ?? null, field, value: object[field] ?? null, ...(field === 'stroke' && { legacyColor: object.color ?? null }) },
    },
  })) };
}

async function historicalFactory(modulePath) {
  const { createCanevifServer } = await import(pathToFileURL(modulePath).href);
  return async (dbPath, options) => {
    const app = createCanevifServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: 'http://127.0.0.1:' + app.server.address().port, close: app.close };
  };
}

async function fixture(t, objects, textFormats = [], factory = startServer) {
  const database = await temporaryDatabase();
  const options = { staticDir: null, secureCookies: false, authRateLimit: false };
  let app = await factory(database.path, options);
  const clients = new Set();
  async function stop() {
    await Promise.all([...clients].map(client => client.close()));
    clients.clear();
    const stopped = app;
    app = undefined;
    await stopped?.close();
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, reader] = await Promise.all(['Célia Carte', 'Noa Édition', 'Lou Lecture'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, extraHeaders) => request(app.url, path, { cookie: actor.cookie, method, body, headers: {
    'X-Canevif-Account': actor.id, 'X-Canevif-Native-Archive-Shape-Labels': '1', 'X-Canevif-Native-Archive-Version': '2',
    'X-Canevif-Native-Archive-Links': '1', ...extraHeaders,
  } });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Carte mentale', format: 'canevif-board', version: 2,
    scene: { objects, textFormats } });
  assert.equal(imported.status, 201, imported.data.message);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    assert.equal((await call(owner, path + '/share', 'POST', { email: member.email, role })).status, 200);
  }
  async function open(actor = owner, query = [capability]) {
    const client = connectBoard(app.url, boardId, actor.cookie, [['account', actor.id], ...query]);
    clients.add(client);
    await client.open;
    return { client, snapshot: await client.next(message => message.type === 'snapshot') };
  }
  async function scene(actor = owner) {
    const response = await call(actor, path);
    assert.equal(response.status, 200);
    return response.data;
  }
  return { owner, editor, reader, path, call, open, scene, async restart(next = startServer) {
    await stop();
    app = await next(database.path, { ...options });
  } };
}

async function commit(client, batch, before) {
  client.send(batch);
  for (const [index, { id, objectId, patch }] of batch.operations.entries()) {
    const event = await client.next(message => message.op?.id === id || (message.type === 'batch-error' && message.id === batch.id));
    assert.equal(event.type, 'op', event.code);
    assert.deepEqual(event.op, { id, kind: 'update', objectId, patch });
    assert.equal(event.revision, before + index + 1);
  }
}

async function reject(client, batch, code) {
  client.send(batch);
  assert.equal((await client.next(message => message.type === 'batch-error' && message.id === batch.id)).code, code);
}

async function single(client, scope, op) {
  client.send({ type: 'op', draftScope: scope, op });
  return client.next(message => message.op?.id === op.id || message.opId === op.id);
}

async function replay(client, batch, previousRevision) {
  client.send(batch);
  for (const [index, operation] of batch.operations.entries()) {
    const ack = await client.next(message => message.type === 'ack' && message.opId === operation.id);
    assert.equal(ack.revision, previousRevision + index + 1);
  }
}

test('mind-map style negotiation publishes plain deltas, restores absence and replays exact receipts', async t => {
  const root = node('Carte');
  const child = node('Piste', { x: 120, mindMapParentId: root.id, fontSize: 24 });
  const f = await fixture(t, [root, child]);
  const [{ client: author, snapshot }, { client: prior, snapshot: oldSnapshot }, { client: reader }] = await Promise.all([
    f.open(), f.open(f.reader, []), f.open(f.reader),
  ]);
  assert.equal(snapshot.mindMapStyleBatches, true);
  assert.equal(oldSnapshot.mindMapStyleBatches, undefined);
  assert.equal((await f.open(f.owner, [capability, capability])).snapshot.mindMapStyleBatches, undefined);
  const before = await f.scene();
  const sized = command(before, 'fontSize', [[root, 28], [child, 32]]);
  await reject((await f.open(f.owner, [])).client, sized, 'invalid_request');
  await commit(author, sized, before.revision);
  let historicalProjection = oldSnapshot.objects;
  for (const operation of sized.operations) {
    const event = await prior.next(message => message.op?.id === operation.id);
    assert.deepEqual(event.op, { id: operation.id, kind: 'update', objectId: operation.objectId, patch: operation.patch });
    historicalProjection = applyOperation(historicalProjection, event.op);
  }
  const confirmed = await f.scene();
  assert.deepEqual(historicalProjection, confirmed.objects);
  await replay(author, sized, before.revision);
  await reject(author, { ...sized, id: randomUUID(), operations: sized.operations.toReversed() }, 'operation_id_conflict');
  const undo = command(confirmed, 'fontSize', confirmed.objects.map((object, index) => [object, before.objects[index].fontSize ?? null]));
  await commit(author, undo, confirmed.revision);
  const restored = await f.scene();
  assert.deepEqual(restored.objects, before.objects);
  const refreshed = await prior.next(message => message.type === 'snapshot' && message.revision === restored.revision);
  assert.equal(refreshed.mindMapStyleBatches, undefined);
  assert.deepEqual(refreshed.objects, before.objects);
  let modernProjection = confirmed.objects;
  for (const operation of undo.operations) modernProjection = applyOperation(modernProjection, (await reader.next(message => message.op?.id === operation.id)).op);
  assert.deepEqual(modernProjection, before.objects);
  await f.restart();
  const fresh = await f.open();
  await replay(fresh.client, undo, confirmed.revision);
  assert.equal((await f.scene()).revision, restored.revision);
});

test('mind-map style batches reject stale fields, incarnation and relation guards, permissions and rich overrides atomically', async t => {
  const root = node('Carte');
  const child = node('Piste', { x: 80, mindMapParentId: root.id, fill: '#ffffff' });
  const locked = node('Verrou', { x: 260, mindMapParentId: root.id, locked: true });
  const rich = node('Marqué', { x: 500, mindMapParentId: root.id });
  const groupId = randomUUID();
  const grouped = node('Regroupé', { groupId, x: 80, y: 80 });
  const groupPeer = node('Autre groupe', { groupId, x: 250, y: 80 });
  const unrelated = { ...node('Forme ordinaire'), mindMapParentId: undefined, x: 430, y: 80 };
  const format = { version: 1, label: { basis: rich.text, runs: [{ start: 0, end: 3, bold: true, italic: true, color: '#123456' }] } };
  const f = await fixture(t, [root, child, locked, rich, grouped, groupPeer, unrelated], [{ objectId: rich.id, format }]);
  const [{ client: writer, snapshot }, { client: peer, snapshot: peerView }, { client: reader, snapshot: readView }] = await Promise.all([f.open(), f.open(f.editor), f.open(f.reader)]);
  const before = await f.scene();
  const make = (field = 'fill', value = '#bde9e1', target = child, scene = before) => command(scene, field, [[root, value], [target, value]]);
  const unauthorized = make();
  await reject(reader, { ...unauthorized, draftScope: readView.draftScope }, 'forbidden');
  await reject(writer, make('fill', '#bde9e1', locked), 'object_locked');
  await reject(writer, make('fill', '#bde9e1', grouped), 'frame_layout_changed');
  await reject(writer, command(before, 'fill', [[root, '#bde9e1'], [{ ...unrelated, mindMapParentId: null }, '#bde9e1']]), 'frame_layout_changed');
  for (const [field, value] of [['fontWeight', 'bold'], ['fontStyle', 'italic'], ['textColor', '#aabbcc']]) {
    await reject(writer, make(field, value, rich), 'mind_map_rich_style');
  }
  assert.deepEqual(await f.scene(), before);
  const stale = make();
  const wrongParent = make();
  wrongParent.operations[1].expectedFrameLayout.mindMapStyle.mindMapParentId = null;
  await reject(writer, wrongParent, 'frame_layout_changed');
  const wrongGeometry = make();
  wrongGeometry.operations[1].expectedFrameLayout.mindMapStyle.w++;
  await reject(writer, wrongGeometry, 'frame_layout_changed');
  const wrongFallback = make('stroke', '#123456');
  wrongFallback.operations[1].expectedFrameLayout.mindMapStyle.legacyColor = '#111111';
  await reject(writer, wrongFallback, 'mind_map_style_changed');
  const malformed = make();
  malformed.operations[1].patch = { fill: '#bde9e1', stroke: '#123456' };
  await reject(writer, malformed, 'invalid_request');
  await reject(writer, make('fontSize', 257), 'invalid_request');
  const singleton = command(before, 'fill', [[root, '#bde9e1']]);
  await reject(writer, singleton, 'invalid_request');
  assert.equal((await single(writer, snapshot.draftScope, make().operations[0])).code, 'invalid_request');
  assert.equal((await single(peer, peerView.draftScope, update(child.id, { fill: '#abcdef' }))).type, 'op');
  const current = await f.scene();
  await reject(writer, stale, 'mind_map_style_changed');
  assert.deepEqual(await f.scene(), current);
  assert.equal((await single(peer, peerView.draftScope, update(child.id, { fill: child.fill }))).type, 'op');
  const reversion = await f.scene();
  await reject((await f.open()).client, stale, 'mind_map_style_changed');
  assert.deepEqual(await f.scene(), reversion);
  const styled = command(reversion, 'fontSize', [[root, 26], [rich, 30]]);
  await commit(writer, styled, reversion.revision);
  const archive = await f.call(f.owner, f.path + '/native-archive');
  assert.equal(archive.status, 200);
  assert.deepEqual(archive.data.textFormats, [{ objectId: rich.id, format }]);
  const reborn = reversion.objects.find(object => object.id === child.id);
  const replacing = command(await f.scene(), 'stroke', [[root, '#222222'], [reborn, '#222222']]);
  assert.equal((await single(writer, snapshot.draftScope, { id: randomUUID(), kind: 'delete', objectId: child.id })).type, 'op');
  assert.equal((await single(writer, snapshot.draftScope, { id: randomUUID(), kind: 'create', object: reborn })).type, 'op');
  const after = await f.scene();
  await reject(writer, replacing, 'object_replaced');
  assert.deepEqual(await f.scene(), after);
});

test('the 200-node cohort fits in one guarded message even with long imported identifiers', { timeout: 20_000 }, async t => {
  const root = node('Origine', { id: 'r'.repeat(128), groupId: 'g'.repeat(128), color: '#123456', stroke: 'x'.repeat(64) });
  const objects = [root, ...Array.from({ length: 199 }, (_, index) => node(`Piste ${index}`, {
    id: `${'n'.repeat(125)}${index.toString().padStart(3, '0')}`, groupId: root.groupId, mindMapParentId: root.id,
    x: (index + 1) * 180, color: 'z'.repeat(64), stroke: 'x'.repeat(64),
  }))];
  const f = await fixture(t, objects);
  const { client } = await f.open();
  const before = await f.scene();
  const batch = command(before, 'stroke', before.objects.map(object => [object, '#123456']));
  assert.ok(Buffer.byteLength(JSON.stringify(batch)) > atomicUpdateMessageLimit);
  assert.ok(Buffer.byteLength(JSON.stringify(batch)) <= 512 * 1024);
  await commit(client, batch, before.revision);
  const after = await f.scene();
  assert.equal(after.revision, before.revision + 200);
  assert.ok(after.objects.every(object => object.stroke === '#123456'));
  const undo = command(after, 'stroke', after.objects.map(object => [object, 'x'.repeat(64)]));
  await commit(client, undo, after.revision);
  assert.deepEqual((await f.scene()).objects, before.objects);
});

test('mind-map styles respect hidden, linked and out-of-bounds targets and active workshops', async t => {
  const root = node('Carte');
  const child = node('Piste', { x: 80, mindMapParentId: root.id });
  const hidden = node('Masqué', { x: 240, opacity: 0 });
  const outside = node('Hors zone', { x: 950 });
  const rooms = [node('Salle A', { type: 'frame', mindMapParentId: undefined, x: -310, y: -360, w: 300, h: 220 }),
    node('Salle B', { type: 'frame', mindMapParentId: undefined, x: 10, y: -360, w: 300, h: 220 })];
  const f = await fixture(t, [root, child, hidden, outside, ...rooms]);
  const { client: writer, snapshot } = await f.open();
  let scene = await f.scene();
  await reject(writer, command(scene, 'fill', [[root, '#123456'], [hidden, '#123456']]), 'frame_layout_changed');
  const source = node('Source liée');
  const imported = await f.call(f.owner, '/api/boards/import', 'POST', { name: 'Source', format: 'canevif-board', version: 2,
    scene: { objects: [source], textFormats: [] } });
  assert.equal(imported.status, 201);
  const copyId = randomUUID();
  const linked = await f.call(f.owner, f.path + '/synced-copies', 'POST', { id: copyId, sourceBoardId: imported.data.board.id,
    sourceObjectId: source.id, draftScope: snapshot.draftScope, x: 170, y: 180 });
  assert.equal(linked.status, 201, linked.data.code);
  scene = await f.scene();
  const copy = scene.objects.find(object => object.id === copyId);
  await reject(writer, command(scene, 'fill', [[root, '#123456'], [{ ...copy, mindMapParentId: null }, '#123456']]), 'synced_copy_read_only');
  const bounds = await f.call(f.owner, f.path + '/appearance/canvas-bounds', 'PATCH', { draftScope: snapshot.draftScope,
    expectedVersion: 0, bounds: { width: 720, height: 900 } });
  assert.equal(bounds.status, 200);
  scene = await f.scene();
  await reject(writer, command(scene, 'fill', [[root, '#123456'], [outside, '#123456']]), 'frame_layout_changed');
  const cohort = () => command(scene, 'fill', [[root, '#123456'], [child, '#123456']]);
  const peer = await f.open(f.editor);
  writer.send({ type: 'shared-presentation-start', draftScope: snapshot.draftScope });
  const { presentation } = await peer.client.next(message => message.type === 'shared-presentation' && message.presentation);
  await reject(writer, cohort(), 'mind_map_style_unavailable');
  writer.send({ type: 'shared-presentation-stop', draftScope: snapshot.draftScope, id: presentation.id });
  await peer.client.next(message => message.type === 'shared-presentation' && !message.presentation);
  writer.send({ type: 'breakout-start', draftScope: snapshot.draftScope,
    rooms: rooms.map(({ id, text }) => ({ frameId: id, name: text })), assignments: [] });
  const { session } = await writer.next(message => message.type === 'breakout-state' && message.session);
  await reject(writer, cohort(), 'mind_map_style_unavailable');
  writer.send({ type: 'breakout-stop', draftScope: snapshot.draftScope, id: session.id });
  await writer.next(message => message.type === 'breakout-state' && !message.session);
  const round = await f.call(f.owner, f.path + '/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200);
  await reject(writer, cohort(), 'mind_map_style_unavailable');
  assert.equal((await f.call(f.owner, f.path + '/private-workshop', 'POST', { action: 'close', roundId: round.data.round.id })).status, 200);
  assert.deepEqual((await f.scene()).objects, scene.objects);
  scene = await f.scene();
  await commit(writer, cohort(), scene.revision);
  assert.deepEqual((await f.scene()).objects.filter(object => [root.id, child.id].includes(object.id)).map(object => object.fill), ['#123456', '#123456']);
});

test('collective font replaces only family, preserves empty label defaults and projects atomic commits by capability', async t => {
  const root = node('Carte');
  const child = node('Piste\nSuite', { x: 120, mindMapParentId: root.id });
  const empty = node('', { x: 300, mindMapParentId: root.id });
  const format = { version: 1, label: { basis: child.text, defaults: { family: 'sans', underline: true },
    runs: [{ start: 0, end: 5, family: 'serif', bold: true, link: 'https://example.test/guide' }, { start: 6, end: 11, italic: true, color: '#123456' }],
    list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 6, kind: 'ordered', depth: 1 }] } };
  const original = [{ objectId: child.id, format }];
  const f = await fixture(t, [root, child, empty], original);
  const [writer, legacy, noShapes, reader, unnegotiated] = await Promise.all([
    f.open(f.owner, richFont), f.open(f.reader, []), f.open(f.reader, richRead), f.open(f.reader, richShape), f.open(f.editor, richShape),
  ]);
  assert.equal(writer.snapshot.mindMapRichFontBatches, true);
  assert.equal(unnegotiated.snapshot.mindMapRichFontBatches, undefined);
  assert.equal((await f.open(f.owner, [...richFont, ['mindMapRichFontBatches', '1']])).snapshot.mindMapRichFontBatches, undefined);
  assert.equal((await f.open(f.owner, [['mindMapRichFontBatches', '1']])).snapshot.mindMapRichFontBatches, undefined);
  const before = await f.scene();
  const expected = new Map([[child.id, format]]);
  const batch = fontCommand(before, before.objects, expected, 'mono');
  await reject(unnegotiated.client, { ...batch, draftScope: unnegotiated.snapshot.draftScope }, 'invalid_request');
  const readOnly = await f.open(f.reader, richFont);
  await reject(readOnly.client, batch, 'write_scope_changed');
  await commit(writer.client, batch, before.revision);
  for (const [index, item] of batch.mindMapRichFont.items.entries()) {
    const op = batch.operations[index];
    for (const target of [writer, reader]) {
      const event = await target.client.next(message => message.op?.id === op.id);
      assert.deepEqual(event.textFormat, item.after);
    }
    for (const target of [legacy, noShapes]) {
      const event = await target.client.next(message => message.op?.id === op.id);
      assert.equal(event.textFormat, undefined);
    }
  }
  const styled = await f.scene();
  assert.deepEqual(styled.objects, before.objects);
  const archive = async () => {
    const response = await f.call(f.owner, f.path + '/native-archive', 'GET', undefined, { 'X-Canevif-Native-Archive-Links': '1' });
    assert.equal(response.status, 200);
    return response;
  };
  assert.deepEqual((await archive()).data.textFormats.map(entry => entry.format.label.defaults.family).sort(), ['mono', 'mono', 'mono']);
  const changedChild = (await archive()).data.textFormats.find(entry => entry.objectId === child.id).format;
  assert.deepEqual(changedChild.label.runs, [{ start: 0, end: 5, bold: true, link: 'https://example.test/guide' }, { start: 6, end: 11, italic: true, color: '#123456' }]);
  assert.deepEqual(changedChild.label.list, format.label.list);
  await f.restart();
  const reopened = await f.open(f.owner, richFont);
  await replay(reopened.client, batch, before.revision);
  const undo = reverseFont(styled, batch);
  await commit(reopened.client, undo, styled.revision);
  assert.deepEqual((await archive()).data.textFormats, original);
  const undone = await f.scene();
  const redo = reverseFont(undone, undo);
  await commit(reopened.client, redo, undone.revision);
  const blankFormat = withMindMapFamily('', null, 'mono');
  const typed = { id: randomUUID(), kind: 'update', objectId: empty.id, observedRevision: undone.revision + 3,
    expectedText: '', expectedTextFormat: blankFormat, patch: { text: 'Nouveau' }, textFormat: withMindMapFamily('Nouveau', null, 'mono') };
  reopened.client.send({ type: 'op-rich-text', draftScope: reopened.snapshot.draftScope, op: typed });
  assert.equal((await reopened.client.next(message => message.op?.id === typed.id || message.opId === typed.id)).type, 'op');
  const typedScene = await f.scene();
  await reject(reopened.client, reverseFont(typedScene, redo), 'rich_text_changed');
  assert.deepEqual(await f.scene(), typedScene);
});

test('sticky collective family preserves every non-family mark, empty defaults, exact undo and read projections', async t => {
  const rich = note('Piste\nSuite', { fill: '#bde9e1', tags: ['Garder'], fontSize: 24 });
  const empty = note('', { x: 120 }), implicit = note(undefined, { x: 280 });
  const format = { version: 1, label: { basis: rich.text, defaults: { family: 'sans', underline: true },
    runs: [{ start: 0, end: 5, family: 'serif', bold: true, link: 'https://example.test/guide' },
      { start: 6, end: 11, italic: true, color: '#123456' }],
    list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 6, kind: 'ordered', depth: 1 }] } };
  const original = [{ objectId: rich.id, format }];
  const f = await fixture(t, [rich, empty, implicit], original);
  const writer = await f.open(f.owner, stickyFont), legacy = await f.open(f.reader, []);
  const reader = await f.open(f.reader, richRead), currentReader = await f.open(f.reader, stickyFont);
  const shapeOnly = await f.open(f.editor, richFont);
  assert.equal(writer.snapshot.stickyRichFontBatches, true);
  assert.equal(writer.snapshot.mindMapRichFontBatches, undefined);
  assert.equal(shapeOnly.snapshot.stickyRichFontBatches, undefined);
  assert.equal((await f.open(f.owner, [...stickyFont, ['stickyRichFontBatches', '1']])).snapshot.stickyRichFontBatches, undefined);
  assert.equal((await f.open(f.owner, [['stickyRichFontBatches', '1']])).snapshot.stickyRichFontBatches, undefined);
  const before = await f.scene();
  const batch = stickyFontCommand(before, before.objects, new Map([[rich.id, format]]), 'mono');
  await reject(shapeOnly.client, { ...batch, draftScope: shapeOnly.snapshot.draftScope }, 'invalid_request');
  await reject(currentReader.client, batch, 'write_scope_changed');
  await commit(writer.client, batch, before.revision);
  for (const [index, item] of batch.stickyRichFont.items.entries()) {
    const op = batch.operations[index];
    for (const target of [writer, reader, currentReader]) {
      assert.deepEqual((await target.client.next(message => message.op?.id === op.id)).textFormat, item.after);
    }
    assert.equal((await legacy.client.next(message => message.op?.id === op.id)).textFormat, undefined);
  }
  const styled = await f.scene();
  assert.deepEqual(styled.objects, before.objects);
  const archive = async () => (await f.call(f.owner, f.path + '/native-archive')).data.textFormats;
  assert.deepEqual((await archive()).map(entry => entry.format.label.defaults.family).sort(), ['mono', 'mono', 'mono']);
  const styledRich = (await archive()).find(entry => entry.objectId === rich.id).format;
  assert.deepEqual(styledRich.label.runs, [{ start: 0, end: 5, bold: true, link: 'https://example.test/guide' },
    { start: 6, end: 11, italic: true, color: '#123456' }]);
  assert.deepEqual(styledRich.label.list, format.label.list);
  await f.restart();
  const reopened = await f.open(f.owner, stickyFont);
  await replay(reopened.client, batch, before.revision);
  const undo = reverseStickyFont(styled, batch);
  await commit(reopened.client, undo, styled.revision);
  assert.deepEqual(await archive(), original);
  const undone = await f.scene();
  const redo = reverseStickyFont(undone, undo);
  await commit(reopened.client, redo, undone.revision);
  const blankFormat = withMindMapFamily('', null, 'mono');
  const typed = { id: randomUUID(), kind: 'update', objectId: empty.id, observedRevision: undone.revision + 3,
    expectedText: '', expectedTextFormat: blankFormat, patch: { text: 'Nouveau' }, textFormat: withMindMapFamily('Nouveau', null, 'mono') };
  reopened.client.send({ type: 'op-rich-text', draftScope: reopened.snapshot.draftScope, op: typed });
  assert.equal((await reopened.client.next(message => message.op?.id === typed.id || message.opId === typed.id)).type, 'op');
  const typedScene = await f.scene();
  await reject(reopened.client, reverseStickyFont(typedScene, redo), 'rich_text_changed');
  assert.deepEqual(await f.scene(), typedScene);
});

test('sticky family compares the complete format and cohort, rejects altered marks, stale targets and workshop writes', async t => {
  const a = note('A'), b = note('B', { x: 120 });
  const locked = note('Verrou', { x: 300, locked: true });
  const groupId = randomUUID(), grouped = note('Groupe', { x: 440, groupId });
  const groupPeer = note('Pair', { x: 600, groupId });
  const shape = node('Carte', { x: 800 });
  const f = await fixture(t, [a, b, locked, grouped, groupPeer, shape]);
  const writer = await f.open(f.owner, stickyFont), peer = await f.open(f.editor, richRead);
  const before = await f.scene(), command = (objects = [a, b], scene = before, formats = new Map()) => stickyFontCommand(scene, objects, formats, 'mono');
  const forged = command();
  forged.stickyRichFont.items[1].after.label.defaults.underline = true;
  await reject(writer.client, forged, 'invalid_request');
  await reject(writer.client, command([a, locked]), 'object_locked');
  await reject(writer.client, command([a, grouped]), 'frame_layout_changed');
  await reject(writer.client, command([a, shape]), 'frame_layout_changed');
  const stale = command();
  const individual = { id: randomUUID(), kind: 'update', objectId: b.id, observedRevision: before.revision,
    expectedText: b.text, expectedTextFormat: null, patch: {}, textFormat: withMindMapFamily(b.text, null, 'serif') };
  peer.client.send({ type: 'op-rich-text', draftScope: peer.snapshot.draftScope, op: individual });
  assert.equal((await peer.client.next(message => message.op?.id === individual.id || message.opId === individual.id)).type, 'op');
  const edited = await f.scene();
  await reject(writer.client, stale, 'rich_text_changed');
  assert.deepEqual(await f.scene(), edited);
  const format = new Map([[b.id, individual.textFormat]]);
  const geometry = command([a, b], edited, format);
  await single(peer.client, peer.snapshot.draftScope, update(b.id, { x: b.x + 5 }));
  const moved = await f.scene();
  await reject(writer.client, geometry, 'frame_layout_changed');
  const current = moved.objects.filter(object => object.id === a.id || object.id === b.id);
  const round = await f.call(f.owner, f.path + '/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200);
  const reconnected = await f.open(f.owner, stickyFont);
  await reject(reconnected.client, command(current, { ...moved, draftScope: reconnected.snapshot.draftScope }, format), 'sticky_rich_font_unavailable');
  assert.equal((await f.call(f.owner, f.path + '/private-workshop', 'POST', { action: 'close', roundId: round.data.round.id })).status, 200);
  const restored = await f.scene();
  assert.deepEqual(restored.objects, moved.objects);
  const valid = await f.open(f.owner, stickyFont);
  await commit(valid.client, command(current, { ...restored, draftScope: valid.snapshot.draftScope }, format), restored.revision);
});

test('sticky family admits 200 imported notes with long identifiers and rejects an over-limit selection', async t => {
  const objects = Array.from({ length: 200 }, (_, index) => note('Note', {
    id: 'legacy-note-' + 'n'.repeat(90) + index.toString().padStart(3, '0'), x: index * 140,
  }));
  const f = await fixture(t, objects);
  const writer = await f.open(f.owner, stickyFont), before = await f.scene();
  const command = stickyFontCommand(before, before.objects, new Map(), 'mono');
  await commit(writer.client, command, before.revision);
  const styled = await f.scene();
  assert.equal(styled.revision, before.revision + 200);
  await commit(writer.client, reverseStickyFont(styled, command), styled.revision);
  assert.equal((await f.scene()).revision, before.revision + 400);
  const extra = stickyFontCommand(before, [...objects, objects[0]], new Map(), 'mono');
  await reject(writer.client, extra, 'invalid_request');
});

for (const variable of ['CANEVIF_MIND_MAP_STYLE_PREVIOUS_55', 'CANEVIF_MIND_MAP_STYLE_PREVIOUS_B101', 'CANEVIF_MIND_MAP_STYLE_PREVIOUS_2C']) {
  test('sticky collective family remains readable and rejects reuse as individual edits across the exact prior server ' + variable, {
    timeout: 20_000, skip: !process.env[variable],
  }, async t => {
    const predecessor = await historicalFactory(process.env[variable]);
    const a = note('A'), b = note('B', { x: 120 });
    const f = await fixture(t, [a, b], [], predecessor);
    const legacy = await f.open(f.owner, stickyFont);
    assert.equal(legacy.snapshot.stickyRichFontBatches, undefined);
    await f.restart();
    const writer = await f.open(f.owner, stickyFont), before = await f.scene();
    const batch = stickyFontCommand(before, before.objects, new Map(), 'mono');
    await commit(writer.client, batch, before.revision);
    const styled = await f.scene();
    await f.restart(predecessor);
    const old = await f.open(f.owner, stickyFont);
    assert.equal(old.snapshot.stickyRichFontBatches, undefined);
    assert.ok(old.snapshot.textFormats.every(entry => entry.format.label.defaults.family === 'mono'));
    assert.equal(old.snapshot.textFormats.length, 2);
    old.client.send(batch);
    assert.equal((await old.client.next(message => message.type === 'error')).code, 'invalid_request');
    const item = batch.stickyRichFont.items[0];
    const reused = { ...batch.operations[0], observedRevision: before.revision, expectedText: item.text,
      expectedTextFormat: item.before, textFormat: item.after };
    old.client.send({ type: 'op-rich-text', draftScope: old.snapshot.draftScope, op: reused });
    assert.equal((await old.client.next(message => message.opId === reused.id)).code, 'operation_id_conflict');
    const changed = { id: randomUUID(), kind: 'update', objectId: b.id, observedRevision: styled.revision,
      expectedText: b.text, expectedTextFormat: withMindMapFamily(b.text, null, 'mono'), patch: {},
      textFormat: withMindMapFamily(b.text, null, 'serif') };
    old.client.send({ type: 'op-rich-text', draftScope: old.snapshot.draftScope, op: changed });
    assert.equal((await old.client.next(message => message.op?.id === changed.id || message.opId === changed.id)).type, 'op');
    await f.restart();
    const current = await f.open(f.owner, stickyFont);
    await replay(current.client, batch, before.revision);
    const beforeUndo = await f.scene();
    await reject(current.client, reverseStickyFont(beforeUndo, batch), 'rich_text_changed');
    assert.deepEqual(await f.scene(), beforeUndo);
  });
}

const priorFontServer = process.env.CANEVIF_STICKY_RICH_FONT_PREVIOUS;
test('pre-existing mind-map family receipts stay replayable without granting the old server the sticky family envelope', {
  timeout: 20_000, skip: !priorFontServer,
}, async t => {
  const previous = await historicalFactory(priorFontServer);
  const root = node('Carte'), child = node('Piste', { x: 120, mindMapParentId: root.id });
  const a = note('A', { y: 180 }), b = note('B', { x: 120, y: 180 });
  const f = await fixture(t, [root, child, a, b], [], previous);
  const old = await f.open(f.owner, richFont), before = await f.scene();
  assert.equal(old.snapshot.mindMapRichFontBatches, true);
  assert.equal(old.snapshot.stickyRichFontBatches, undefined);
  const original = fontCommand(before, [root, child], new Map(), 'mono');
  await commit(old.client, original, before.revision);
  await f.restart();
  const both = [...richFont, ['stickyRichFontBatches', '1']];
  const current = await f.open(f.owner, both);
  assert.equal(current.snapshot.mindMapRichFontBatches, true);
  assert.equal(current.snapshot.stickyRichFontBatches, true);
  await replay(current.client, original, before.revision);
  const styled = await f.scene();
  await commit(current.client, reverseFont(styled, original), styled.revision);
  const undone = await f.scene();
  const sticky = stickyFontCommand(undone, [a, b], new Map(), 'serif');
  await reject(current.client, { ...sticky, id: randomUUID(), type: mindMapRichFontBatchType }, 'invalid_request');
  await commit(current.client, sticky, undone.revision);
  await f.restart(previous);
  const fallback = await f.open(f.owner, both);
  assert.equal(fallback.snapshot.stickyRichFontBatches, undefined);
  assert.equal(fallback.snapshot.mindMapRichFontBatches, true);
  assert.deepEqual(fallback.snapshot.textFormats.map(entry => entry.format.label.defaults.family), ['serif', 'serif']);
  fallback.client.send(sticky);
  assert.equal((await fallback.client.next(message => message.type === 'error')).code, 'invalid_request');
  await replay(fallback.client, original, before.revision);
});

test('one family formats autonomous text and simple shapes, retaining rich marks, empty defaults and each object geometry', async t => {
  const paragraph = label('text', 'Piste\nSuite', { fontSize: 24, textAlign: 'left', textColor: '#111111', linkUrl: 'https://example.test/paragraph' });
  const rectangle = label('rect', 'Libellé', { x: 120, w: 180, h: 80, shape: 'rounded-rectangle', rotation: 17, rotationActive: true, stroke: '#123456' });
  const empty = label('ellipse', '', { x: 360, w: 90, h: 90, fill: '#bde9e1' });
  const paragraphFormat = { version: 1, label: { basis: paragraph.text, defaults: { underline: true },
    runs: [{ start: 0, end: 5, family: 'serif', bold: true, link: 'https://example.test/guide' },
      { start: 6, end: 11, italic: true, color: '#123456' }],
    list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 6, kind: 'ordered', depth: 1 }] } };
  const shapeFormat = { version: 1, label: { basis: rectangle.text, defaults: { family: 'serif' }, runs: [{ start: 0, end: 3, italic: true }] } };
  const original = [{ objectId: paragraph.id, format: paragraphFormat }, { objectId: rectangle.id, format: shapeFormat }];
  const f = await fixture(t, [paragraph, rectangle, empty], original);
  const writer = await f.open(f.owner, objectFont), legacy = await f.open(f.reader, []);
  const textReader = await f.open(f.reader, richRead), shapeReader = await f.open(f.reader, richShape);
  const noCapability = await f.open(f.editor, [...richFont, ['stickyRichFontBatches', '1']]);
  assert.equal(writer.snapshot.objectRichFontBatches, true);
  assert.equal(noCapability.snapshot.objectRichFontBatches, undefined);
  assert.equal((await f.open(f.owner, [...richRead, ['objectRichFontBatches', '1']])).snapshot.objectRichFontBatches, undefined);
  const before = await f.scene();
  const formats = new Map(original.map(({ objectId, format }) => [objectId, format]));
  const batch = objectFontCommand(before, before.objects, formats, 'mono');
  await reject(noCapability.client, { ...batch, draftScope: noCapability.snapshot.draftScope }, 'invalid_request');
  const readOnly = await f.open(f.reader, objectFont);
  await reject(readOnly.client, batch, 'write_scope_changed');
  await commit(writer.client, batch, before.revision);
  for (const [index, item] of batch.objectRichFont.items.entries()) {
    const op = batch.operations[index];
    for (const target of [writer, shapeReader]) {
      assert.deepEqual((await target.client.next(message => message.op?.id === op.id)).textFormat, item.after);
    }
    assert.equal((await legacy.client.next(message => message.op?.id === op.id)).textFormat, undefined);
    assert.deepEqual((await textReader.client.next(message => message.op?.id === op.id)).textFormat,
      item.labelType === 'text' ? item.after : undefined);
  }
  const styled = await f.scene();
  assert.deepEqual(styled.objects, before.objects);
  const archive = async () => (await f.call(f.owner, f.path + '/native-archive')).data.textFormats;
  assert.deepEqual((await archive()).map(entry => entry.format.label.defaults.family).sort(), ['mono', 'mono', 'mono']);
  const richParagraph = (await archive()).find(entry => entry.objectId === paragraph.id).format;
  assert.deepEqual(richParagraph.label.runs, [{ start: 0, end: 5, bold: true, link: 'https://example.test/guide' },
    { start: 6, end: 11, italic: true, color: '#123456' }]);
  assert.deepEqual(richParagraph.label.list, paragraphFormat.label.list);
  const undo = reverseObjectFont(styled, batch);
  await commit(writer.client, undo, styled.revision);
  const byId = (a, b) => a.objectId.localeCompare(b.objectId);
  assert.deepEqual((await archive()).sort(byId), original.toSorted(byId));
  const undone = await f.scene();
  const redo = reverseObjectFont(undone, undo);
  await commit(writer.client, redo, undone.revision);
  assert.deepEqual((await f.scene()).objects, before.objects);
  const typed = { id: randomUUID(), kind: 'update', objectId: empty.id, observedRevision: undone.revision + 3,
    expectedText: '', expectedTextFormat: withMindMapFamily('', null, 'mono'), patch: { text: 'Nouveau' },
    textFormat: withMindMapFamily('Nouveau', null, 'mono') };
  writer.client.send({ type: 'op-rich-text', draftScope: writer.snapshot.draftScope, op: typed });
  assert.equal((await writer.client.next(message => message.op?.id === typed.id || message.opId === typed.id)).type, 'op');
  const typedScene = await f.scene();
  await reject(writer.client, reverseObjectFont(typedScene, redo), 'rich_text_changed');
  assert.deepEqual(await f.scene(), typedScene);
});

test('object family rejects wrong type or geometry witnesses, incomplete groups, concurrent text formats and private workshops', async t => {
  const text = label('text', 'Paragraphe'), shape = label('rect', 'Forme', { x: 120, shape: 'rectangle' });
  const locked = label('ellipse', 'Verrou', { x: 320, locked: true });
  const groupId = randomUUID(), grouped = label('text', 'Groupe', { x: 460, groupId }), other = label('rect', 'Pair', { x: 620, groupId });
  const mapNode = node('Carte', { x: 810 });
  const f = await fixture(t, [text, shape, locked, grouped, other, mapNode]);
  const writer = await f.open(f.owner, objectFont), peer = await f.open(f.editor, richShape);
  const before = await f.scene(), command = (objects = [text, shape], scene = before, formats = new Map()) => objectFontCommand(scene, objects, formats, 'mono');
  await reject(writer.client, command([text, locked]), 'object_locked');
  await reject(writer.client, command([text, grouped]), 'frame_layout_changed');
  await reject(writer.client, command([text, mapNode]), 'frame_layout_changed');
  const falseType = command();
  falseType.objectRichFont.items[1].labelType = 'ellipse';
  await reject(writer.client, falseType, 'frame_layout_changed');
  const falseRotation = command();
  falseRotation.objectRichFont.items[1].rotation = 12;
  await reject(writer.client, falseRotation, 'frame_layout_changed');
  const falseMark = command();
  falseMark.objectRichFont.items[1].after.label.defaults.bold = true;
  await reject(writer.client, falseMark, 'invalid_request');
  const staleShape = command();
  assert.equal((await single(peer.client, peer.snapshot.draftScope, update(shape.id, { shape: 'triangle' }))).type, 'op');
  const reshaped = await f.scene();
  await reject(writer.client, staleShape, 'frame_layout_changed');
  const current = reshaped.objects.filter(object => object.id === text.id || object.id === shape.id);
  const staleFormat = command(current, reshaped);
  const individual = { id: randomUUID(), kind: 'update', objectId: text.id, observedRevision: reshaped.revision,
    expectedText: text.text, expectedTextFormat: null, patch: {}, textFormat: withMindMapFamily(text.text, null, 'serif') };
  peer.client.send({ type: 'op-rich-text', draftScope: peer.snapshot.draftScope, op: individual });
  assert.equal((await peer.client.next(message => message.op?.id === individual.id || message.opId === individual.id)).type, 'op');
  const changed = await f.scene();
  await reject(writer.client, staleFormat, 'rich_text_changed');
  assert.deepEqual(await f.scene(), changed);
  const format = new Map([[text.id, individual.textFormat]]);
  const round = await f.call(f.owner, f.path + '/private-workshop', 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(round.status, 200);
  const observingPrivate = await f.open(f.owner, objectFont);
  await reject(observingPrivate.client, command(current, { ...changed, draftScope: observingPrivate.snapshot.draftScope }, format), 'object_rich_font_unavailable');
  assert.equal((await f.call(f.owner, f.path + '/private-workshop', 'POST', { action: 'close', roundId: round.data.round.id })).status, 200);
  const final = await f.scene(), valid = await f.open(f.owner, objectFont);
  await commit(valid.client, command(current, { ...final, draftScope: valid.snapshot.draftScope }, format), final.revision);
});

test('an object family batch admits 200 imported text and shape labels with long identifiers', async t => {
  const objects = Array.from({ length: 200 }, (_, index) => label(index % 2 ? 'text' : 'rect', 'Libellé', {
    id: 'legacy-label-' + 'n'.repeat(90) + index.toString().padStart(3, '0'), x: index * 160,
  }));
  const f = await fixture(t, objects);
  const writer = await f.open(f.owner, objectFont), before = await f.scene();
  const command = objectFontCommand(before, before.objects, new Map(), 'mono');
  await commit(writer.client, command, before.revision);
  const styled = await f.scene();
  assert.deepEqual(styled.objects, before.objects);
  await commit(writer.client, reverseObjectFont(styled, command), styled.revision);
  assert.equal((await f.scene()).revision, before.revision + 400);
});

const priorObjectFontServer = process.env.CANEVIF_OBJECT_RICH_FONT_PREVIOUS;
test('the exact prior 2c14539 server reads newly formatted text and shapes while refusing the unfamiliar group command', {
  timeout: 20_000, skip: !priorObjectFontServer,
}, async t => {
  const previous = await historicalFactory(priorObjectFontServer);
  const text = label('text', 'Texte'), shape = label('ellipse', 'Forme', { x: 120, w: 90, h: 90 });
  const f = await fixture(t, [text, shape], [], previous);
  const old = await f.open(f.owner, objectFont);
  assert.equal(old.snapshot.objectRichFontBatches, undefined);
  await f.restart();
  const writer = await f.open(f.owner, objectFont), before = await f.scene();
  const command = objectFontCommand(before, before.objects, new Map(), 'mono');
  await commit(writer.client, command, before.revision);
  const styled = await f.scene();
  await f.restart(previous);
  const fallback = await f.open(f.owner, objectFont);
  assert.equal(fallback.snapshot.objectRichFontBatches, undefined);
  assert.equal(fallback.snapshot.textFormats.length, 2);
  assert.ok(fallback.snapshot.textFormats.every(entry => entry.format.label.defaults.family === 'mono'));
  fallback.client.send(command);
  assert.equal((await fallback.client.next(message => message.type === 'error')).code, 'invalid_request');
  const item = command.objectRichFont.items[0];
  const reused = { ...command.operations[0], observedRevision: before.revision, expectedText: item.text,
    expectedTextFormat: item.before, textFormat: item.after };
  fallback.client.send({ type: 'op-rich-text', draftScope: fallback.snapshot.draftScope, op: reused });
  assert.equal((await fallback.client.next(message => message.opId === reused.id)).code, 'operation_id_conflict');
  await f.restart();
  const current = await f.open(f.owner, objectFont);
  await replay(current.client, command, before.revision);
  await commit(current.client, reverseObjectFont(styled, command), styled.revision);
  assert.deepEqual((await f.scene()).objects, before.objects);
});

test('collective font CAS rejects unrelated format changes, malformed pairs and changed node geometry', async t => {
  const root = node('Carte');
  const child = node('Piste', { x: 120, mindMapParentId: root.id });
  const f = await fixture(t, [root, child]);
  const writer = await f.open(f.owner, richFont), peer = await f.open(f.editor, richShape);
  const before = await f.scene();
  const make = () => fontCommand(before, before.objects, new Map(), 'mono');
  const invalid = make();
  invalid.mindMapRichFont.items[1].after.label.defaults.underline = true;
  await reject(writer.client, invalid, 'invalid_request');
  const stale = make();
  const individual = { id: randomUUID(), kind: 'update', objectId: child.id, observedRevision: before.revision,
    expectedText: child.text, expectedTextFormat: null, patch: {}, textFormat: withMindMapFamily(child.text, null, 'serif') };
  peer.client.send({ type: 'op-rich-text', draftScope: peer.snapshot.draftScope, op: individual });
  assert.equal((await peer.client.next(message => message.op?.id === individual.id || message.opId === individual.id)).type, 'op');
  const edited = await f.scene();
  await reject(writer.client, stale, 'rich_text_changed');
  assert.deepEqual(await f.scene(), edited);
  const geometryStale = fontCommand(edited, edited.objects, new Map([[child.id, individual.textFormat]]), 'mono');
  assert.equal((await single(peer.client, peer.snapshot.draftScope, update(child.id, { x: child.x + 5 }))).type, 'op');
  const moved = await f.scene();
  await reject(writer.client, geometryStale, 'frame_layout_changed');
  assert.deepEqual(await f.scene(), moved);
  const locked = fontCommand(moved, moved.objects, new Map([[child.id, individual.textFormat]]), 'mono');
  assert.equal((await single(peer.client, peer.snapshot.draftScope, update(child.id, { locked: true }))).type, 'op');
  await reject(writer.client, locked, 'object_locked');
});

test('collective font admits 200 imported nodes and bounds the complete reversible command', { timeout: 20_000 }, async t => {
  const root = node('Carte', { id: 'm'.repeat(128), groupId: 'g'.repeat(128) });
  const objects = [root, ...Array.from({ length: 199 }, (_, index) => node(`Piste ${index} ${'a'.repeat(130)}`, {
    id: `${'n'.repeat(125)}${index.toString().padStart(3, '0')}`, groupId: root.groupId, mindMapParentId: root.id, x: (index + 1) * 180,
  }))];
  const f = await fixture(t, objects);
  const { client } = await f.open(f.owner, richFont);
  const before = await f.scene();
  const batch = fontCommand(before, before.objects, new Map(), 'mono');
  assert.ok(Buffer.byteLength(JSON.stringify(batch)) > atomicUpdateMessageLimit);
  assert.ok(Buffer.byteLength(JSON.stringify(batch)) <= 512 * 1024);
  const oversized = fontCommand(before, before.objects.map(object => ({ ...object, text: 'a'.repeat(1500) })), new Map(), 'mono');
  assert.ok(Buffer.byteLength(JSON.stringify(oversized)) > 512 * 1024);
  assert.ok(Buffer.byteLength(JSON.stringify(oversized)) <= 1024 * 1024);
  await reject(client, oversized, 'invalid_request');
  assert.deepEqual(await f.scene(), before);
  await commit(client, batch, before.revision);
  const styled = await f.scene();
  assert.equal(styled.revision, before.revision + 200);
  assert.deepEqual(styled.objects, before.objects);
  await commit(client, reverseFont(styled, batch), styled.revision);
  const restored = await f.scene();
  assert.equal(restored.revision, styled.revision + 200);
  assert.deepEqual(restored.objects, before.objects);
});

for (const variable of ['CANEVIF_MIND_MAP_STYLE_PREVIOUS_55', 'CANEVIF_MIND_MAP_STYLE_PREVIOUS_B101']) {
  test(`mind-map style preserves exact values and receipts across rolling downgrade via ${variable}`, {
    timeout: 20_000, skip: !process.env[variable],
  }, async t => {
    const predecessor = await historicalFactory(process.env[variable]);
    const root = node('Racine');
    const child = node('Piste', { x: 120, mindMapParentId: root.id, textColor: '#112233' });
    const f = await fixture(t, [root, child], [], predecessor);
    assert.equal((await f.open()).snapshot.mindMapStyleBatches, undefined);
    await f.restart();
    const { client, snapshot } = await f.open();
    assert.equal(snapshot.mindMapStyleBatches, true);
    const before = await f.scene();
    const batch = command(before, 'textColor', [[root, '#654321'], [child, '#654321']]);
    await commit(client, batch, before.revision);
    const styled = await f.scene();
    const undo = command(styled, 'textColor', styled.objects.map((object, index) => [object, before.objects[index].textColor ?? null]));
    await commit(client, undo, styled.revision);
    const restored = await f.scene();
    await f.restart(predecessor);
    const historical = await f.open();
    assert.equal(historical.snapshot.mindMapStyleBatches, undefined);
    assert.deepEqual(historical.snapshot.objects, before.objects);
    await reject(historical.client, batch, 'invalid_request');
    const { expectedFrameLayout, ...reused } = batch.operations[0];
    assert.equal((await single(historical.client, historical.snapshot.draftScope, reused)).code, 'operation_id_conflict');
    const edit = await single(historical.client, historical.snapshot.draftScope, update(child.id, { fill: '#123456' }));
    assert.equal(edit.type, 'op');
    assert.equal(edit.revision, restored.revision + 1);
    const olderEdit = await f.scene();
    await f.restart();
    const current = await f.open();
    await replay(current.client, batch, before.revision);
    await replay(current.client, undo, styled.revision);
    assert.deepEqual(await f.scene(), olderEdit);
  });
  test(`collective family survives rolling downgrade with rich-aware prior clients via ${variable}`, {
    timeout: 20_000, skip: !process.env[variable],
  }, async t => {
    const predecessor = await historicalFactory(process.env[variable]);
    const root = node('Carte');
    const child = node('Piste', { x: 120, mindMapParentId: root.id });
    const f = await fixture(t, [root, child], [], predecessor);
    const legacy = await f.open(f.owner, richFont);
    assert.equal(legacy.snapshot.mindMapRichFontBatches, undefined);
    await f.restart();
    const writer = await f.open(f.owner, richFont);
    const before = await f.scene();
    const batch = fontCommand(before, before.objects, new Map(), 'mono');
    await commit(writer.client, batch, before.revision);
    const styled = await f.scene();
    await f.restart(predecessor);
    const old = await f.open(f.owner, richFont);
    assert.equal(old.snapshot.mindMapRichFontBatches, undefined);
    assert.equal(old.snapshot.textFormats.length, 2);
    assert.ok(old.snapshot.textFormats.every(entry => entry.format.label.defaults.family === 'mono'));
    old.client.send(batch);
    assert.equal((await old.client.next(message => message.type === 'error')).code, 'invalid_request');
    const item = batch.mindMapRichFont.items[0];
    const reused = { ...batch.operations[0], observedRevision: before.revision, expectedText: item.text,
      expectedTextFormat: item.before, textFormat: item.after };
    old.client.send({ type: 'op-rich-text', draftScope: old.snapshot.draftScope, op: reused });
    assert.equal((await old.client.next(message => message.opId === reused.id)).code, 'operation_id_conflict');
    const edit = { id: randomUUID(), kind: 'update', objectId: child.id, observedRevision: styled.revision,
      expectedText: child.text, expectedTextFormat: withMindMapFamily(child.text, null, 'mono'), patch: {},
      textFormat: withMindMapFamily(child.text, null, 'serif') };
    old.client.send({ type: 'op-rich-text', draftScope: old.snapshot.draftScope, op: edit });
    assert.equal((await old.client.next(message => message.op?.id === edit.id || message.opId === edit.id)).type, 'op');
    await f.restart();
    const current = await f.open(f.owner, richFont);
    await replay(current.client, batch, before.revision);
    assert.equal(current.snapshot.textFormats.find(entry => entry.objectId === child.id).format.label.defaults.family, 'serif');
    assert.equal(current.snapshot.textFormats.find(entry => entry.objectId === root.id).format.label.defaults.family, 'mono');
    const beforeUndo = await f.scene();
    await reject(current.client, reverseFont(beforeUndo, batch), 'rich_text_changed');
    assert.deepEqual(await f.scene(), beforeUndo);
  });
}

test('le style de tout le texte change sur des textes et post-it mêlés, sans toucher liens ni listes', async t => {
  const link = 'https://example.test/guide';
  const text = label('text', 'Un mot'), sticky = note('Idée', { x: 200 });
  const format = { version: 1, label: { basis: text.text, runs: [{ start: 0, end: 2, bold: true, link }], list: [{ start: 0, kind: 'bullet', depth: 1 }] } };
  const f = await fixture(t, [text, sticky], [{ objectId: text.id, format }]);
  const writer = await f.open(f.owner, objectFont);
  assert.equal(writer.snapshot.richMarkBatches, true);
  const before = await f.scene();
  const command = (after, { marks = true, only } = {}) => {
    const objects = before.objects.filter(({ id }) => !only || id === only);
    const batch = objectFontCommand(before, objects, new Map([[text.id, format]]), 'mono');
    for (const item of batch.objectRichFont.items) item.after = after[item.objectId];
    return { ...batch, objectRichFont: { ...batch.objectRichFont, ...(marks && { marks }) } };
  };
  const plain = { version: 1, label: { basis: text.text, runs: [{ start: 0, end: 2, link }], list: format.label.list } };
  const bold = { version: 1, label: { basis: sticky.text, runs: [{ start: 0, end: 4, bold: true }] } };
  await reject(writer.client, command({ [text.id]: plain, [sticky.id]: bold }, { marks: false }), 'invalid_request');
  const { list, ...unlisted } = plain.label;
  await reject(writer.client, command({ [text.id]: { version: 1, label: unlisted }, [sticky.id]: bold }), 'invalid_request');
  const unlinked = { version: 1, label: { basis: text.text, list } };
  await reject(writer.client, command({ [text.id]: unlinked, [sticky.id]: bold }), 'invalid_request');
  await reject(writer.client, { ...command({ [text.id]: plain, [sticky.id]: bold }), type: stickyRichFontBatchType }, 'invalid_request');
  await commit(writer.client, command({ [text.id]: plain, [sticky.id]: bold }), before.revision);
  const formats = new Map((await f.call(f.owner, f.path + '/native-archive')).data.textFormats.map(entry => [entry.objectId, entry.format]));
  assert.deepEqual([formats.get(text.id), formats.get(sticky.id)], [plain, bold]);
});
