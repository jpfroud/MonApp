import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const previousServer = process.env.CANEVIF_OBJECT_CONVERSION_PREVIOUS;
const body = 'Réviser le parcours\nAccepter un retour';
const destination = 'https://links.example.test/parcours';
const inlineDestination = 'https://links.example.test/retour';
const format = { version: 1, label: { basis: body, defaults: { family: 'serif' },
  runs: [{ start: 0, end: 7, bold: true, link: inlineDestination }],
  list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: 20, kind: 'bullet', depth: 1 }] } };

function intent(snapshot, object, currentFormat = null, changes = {}) {
  return { requestId: randomUUID(), draftScope: snapshot.draftScope, observedRevision: snapshot.revision,
    currentObject: object, currentFormat, target: 'sticky', ...changes };
}

async function fixture(t, start = startServer) {
  const database = await temporaryDatabase();
  const clients = new Set();
  const options = { staticDir: null, secureCookies: false, authRateLimit: false };
  let app = await start(database.path, options);
  async function stop() {
    try { await Promise.all([...clients].map(client => client.close())); }
    finally { clients.clear(); await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, reader, outsider] = await Promise.all(['Lou', 'Jo', 'Sami', 'Camille'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, headers = {}) => request(app.url, path,
    { cookie: actor?.cookie, method, body, headers: { ...(actor && { 'X-Canevif-Account': actor.id }), ...headers } });
  async function createBoard(name) {
    const made = await call(owner, '/api/boards', 'POST', { name });
    assert.equal(made.status, 201);
    return made.data.board;
  }
  const board = await createBoard('Conversion de recette');
  const path = `/api/boards/${board.id}`;
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    assert.equal((await call(owner, path + '/share', 'POST', { email: member.email, role })).status, 200);
  }
  async function open(actor, rich = true, tagReset = false, shapeConversion = false, shapeTargets = false, extra = []) {
    const query = [['account', actor.id], ...(rich
      ? [['richText', '1'], ['richTextLinks', '1'], ['richTextLists', '1']] : []),
    ...(tagReset ? [['objectConversionTagReset', '1']] : []),
    ...(shapeConversion ? [['richTextShapeLabels', '1'], ['objectShapeConversions', '1']] : []),
    ...(shapeTargets ? [['objectShapeConversionTargets', '1']] : []), ...extra];
    const live = connectBoard(app.url, board.id, actor.cookie, query);
    clients.add(live);
    await live.open;
    return { live, snapshot: await live.next(frame => frame.type === 'snapshot') };
  }
  async function scene(actor = owner) {
    const response = await call(actor, path);
    assert.equal(response.status, 200);
    return response.data;
  }
  async function send(client, op, type = 'op') {
    client.live.send({ type, draftScope: client.snapshot.draftScope, op });
    return client.live.next(frame => frame.op?.id === op.id || frame.opId === op.id);
  }
  async function add(client, fields = {}) {
    const object = { id: randomUUID(), type: 'text', text: body, x: -40, y: 80, w: 190, h: 140,
      color: '#523186', linkUrl: destination, ...fields };
    const accepted = await send(client, { id: randomUUID(), kind: 'create', object });
    assert.equal(accepted.type, 'op', accepted.code);
    return { object: accepted.op.object, generation: accepted.revision };
  }
  function convert(actor, input, headers, id = input.currentObject.id) {
    return call(actor, `${path}/object-conversion/${id}`, 'POST', input, headers);
  }
  return { database, owner, editor, reader, outsider, createBoard, path, call, open, scene, send, add, convert,
    async restart(factory = start) { await stop(); app = await factory(database.path, options); } };
}

function startWithNoteGrants(enabled) {
  return (dbPath, options) => {
    const previous = process.env.CANEVIF_BOARD_NOTE_API;
    try {
      process.env.CANEVIF_BOARD_NOTE_API = enabled ? '1' : '';
      return startServer(dbPath, options);
    } finally {
      if (previous === undefined) delete process.env.CANEVIF_BOARD_NOTE_API;
      else process.env.CANEVIF_BOARD_NOTE_API = previous;
    }
  };
}

async function applyRichFormat(f, client, object, revision) {
  const styled = await f.send(client, { id: randomUUID(), kind: 'update', objectId: object.id, observedRevision: revision,
    patch: {}, expectedText: object.text, expectedTextFormat: null, textFormat: format }, 'op-rich-text');
  assert.equal(styled.type, 'op', styled.code);
  return styled.textFormat;
}

async function appliedConversion(f, actor, input, expectedStatus = 201) {
  const response = await f.convert(actor, input);
  assert.equal(response.status, expectedStatus, JSON.stringify(response.data));
  const { receipt } = response.data;
  assert.deepEqual(receipt, { requestId: input.requestId, objectId: input.currentObject.id,
    type: input.target, revision: receipt.revision });
  return receipt;
}

function incarnation(database, objectId) {
  const db = new DatabaseSync(database.path, { readOnly: true });
  try { return db.prepare('SELECT created_revision FROM board_objects WHERE id = ? AND deleted = 0').get(objectId).created_revision; }
  finally { db.close(); }
}

test('a conversion and its inverse keep identity, format, comments and legacy text ink', async t => {
  const f = await fixture(t);
  const [owner, legacy] = await Promise.all([f.open(f.owner), f.open(f.reader, false)]);
  const { object, generation } = await f.add(owner);
  const confirmedFormat = await applyRichFormat(f, owner, object, generation);
  const comment = await f.call(f.editor, f.path + '/comments', 'POST', { objectId: object.id, text: 'À relire' });
  assert.equal(comment.status, 201);
  const before = await f.scene();
  const convert = intent(before, object, confirmedFormat);
  const receipt = await appliedConversion(f, f.owner, convert);
  assert.equal(receipt.revision, before.revision + 1);
  for (const client of [owner, legacy]) {
    const frame = await client.live.next(message => message.op?.id === convert.requestId);
    assert.equal(frame.revision, receipt.revision);
    assert.deepEqual(frame.op, { id: convert.requestId, kind: 'update', objectId: object.id,
      patch: { type: 'sticky', textColor: object.color, fill: '#fff1a5' } });
  }
  assert.deepEqual(await appliedConversion(f, f.owner, convert, 200), receipt);
  const after = await f.scene();
  const note = { ...object, type: 'sticky', textColor: object.color, fill: '#fff1a5' };
  assert.deepEqual(after.objects, [note]);
  assert.equal(incarnation(f.database, object.id), generation);
  const reader = (await f.open(f.reader)).snapshot;
  assert.deepEqual(reader.textFormats, [{ objectId: object.id, format: confirmedFormat }]);
  assert.deepEqual(reader.comments, [comment.data.comment]);

  const undo = intent(after, note, confirmedFormat, { target: 'text', previousId: receipt.requestId });
  const undone = await appliedConversion(f, f.owner, undo);
  assert.equal(undone.revision, receipt.revision + 1);
  const restored = await f.scene();
  assert.deepEqual(restored.objects, [object]);
  assert.equal(incarnation(f.database, object.id), generation);
  const redo = intent(restored, object, confirmedFormat, { previousId: undone.requestId });
  const redone = await appliedConversion(f, f.owner, redo);
  assert.equal(redone.revision, undone.revision + 1);
  const resumed = await f.scene();
  assert.deepEqual(resumed.objects, [note]);
  assert.deepEqual(await appliedConversion(f, f.owner, undo, 200), undone);
  assert.equal((await f.convert(f.owner, intent(resumed, note, confirmedFormat, {
    target: 'text', previousId: receipt.requestId,
  }))).data.code, 'object_conversion_changed');
  const history = await f.call(f.reader, f.path + '/history');
  assert.deepEqual(history.data.history.slice(0, 3).map(({ kind, objectId }) => [kind, objectId]),
    Array.from({ length: 3 }, () => ['update', object.id]));
  const sameFormat = { kind: 'update', objectId: object.id, patch: {}, expectedText: object.text,
    expectedTextFormat: confirmedFormat, textFormat: confirmedFormat };
  const staleEdit = await f.send(owner, { ...sameFormat, id: randomUUID(), observedRevision: before.revision }, 'op-rich-text');
  assert.equal(staleEdit.code, 'object_replaced');
  const currentEdit = await f.send(owner, { ...sameFormat, id: randomUUID(), observedRevision: resumed.revision }, 'op-rich-text');
  assert.equal(currentEdit.type, 'op', currentEdit.code);
  await f.restart();
  assert.deepEqual((await f.open(f.reader)).snapshot.textFormats, [{ objectId: object.id, format: confirmedFormat }]);
  assert.deepEqual((await f.scene()).objects, [note]);
});

test('conversion rejects unauthorized and stale commands and leaves the scene consistent after a rejected inverse', async t => {
  const f = await fixture(t);
  const [owner, editor] = await Promise.all([f.open(f.owner), f.open(f.editor)]);
  const { object } = await f.add(owner);
  const firstScene = await f.scene();
  const first = intent(firstScene, object);
  assert.equal((await f.convert(null, first)).status, 401);
  assert.equal((await f.convert(f.reader, first)).status, 403);
  assert.equal((await f.convert(f.outsider, first)).status, 404);
  assert.equal((await f.convert(f.owner, first, { 'X-Canevif-Account': f.editor.id })).data.code, 'object_conversion_account_changed');
  assert.equal((await f.convert(f.editor, first)).data.code, 'write_scope_changed');
  assert.equal((await f.convert(f.owner, first, undefined, randomUUID())).status, 400);
  const forged = await f.send(owner, { id: randomUUID(), kind: 'update', objectId: object.id, patch: { type: 'sticky' } });
  assert.equal(forged.code, 'invalid_request');
  assert.deepEqual((await f.scene()).objects, [object]);

  for (const text of ['Révision concurrente', object.text]) {
    const updated = await f.send(editor, { id: randomUUID(), kind: 'update', objectId: object.id, patch: { text } });
    assert.equal(updated.type, 'op', updated.code);
  }
  assert.equal((await f.convert(f.owner, first)).data.code, 'object_conversion_changed');
  const fresh = intent(await f.scene(f.editor), object);
  const confirmed = await appliedConversion(f, f.editor, fresh);
  assert.equal((await f.convert(f.owner, intent(await f.scene(), object))).data.code, 'object_conversion_changed');
  const after = await f.scene(f.editor);
  const undo = intent(after, after.objects[0], null, { target: 'text', previousId: confirmed.requestId });
  const lock = await f.send(owner, { id: randomUUID(), kind: 'update', objectId: object.id, patch: { locked: true } });
  assert.equal(lock.type, 'op', lock.code);
  assert.equal((await f.convert(f.editor, undo)).data.code, 'object_locked');
  const locked = await f.scene();
  assert.equal(locked.revision, confirmed.revision + 1);
  assert.equal(locked.objects[0].type, 'sticky');
  assert.equal(locked.objects[0].locked, true);
});

test('active linked origins and private workshops protect an otherwise editable original', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const { object } = await f.add(owner);
  const target = await f.createBoard('Copie de recette');
  const targetPath = `/api/boards/${target.id}`;
  const { data: linkedBoard } = await f.call(f.owner, targetPath);
  const linked = await f.call(f.owner, targetPath + '/synced-copies', 'POST', { id: randomUUID(),
    sourceBoardId: f.path.split('/').at(-1), sourceObjectId: object.id, x: 0, y: 0, draftScope: linkedBoard.draftScope });
  assert.equal(linked.status, 201);
  const before = await f.scene();
  assert.equal((await f.convert(f.owner, intent(before, object))).data.code, 'object_conversion_unavailable');
  const { object: free } = await f.add(owner, { x: 240 });
  const privateStart = await f.call(f.owner, f.path + '/private-workshop', 'POST', {
    action: 'start', anonymous: true, allowOthersToClose: false,
  });
  assert.equal(privateStart.status, 200);
  const privateScene = await f.scene();
  assert.equal((await f.convert(f.owner, intent(privateScene, free))).data.code, 'object_conversion_private_workshop');
  assert.deepEqual((await f.scene()).objects, [object, free]);
});

test('a sticky becomes a paragraph with exact style recovery and a compatible legacy snapshot', async t => {
  const f = await fixture(t);
  const [owner, legacy] = await Promise.all([f.open(f.owner, true, true), f.open(f.reader)]);
  const { object, generation } = await f.add(owner, { type: 'sticky', color: '#fce27d', shape: 'ellipse', fontSize: 24, layer: 9, tags: [] });
  const confirmedFormat = await applyRichFormat(f, owner, object, generation);
  const added = await f.call(f.editor, f.path + '/comments', 'POST', { objectId: object.id, text: 'Commentaire conservé' });
  assert.equal(added.status, 201);
  const noteEditors = () => f.call(f.owner, f.path + '/note-last-editors').then(response => response.data.editors);
  const attribution = await noteEditors();
  assert.equal(attribution.find(item => item.objectId === object.id)?.name, 'Lou');
  const before = await f.scene();
  const toText = intent(before, object, confirmedFormat, { target: 'text' });
  const first = await appliedConversion(f, f.owner, toText);
  const currentOp = await owner.live.next(message => message.op?.id === toText.requestId);
  assert.deepEqual(currentOp.op.patch, { type: 'text', color: null, tags: [] });
  const { color, tags, ...kept } = object;
  assert.equal(color, '#fce27d');
  assert.deepEqual(tags, []);
  const paragraph = { ...kept, type: 'text' };
  const legacyView = await legacy.live.next(message => message.type === 'snapshot' && message.revision === first.revision);
  assert.deepEqual(legacyView.objects, [paragraph]);
  assert.deepEqual(legacyView.textFormats, [{ objectId: object.id, format: confirmedFormat }]);
  const converted = await f.scene();
  assert.deepEqual(converted.objects, [paragraph]);
  assert.deepEqual(converted.comments, [added.data.comment]);
  assert.deepEqual(await noteEditors(), []);

  const undo = intent(converted, paragraph, confirmedFormat, { previousId: first.requestId });
  const undone = await appliedConversion(f, f.owner, undo);
  assert.deepEqual((await f.scene()).objects, before.objects);
  assert.deepEqual(await noteEditors(), attribution);
  const restored = await legacy.live.next(message => message.op?.id === undo.requestId);
  assert.deepEqual(restored.op.patch, { type: 'sticky', color, tags });
  const redo = intent(await f.scene(), object, confirmedFormat, { previousId: undone.requestId, target: 'text' });
  await appliedConversion(f, f.owner, redo);
  assert.deepEqual((await f.scene()).objects, [paragraph]);
  assert.equal(incarnation(f.database, object.id), generation);
});

test('note-only data and an active attribution badge refuse conversion before the journal changes', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const tagged = await f.add(owner, { type: 'sticky', tags: ['Prioritaire'] });
  const sketched = await f.add(owner, { type: 'sticky', stickySketch: [[[200, 300], [720, 340]]] });
  const reacted = await f.add(owner, { type: 'sticky' });
  const badged = await f.add(owner, { type: 'sticky' });
  assert.equal((await f.call(f.editor, f.path + '/sticky-reactions/' + reacted.object.id, 'PUT', {
    kind: 'approve', createdRevision: reacted.generation, present: true,
  })).status, 200);
  const setup = await f.scene();
  const badgeEndpoint = f.path + '/note-last-editors';
  const badge = show => f.call(f.owner, badgeEndpoint, 'PUT', { ids: [badged.object.id], show,
    observedRevision: setup.revision, draftScope: setup.draftScope });
  assert.equal((await badge(true)).status, 200);
  const before = await f.scene();
  for (const [candidate, reason] of [[tagged, /étiquettes/u], [sketched, /croquis/u], [reacted, /réactions/u], [badged, /badge/u]]) {
    const refused = await f.convert(f.owner, intent(before, candidate.object, null, { target: 'text' }));
    assert.equal(refused.status, 409);
    assert.equal(refused.data.code, 'object_conversion_note_dependencies');
    assert.match(refused.data.message, reason);
    assert.equal((await f.scene()).revision, before.revision);
  }
  assert.deepEqual((await f.scene()).objects, before.objects);
  assert.equal((await badge(false)).status, 200);
  await appliedConversion(f, f.owner, intent(await f.scene(), badged.object, null, { target: 'text' }));
});

test('an active note-management grant keeps ownership of its note across server settings changes', async t => {
  const f = await fixture(t, startWithNoteGrants(true));
  const grantPath = f.path + '/note-grants';
  const issued = await f.call(f.owner, grantPath, 'POST', { label: 'Gestion de recette', lifetime: '1h', scope: 'manage-created' });
  assert.equal(issued.status, 201, issued.data.message);
  const { grant, token } = issued.data;
  const notesPath = '/api/v1' + f.path.slice('/api'.length) + '/sticky-notes';
  const bearer = { Authorization: 'Bearer ' + token };
  const published = await f.call(null, notesPath, 'POST', { text: 'Note de gestion', x: 50, y: 80 },
    { ...bearer, 'Idempotency-Key': randomUUID() });
  assert.equal(published.status, 201, published.data.message);
  const scene = await f.scene();
  const [note] = scene.objects;
  const convert = intent(scene, note, null, { target: 'text' });
  assert.equal((await f.call(null, notesPath + '/' + note.id, 'GET', undefined, bearer)).status, 200);
  assert.equal((await f.convert(f.editor, { ...convert, draftScope: (await f.scene(f.editor)).draftScope })).data.code,
    'object_conversion_note_dependencies');

  await f.restart(startWithNoteGrants(false));
  assert.equal((await f.convert(f.owner, convert)).data.code, 'object_conversion_note_dependencies');
  assert.deepEqual((await f.scene()).objects, [note]);
  await f.restart();
  assert.equal((await f.call(f.owner, grantPath + '/' + grant.id, 'DELETE')).status, 200);
  await appliedConversion(f, f.owner, convert);
  assert.equal((await f.scene()).objects[0].type, 'text');
});

test('a simple ellipse keeps its witness and projects rich text for historical readers in both directions', async t => {
  const f = await fixture(t);
  const [owner, legacy] = await Promise.all([f.open(f.owner, true, false, true), f.open(f.reader)]);
  assert.equal(owner.snapshot.objectShapeConversions, true);
  assert.equal(legacy.snapshot.objectShapeConversions, undefined);
  const { object, generation } = await f.add(owner, { type: 'ellipse', strokeWidth: 3, x: -40, y: 80, w: 190, h: 140 });
  const confirmedFormat = await applyRichFormat(f, owner, object, generation);
  const added = await f.call(f.editor, f.path + '/comments', 'POST', { objectId: object.id, text: 'Commentaire conservé' });
  assert.equal(added.status, 201);
  const before = await f.scene();
  assert.deepEqual((await f.open(f.reader)).snapshot.textFormats, []);
  const toSticky = intent(before, object, confirmedFormat);
  const receipt = await appliedConversion(f, f.owner, toSticky);
  const posted = await owner.live.next(message => message.op?.id === toSticky.requestId);
  assert.deepEqual(posted.op.patch, { type: 'sticky', textAlign: 'left', fill: '#fff1a5', stroke: object.color, shape: 'ellipse' });
  const note = { ...object, ...posted.op.patch };
  const firstView = await legacy.live.next(message => message.type === 'snapshot' && message.revision === receipt.revision);
  assert.deepEqual(firstView.objects, [note]);
  assert.deepEqual(firstView.textFormats, [{ objectId: object.id, format: confirmedFormat }]);
  assert.deepEqual(firstView.comments, [added.data.comment]);
  const current = await f.scene();
  assert.equal((await f.convert(f.owner, intent(current, note, confirmedFormat, { target: 'rect', previousId: receipt.requestId }))).data.code,
    'object_conversion_changed');
  const undo = intent(current, note, confirmedFormat, { target: 'ellipse', previousId: receipt.requestId });
  const undone = await appliedConversion(f, f.owner, undo);
  const reverted = await owner.live.next(message => message.op?.id === undo.requestId);
  assert.deepEqual(reverted.op.patch, { type: 'ellipse', textAlign: null, fill: null, stroke: null, shape: null });
  const secondView = await legacy.live.next(message => message.type === 'snapshot' && message.revision === undone.revision);
  assert.deepEqual(secondView.objects, [object]);
  assert.deepEqual(secondView.textFormats, []);
  const redo = intent(await f.scene(), object, confirmedFormat, { previousId: undone.requestId });
  await appliedConversion(f, f.owner, redo);
  assert.deepEqual((await f.scene()).objects, [note]);
  assert.equal(incarnation(f.database, object.id), generation);

  const stale = await f.send(owner, { id: randomUUID(), kind: 'update', objectId: object.id, observedRevision: before.revision,
    expectedText: object.text, expectedTextFormat: confirmedFormat, textFormat: confirmedFormat, patch: {} }, 'op-rich-text');
  assert.equal(stale.code, 'object_replaced');
});

test('a rounded rectangle becomes a paragraph directly, with exact history and compatible rich label projections', async t => {
  const f = await fixture(t);
  const capabilities = [['objectShapeParagraphs', '1'], ['textBackgrounds', '1']];
  const [editor, previous, older] = await Promise.all([f.open(f.editor, true, true, true, true, capabilities),
    f.open(f.owner, true, true, true, true), f.open(f.reader)]);
  assert.equal(editor.snapshot.objectShapeParagraphs, true);
  assert.equal(previous.snapshot.objectShapeParagraphs, undefined);
  assert.equal((await f.open(f.owner, true, true, true, true, [...capabilities, ['richTextLinks', '1']])).snapshot.objectShapeParagraphs, undefined);
  const { object, generation } = await f.add(editor, { type: 'rect', shape: 'rounded-rectangle', fill: '#ead1dc',
    stroke: '#023047', strokeWidth: 0, textAlign: 'right', fontWeight: 'bold', fontStyle: 'italic', opacity: .8 });
  const confirmed = await applyRichFormat(f, editor, object, generation);
  const comment = await f.call(f.owner, f.path + '/comments', 'POST', { objectId: object.id, text: 'À vérifier' });
  assert.equal(comment.status, 201);
  const before = await f.scene(f.editor);
  const input = intent(before, object, confirmed, { target: 'text' });
  assert.equal((await f.convert(f.reader, input)).status, 403);
  const receipt = await appliedConversion(f, f.editor, input);
  assert.deepEqual(await appliedConversion(f, f.editor, input, 200), receipt);
  assert.equal((await f.convert(f.editor, { ...input, target: 'sticky' })).data.code, 'object_conversion_changed');
  const patch = (await editor.live.next(frame => frame.op?.id === input.requestId)).op.patch;
  assert.deepEqual(patch, { type: 'text', shape: null, fill: null, stroke: null, strokeWidth: null, color: null,
    textColor: '#29263d', fontSize: 17 });
  const paragraph = { id: object.id, type: 'text', x: object.x, y: object.y, w: object.w, h: object.h, linkUrl: destination,
    text: body, textAlign: 'right', fontWeight: 'bold', fontStyle: 'italic', opacity: .8, fontSize: 17, textColor: '#29263d' };
  for (const client of [previous, older]) {
    const snapshot = await client.live.next(frame => frame.type === 'snapshot' && frame.revision === receipt.revision);
    assert.deepEqual(snapshot.objects, [paragraph]);
    assert.deepEqual(snapshot.comments, [comment.data.comment]);
    assert.deepEqual(snapshot.textFormats, [{ objectId: object.id, format: confirmed }]);
  }
  const current = await f.scene(f.editor);
  assert.equal(current.revision, before.revision + 1);
  assert.deepEqual(current.objects, [paragraph]);
  const stale = await f.send(editor, { id: randomUUID(), kind: 'update', objectId: object.id, observedRevision: before.revision,
    expectedText: object.text, expectedTextFormat: confirmed, textFormat: confirmed, patch: {} }, 'op-rich-text');
  assert.equal(stale.code, 'object_replaced');
  const undo = intent(current, paragraph, confirmed, { target: 'rect', previousId: input.requestId });
  assert.equal((await f.convert(f.editor, { ...undo, target: 'ellipse' })).data.code, 'object_conversion_changed');
  const undone = await appliedConversion(f, f.editor, undo);
  const restored = await older.live.next(frame => frame.type === 'snapshot' && frame.revision === undone.revision);
  assert.deepEqual(restored.objects, [object]);
  assert.deepEqual(restored.textFormats, []);
  const redone = await appliedConversion(f, f.editor, intent(await f.scene(f.editor), object, confirmed,
    { target: 'text', previousId: undone.requestId }));
  assert.deepEqual((await f.scene()).objects, [paragraph]);
  assert.equal(incarnation(f.database, object.id), generation);

  const background = await f.send(editor, { id: randomUUID(), kind: 'update', objectId: object.id, patch: {},
    expectedTextBackground: { observedRevision: redone.revision, expectedColor: null, color: '#bde9e1' } }, 'op-text-background');
  assert.equal(background.type, 'op', background.code);
  const blocked = intent(await f.scene(f.editor), paragraph, confirmed, { target: 'rect', previousId: redone.requestId });
  assert.equal((await f.convert(f.editor, blocked)).data.code, 'object_conversion_changed');
  assert.equal((await f.scene()).revision, background.revision);
});

test('a direct conversion cannot reveal the background of an earlier paragraph on the same object', async t => {
  const f = await fixture(t);
  const connect = () => f.open(f.owner, true, true, true, true, [['objectShapeParagraphs', '1'], ['textBackgrounds', '1']]);
  const owner = await connect();
  const { object, generation } = await f.add(owner, { fontSize: 24 });
  const background = await f.send(owner, { id: randomUUID(), kind: 'update', objectId: object.id, patch: {},
    expectedTextBackground: { observedRevision: generation, expectedColor: null, color: '#bde9e1' } }, 'op-text-background');
  assert.equal(background.textBackground, '#bde9e1');
  await appliedConversion(f, f.owner, intent(await f.scene(), object, null, { target: 'rect' }));
  const shaped = await f.scene();
  await appliedConversion(f, f.owner, intent(shaped, shaped.objects[0], null, { target: 'text' }));
  const { snapshot } = await connect();
  assert.deepEqual(snapshot.textBackgrounds, []);
  const { color, ...label } = object;
  assert.deepEqual(snapshot.objects, [{ ...label, textColor: color }]);
});

test('workshop restrictions and dependent or specialized shape objects refuse conversion before a commit', async t => {
  const f = await fixture(t);
  const [owner, editor] = await Promise.all([f.open(f.owner, true, false, true), f.open(f.editor, true, false, true)]);
  const { object } = await f.add(owner, { type: 'rect', shape: 'rectangle' });
  const { object: peer } = await f.add(owner, { type: 'ellipse', x: -220 });
  const { object: anchored } = await f.add(owner, { type: 'rect', x: 220 });
  const { object: endpoint } = await f.add(owner, { type: 'ellipse', x: 410 });
  const { object: diamond } = await f.add(owner, { type: 'rect', shape: 'diamond', x: 600 });
  const { object: rotated } = await f.add(owner, { type: 'ellipse', rotation: 20 });
  const { object: frame } = await f.add(owner, { type: 'frame', x: -80, y: 0, w: 440, h: 320 });
  const { object: child } = await f.add(owner, { type: 'rect', frameParentId: frame.id });
  const connector = await f.send(owner, { id: randomUUID(), kind: 'create', object: {
    id: randomUUID(), type: 'connector', fromId: anchored.id, toId: endpoint.id, x: 0, y: 0, w: 200, h: 40,
  } });
  assert.equal(connector.type, 'op', connector.code);
  const before = await f.scene(f.editor);
  assert.equal((await f.convert(f.editor, intent(before, anchored))).data.code, 'object_conversion_shape_dependencies');
  assert.equal((await f.convert(f.editor, intent(before, diamond))).data.code, 'object_conversion_unavailable');
  assert.equal((await f.convert(f.editor, intent(before, anchored, null, { target: 'text' }))).data.code, 'object_conversion_shape_dependencies');
  for (const source of [diamond, rotated]) {
    assert.equal((await f.convert(f.editor, intent(before, source, null, { target: 'text' }))).data.code, 'object_conversion_unavailable');
  }
  assert.deepEqual((await f.scene(f.editor)).objects, before.objects);
  const first = await appliedConversion(f, f.editor, intent(before, object));
  const after = await f.scene(f.editor);
  const note = after.objects.find(candidate => candidate.id === object.id);
  const policyPath = f.path + '/workshop/tools?shapeTools=1';
  const policy = (active, expectedVersion) => f.call(f.owner, policyPath, 'PATCH', {
    active, expectedVersion, draftScope: owner.snapshot.draftScope, images: true, drawing: true, shapes: false,
  });
  assert.equal((await policy(true, 0)).status, 200);
  assert.equal((await f.convert(f.editor, intent(after, note, null, { target: 'rect' }))).data.code, 'workshop_tool_restricted');
  assert.equal((await f.convert(f.editor, intent(after, peer))).data.code, 'workshop_tool_restricted');
  assert.equal((await f.convert(f.editor, intent(after, peer, null, { target: 'text' }))).data.code, 'workshop_tool_restricted');
  assert.equal((await f.convert(f.editor, intent(after, peer, null, { target: 'text', previousId: first.requestId }))).data.code, 'object_conversion_changed');
  assert.equal((await f.scene(f.editor)).revision, after.revision);
  // Annuler ne demande aucun outil : la preuve de la première conversion remet l’objet tel qu’il était.
  await appliedConversion(f, f.editor, intent(after, note, null, { target: 'rect', previousId: first.requestId }));
  const restored = await f.scene(f.editor);
  assert.deepEqual(restored.objects, before.objects);
  assert.equal((await policy(false, 1)).status, 200);
  await appliedConversion(f, f.editor, intent(restored, child));
  const converted = (await f.scene(f.editor)).objects.find(candidate => candidate.id === child.id);
  assert.deepEqual([converted.type, converted.frameParentId], ['sticky', frame.id]);
});

test('a sticky becomes a rectangle with exact recovery and snapshots for each older reader', async t => {
  const f = await fixture(t);
  const [owner, previous, older] = await Promise.all([f.open(f.owner, true, true, true, true),
    f.open(f.editor, true, true, true), f.open(f.reader)]);
  assert.equal(owner.snapshot.objectShapeConversionTargets, true);
  assert.equal(previous.snapshot.objectShapeConversions, true);
  assert.equal(previous.snapshot.objectShapeConversionTargets, undefined);
  const { object, generation } = await f.add(owner, { type: 'sticky', shape: 'ellipse', color: '#fce27d', tags: [] });
  const confirmedFormat = await applyRichFormat(f, owner, object, generation);
  const comment = await f.call(f.editor, f.path + '/comments', 'POST', { objectId: object.id, text: 'Commentaire conservé' });
  assert.equal(comment.status, 201);
  const before = await f.scene();
  const convert = intent(before, object, confirmedFormat, { target: 'rect' });
  const receipt = await appliedConversion(f, f.owner, convert);
  const committed = await owner.live.next(message => message.op?.id === convert.requestId);
  assert.deepEqual(committed.op.patch, { type: 'rect', shape: 'rectangle', fill: object.color, color: null, stroke: '#25244614',
    strokeWidth: 1, textAlign: 'center', tags: [] });
  const { color, tags, ...kept } = object;
  assert.deepEqual(tags, []);
  const expected = { ...kept, type: 'rect', shape: 'rectangle', fill: color, stroke: '#25244614', strokeWidth: 1, textAlign: 'center' };
  for (const [reader, formats] of [[previous, [{ objectId: object.id, format: confirmedFormat }]], [older, []]]) {
    const snapshot = await reader.live.next(message => message.type === 'snapshot' && message.revision === receipt.revision);
    assert.deepEqual(snapshot.objects, [expected]);
    assert.deepEqual(snapshot.comments, [comment.data.comment]);
    assert.deepEqual(snapshot.textFormats, formats);
  }
  const after = await f.scene();
  assert.deepEqual(after.objects, [expected]);
  assert.equal((await f.convert(f.owner, intent(after, expected, confirmedFormat, {
    target: 'text', previousId: receipt.requestId,
  }))).data.code, 'object_conversion_changed');
  const undone = await appliedConversion(f, f.owner, intent(after, expected, confirmedFormat, { previousId: receipt.requestId }));
  const restored = await previous.live.next(message => message.type === 'snapshot' && message.revision === undone.revision);
  assert.deepEqual(restored.objects, [object]);
  const restoredOlder = await older.live.next(message => message.type === 'snapshot' && message.revision === undone.revision);
  assert.deepEqual(restoredOlder.textFormats, [{ objectId: object.id, format: confirmedFormat }]);
  const redone = await appliedConversion(f, f.owner, intent(await f.scene(), object, confirmedFormat, {
    target: 'rect', previousId: undone.requestId,
  }));
  assert.deepEqual((await f.scene()).objects, [expected]);
  assert.equal(incarnation(f.database, object.id), generation);
  assert.equal(redone.revision, undone.revision + 1);
});

test('new shape targets retain note dependency checks and the workshop restriction', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner, true, true, true, true);
  const { object: note } = await f.add(owner, { type: 'sticky', tags: ['Prioritaire'] });
  const { object: paragraph } = await f.add(owner, { type: 'text', x: 240 });
  const { object: rotated } = await f.add(owner, { type: 'text', x: 410, rotation: 20 });
  const before = await f.scene(f.editor);
  assert.equal((await f.convert(f.editor, intent(before, note, null, { target: 'ellipse' }))).data.code,
    'object_conversion_note_dependencies');
  assert.equal((await f.convert(f.editor, intent(before, rotated, null, { target: 'rect' }))).data.code, 'object_conversion_unavailable');
  const limits = await f.call(f.owner, f.path + '/workshop/tools?shapeTools=1', 'PATCH', {
    draftScope: owner.snapshot.draftScope, expectedVersion: 0, active: true, images: true, drawing: true, shapes: false,
  });
  assert.equal(limits.status, 200);
  assert.equal((await f.convert(f.editor, intent(before, paragraph, null, { target: 'rect' }))).data.code, 'workshop_tool_restricted');
  assert.equal((await f.scene()).revision, before.revision);
  assert.deepEqual((await f.scene()).objects, before.objects);
});

test('the previous binary reads converted objects and the current binary resumes their inverses', {
  skip: previousServer ? false : 'Set CANEVIF_OBJECT_CONVERSION_PREVIOUS to server/index.mjs of the exact predecessor.',
}, async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner, true, false, true, true);
  const { object, generation } = await f.add(owner, { type: 'sticky', tags: [] });
  const confirmedFormat = await applyRichFormat(f, owner, object, generation);
  const convert = intent(await f.scene(), object, confirmedFormat, { target: 'text' });
  const receipt = await appliedConversion(f, f.owner, convert);
  const { object: shape, generation: shapeGeneration } = await f.add(owner, { type: 'ellipse', x: 220 });
  const shapeFormat = await applyRichFormat(f, owner, shape, shapeGeneration);
  const shapeReceipt = await appliedConversion(f, f.owner, intent(await f.scene(), shape, shapeFormat));
  const { object: paragraph, generation: paragraphGeneration } = await f.add(owner, { x: 410 });
  const paragraphFormat = await applyRichFormat(f, owner, paragraph, paragraphGeneration);
  const paragraphReceipt = await appliedConversion(f, f.owner, intent(await f.scene(), paragraph, paragraphFormat, { target: 'rect' }));
  const { object: ellipse } = await f.add(owner, { type: 'ellipse', shape: 'ellipse', strokeWidth: 4, textColor: '#004477', fontSize: 24 });
  const direct = await appliedConversion(f, f.owner, intent(await f.scene(), ellipse, null, { target: 'text' }));
  const current = await f.scene();
  const restoreEllipse = intent(current, current.objects[3], null, { target: 'ellipse', previousId: direct.requestId });
  await f.restart(async (dbPath, options) => {
    const { createCanevifServer } = await import(pathToFileURL(previousServer).href);
    const app = createCanevifServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
  });
  assert.deepEqual((await f.scene()).objects, current.objects);
  const unsupported = await f.convert(f.owner, restoreEllipse);
  assert.ok([400, 409].includes(unsupported.status), JSON.stringify(unsupported.data));
  assert.equal((await f.scene()).revision, current.revision);
  const oldFormats = (await f.open(f.owner, true, false, true)).snapshot.textFormats;
  assert.equal(oldFormats.length, 3);
  assert.deepEqual(oldFormats.find(item => item.objectId === object.id)?.format, confirmedFormat);
  assert.deepEqual(oldFormats.find(item => item.objectId === shape.id)?.format, shapeFormat);
  assert.deepEqual(oldFormats.find(item => item.objectId === paragraph.id)?.format, paragraphFormat);
  const history = await f.call(f.owner, f.path + '/history');
  assert.deepEqual([history.status, history.data.history[0].revision, history.data.history[0].kind], [200, direct.revision, 'update']);
  await f.restart();
  await appliedConversion(f, f.owner, restoreEllipse);
  await appliedConversion(f, f.owner, intent(await f.scene(), current.objects[0], confirmedFormat, {
    previousId: receipt.requestId,
  }));
  await appliedConversion(f, f.owner, intent(await f.scene(), current.objects[1], shapeFormat, {
    target: 'ellipse', previousId: shapeReceipt.requestId,
  }));
  await appliedConversion(f, f.owner, intent(await f.scene(), current.objects[2], paragraphFormat, {
    target: 'text', previousId: paragraphReceipt.requestId,
  }));
  assert.equal(incarnation(f.database, object.id), generation);
  assert.equal(incarnation(f.database, shape.id), shapeGeneration);
  assert.equal(incarnation(f.database, paragraph.id), paragraphGeneration);
  assert.deepEqual((await f.scene()).objects, [object, shape, paragraph, ellipse]);
});

test('a note gives up its tags and reactions only when the command says so', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const tagged = await f.add(owner, { type: 'sticky', tags: ['Prioritaire', 'À revoir'] });
  const reacted = await f.add(owner, { type: 'sticky', tags: ['Prioritaire'] });
  const sketched = await f.add(owner, { type: 'sticky', stickySketch: [[[200, 300], [720, 340]]] });
  assert.equal((await f.call(f.editor, f.path + '/sticky-reactions/' + reacted.object.id, 'PUT', {
    kind: 'approve', createdRevision: reacted.generation, present: true,
  })).status, 200);
  const at = async id => (await f.scene()).objects.find(object => object.id === id);

  const release = await appliedConversion(f, f.owner, intent(await f.scene(), tagged.object, null, { target: 'text', releases: ['tags'] }));
  const paragraph = await at(tagged.object.id);
  assert.equal(paragraph.type, 'text');
  assert.equal(paragraph.tags, undefined);
  const undone = await appliedConversion(f, f.owner, intent(await f.scene(), paragraph, null, { target: 'sticky', previousId: release.requestId }));
  assert.deepEqual(await at(tagged.object.id), tagged.object);
  await appliedConversion(f, f.owner, intent(await f.scene(), tagged.object, null, { target: 'text', previousId: undone.requestId, releases: ['tags'] }));

  // Les réactions ne reviendraient pas : le serveur le signale à part, sans rien changer.
  const before = await f.scene();
  const refused = await f.convert(f.owner, intent(before, reacted.object, null, { target: 'text', releases: ['tags'] }));
  assert.deepEqual([refused.status, refused.data.code], [409, 'object_conversion_note_reactions']);
  assert.equal((await f.scene()).revision, before.revision);
  const lost = await appliedConversion(f, f.owner, intent(before, reacted.object, null, { target: 'text', releases: ['tags', 'reactions'] }));
  await appliedConversion(f, f.owner, intent(await f.scene(), await at(reacted.object.id), null, { target: 'sticky', previousId: lost.requestId }));
  assert.deepEqual((await at(reacted.object.id)).tags, ['Prioritaire']);
  const read = await f.call(f.owner, f.path + '/sticky-reactions/' + reacted.object.id + '?revision=' + (await f.scene()).revision);
  assert.deepEqual(read.data.reactions, []);

  const croquis = await f.convert(f.owner, intent(await f.scene(), sketched.object, null, { target: 'text', releases: ['tags', 'reactions'] }));
  assert.equal(croquis.data.code, 'object_conversion_note_dependencies');
  for (const releases of [[], ['tags', 'tags'], ['sketch'], 'tags']) {
    assert.equal((await f.convert(f.owner, intent(await f.scene(), sketched.object, null, { target: 'text', releases }))).status, 400);
  }
});

test('an object under vote keeps its type until the vote ends', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const note = await f.add(owner, { type: 'sticky' });
  const id = randomUUID();
  const vote = body => f.call(f.owner, f.path + '/voting', 'POST', body);
  const started = await vote({ action: 'start', id, name: 'Priorités', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null });
  assert.ok(started.status < 300, JSON.stringify(started.data));
  const before = await f.scene();
  const refused = await f.convert(f.owner, intent(before, note.object, null, { target: 'text' }));
  assert.deepEqual([refused.status, refused.data.code], [409, 'object_conversion_voting_open']);
  assert.equal((await f.scene()).revision, before.revision);
  const ended = await vote({ action: 'close', id });
  assert.ok(ended.status < 300, JSON.stringify(ended.data));
  await appliedConversion(f, f.owner, intent(await f.scene(), note.object, null, { target: 'text' }));
});

const looksCapability = [['objectShapeParagraphs', '1'], ['objectConversionLooks', '1']];
const byId = (scene, id) => scene.objects.find(object => object.id === id);

test('a note or a paragraph takes any shape, leaves it again and history restores both exactly', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner, true, true, true, true, looksCapability);
  assert.equal(owner.snapshot.objectConversionLooks, true);
  const { object: note, generation } = await f.add(owner, { type: 'sticky', color: '#fce27d', tags: ['Prioritaire'] });
  const confirmed = await applyRichFormat(f, owner, note, generation);
  const cloud = { shape: 'ellipse', figure: 'cloud' };
  const first = await appliedConversion(f, f.owner, intent(await f.scene(), note, confirmed, { target: 'rect', look: cloud, releases: ['tags'] }));
  const shaped = byId(await f.scene(), note.id);
  assert.deepEqual([shaped.type, shaped.shape, shaped.figure, shaped.fill, shaped.tags], ['rect', 'ellipse', 'cloud', '#fce27d', undefined]);

  // Sans annoncer les formes, une page antérieure ne peut ni convertir ce nuage ni l’annuler à moitié.
  const seen = await f.scene();
  for (const changes of [{}, { target: 'text' }, { previousId: first.requestId }]) {
    assert.equal((await f.convert(f.owner, intent(seen, shaped, confirmed, changes))).data.code, 'object_conversion_unavailable');
  }
  const undone = await appliedConversion(f, f.owner, intent(seen, shaped, confirmed, { look: null, previousId: first.requestId }));
  assert.deepEqual(byId(await f.scene(), note.id), note);
  await appliedConversion(f, f.owner, intent(await f.scene(), note, confirmed, { target: 'rect', look: null, previousId: undone.requestId, releases: ['tags'] }));
  assert.deepEqual(byId(await f.scene(), note.id), shaped);

  for (const target of ['sticky', 'text']) {
    const left = await appliedConversion(f, f.owner, intent(await f.scene(), shaped, confirmed, { target, look: null }));
    const written = byId(await f.scene(), note.id);
    assert.deepEqual([written.type, written.shape, written.figure], [target, undefined, undefined]);
    await appliedConversion(f, f.owner, intent(await f.scene(), written, confirmed, { target: 'rect', look: null, previousId: left.requestId }));
    assert.deepEqual(byId(await f.scene(), note.id), shaped);
  }

  const { object: ellipse } = await f.add(owner, { type: 'ellipse', shape: 'diamond', rotation: 20, x: 300 });
  for (const changes of [{ target: 'ellipse' }, { target: 'ellipse', look: null }, { target: 'rect', look: { shape: 'star' } }, { target: 'sticky', look: { shape: 'star' } },
    { target: 'ellipse', look: { shape: 'nuage' } }, { target: 'ellipse', look: { shape: 'rectangle', figure: 'cloud' } }, { target: 'ellipse', look: { shape: 'star', fill: '#fff' } }]) {
    assert.equal((await f.convert(f.owner, intent(await f.scene(), ellipse, null, changes))).status, 400, JSON.stringify(changes));
  }
  await appliedConversion(f, f.owner, intent(await f.scene(), ellipse, null, { target: 'ellipse', look: { shape: 'star' } }));
  assert.deepEqual(byId(await f.scene(), ellipse.id), { ...ellipse, shape: 'star' });
});

test('an automatic note keeps in numbers the text size it showed, and history gives « Auto » back', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner, true, true, true, true, looksCapability);
  assert.equal(owner.snapshot.conversionTextSize, true);
  const { object: note } = await f.add(owner, { type: 'sticky', color: '#fce27d' });
  for (const [target, look] of [['rect', { shape: 'rectangle' }], ['text', null]]) {
    const seen = await f.scene();
    const kept = await appliedConversion(f, f.owner, intent(seen, note, null, { target, look, textSize: 41 }));
    const changed = byId(await f.scene(), note.id);
    assert.deepEqual([changed.type, changed.fontSize], [target, 41]);
    const undone = await appliedConversion(f, f.owner, intent(await f.scene(), changed, null, { target: 'sticky', look: null, previousId: kept.requestId }));
    assert.deepEqual(byId(await f.scene(), note.id), note);
    const redone = await appliedConversion(f, f.owner, intent(await f.scene(), note, null, { target, look: null, previousId: undone.requestId }));
    assert.deepEqual(byId(await f.scene(), note.id), changed);
    await appliedConversion(f, f.owner, intent(await f.scene(), changed, null, { target: 'sticky', look: null, previousId: redone.requestId }));
  }
  const seen = await f.scene();
  for (const changes of [{ textSize: 2 }, { textSize: '41' }, { textSize: 41, previousId: randomUUID() }]) {
    assert.equal((await f.convert(f.owner, intent(seen, note, null, { target: 'text', look: null, ...changes }))).status, 400, JSON.stringify(changes));
  }
  const { object: chosen } = await f.add(owner, { type: 'sticky', fontSize: 20, x: 300 });
  assert.equal((await f.convert(f.owner, intent(await f.scene(), chosen, null, { target: 'text', look: null, textSize: 41 }))).status, 400);
});

test('an object becomes a square, rectangular or round note, and history gives its size back', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner, true, true, true, true, looksCapability);
  assert.equal(owner.snapshot.conversionNoteFormats, true);
  const { object: shape } = await f.add(owner, { type: 'rect', shape: 'rounded-rectangle', w: 400, h: 200 });
  for (const [noteFormat, expected] of [['square', { shape: 'rounded-rectangle', w: 200, h: 200 }], ['round', { shape: 'ellipse', w: 200, h: 200 }],
    ['rectangle', { shape: 'rounded-rectangle', w: 200 * (5 / 3), h: 200 }]]) {
    const made = await appliedConversion(f, f.owner, intent(await f.scene(), shape, null, { target: 'sticky', look: null, noteFormat }));
    const changed = byId(await f.scene(), shape.id);
    assert.deepEqual({ shape: changed.shape, w: changed.w, h: changed.h }, expected);
    await appliedConversion(f, f.owner, intent(await f.scene(), changed, null, { target: 'rect', look: null, previousId: made.requestId }));
    assert.deepEqual(byId(await f.scene(), shape.id), shape);
  }
  const seen = await f.scene();
  for (const changes of [{ noteFormat: 'star' }, { noteFormat: 'square', target: 'text' }, { noteFormat: 'square', previousId: randomUUID() }]) {
    assert.equal((await f.convert(f.owner, intent(seen, shape, null, { target: 'sticky', look: null, ...changes }))).status, 400, JSON.stringify(changes));
  }
});

test('a connected object keeps its connector when it changes type', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const { object: note } = await f.add(owner, { type: 'sticky' });
  const { object: other } = await f.add(owner, { x: 400 });
  const made = await f.send(owner, { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'connector', fromId: note.id, toId: other.id, x: 0, y: 0, w: 200, h: 40 } });
  assert.equal(made.type, 'op', made.code);
  await appliedConversion(f, f.owner, intent(await f.scene(), note, null, { target: 'rect', look: { shape: 'star' } }));
  const line = byId(await f.scene(), made.op.object.id);
  assert.deepEqual([line.fromId, line.toId], [note.id, other.id]);
});

for (const layer of [undefined, 1]) test(`a link added and removed since, or a new rank, does not hold the inverse of a conversion (rank ${layer})`, async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const { object: note } = await f.add(owner, { type: 'sticky', linkUrl: undefined, layer });
  const done = await appliedConversion(f, f.owner, intent(await f.scene(), note, null, { target: 'text' }));
  for (const patch of [{ linkUrl: 'https://exemple.test/' }, { linkUrl: null }, { layer: 0.5 }]) {
    assert.equal((await f.send(owner, { id: randomUUID(), kind: 'update', objectId: note.id, patch })).type, 'op');
  }
  const scene = await f.scene();
  await appliedConversion(f, f.owner, intent(scene, scene.objects[0], null, { target: 'sticky', previousId: done.requestId }));
  assert.equal((await f.scene()).objects[0].type, 'sticky');
});

test('several objects change type together, once, or not at all', async t => {
  const f = await fixture(t);
  const [owner, editor, older] = await Promise.all([f.open(f.owner, true, true, true, true, looksCapability),
    f.open(f.editor, true, true, true, true, looksCapability), f.open(f.reader)]);
  const { object: note, generation: made } = await f.add(owner, { type: 'sticky' });
  const { object: text } = await f.add(owner, { x: 240 });
  const { object: square } = await f.add(owner, { type: 'rect', shape: 'rectangle', rotation: 15, x: 480 });
  const look = { shape: 'diamond' };
  const send = (actor, items) => f.call(actor, f.path + '/object-conversion', 'POST', { items });
  const before = await f.scene();
  const items = [note, text, square].map(object => intent(before, object, null, { target: 'rect', look }));
  const stale = [items[0], { ...items[1], currentObject: { ...text, x: 0 } }];
  assert.equal((await send(f.owner, stale)).data.code, 'object_conversion_changed');
  assert.deepEqual(await f.scene().then(({ objects, revision }) => [objects, revision]), [before.objects, before.revision]);
  assert.equal((await send(f.reader, items)).status, 403);
  assert.equal((await send(f.outsider, items)).status, 404);
  const { look: omitted, ...plain } = items[1];
  assert.deepEqual(omitted, look);
  for (const invalid of [[], [items[0], items[0]], [items[0], { ...items[1], requestId: items[0].requestId }], [items[0], plain], [items[0], { ...items[1], draftScope: randomUUID() }]]) {
    assert.equal((await send(f.owner, invalid)).status, 400);
  }

  const done = await send(f.owner, items);
  assert.equal(done.status, 201, JSON.stringify(done.data));
  assert.deepEqual(done.data.receipts.map(({ objectId, revision }) => [objectId, revision]), [note, text, square].map(({ id }, index) => [id, before.revision + index + 1]));
  for (const { requestId } of items) assert.equal((await editor.live.next(message => message.op?.id === requestId)).type, 'op');
  const snapshot = await older.live.next(message => message.type === 'snapshot' && message.revision === before.revision + 3);
  assert.deepEqual(snapshot.objects.map(({ type, shape }) => [type, shape]), Array(3).fill(['rect', 'diamond']));
  const repeated = await send(f.owner, items);
  assert.deepEqual([repeated.status, repeated.data], [200, done.data]);

  const after = await f.scene();
  const back = scene => scene.objects.map((object, index) => intent(scene, object, null, {
    target: before.objects[index].type, look: null, previousId: items[index].requestId }));
  // Un objet changé depuis, ne serait-ce que de place : rien ne s’écrit, et la réponse le nomme pour que la page demande les autres.
  assert.equal((await f.send(editor, { id: randomUUID(), kind: 'update', objectId: text.id, patch: { x: 900 } })).type, 'op');
  const changed = await f.scene();
  const partly = await send(f.owner, back(changed));
  assert.deepEqual([partly.status, partly.data.code, partly.data.objectIds], [409, 'object_conversion_changed', [text.id]]);
  assert.deepEqual(await f.scene(), changed);
  const undoing = back(changed).filter(({ currentObject }) => currentObject.id !== text.id);
  const undo = await send(f.owner, undoing);
  assert.equal(undo.status, 201, JSON.stringify(undo.data));
  assert.deepEqual((await f.scene()).objects, before.objects.map((object, index) => object.id === text.id ? changed.objects[index] : object));

  // Au rétablissement, un post-it qui a reçu une réaction depuis est nommé lui aussi : elle ne reviendrait pas.
  const current = await f.scene();
  assert.equal((await f.call(f.editor, f.path + '/sticky-reactions/' + note.id, 'PUT', { kind: 'approve', createdRevision: made, present: true })).status, 200);
  const redo = await send(f.owner, [note, square].map(({ id }, index) => intent(current, current.objects.find(object => object.id === id), null, {
    target: 'rect', look: null, previousId: undoing[index].requestId, ...(id === note.id && { releases: ['tags'] }) })));
  assert.deepEqual([redo.status, redo.data.code, redo.data.objectIds], [409, 'object_conversion_note_reactions', [note.id]]);
});
