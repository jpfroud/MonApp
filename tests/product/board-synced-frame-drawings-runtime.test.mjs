import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';


import { connectionGeometry } from '../../src/connection-line.ts';
import { framePreviewDrawing, previousSyncedFrameProjection, readSyncedFrameIdRanks, readSyncedFrameSketches,
  readSyncedFrameTableFormats, readSyncedTableCellFormats } from '../../src/synced-frame-preview.ts';
import { attachSyncedCopyTextFormats, attachSyncedFrameSketches, attachSyncedFrameTableFormats, attachSyncedScalarSketches, attachSyncedScalarTableFormats,
  syncedFrameLimits } from '../../server/board-synced-copies.mjs';
import { serializeTableText } from '../../server/table-text.mjs';

const boardPath = board => `/api/boards/${board.id}`;
const copiesPath = board => `${boardPath(board)}/synced-copies`;
const variantTag = /^"linked-[a-f0-9]{64}"$/u;

function shape(type, text, fields = {}) {
  return { id: randomUUID(), type, text, x: 150, y: 230, w: 60, h: 40, ...fields };
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  let app, replica;
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally {
      try { await Promise.all([app?.close(), replica?.close()]); }
      finally { await database.close(); }
    }
  });
  app = await startServer(database.path, { staticDir: null, secureCookies: false });
  async function openReplica() {
    replica = await startServer(database.path, { staticDir: null, secureCookies: false });
  }

  async function call(actor, path, { method = 'GET', body, frames, rich, relations, tag, status = 200, code, manual = false, pin = true, onReplica = false } = {}) {
    const server = onReplica ? replica : app;
    const response = await fetch(server.url + path, {
      method, redirect: manual ? 'manual' : 'follow', signal: AbortSignal.timeout(5_000), headers: {
        'X-Canevif-Language': 'fr', Cookie: actor.cookie, ...(pin && { 'X-Canevif-Account': actor.id }),
        ...(method !== 'GET' && { Origin: server.url }), ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(frames && { 'X-Canevif-Projection': 'compact', 'X-Canevif-Frame-Projection': frames }),
        ...(rich && { 'X-Canevif-Synced-Text-Formats': '1' }),
        ...(relations && { 'X-Canevif-Table-Relations': '1' }),
        ...(tag && { 'If-None-Match': tag }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const raw = await response.text();
    const data = raw ? JSON.parse(raw) : undefined;
    assert.equal(response.status, status, `${method} ${path} ${data?.code ?? ''}`);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    if (code) assert.equal(data.code, code);
    return { data, bytes: Buffer.byteLength(raw), tag: response.headers.get('ETag'), vary: response.headers.get('Vary'),
      location: response.headers.get('Location'), referrerPolicy: response.headers.get('Referrer-Policy') };
  }

  async function importBoard(owner, name, objects) {
    const { data } = await call(owner, '/api/boards/import', { method: 'POST', status: 201, body: { name, objects } });
    return data.board;
  }

  async function connect(actor, board, query = []) {
    const live = connectBoard(app.url, board.id, actor.cookie, query);
    sockets.push(live);
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    return { live, snapshot };
  }

  const share = (owner, reader, board) => call(owner, `${boardPath(board)}/share`, { method: 'POST', body: { email: reader.email, role: 'viewer' } });
  const revoke = (owner, reader, board) => call(owner, `${boardPath(board)}/share?email=${encodeURIComponent(reader.email)}`, { method: 'DELETE' });
  return { call, importBoard, connect, share, revoke, openReplica, databasePath: database.path, actor: name => account(app.url, name) };
}

async function update({ live, snapshot }, object, patch) {
  assert.ok(snapshot.draftScope);
  const op = { id: randomUUID(), kind: 'update', objectId: object.id, patch };
  live.send({ type: 'op', draftScope: snapshot.draftScope, op });
  const result = await live.next(message => message.op?.id === op.id || message.opId === op.id);
  assert.equal(result.type, 'op', result.code);
  assert.deepEqual(result.op.patch, patch);
  return { ...object, ...patch };
}

function local(root, object, endpoints = {}) {
  const { id, frameParentId, groupId, linkUrl, fromId, toId, layer, ...appearance } = object;
  return { ...appearance, x: appearance.x - root.x, y: appearance.y - root.y, ...endpoints };
}

test('frame projection V5 only delivers sketches of visible descendant notes', async t => {
  const f = await fixture(t);
  const [owner, reader, targetOnly] = await Promise.all(['Origine Croquis', 'Lecture Croquis', 'Destination Croquis'].map(f.actor));
  const root = shape('frame', 'Zone à croquis', { x: 100, y: 200, w: 300, h: 240 });
  const strokes = [[[25, 30], [930, 910]], [[360, 240]]];
  const inside = shape('sticky', 'Note incluse', { frameParentId: root.id, stickySketch: strokes });
  const outside = shape('sticky', 'Note extérieure', { x: 450, frameParentId: root.id, stickySketch: [[[999, 989]]] });
  const free = shape('sticky', 'Note libre', { stickySketch: [[[998, 987]]] });
  const source = await f.importBoard(owner, 'Source des croquis', [root, inside, outside, free]);
  const target = await f.importBoard(owner, 'Copies des croquis', []);
  await Promise.all([f.share(owner, reader, source), f.share(owner, reader, target), f.share(owner, targetOnly, target)]);
  const { data: { draftScope } } = await f.call(owner, boardPath(target));
  for (const object of [root, inside]) {
    await f.call(owner, copiesPath(target), { method: 'POST', status: 201,
      body: { id: randomUUID(), sourceBoardId: source.id, sourceObjectId: object.id, draftScope, x: 60, y: 40 } });
  }
  const read = (actor, frames, options) => f.call(actor, copiesPath(target), { frames, ...options });
  const historical = await read(reader, '4');
  const current = await read(reader, '5', { tag: historical.tag });
  assert.notEqual(current.tag, historical.tag);
  assert.equal((await read(reader, '5', { tag: current.tag, status: 304 })).tag, current.tag);
  assert.ok(current.data.materials.every(material => !Object.hasOwn(material.content, 'stickySketch')));
  const preview = current.data.materials.find(material => material.content.type === 'frame').content.framePreview;
  assert.deepEqual(preview.objects, [{ type: 'sticky', text: inside.text, x: 50, y: 30, w: 60, h: 40 }]);
  assert.deepEqual(preview.stickySketches, [{ index: 0, strokes }]);
  assert.deepEqual(framePreviewDrawing(preview).objects[0].stickySketch, strokes);
  const { stickySketches, ...oldPreview } = preview;
  assert.deepEqual(historical.data.materials.find(material => material.content.type === 'frame').content.framePreview, oldPreview);
  assert.deepEqual((await read(targetOnly, '5')).data.materials, []);

  const { live, snapshot } = await f.connect(owner, source);
  const op = { id: randomUUID(), kind: 'update', objectId: inside.id, patch: { stickySketch: null },
    expectedFrameLayout: { x: inside.x, y: inside.y, parentId: root.id, stickySketch: { observedRevision: snapshot.revision, strokes } } };
  live.send({ type: 'op', draftScope: snapshot.draftScope, op });
  const removal = await live.next(message => message.op?.id === op.id || message.opId === op.id);
  assert.equal(removal.type, 'op', removal.code);
  const cleared = await read(reader, '5', { tag: current.tag });
  assert.notEqual(cleared.tag, current.tag);
  assert.deepEqual(cleared.data.materials.find(material => material.content.type === 'frame').content.framePreview, oldPreview);

  await f.revoke(owner, reader, source);
  assert.deepEqual((await read(reader, '5', { tag: cleared.tag })).data.materials, []);
});

test('projection V8 grants a direct note sketch only while the live original remains readable', async t => {
  const f = await fixture(t);
  const [owner, reader, targetOnly] = await Promise.all(['Origine V8', 'Lecture V8', 'Destination V8'].map(f.actor));
  const strokes = [[[25, 30], [930, 910]], [[360, 240]]];
  const updated = [[[12, 1000], [999, 13]]];
  const note = shape('sticky', 'Note liée', { stickySketch: strokes, tags: ['interne'], linkUrl: 'https://example.test/prive' });
  const source = await f.importBoard(owner, 'Source des croquis directs', [note]);
  const target = await f.importBoard(owner, 'Copies des croquis directs', []);
  await Promise.all([f.share(owner, reader, source), f.share(owner, reader, target), f.share(owner, targetOnly, target)]);
  const { data: { draftScope } } = await f.call(owner, boardPath(target));
  const ids = [randomUUID(), randomUUID()];
  for (const [index, id] of ids.entries()) {
    await f.call(owner, copiesPath(target), { method: 'POST', status: 201,
      body: { id, sourceBoardId: source.id, sourceObjectId: note.id, draftScope, x: 60 + index * 90, y: 40 } });
  }
  const read = (actor, frames, options) => f.call(actor, copiesPath(target), { frames, ...options });
  const v7 = await read(reader, '7');
  const v8 = await read(reader, '8', { tag: v7.tag });
  const base = { type: 'sticky', text: note.text };
  const original = { boardId: source.id, objectId: note.id };
  const material = content => [{ source: original, content }];
  const copies = ids.map(id => ({ id, material: 0 }));
  assert.notEqual(v8.tag, v7.tag);
  assert.deepEqual(v7.data, { copies, materials: material(base) });
  assert.deepEqual(v8.data, { copies, materials: material({ ...base, stickySketch: strokes }) });
  assert.equal((await read(reader, '8', { tag: v8.tag, status: 304 })).tag, v8.tag);
  const neutral = { copies: ids.map(id => ({ id })), materials: [] };
  assert.deepEqual((await read(targetOnly, '8', { tag: v8.tag })).data, neutral);

  const { live, snapshot } = await f.connect(owner, source);
  async function edit(before, patch, observedRevision) {
    const op = { id: randomUUID(), kind: 'update', objectId: note.id, patch: { stickySketch: patch },
      expectedFrameLayout: { x: note.x, y: note.y, parentId: null, stickySketch: { observedRevision, strokes: before } } };
    live.send({ type: 'op', draftScope: snapshot.draftScope, op });
    const commit = await live.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(commit.type, 'op', commit.code);
    return commit.revision;
  }
  const updatedRevision = await edit(strokes, updated, snapshot.revision);
  assert.equal((await read(reader, '7', { tag: v7.tag, status: 304 })).tag, v7.tag);
  const changed = await read(reader, '8', { tag: v8.tag });
  assert.notEqual(changed.tag, v8.tag);
  assert.deepEqual(changed.data, { copies, materials: material({ ...base, stickySketch: updated }) });
  await edit(updated, null, updatedRevision);
  const cleared = await read(reader, '8', { tag: changed.tag, rich: true });
  assert.deepEqual(cleared.data, { copies, materials: material(base) });
  const archive = await f.call(owner, `${boardPath(target)}/native-archive`);
  assert.equal(archive.data.objects.length, 2);
  assert.ok(archive.data.objects.every(object => object.text === 'Copie liée' && !Object.hasOwn(object, 'stickySketch')));

  await f.revoke(owner, reader, source);
  assert.deepEqual((await read(reader, '8', { tag: cleared.tag, rich: true })).data, neutral);
});

test('frame sketches use only bytes left after label styling and validate each projected note', () => {
  const [big, small, shapeId] = ['big', 'small', 'shape'];
  const objects = [{ type: 'sticky' }, { type: 'sticky' }, { type: 'rect' }];
  const nodes = [big, small, shapeId].map(id => ({ id, generation: 1 }));
  const preview = { objects };
  const frame = { nodes, preview, sketchIndices: [0, 1], bytes: syncedFrameLimits.perFrameBytes - 75 };
  const body = { content: { framePreview: preview } };
  const format = { version: 1, label: { basis: '' } };
  const totalFrameBytes = syncedFrameLimits.totalBytes - 75;
  const textFormatBudget = attachSyncedCopyTextFormats([{ body, frame, boardId: 'board' }], totalFrameBytes,
    (_boardId, id) => id === big ? format : null);
  assert.equal(textFormatBudget.omitted, false);
  assert.deepEqual(preview.textFormats, [{ index: 0, format }]);
  const smallEntry = { index: 1, strokes: [[[0, 0]]] };
  const smallBytes = Buffer.byteLength(`,"stickySketches":${JSON.stringify([smallEntry])}`);
  const readPayload = (_boardId, id) => JSON.stringify({ stickySketch: id === big ? [[[0, 0], [1000, 1000]]] : smallEntry.strokes });
  attachSyncedFrameSketches([{ boardId: 'board', frame }], textFormatBudget.room, readPayload);
  assert.equal(preview.stickySketches, undefined);
  assert.ok(textFormatBudget.room < smallBytes);
  const laterFrame = { ...frame, preview: { objects }, bytes: syncedFrameLimits.perFrameBytes - smallBytes };
  attachSyncedFrameSketches([{ boardId: 'board', frame: laterFrame }], smallBytes, readPayload);
  assert.deepEqual(laterFrame.preview.stickySketches, [smallEntry]);
  assert.deepEqual(readSyncedFrameSketches([smallEntry], objects), [smallEntry]);
  assert.equal(readSyncedFrameSketches([smallEntry, smallEntry], objects), undefined);
  assert.equal(readSyncedFrameSketches([{ ...smallEntry, index: 2 }], objects), undefined);
  assert.equal(readSyncedFrameSketches([{ ...smallEntry, strokes: [[[1001, 0]]] }], objects), undefined);
});

test('frame projections V6 through V9 negotiate cell formats and witness-only navigation with current grants', async t => {
  const f = await fixture(t);
  const [owner, reader, targetOnly] = await Promise.all(['Origine Grille', 'Lecture Grille', 'Destination Grille'].map(f.actor));
  const root = shape('frame', 'Zone à cellules', { x: 100, y: 200, w: 360, h: 270 });
  const basis = 'Préparer\nRelire';
  const rows = [['Ordre'], [basis]];
  const text = serializeTableText(rows);
  const table = shape('table', text, { frameParentId: root.id, w: 225, h: 135 });
  const outside = shape('table', text, { x: 600, frameParentId: root.id, w: 225, h: 135 });
  const source = await f.importBoard(owner, 'Source des cellules', [root, table, outside]);
  const target = await f.importBoard(owner, 'Copies des cellules', []);
  await Promise.all([f.share(owner, reader, source), f.share(owner, reader, target), f.share(owner, targetOnly, target)]);
  const { data: { draftScope } } = await f.call(owner, boardPath(target));
  for (const object of [root, table]) {
    await f.call(owner, copiesPath(target), { method: 'POST', status: 201,
      body: { id: randomUUID(), sourceBoardId: source.id, sourceObjectId: object.id, draftScope, x: 60, y: 40 } });
  }
  const read = (actor, options = {}) => f.call(actor, copiesPath(target), { frames: '6', rich: true, ...options });
  const frame = result => result.data.materials.find(material => material.content.type === 'frame').content.framePreview;
  const direct = result => result.data.materials.find(material => material.content.type === 'table').content;
  const initial = await read(reader);
  assert.equal(frame(initial).tableTextFormats, undefined);
  const { live, snapshot } = await f.connect(owner, source, [['account', owner.id], ['richText', '1'], ['richTextCells', '1'],
    ['richTextCellLists', '1'], ['richTextCellLinks', '1']]);
  const fields = [{ id: randomUUID(), kind: 'text' }];
  const rowLayout = { ids: [randomUUID()], edges: [] };
  const rowId = rowLayout.ids[0];
  const columnId = fields[0].id;
  const destination = 'https://example.test/fiche-confidentielle';
  const label = { basis, runs: [{ start: 0, end: 8, underline: true, color: '#921543' }],
    list: [{ start: 0, kind: 'ordered', depth: 1 }, { start: 9, kind: 'ordered', depth: 1 }] };
  const withLink = { version: 1, label: { ...label, runs: [{ ...label.runs[0], link: destination }] } };
  const fieldsPath = id => `${boardPath(source)}/table-fields/${id}`;
  const tableState = object => f.call(owner, fieldsPath(object.id), { relations: true }).then(result => result.data);
  const send = async (type, op) => {
    live.send({ type, draftScope: snapshot.draftScope, op });
    const result = await live.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(result.type, 'op', result.code);
    return result;
  };
  let observedRevision;
  for (const object of [table, outside]) {
    const attached = await send('op', { id: randomUUID(), kind: 'update', objectId: object.id, expectedText: text,
      expectedTableFields: await tableState(object), patch: { text, tableFields: fields, tableRowLayout: rowLayout } });
    const committed = await send('op-rich-cell', { id: randomUUID(), objectId: object.id, observedRevision: attached.revision,
      expectedTableFields: await tableState(object), rowId, columnId, expectedText: basis, expectedTextFormat: null, text: basis,
      textFormat: withLink,
    });
    observedRevision = committed.revision;
  }
  const current = await read(reader, { tag: initial.tag });
  assert.notEqual(current.tag, initial.tag);
  assert.equal((await read(reader, { tag: current.tag, status: 304 })).tag, current.tag);
  assert.equal(direct(current).tableTextFormats, undefined);
  const index = frame(current).objects.findIndex(item => item.type === 'table');
  const expected = [{ index, cells: [{ row: 1, column: 0, format: { version: 1, label } }] }];
  const { tableTextFormats, ...plainPreview } = frame(current);
  assert.deepEqual(tableTextFormats, expected);
  assert.deepEqual(readSyncedFrameTableFormats(expected, frame(current).objects), expected);
  const v7 = await read(reader, { frames: '7', tag: current.tag });
  assert.notEqual(v7.tag, current.tag);
  assert.equal((await read(reader, { frames: '7', tag: v7.tag, status: 304 })).tag, v7.tag);
  assert.deepEqual(frame(v7), frame(current));
  assert.deepEqual(direct(v7).tableTextFormats, expected[0].cells);
  assert.equal(direct(await read(reader, { frames: '7', rich: false })).tableTextFormats, undefined);
  for (const payload of [frame(v7), direct(v7)]) {
    for (const hidden of [destination, rowId, columnId, table.id, outside.id]) assert.equal(JSON.stringify(payload).includes(hidden), false);
  }
  const v8 = await read(reader, { frames: '8', tag: v7.tag });
  assert.notEqual(v8.tag, v7.tag);
  assert.deepEqual(v8.data, v7.data);
  const v9 = await read(reader, { frames: '9', tag: v8.tag });
  assert.notEqual(v9.tag, v8.tag);
  assert.equal((await read(reader, { frames: '9', tag: v9.tag, status: 304 })).tag, v9.tag);
  await f.openReplica();
  assert.equal((await read(reader, { frames: '9', onReplica: true, tag: v9.tag, status: 304 })).tag, v9.tag);
  assert.deepEqual(frame(v9).tableTextFormats, [{ index, cells: [{ row: 1, column: 0, format: withLink }] }]);
  assert.deepEqual(direct(v9).tableTextFormats, [{ row: 1, column: 0, format: withLink }]);
  assert.deepEqual(readSyncedFrameTableFormats(frame(v9).tableTextFormats, frame(v9).objects, true), frame(v9).tableTextFormats);
  assert.deepEqual(readSyncedTableCellFormats(direct(v9).tableTextFormats, text, true), direct(v9).tableTextFormats);
  for (const payload of [frame(v9), direct(v9)]) {
    for (const hidden of [rowId, columnId, table.id, outside.id]) assert.equal(JSON.stringify(payload).includes(hidden), false);
  }
  const copyFor = (result, type) => result.data.copies.find(copy => result.data.materials[copy.material]?.content.type === type).id;
  const redirect = (actor, result, type, extra = {}, status = 303, onReplica = false) => {
    const path = `${copiesPath(target)}/${copyFor(result, type)}?` + new URLSearchParams({ view: 'cell-link', account: actor.id,
      witness: result.tag, row: '1', column: '0', start: '0', end: '8', ...(type === 'frame' && { frame: String(index) }), ...extra });
    return f.call(actor, path, { status, manual: true, pin: false, onReplica });
  };
  for (const type of ['frame', 'table']) {
    const opened = await redirect(reader, v9, type);
    assert.equal(opened.location, destination);
    assert.equal(opened.referrerPolicy, 'no-referrer');
    assert.equal((await redirect(reader, v9, type, {}, 303, true)).location, destination);
    for (const extra of [{ row: '2' }, { column: '1' }, { end: '7' }, { witness: v7.tag }]) {
      assert.equal((await redirect(reader, v9, type, extra, 409)).location, null);
    }
    assert.equal((await redirect(reader, v9, type, { account: owner.id }, 403)).location, null);
    assert.equal((await redirect(targetOnly, v9, type, {}, 409)).location, null);
  }
  const v10 = await read(reader, { frames: '10', tag: v9.tag });
  assert.notEqual(v10.tag, v9.tag);
  assert.deepEqual(v10.data, v9.data);
  for (const type of ['frame', 'table']) for (const shown of [v10, v9]) assert.equal((await redirect(reader, shown, type)).location, destination);
  const historical = await read(reader, { frames: '5', tag: current.tag });
  const withoutRich = await read(reader, { rich: false, tag: current.tag });
  for (const unsupported of [historical, withoutRich]) {
    assert.notEqual(unsupported.tag, current.tag);
    assert.deepEqual(frame(unsupported), plainPreview);
  }
  assert.deepEqual((await read(targetOnly)).data.materials, []);
  assert.deepEqual((await read(targetOnly, { frames: '7' })).data.materials, []);
  const recolored = { ...label, runs: [{ ...label.runs[0], color: '#7624bb' }] };
  const recoloredCommit = await send('op-rich-cell', { id: randomUUID(), objectId: table.id, observedRevision, expectedTableFields: await tableState(table),
    rowId, columnId, expectedText: basis, expectedTextFormat: withLink, text: basis, textFormat: { version: 1, label: recolored } });
  const updated = await read(reader, { tag: current.tag });
  assert.notEqual(updated.tag, current.tag);
  assert.deepEqual(frame(updated).objects, frame(current).objects);
  assert.deepEqual(frame(updated).tableTextFormats[0].cells[0].format.label, recolored);
  const directUpdate = await read(reader, { frames: '7', tag: v7.tag });
  assert.notEqual(directUpdate.tag, v7.tag);
  assert.equal(direct(directUpdate).text, direct(v7).text);
  assert.deepEqual(direct(directUpdate).tableTextFormats[0].format.label, recolored);
  for (const type of ['frame', 'table']) for (const shown of [v10, v9]) assert.equal((await redirect(reader, shown, type, {}, 409)).location, null);
  await send('op-rich-cell', { id: randomUUID(), objectId: table.id, observedRevision: recoloredCommit.revision, expectedTableFields: await tableState(table),
    rowId, columnId, expectedText: basis, expectedTextFormat: { version: 1, label: recolored }, text: basis, textFormat: withLink });
  const restored = await read(reader, { frames: '9' });
  assert.equal((await redirect(reader, restored, 'table')).location, destination);
  const writer = await f.connect(owner, target);
  const remove = { id: randomUUID(), kind: 'delete', objectId: copyFor(restored, 'table') };
  writer.live.send({ type: 'op', draftScope: writer.snapshot.draftScope, op: remove });
  assert.equal((await writer.live.next(message => message.op?.id === remove.id)).type, 'op');
  assert.equal((await redirect(reader, restored, 'table', {}, 409)).location, null);
  const remaining = await read(reader, { frames: '9' });
  assert.equal((await redirect(reader, remaining, 'frame')).location, destination);
  await f.revoke(owner, reader, target);
  assert.equal((await redirect(reader, remaining, 'frame', {}, 404)).location, null);
  await f.share(owner, reader, target);
  const admitted = await read(reader, { frames: '9' });
  assert.equal((await redirect(reader, admitted, 'frame')).location, destination);
  await f.revoke(owner, reader, source);
  assert.equal((await redirect(reader, admitted, 'frame', {}, 409)).location, null);
  assert.equal((await redirect(reader, admitted, 'frame', {}, 409, true)).location, null);
  assert.deepEqual((await read(reader, { tag: updated.tag })).data.materials, []);
  assert.deepEqual((await read(reader, { frames: '7', tag: directUpdate.tag })).data.materials, []);
});

test('frame cells fit the remaining sketch budget and reject malformed positions and link metadata', () => {
  const basis = 'Préparer';
  const text = serializeTableText([['Objectif'], [basis]]);
  const format = { version: 1, label: { basis, runs: [{ start: 0, end: basis.length, bold: true }] } };
  const cells = [{ row: 1, column: 0, format }];
  const objects = [{ type: 'sticky' }, { type: 'table', text }];
  const entry = { index: 1, cells };
  const bytes = Buffer.byteLength(`,"tableTextFormats":${JSON.stringify([entry])}`);
  const frame = { nodes: [{ id: 'note', generation: 1 }, { id: 'table', generation: 2 }],
    preview: { objects }, sketchIndices: [0], bytes: syncedFrameLimits.perFrameBytes - bytes };
  const sources = [{ boardId: 'board', frame }];
  const remaining = attachSyncedFrameSketches(sources, bytes, () => JSON.stringify({ stickySketch: [[[0, 0]]] }));
  assert.ok(remaining < bytes);
  assert.equal(attachSyncedFrameTableFormats(sources, bytes, () => cells).omitted, true);
  assert.equal(frame.preview.tableTextFormats, undefined);
  frame.bytes = syncedFrameLimits.perFrameBytes - bytes;
  assert.equal(attachSyncedFrameTableFormats(sources, remaining, () => cells).omitted, true);
  assert.equal(attachSyncedFrameTableFormats(sources, bytes, () => cells).omitted, false);
  assert.deepEqual(frame.preview.tableTextFormats, [entry]);
  const standalone = ['one', 'two'].map(objectId => ({ body: { content: { type: 'table', text } },
    boardId: 'board', objectId, generation: 1 }));
  const standaloneBytes = Buffer.byteLength(`,"tableTextFormats":${JSON.stringify(cells)}`);
  assert.deepEqual(attachSyncedScalarTableFormats(standalone, standaloneBytes - 1, () => cells), { room: standaloneBytes - 1, omitted: true });
  assert.equal(standalone[0].body.content.tableTextFormats, undefined);
  assert.deepEqual(attachSyncedScalarTableFormats(standalone, standaloneBytes, () => cells), { room: 0, omitted: true });
  assert.deepEqual(standalone[0].body.content.tableTextFormats, cells);
  assert.equal(standalone[1].body.content.tableTextFormats, undefined);
  assert.deepEqual(readSyncedTableCellFormats(cells, text), cells);
  for (const invalid of [[entry, entry], [{ ...entry, index: 0 }], [{ ...entry, cells: [...cells, ...cells] }],
    [{ ...entry, cells: [{ ...cells[0], row: 0 }] }],
    [{ ...entry, cells: [{ ...cells[0], format: { ...format, label: { ...format.label, basis: 'Texte ancien' } } }] }],
    [{ ...entry, cells: [{ ...cells[0], format: { ...format, label: { ...format.label,
      runs: [{ ...format.label.runs[0], link: 'https://example.test/lien-confidentiel' }] } } }] }],
  ]) assert.throws(() => readSyncedFrameTableFormats(invalid, objects));
});

test('direct sketches use the exact remaining allowance and add only normalized points to a note', () => {
  const cells = [{ row: 1, column: 0, format: { version: 1, label: { basis: 'Texte', runs: [] } } }];
  const strokes = [[[0, 1000], [1000, 0]]];
  const cellsBytes = Buffer.byteLength(`,"tableTextFormats":${JSON.stringify(cells)}`);
  const sketchBytes = Buffer.byteLength(`,"stickySketch":${JSON.stringify(strokes)}`);
  const table = { body: { content: { type: 'table' } }, boardId: 'source', objectId: 'table', generation: 1 };
  const valid = { body: { content: { type: 'sticky' } }, boardId: 'source', objectId: 'valid', generation: 2 };
  const invalid = { ...valid, objectId: 'invalid', body: { content: { type: 'sticky' } } };
  const second = { ...valid, objectId: 'second', body: { content: { type: 'sticky' } } };
  const read = (_boardId, id) => JSON.stringify({ stickySketch: id === 'invalid' ? [[[1001, 0]]] : strokes, secret: 'inutile' });
  const sources = [invalid, valid, second];
  const partial = attachSyncedScalarTableFormats([table], cellsBytes + sketchBytes - 1, () => cells);
  attachSyncedScalarSketches(sources, partial.room, read);
  assert.ok(sources.every(source => !Object.hasOwn(source.body.content, 'stickySketch')));
  const exact = attachSyncedScalarTableFormats([table], cellsBytes + sketchBytes, () => cells);
  attachSyncedScalarSketches(sources, exact.room, read);
  assert.deepEqual(valid.body.content, { type: 'sticky', stickySketch: strokes });
  assert.ok([invalid, second].every(source => !Object.hasOwn(source.body.content, 'stickySketch')));
});

test('frame drawings preserve local paths and restrict anchors to the final visible preview nodes', { timeout: 22_000 }, async t => {
  const f = await fixture(t);
  const [owner, reader, targetOnly] = await Promise.all(['Noa Origine', 'Camille Deux tableaux', 'Lou Destination'].map(f.actor));
  const root = shape('frame', 'Zone Quartz', { x: 100, y: 200, w: 400, h: 300 });
  const child = (type, text, fields) => shape(type, text, { frameParentId: root.id, ...fields });
  const from = child('rect', 'Ancre initiale', { x: 152, y: 280, shape: 'diamond', fill: '#dce8f3', layer: -10 });
  let to = child('ellipse', 'Ancre finale', { x: 360, y: 360, fill: '#a9e4d0', layer: 10 });
  let connector = child('connector', 'Trajet Quartz', { x: 750, y: 810, w: 40, h: 20, layer: -5,
    fromId: from.id, toId: to.id, lineRoute: 'elbow', lineAnchors: 'outline', linePattern: 'dashed', lineStartArrow: 'arrow', lineEndArrow: 'arrow',
    strokeWidth: 5, stroke: '#203485', textColor: '#19203a', fontSize: 16 });
  let pen = child('pen', 'Crayon Quartz', { x: 20, y: 252, w: 2, h: 3, layer: 0, groupId: randomUUID(),
    points: [{ x: 40, y: 0 }, { x: 290, y: 75 }, { x: 550, y: 30 }], stroke: '#626b25', strokeWidth: 11, opacity: 0.43,
    linkUrl: 'https://example.test/annotation-source-quartz' });
  const line = child('line', 'Ligne Quartz', { x: 650, y: 390, w: 0, h: 0, layer: 1,
    points: [{ x: -620, y: 10 }, { x: -80, y: -50 }], linePattern: 'dotted', strokeWidth: 3, stroke: '#942a63' });
  const arrow = child('arrow', 'Flèche Quartz', { x: 196, y: 305, w: 95, h: 0, layer: 2,
    points: [{ x: 0, y: 0 }, { x: 95, y: 0 }], lineRoute: 'straight', lineEndArrow: 'arrow', stroke: '#252c36' });
  const loop = child('connector', 'Boucle Quartz', { x: 720, y: 750, w: 0, h: 0, layer: 3,
    fromId: from.id, toId: from.id, lineAnchors: 'outline', lineEndArrow: 'arrow' });
  const exterior = shape('rect', 'Ancre hors branche', { x: 200, y: 310 });
  const foreign = child('connector', 'Connecteur vers une ancre exclue', { fromId: from.id, toId: exterior.id, layer: -20 });
  const drawnAnchor = child('arrow', 'Pointe sur un dessin', { fromId: pen.id, toId: from.id, layer: -19 });
  const outside = child('pen', 'Trait entièrement extérieur', { x: 780, y: 355, points: [{ x: 0, y: 0 }, { x: 30, y: 20 }] });
  const outsideArrow = child('arrow', 'Flèche entièrement extérieure', { x: 800, y: 320, w: 25, h: 0 });
  const source = await f.importBoard(owner, 'Source Quartz', [root, connector, loop, from, to, pen, line, arrow, exterior, foreign, drawnAnchor, outside, outsideArrow]);
  const target = await f.importBoard(owner, 'Synthèse Quartz', []);
  await Promise.all([f.share(owner, reader, source), f.share(owner, reader, target), f.share(owner, targetOnly, target)]);
  const [writer, targetObserver] = await Promise.all([f.connect(owner, source), f.connect(targetOnly, target)]);
  const { data: { draftScope } } = await f.call(owner, boardPath(target));
  const linkBody = original => ({ id: randomUUID(), sourceBoardId: source.id, sourceObjectId: original.id, draftScope, x: 60, y: 40 });
  for (const drawing of [pen, line, arrow, connector]) {
    await f.call(owner, copiesPath(target), { method: 'POST', body: linkBody(drawing), status: 409, code: 'synced_copy_source_unavailable' });
  }
  const { data: { copyId, revision } } = await f.call(owner, copiesPath(target), { method: 'POST', body: linkBody(root), status: 201 });
  assert.equal(revision, 1);
  const anchor = { boardId: source.id, objectId: root.id };
  const expected = objects => ({ copies: [{ id: copyId, material: 0 }], materials: [{ source: anchor, content: {
    type: 'frame', text: root.text, framePreview: { width: root.w, height: root.h, objects },
  } }] });
  const drawingNodes = () => [local(root, from), local(root, connector, { fromIndex: 0, toIndex: 6 }), local(root, pen), local(root, line),
    local(root, arrow), local(root, loop, { fromIndex: 0, toIndex: 0 }), local(root, to)];
  const neutral = { copies: [{ id: copyId }], materials: [] };
  const read = (actor, frames, options) => f.call(actor, copiesPath(target), { frames, ...options });

  async function unchanged(actor, frames, tag) {
    const match = await read(actor, frames, { tag, status: 304 });
    assert.equal(match.tag, tag);
    assert.equal(match.bytes, 0);
    assert.equal(match.data, undefined);
    assert.equal(match.vary, 'X-Canevif-Projection, X-Canevif-Frame-Projection, X-Canevif-Synced-Text-Formats, X-Canevif-Text-Highlights');
  }

  const common = await read(reader, '1');
  const diagrams = await read(reader, '2');
  const hidden = await read(targetOnly, '2');
  for (const result of [common, diagrams, hidden]) assert.match(result.tag, variantTag);
  assert.equal(new Set([common.tag, diagrams.tag, hidden.tag]).size, 3);
  assert.deepEqual(common.data, expected([local(root, from), local(root, to)]));
  assert.deepEqual(diagrams.data, expected(drawingNodes()));
  assert.deepEqual(hidden.data, neutral);
  await unchanged(reader, '1', common.tag);
  await unchanged(reader, '2', diagrams.tag);
  assert.deepEqual((await read(reader, '2', { tag: common.tag })).data, diagrams.data);
  assert.deepEqual((await read(reader, '1', { tag: diagrams.tag })).data, common.data);

  to = await update(writer, to, { x: to.x + 22 });
  const moved = await read(reader, '2', { tag: diagrams.tag });
  assert.notEqual(moved.tag, diagrams.tag);
  assert.deepEqual(moved.data, expected(drawingNodes()));
  connector = await update(writer, connector, { lineRoute: 'curve', linePattern: 'dotted', lineStartArrow: 'none' });
  const restyled = await read(reader, '2', { tag: moved.tag });
  assert.notEqual(restyled.tag, moved.tag);
  assert.deepEqual(restyled.data, expected(drawingNodes()));
  pen = await update(writer, pen, { points: [{ x: 40, y: 0 }, { x: 221, y: 31 }, { x: 550, y: 30 }] });
  const redrawn = await read(reader, '2', { tag: restyled.tag });
  assert.notEqual(redrawn.tag, restyled.tag);
  assert.deepEqual(redrawn.data, expected(drawingNodes()));

  await update(writer, to, { x: 620 });
  const cropped = await read(reader, '2', { tag: redrawn.tag });
  assert.notEqual(cropped.tag, redrawn.tag);
  assert.deepEqual(cropped.data, expected([local(root, from), local(root, pen), local(root, line), local(root, arrow),
    local(root, loop, { fromIndex: 0, toIndex: 0 })]));
  assert.deepEqual((await read(reader, '1', { tag: common.tag })).data, expected([local(root, from)]));
  await unchanged(targetOnly, '2', hidden.tag);

  const event = await targetObserver.live.next(message => message.type === 'op' && message.op.object?.id === copyId);
  const { data: snapshot } = await f.call(reader, boardPath(target));
  assert.equal(snapshot.revision, revision);
  assert.deepEqual(snapshot.objects, [event.op.object]);
  assert.deepEqual({ type: event.op.object.type, text: event.op.object.text }, { type: 'rect', text: 'Copie liée' });
  for (const signal of [root.id, root.text, pen.id, pen.text, connector.id, connector.text, source.id]) {
    assert.ok(!JSON.stringify({ event, snapshot }).includes(signal));
  }

  await f.revoke(owner, reader, source);
  const revoked = await read(reader, '2', { tag: cropped.tag });
  assert.notEqual(revoked.tag, cropped.tag);
  assert.deepEqual(revoked.data, neutral);
  await unchanged(reader, '2', revoked.tag);
});


test('ranked frame drawings keep the native lanes with the same paint order and authorized links', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const [owner, reader] = await Promise.all(['Propriétaire zones de recette', 'Lectrice zones de recette'].map(f.actor));
  const root = shape('frame', 'Projection lexicale', { x: 100, y: 200, w: 600, h: 400 });
  const child = (type, text, fields) => shape(type, text, { frameParentId: root.id, ...fields });
  const from = child('rect', 'Origine', { id: 'z-private-origin', x: 150, y: 325, layer: -10 });
  const to = child('rect', 'Destination', { id: 'a-private-destination', x: 520, y: 325, layer: 10 });
  const link = { fromId: from.id, toId: to.id, lineRoute: 'curve', lineAnchors: 'outline', lineEndArrow: 'arrow' };
  const pathA = child('connector', 'Premier parcours', { id: 'm-private-edge', layer: -4, ...link });
  const pathB = child('connector', 'Second parcours', { id: 'n-private-edge', layer: -2, ...link });
  const loopA = child('connector', 'Premier retour', { id: 's-private-loop', layer: 2, ...link, toId: from.id });
  const loopB = child('connector', 'Second retour', { id: 't-private-loop', layer: 3, ...link, toId: from.id });
  const excluded = child('rect', 'Hors de la zone', { id: 'b-private-excluded', x: 950 });
  const orphan = child('connector', 'Vers la forme exclue', { id: 'c-private-orphan', ...link, toId: excluded.id });
  const members = [from, pathA, pathB, loopA, loopB, to];
  const source = await f.importBoard(owner, 'Source voies', [root, pathA, pathB, to, loopA, from, loopB, excluded, orphan]);
  const target = await f.importBoard(owner, 'Destination voies', []);
  await Promise.all([f.share(owner, reader, source), f.share(owner, reader, target)]);
  const { data: { draftScope } } = await f.call(owner, boardPath(target));
  const { data: { copyId } } = await f.call(owner, copiesPath(target), { method: 'POST', status: 201,
    body: { id: randomUUID(), sourceBoardId: source.id, sourceObjectId: root.id, draftScope, x: 0, y: 0 } });
  const route = copiesPath(target);
  const read = (frames, options) => f.call(reader, route, { frames, ...options });
  const previewOf = data => data.materials[0].content.framePreview;
  const legacy = await read('1');
  const previous = await read('2');
  const ranked = await read('3', { tag: previous.tag });
  const allTags = [legacy.tag, previous.tag, ranked.tag];
  assert.ok(allTags.every(tag => variantTag.test(tag)));
  assert.equal(new Set(allTags).size, 3);
  assert.equal(ranked.vary, 'X-Canevif-Projection, X-Canevif-Frame-Projection, X-Canevif-Synced-Text-Formats, X-Canevif-Text-Highlights');
  const retained = await read('3', { tag: ranked.tag, status: 304 });
  assert.equal(retained.tag, ranked.tag);
  assert.equal(retained.bytes, 0);
  assert.deepEqual((await read('2', { tag: ranked.tag })).data, previous.data);

  assert.deepEqual(previewOf(legacy.data), { width: root.w, height: root.h, objects: [local(root, from), local(root, to)] });
  const { idRanks, ...projected } = previewOf(ranked.data);
  assert.deepEqual(projected, previewOf(previous.data));
  assert.deepEqual(projected.objects.map(({ text }) => text), members.map(({ text }) => text));
  assert.deepEqual(idRanks, [5, 1, 2, 3, 4, 0]);
  const transmitted = JSON.stringify(ranked.data);
  for (const object of [...members, excluded, orphan]) assert.ok(!transmitted.includes(object.id), object.type);
  for (const object of [excluded, orphan]) assert.ok(!transmitted.includes(object.text), object.type);

  const localScene = new Map(members.map(object => [object.id, { ...object, x: object.x - root.x, y: object.y - root.y }]));
  const scene = framePreviewDrawing(previewOf(ranked.data));
  const oldDrawing = framePreviewDrawing(previewOf(previous.data));
  for (const [index, original] of members.entries()) {
    if (original.type !== 'connector') continue;
    assert.deepEqual(connectionGeometry(scene.objects[index], scene.byId), connectionGeometry(localScene.get(original.id), localScene));
  }
  assert.notDeepEqual(connectionGeometry(oldDrawing.objects[1], oldDrawing.byId).path,
    connectionGeometry(scene.objects[1], scene.byId).path);

  await f.revoke(owner, reader, source);
  const revoked = await read('3', { tag: ranked.tag });
  assert.notEqual(revoked.tag, ranked.tag);
  assert.deepEqual(revoked.data, { copies: [{ id: copyId }], materials: [] });
});

test('frame rank validation and negotiation fail closed for malformed layouts and authorization denials', () => {
  assert.deepEqual(readSyncedFrameIdRanks([], 0), []);
  assert.deepEqual(readSyncedFrameIdRanks([2, 0, 1], 3), [2, 0, 1]);
  for (const ranks of [undefined, [0], [1, 1, 0], [2, 0, 3], [2, 0, '1'], [2, 0, -1], [2, 0, 1.5], [, 0, 1]]) {
    assert.equal(readSyncedFrameIdRanks(ranks, 3), undefined);
  }
  const shapes = Array.from({ length: 12 }, () => ({ type: 'rect', x: 0, y: 0, w: 1, h: 1 }));
  const ranks = shapes.map((_, index) => 11 - index);
  const scene = framePreviewDrawing({ width: 1, height: 1, objects: shapes, idRanks: ranks });
  assert.equal(scene.objects[1].id, 'linked-frame-item-010');
  assert.equal(scene.objects[9].id, 'linked-frame-item-002');
  assert.ok(scene.objects[9].id < scene.objects[1].id);
  assert.equal(previousSyncedFrameProjection(400, 10), 9);
  assert.equal(previousSyncedFrameProjection(400, 9), 8);
  assert.equal(previousSyncedFrameProjection(400, 8), 7);
  assert.equal(previousSyncedFrameProjection(400, 7), 6);
  assert.equal(previousSyncedFrameProjection(400, 6), 5);
  assert.equal(previousSyncedFrameProjection(400, 5), 4);
  assert.equal(previousSyncedFrameProjection(400, 4), 3);
  assert.equal(previousSyncedFrameProjection(400, 3), 2);
  assert.equal(previousSyncedFrameProjection(400, 2), 1);
  assert.equal(previousSyncedFrameProjection(400, 1), undefined);
  for (const status of [200, 304, 401, 403, 404, 429, 500]) {
    assert.equal(previousSyncedFrameProjection(status, 5), undefined);
    assert.equal(previousSyncedFrameProjection(status, 4), undefined);
    assert.equal(previousSyncedFrameProjection(status, 3), undefined);
  }
});

test('V4 and later carry frame patterns while all negotiated versions omit hidden titles', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const [owner, reader, destinationOnly] = await Promise.all(['Aude', 'Jo', 'Noor'].map(f.actor));
  const root = shape('frame', 'Titre racine masqué', { x: 100, y: 200, w: 400, h: 300, stroke: '#834fcc', strokeWidth: 4 });
  const nested = shape('frame', 'Titre enfant masqué', { x: 160, y: 260, w: 210, h: 150, stroke: '#426581', frameParentId: root.id });
  const invalid = shape('frame', 'Titre visible', { x: 380, y: 330, w: 100, h: 95, frameParentId: root.id });
  const normal = shape('rect', 'Objet visible', { x: 175, y: 280, frameParentId: nested.id });
  const source = await f.importBoard(owner, 'Source styles', [root, nested, invalid, normal]);
  const target = await f.importBoard(owner, 'Destination styles', []);
  await Promise.all([f.share(owner, reader, source), f.share(owner, reader, target), f.share(owner, destinationOnly, target)]);
  const { data: { draftScope } } = await f.call(owner, boardPath(target));
  const id = randomUUID();
  await f.call(owner, copiesPath(target), { method: 'POST', status: 201,
    body: { id, sourceBoardId: source.id, sourceObjectId: root.id, draftScope, x: 60, y: 40 } });

  // The write validator is delivered separately. Seed the committed source fields on this isolated database.
  function style(changes) {
    const database = new DatabaseSync(f.databasePath);
    try {
      const writeObject = database.prepare('UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?');
      database.exec('BEGIN IMMEDIATE');
      for (const [object, fields] of changes) writeObject.run(JSON.stringify({ ...object, ...fields }), source.id, object.id);
      database.prepare('UPDATE boards SET revision = revision + 1 WHERE id = ?').run(source.id);
      database.exec('COMMIT');
    } finally { database.close(); }
  }
  style([
    [root, { linePattern: 'dashed', frameTitleHidden: true }],
    [nested, { linePattern: 'dotted', frameTitleHidden: true }],
    [invalid, { linePattern: 'invalid' }],
    [normal, { linePattern: 'dotted', frameTitleHidden: true, linkUrl: 'https://example.test/hidden-marker' }],
  ]);
  const read = (frames, options) => f.call(reader, copiesPath(target), { frames, ...options });
  const modern = await read('4');
  assert.match(modern.tag, variantTag);
  const current = modern.data.materials[0].content;
  assert.equal(current.linePattern, 'dashed');
  assert.equal(current.text, undefined);
  assert.equal(current.frameTitleHidden, undefined);
  assert.equal(current.framePreview.objects[0].linePattern, 'dotted');
  assert.equal(current.framePreview.objects[0].text, undefined);
  assert.deepEqual(current.framePreview.objects.slice(1).map(item => [item.text, item.linePattern]), [
    ['Titre visible', undefined], ['Objet visible', undefined],
  ]);
  assert.equal(JSON.stringify(modern.data).includes('hidden-marker'), false);
  assert.ok(readSyncedFrameIdRanks(current.framePreview.idRanks, 3));
  const reused = await read('4', { tag: modern.tag, status: 304 });
  assert.equal(reused.tag, modern.tag);
  assert.equal(reused.bytes, 0);
  const nextVersion = await read('5', { tag: modern.tag });
  assert.notEqual(nextVersion.tag, modern.tag);
  assert.deepEqual(nextVersion.data, modern.data);

  const { linePattern, ...legacyRoot } = current;
  const { idRanks, ...legacyPreview } = current.framePreview;
  const legacyNodes = legacyPreview.objects.map(({ linePattern, ...item }) => item);
  for (const frames of ['1', '2', '3']) {
    const previous = await read(frames, { tag: modern.tag });
    assert.notEqual(previous.tag, modern.tag);
    assert.deepEqual(previous.data.materials[0].content, {
      ...legacyRoot, framePreview: { ...legacyPreview, objects: legacyNodes, ...(frames === '3' && { idRanks }) },
    });
    assert.equal((await read(frames, { tag: previous.tag, status: 304 })).bytes, 0);
  }
  style([[root, { linePattern: 'dotted', frameTitleHidden: true }]]);
  const changed = await read('4', { tag: modern.tag });
  assert.notEqual(changed.tag, modern.tag);
  assert.equal(changed.data.materials[0].content.linePattern, 'dotted');
  assert.deepEqual((await f.call(destinationOnly, copiesPath(target), { frames: '4' })).data, { copies: [{ id }], materials: [] });
  await f.revoke(owner, reader, source);
  assert.deepEqual((await read('4', { tag: changed.tag })).data, { copies: [{ id }], materials: [] });
});
