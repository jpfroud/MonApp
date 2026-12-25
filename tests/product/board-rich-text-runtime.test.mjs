import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const object = (type, text, x = 0) => ({ id: randomUUID(), type, text, x, y: 0, w: 188, h: 160 });
const operation = fields => ({ id: randomUUID(), ...fields });
const labelFormat = (basis, fields) => ({ version: 1, label: { basis, ...fields } });
const capability = { version: 1, labelTypes: ['sticky', 'text'] };

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = new Set();
  let app;
  const start = () => startServer(database.path, { staticDir: null, secureCookies: false });
  async function stop() {
    try { await Promise.all([...sockets].map(socket => socket.close())); }
    finally {
      sockets.clear();
      const current = app;
      app = undefined;
      await current?.close();
    }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  app = await start();
  const [owner, editor, viewer] = await Promise.all(['Ariane', 'Lou', 'Salomé'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, headers) => request(app.url, path, { cookie: user.cookie, method, body, headers });

  async function importObjects(objects) {
    const result = await call(owner, '/api/boards/import', 'POST', { name: 'Texte enrichi de recette', objects });
    assert.equal(result.status, 201);
    return result.data.board;
  }

  async function share(board, user, role) {
    assert.equal((await call(owner, `${boardPath(board.id)}/share`, 'POST', { email: user.email, role })).status, 200);
  }

  async function open(board, user, rich = true, shapeLabels = false, links = false) {
    const query = [['account', user.id]];
    if (rich) query.push(['richText', '1']);
    if (shapeLabels) query.push(['richTextShapeLabels', '1']);
    if (links) query.push(['richTextLinks', '1']);
    const live = connectBoard(app.url, board.id, user.cookie, query);
    sockets.add(live);
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    assert.deepEqual(snapshot.richText, rich ? {
      ...capability, labelTypes: shapeLabels ? [...capability.labelTypes, 'rect', 'ellipse'] : capability.labelTypes,
      ...(links && { links: true }),
    } : undefined);
    if (!rich) assert.equal(Object.hasOwn(snapshot, 'textFormats'), false);
    return { live, snapshot, draftScope: snapshot.draftScope };
  }

  async function snapshot(board) {
    const response = await call(owner, boardPath(board.id));
    assert.equal(response.status, 200);
    return response.data;
  }

  return { owner, editor, viewer, database, call, importObjects, share, open, snapshot,
    async restart() { await stop(); app = await start(); } };
}

function normalizedFormats(snapshot) {
  return [...snapshot.textFormats].sort((a, b) => a.objectId.localeCompare(b.objectId));
}

function richEdit(target, observedRevision, expectedTextFormat, textFormat, patch = {}) {
  return operation({ kind: 'update', objectId: target.id, observedRevision, expectedText: target.text,
    expectedTextFormat, patch, textFormat });
}

function send(client, op, type = 'op-rich-text', draftScope = client.draftScope) {
  client.live.send({ type, draftScope, op });
}

function applied(client, op) {
  return client.live.next(event => event.type === 'op' && event.op.id === op.id);
}

function acceptedReceipt(client, op) {
  return client.live.next(event => event.type === 'ack' && event.opId === op.id);
}

async function refused(client, op, code, type = 'op-rich-text', draftScope) {
  send(client, op, type, draftScope);
  const event = await client.live.next(message => message.type === 'error' && message.opId === op.id);
  assert.equal(event.code, code);
}

test('shape and mind-map labels negotiate live sidecars without widening legacy clients', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const root = { ...object('rect', 'Sujet'), mindMapParentId: null };
  const node = { ...object('rect', 'Branche', 250), mindMapParentId: root.id };
  const ellipse = object('ellipse', 'Libellé', 500);
  const board = await f.importObjects([root, node, ellipse]);
  await f.share(board, f.viewer, 'viewer');
  const author = await f.open(board, f.owner, true, true, true);
  const reader = await f.open(board, f.viewer, true, true);
  const legacyRich = await f.open(board, f.owner, true, false, true);
  const legacy = await f.open(board, f.owner, false, true);
  const ellipseFormat = labelFormat(ellipse.text, { defaults: { family: 'serif' }, runs: [
    { start: 0, end: 3, underline: true },
  ] });
  const nodeVisible = labelFormat(node.text, { defaults: { family: 'mono', strikethrough: true }, runs: [
    { start: 0, end: 3, italic: true },
  ] });
  const nodeFormat = labelFormat(node.text, { ...nodeVisible.label, runs: [
    { ...nodeVisible.label.runs[0], link: 'https://links.example.test/branche' },
  ] });
  const ellipseStyle = richEdit(ellipse, 0, null, ellipseFormat);
  await refused(reader, ellipseStyle, 'forbidden');
  await refused(legacyRich, { ...ellipseStyle, id: randomUUID() }, 'invalid_request');

  async function commitShape(op, format, revision, visible = format) {
    send(author, op);
    for (const client of [author, reader, legacyRich, legacy]) {
      const event = await applied(client, op);
      assert.equal(event.revision, revision);
      assert.deepEqual(event.op, { id: op.id, kind: 'update', objectId: op.objectId, patch: op.patch });
      if (client === author) assert.deepEqual(event.textFormat, format);
      else if (client === reader) assert.deepEqual(event.textFormat, visible);
      else assert.equal(Object.hasOwn(event, 'textFormat'), false);
    }
  }

  await commitShape(ellipseStyle, ellipseFormat, 1);
  await commitShape(richEdit(node, 1, null, nodeFormat), nodeFormat, 2, nodeVisible);
  await refused(legacy, operation({ kind: 'update', objectId: ellipse.id, patch: { text: 'Ancien éditeur' } }),
    'rich_text_edit_required', 'op');
  const lock = operation({ kind: 'update', objectId: ellipse.id, patch: { locked: true } });
  send(legacy, lock, 'op');
  assert.equal((await applied(author, lock)).revision, 3);
  await refused(author, richEdit(ellipse, 3, ellipseFormat, null), 'object_locked');
  const unlock = operation({ kind: 'update', objectId: ellipse.id, patch: { locked: false } });
  send(legacy, unlock, 'op');
  assert.equal((await applied(author, unlock)).revision, 4);
  await commitShape(richEdit(ellipse, 4, ellipseFormat, null), null, 5);

  const remove = operation({ kind: 'delete', objectId: node.id });
  send(legacy, remove, 'op');
  assert.equal((await applied(author, remove)).revision, 6);
  await f.restart();
  const current = await f.open(board, f.owner, true, true, true);
  const old = await f.open(board, f.owner, true, false, true);
  assert.deepEqual(current.snapshot.textFormats, []);
  const restored = await f.call(f.owner, `${boardPath(board.id)}/history/6`, 'POST', {
    operationId: randomUUID(), draftScope: current.draftScope,
  });
  assert.equal(restored.status, 200);
  assert.equal(restored.data.revision, 7);
  assert.equal(Object.hasOwn(restored.data, 'textFormat'), false);
  assert.equal(Object.hasOwn(restored.data, 'shapeLabel'), false);
  assert.deepEqual((await applied(current, restored.data.op)).textFormat, nodeFormat);
  assert.equal(Object.hasOwn(await applied(old, restored.data.op), 'textFormat'), false);
  await refused(current, richEdit(node, 5, nodeFormat, null), 'object_replaced');
  assert.deepEqual((await f.open(board, f.owner)).snapshot.textFormats, []);
  assert.deepEqual((await f.open(board, f.viewer, true, true)).snapshot.textFormats, [{ objectId: node.id, format: nodeVisible }]);
});

test('native label archives require the shape capability and preserve portable registered formats', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const node = object('rect', 'Étiquette');
  const format = labelFormat(node.text, { defaults: { family: 'mono' }, runs: [{ start: 0, end: 4, bold: true }] });
  const textFormats = [{ objectId: node.id, format }];
  const accountPin = { 'X-Canevif-Account': f.owner.id };
  const shapeLabels = { 'X-Canevif-Native-Archive-Shape-Labels': '1' };
  const input = {
    format: 'canevif-board', version: 2, name: 'Rect enrichi', importId: randomUUID(),
    scene: { objects: [node], textFormats },
  };
  const importPath = '/api/boards/import';
  assert.equal((await f.call(f.owner, importPath, 'POST', input, accountPin)).status, 400);
  assert.equal((await f.call(f.owner, importPath, 'POST', input, shapeLabels)).status, 403);
  const submitted = await f.call(f.owner, importPath, 'POST', input, { ...accountPin, ...shapeLabels });
  assert.equal(submitted.status, 201, submitted.data.message);
  const { board } = submitted.data;
  assert.equal((await f.call(f.owner, importPath, 'POST', input, { ...accountPin, ...shapeLabels })).data.board.id, board.id);
  const archive = `${boardPath(board.id)}/native-archive`;
  const legacyV1 = await f.call(f.owner, archive);
  assert.equal(legacyV1.status, 200);
  assert.equal(Object.hasOwn(legacyV1.data, 'textFormats'), false);
  for (const version of ['2', '3']) {
    const headers = { ...accountPin, 'X-Canevif-Native-Archive-Version': version };
    const old = await f.call(f.owner, archive, 'GET', undefined, headers);
    assert.equal(old.status, 409);
    assert.equal(old.data.code, 'native_archive_shape_labels_required');
    const exact = await f.call(f.owner, archive, 'GET', undefined, { ...headers, ...shapeLabels });
    assert.equal(exact.status, 200);
    assert.equal(exact.data.archiveVersion, Number(version));
    assert.deepEqual(exact.data.textFormats, textFormats);
  }
  const legacyRich = await f.open(board, f.owner);
  assert.deepEqual(legacyRich.snapshot.textFormats, []);
  assert.deepEqual((await f.open(board, f.owner, true, true)).snapshot.textFormats, textFormats);

  const duplicate = await f.call(f.owner, `${boardPath(board.id)}/duplicate`, 'POST', {});
  assert.equal(duplicate.status, 201);
  assert.deepEqual((await f.open(duplicate.data.board, f.owner, true, true)).snapshot.textFormats, textFormats);
  const versions = `${boardPath(board.id)}/versions`;
  const saved = await f.call(f.owner, versions, 'POST', { name: 'Avant revue' }, accountPin);
  assert.equal(saved.status, 201, saved.data.message);
  const versionPath = `${versions}/${saved.data.version.id}`;
  const preview = await f.call(f.owner, versionPath, 'GET', undefined, {
    ...accountPin, 'X-Canevif-Version-Text-Formats': '1',
  });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.data.textFormats, []);
  assert.equal(preview.data.shapeLabels, undefined);
  const shapePreview = { 'X-Canevif-Version-Text-Formats': '1', 'X-Canevif-Version-Shape-Labels': '1' };
  const modernPreview = await f.call(f.owner, versionPath, 'GET', undefined, { ...accountPin, ...shapePreview });
  assert.equal(modernPreview.status, 200);
  assert.equal(modernPreview.data.shapeLabels, true);
  assert.deepEqual(modernPreview.data.textFormats, textFormats);
  assert.equal((await f.call(f.owner, versionPath, 'GET', undefined, shapePreview)).status, 403);
  assert.equal((await f.call(f.owner, versionPath, 'GET', undefined, {
    ...accountPin, 'X-Canevif-Version-Shape-Labels': '1',
  })).status, 400);
  await f.share(board, f.viewer, 'viewer');
  assert.equal((await f.call(f.viewer, versionPath, 'GET', undefined, {
    'X-Canevif-Account': f.viewer.id, ...shapePreview,
  })).status, 403);
  const copy = await f.call(f.owner, versionPath, 'POST', {});
  assert.equal(copy.status, 201);
  assert.deepEqual((await f.open(copy.data.board, f.owner, true, true)).snapshot.textFormats, textFormats);
});

test('confirmed sticky and text formatting is private to compatible live projections and survives restart and replay', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const sticky = object('sticky', 'C’est quand même pas mal');
  const text = object('text', 'Texte simple', 250);
  const board = await f.importObjects([sticky, text]);
  await f.share(board, f.editor, 'editor');
  await f.share(board, f.viewer, 'viewer');
  const author = await f.open(board, f.editor);
  const reader = await f.open(board, f.viewer);
  const legacy = await f.open(board, f.owner, false);
  assert.deepEqual(author.snapshot.textFormats, []);
  const stickyFormat = labelFormat(sticky.text, { defaults: { family: 'sans' }, runs: [
    { start: 6, end: 11, family: 'serif', underline: true, strikethrough: false },
  ] });
  const nextText = 'Titre confirmé';
  const textFormat = labelFormat(nextText, { runs: [{ start: 0, end: 5, bold: true, italic: true, strikethrough: true, color: '#202060' }] });
  const stickyOp = richEdit(sticky, author.snapshot.revision, null, stickyFormat);
  await refused(reader, stickyOp, 'forbidden');
  await refused(author, { ...stickyOp, id: randomUUID() }, 'write_scope_changed', 'op-rich-text', randomUUID());

  send(author, stickyOp);
  const expectedOp = { id: stickyOp.id, kind: 'update', objectId: sticky.id, patch: {} };
  for (const client of [author, reader]) {
    const event = await applied(client, stickyOp);
    assert.equal(event.revision, 1);
    assert.deepEqual(event.op, expectedOp);
    assert.deepEqual(event.textFormat, stickyFormat);
  }
  const legacySticky = await applied(legacy, stickyOp);
  assert.deepEqual(legacySticky.op, expectedOp);
  assert.equal(Object.hasOwn(legacySticky, 'textFormat'), false);

  const textOp = richEdit(text, 1, null, textFormat, { text: nextText });
  send(author, textOp);
  const edited = await applied(author, textOp);
  assert.equal(edited.revision, 2);
  assert.deepEqual(edited.op, { id: textOp.id, kind: 'update', objectId: text.id, patch: { text: nextText } });
  assert.deepEqual(edited.textFormat, textFormat);
  const legacyText = await applied(legacy, textOp);
  assert.deepEqual(legacyText.op, edited.op);
  assert.equal(Object.hasOwn(legacyText, 'textFormat'), false);
  await refused(author, richEdit(sticky, 2, null, stickyFormat), 'rich_text_changed');
  await refused(legacy, operation({ kind: 'update', objectId: text.id, patch: { text: 'Version héritée' } }), 'rich_text_edit_required', 'op');
  const move = operation({ kind: 'update', objectId: sticky.id, patch: { x: 30 } });
  send(legacy, move, 'op');
  assert.equal((await applied(author, move)).revision, 3);

  const before = await f.snapshot(board);
  assert.equal(before.revision, 3);
  assert.equal(before.objects.find(item => item.id === text.id).text, nextText);
  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const rows = db.prepare('SELECT payload FROM board_objects WHERE board_id = ? AND deleted = 0').all(board.id);
    assert.equal(rows.length, 2);
    for (const row of rows) assert.equal(Object.hasOwn(JSON.parse(row.payload), 'textFormat'), false);
  } finally { db.close(); }

  await f.restart();
  const recovered = await f.open(board, f.editor);
  const recoveredLegacy = await f.open(board, f.owner, false);
  const expected = [{ objectId: sticky.id, format: stickyFormat }, { objectId: text.id, format: textFormat }];
  assert.deepEqual(normalizedFormats(recovered.snapshot), normalizedFormats({ textFormats: expected }));
  assert.deepEqual(recoveredLegacy.snapshot.objects, before.objects);
  send(recovered, textOp);
  assert.deepEqual(await acceptedReceipt(recovered, textOp), {
    type: 'ack', opId: textOp.id, revision: 2, richTextTargetCurrent: true,
  });
  await refused(recovered, { ...textOp, textFormat: labelFormat(nextText, { defaults: { family: 'mono' } }) }, 'operation_id_conflict');
  assert.equal((await f.snapshot(board)).revision, 3);
});

test('legacy notes remain editable and an old rich-text draft cannot edit a replaced object', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const sticky = object('sticky', 'Contenu historique');
  const board = await f.importObjects([sticky]);
  const legacy = await f.open(board, f.owner, false);
  const current = await f.open(board, f.owner);
  const rewritten = { ...sticky, text: 'Nouveau texte simple' };
  const oldUpdate = operation({ kind: 'update', objectId: sticky.id, patch: { text: rewritten.text } });
  send(legacy, oldUpdate, 'op');
  assert.equal((await applied(current, oldUpdate)).revision, 1);
  const initialFormat = labelFormat(rewritten.text, { defaults: { family: 'mono' } });
  const unsupported = [labelFormat(rewritten.text, { runs: [{ start: 0, end: 3, link: 'https://example.test/fiche' }] }),
    labelFormat(rewritten.text, { list: [{ start: 0, kind: 'bullet', depth: 1 }] })];
  for (const format of unsupported) await refused(current, richEdit(rewritten, 1, null, format), 'invalid_request');
  assert.equal((await f.snapshot(board)).revision, 1);

  const stale = richEdit(rewritten, 1, null, initialFormat);
  const remove = operation({ kind: 'delete', objectId: rewritten.id });
  send(legacy, remove, 'op');
  assert.equal((await applied(current, remove)).revision, 2);
  const recreate = operation({ kind: 'create', object: rewritten });
  send(legacy, recreate, 'op');
  assert.equal((await applied(current, recreate)).revision, 3);
  await refused(current, stale, 'object_replaced');
  assert.equal((await f.snapshot(board)).revision, 3);
  const valid = richEdit(rewritten, 3, null, initialFormat);
  send(current, valid);
  assert.equal((await applied(current, valid)).revision, 4);
});

test('restoring an enriched deletion after restart binds the preserved format to the new incarnation only', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const sticky = object('sticky', 'Préimage enrichie');
  const board = await f.importObjects([sticky]);
  await f.share(board, f.viewer, 'viewer');
  const author = await f.open(board, f.owner);
  const legacy = await f.open(board, f.owner, false);
  const format = labelFormat(sticky.text, { runs: [{ start: 0, end: 8, family: 'serif', underline: true }] });
  const style = richEdit(sticky, 0, null, format);
  send(author, style);
  assert.equal((await applied(author, style)).revision, 1);
  const pending = richEdit(sticky, 1, format, labelFormat(sticky.text, { defaults: { family: 'mono' } }));
  const removed = operation({ kind: 'delete', objectId: sticky.id });
  send(legacy, removed, 'op');
  for (const client of [author, legacy]) {
    const event = await applied(client, removed);
    assert.equal(event.revision, 2);
    assert.equal(Object.hasOwn(event, 'textFormat'), false);
  }

  await f.restart();
  const current = await f.open(board, f.owner);
  const older = await f.open(board, f.owner, false);
  assert.deepEqual(current.snapshot.objects, []);
  assert.deepEqual(current.snapshot.textFormats, []);
  const history = `${boardPath(board.id)}/history/2`;
  const attempt = { operationId: randomUUID(), draftScope: current.draftScope };
  const denied = await f.call(f.viewer, history, 'POST', attempt);
  assert.equal(denied.status, 403);
  const restored = await f.call(f.owner, history, 'POST', attempt);
  assert.equal(restored.status, 200);
  assert.equal(restored.data.revision, 3);
  assert.equal(Object.hasOwn(restored.data, 'textFormat'), false);
  const restoredOperation = { id: attempt.operationId, kind: 'create', object: sticky };
  assert.deepEqual(restored.data.op, restoredOperation);
  const richPacket = await applied(current, restoredOperation);
  assert.deepEqual(richPacket.op, restoredOperation);
  assert.deepEqual(richPacket.textFormat, format);
  assert.equal(Object.hasOwn(await applied(older, restoredOperation), 'textFormat'), false);
  assert.deepEqual((await f.call(f.owner, history, 'POST', attempt)).data, restored.data);
  send(current, style);
  assert.deepEqual(await acceptedReceipt(current, style), {
    type: 'ack', opId: style.id, revision: 1, richTextTargetCurrent: false,
  });
  await refused(current, pending, 'object_replaced');
  const snapshot = (await f.open(board, f.owner)).snapshot;
  assert.equal(snapshot.revision, 3);
  assert.deepEqual(snapshot.textFormats, [{ objectId: sticky.id, format }]);
});

test('an object created again under its own id takes back its format while the server keeps it, then comes back as plain text', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const [note, title] = [object('sticky', 'Retour attendu'), object('text', 'Titre', 300)];
  const board = await f.importObjects([note, title]);
  await f.share(board, f.editor, 'editor');
  const author = await f.open(board, f.owner);
  const peer = await f.open(board, f.editor);
  const legacy = await f.open(board, f.owner, false);
  const formats = [note, title].map(({ text }) => labelFormat(text, { runs: [{ start: 0, end: 3, underline: true }] }));
  for (const [index, target] of [note, title].entries()) {
    const style = richEdit(target, index, null, formats[index]);
    send(peer, style);
    assert.equal((await applied(author, style)).revision, index + 1);
  }
  async function change(body) {
    const op = operation(body);
    send(author, op, 'op');
    const events = await Promise.all([author, peer, legacy].map(client => client.live.next(event => event.op?.id === op.id || event.opId === op.id)));
    assert.deepEqual(events.map(({ type }) => type), ['op', 'op', 'op'], JSON.stringify(events[0]));
    assert.equal(Object.hasOwn(events[2], 'textFormat'), false);
    assert.deepEqual(events[1].textFormat, events[0].textFormat);
    return events[0].textFormat;
  }
  const remove = target => change({ kind: 'delete', objectId: target.id });
  const recreate = target => change({ kind: 'create', object: target });
  const saved = async () => normalizedFormats((await f.open(board, f.owner)).snapshot);

  await remove(note);
  assert.deepEqual(await recreate(note), formats[0]);
  assert.equal((await saved()).length, 2);
  // Un autre texte revient sans l’ancien style, qui ne lui correspond plus.
  await remove(note);
  assert.equal(await recreate({ ...note, text: 'Autre texte' }), undefined);
  assert.deepEqual(await saved(), [{ objectId: title.id, format: formats[1] }]);

  // Le délai de récupération passé, le texte revient seul.
  await remove(title);
  const db = new DatabaseSync(f.database.path);
  try { db.prepare('DELETE FROM board_object_preimages WHERE board_id = ?').run(board.id); }
  finally { db.close(); }
  assert.equal(await recreate(title), undefined);
  assert.deepEqual(await saved(), []);
  const again = richEdit(title, (await f.snapshot(board)).revision, null, formats[1]);
  send(author, again);
  assert.deepEqual((await applied(peer, again)).textFormat, formats[1]);
});

test('a stale format refusal survives correction and restart, and a downgraded socket cannot edit', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const sticky = object('sticky', 'Demande de recette');
  const board = await f.importObjects([sticky]);
  await f.share(board, f.editor, 'editor');
  const owner = await f.open(board, f.owner);
  const editor = await f.open(board, f.editor);
  const initial = labelFormat(sticky.text, { defaults: { family: 'sans' } });
  const concurrent = labelFormat(sticky.text, { defaults: { family: 'serif' } });
  const intended = labelFormat(sticky.text, { defaults: { family: 'mono' } });
  const initialize = richEdit(sticky, owner.snapshot.revision, null, initial);
  send(owner, initialize);
  const original = await applied(editor, initialize);
  assert.deepEqual(original.textFormat, initial);
  const stale = richEdit(sticky, original.revision, initial, intended);

  const intervene = richEdit(sticky, original.revision, initial, concurrent);
  send(owner, intervene);
  const changed = await applied(editor, intervene);
  assert.deepEqual(changed.textFormat, concurrent);
  await refused(editor, stale, 'rich_text_changed');
  assert.equal((await f.snapshot(board)).revision, changed.revision);

  const correct = richEdit(sticky, changed.revision, concurrent, initial);
  send(owner, correct);
  const restored = await applied(editor, correct);
  assert.deepEqual(restored.textFormat, initial);

  await f.restart();
  const reconnected = await f.open(board, f.editor);
  assert.equal(reconnected.snapshot.revision, restored.revision);
  assert.deepEqual(reconnected.snapshot.textFormats, [{ objectId: sticky.id, format: initial }]);
  // The fresh socket cannot satisfy this assertion from its pre-restart inbox.
  await refused(reconnected, stale, 'rich_text_changed');
  assert.equal((await f.snapshot(board)).revision, restored.revision);
  const retry = { ...stale, id: randomUUID() };
  send(reconnected, retry);
  const committed = await applied(reconnected, retry);
  assert.equal(committed.revision, restored.revision + 1);
  assert.deepEqual(committed.textFormat, intended);

  await f.share(board, f.editor, 'viewer');
  await reconnected.live.next(event => event.type === 'members' && event.draftScope === undefined);
  await refused(reconnected, richEdit(sticky, committed.revision, intended, initial), 'forbidden');
  const confirmed = (await f.open(board, f.owner)).snapshot;
  assert.equal(confirmed.revision, committed.revision);
  assert.deepEqual(confirmed.textFormats, [{ objectId: sticky.id, format: intended }]);
});
