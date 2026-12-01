import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => '/api/boards/' + id;
const exportPath = id => boardPath(id) + '/presentation-sequence/editable-export';
const frame = (text, x = 0) => ({ id: randomUUID(), type: 'frame', text, x, y: 0, w: 400, h: 300 });
const shape = (text, parent) => ({ id: randomUUID(), type: 'rect', shape: 'rectangle', text,
  x: (parent?.x ?? 0) + 35, y: 45, w: 110, h: 80, frameParentId: parent?.id });
const rank = (object, omitted = false) => ({ id: object.id, omitted });

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  let app;
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await app?.close(); } finally { await database.close(); } }
  });
  app = await startServer(database.path, { secureCookies: false, staticDir: null });
  const [owner, reader, outsider] = await Promise.all(['Lou', 'Yaël', 'Nora'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, pin = user?.id) => request(app.url, path, {
    cookie: user?.cookie, method, body, headers: pin == null ? undefined : { 'X-MonApp-Account': pin },
  });
  async function importBoard(objects, presentationSequence) {
    const result = await call(owner, '/api/boards/import', 'POST', { name: 'Présentation de recette', objects, presentationSequence });
    assert.equal(result.status, 201, result.data?.code);
    return result.data.board;
  }
  async function open(id, user = owner) {
    const socket = connectBoard(app.url, id, user.cookie, [['account', user.id]]);
    sockets.push(socket);
    await socket.open;
    const { draftScope } = await socket.next(event => event.type === 'snapshot');
    return { socket, draftScope };
  }
  return { owner, reader, outsider, call, open, importBoard,
    exportScene: (user, id, pin) => call(user, exportPath(id), 'GET', undefined, pin) };
}

async function commit({ socket, draftScope }, body) {
  const op = { id: randomUUID(), ...body };
  socket.send({ type: 'op', op, draftScope });
  const result = await socket.next(event => event.opId === op.id || event.type === 'op' && event.op.id === op.id);
  assert.equal(result.type, 'op', result.code);
}

test('editable scene requires the exact account pin and current membership, and refuses a private round', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const root = frame('Cadre accessible');
  const board = await f.importBoard([root, shape('Carte autorisée', root)]);
  const path = boardPath(board.id);
  assert.equal((await f.call(f.owner, path + '/share', 'POST', { role: 'viewer', email: f.reader.email })).status, 200);
  const visible = await f.exportScene(f.reader, board.id);
  assert.equal(visible.status, 200);
  assert.equal(visible.data.objects[1].text, 'Carte autorisée');
  assert.equal((await f.exportScene(f.owner, board.id)).status, 200);
  for (const pin of [null, f.owner.id, f.reader.id + ', ' + f.reader.id]) {
    const result = await f.exportScene(f.reader, board.id, pin);
    assert.equal(result.status, 403);
    assert.equal(result.data.code, 'editable_presentation_account_changed');
    assert.equal(Object.hasOwn(result.data, 'objects'), false);
  }
  assert.equal((await f.exportScene(null, board.id)).status, 401);
  const missing = await f.exportScene(f.reader, randomUUID());
  const forbidden = await f.exportScene(f.outsider, board.id);
  assert.equal(missing.status, 404);
  assert.deepEqual(forbidden, missing);

  const round = await f.call(f.owner, path + '/private-workshop', 'POST', {
    action: 'start', anonymous: true, allowOthersToClose: false,
  });
  assert.equal(round.status, 200);
  for (const user of [f.owner, f.reader]) {
    const blocked = await f.exportScene(user, board.id);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.code, 'editable_presentation_private_workshop');
    assert.equal(Object.hasOwn(blocked.data, 'sequence'), false);
  }
  assert.equal((await f.call(f.owner, path + '/private-workshop', 'POST', { action: 'close', roundId: round.data.round.id })).status, 200);
  assert.deepEqual((await f.exportScene(f.reader, board.id)).data, visible.data);

  assert.equal((await f.call(f.owner, path + '/share?email=' + encodeURIComponent(f.reader.email), 'DELETE')).status, 200);
  assert.deepEqual(await f.exportScene(f.reader, board.id), missing);
});

test('editable scene emits only the ordered published branches and identifies linked copies by live generation', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const first = frame('Premier cadre');
  const second = frame('Second cadre', 500);
  const omitted = frame('MarqueurCadreOmis', 900);
  const internalLink = 'https://example.test/usage-prive-endpoint';
  const included = { ...shape('Élément attendu', first), linkUrl: internalLink };
  const outside = shape('MarqueurObjetLibre');
  const omittedChild = { ...shape('MarqueurEnfantOmis', omitted), type: 'sticky' };
  const board = await f.importBoard([first, included, second, omitted, outside, omittedChild], [
    rank(second), rank(omitted, true), rank(first),
  ]);
  const path = boardPath(board.id);
  const owner = await f.open(board.id);
  const currentNote = await f.call(f.owner, path + '/presenter-notes/' + first.id);
  assert.equal(currentNote.status, 200);
  const privateNote = 'MarqueurNoteOrateurPrivée';
  const savedNote = await f.call(f.owner, path + '/presenter-notes/' + first.id, 'PUT', {
    frameRevision: currentNote.data.note.frameRevision, expectedVersion: currentNote.data.note.version, text: privateNote,
  });
  assert.equal(savedNote.status, 200);
  const privateStage = 'MarqueurPréparationPrivée';
  const staged = await f.call(f.owner, path + '/frame-stages/' + first.id, 'PUT', {
    frameRevision: currentNote.data.note.frameRevision, draftScope: owner.draftScope, expectedVersion: null, notes: [privateStage],
  });
  assert.equal(staged.status, 200, staged.data?.code);

  const original = { ...shape('MarqueurOrigineLiéePrivée'), type: 'sticky' };
  const sourceBoard = await f.importBoard([original]);
  const markerId = randomUUID();
  const markerX = 180, markerY = 50;
  const linked = await f.call(f.owner, path + '/synced-copies', 'POST', {
    id: markerId, sourceBoardId: sourceBoard.id, sourceObjectId: original.id,
    draftScope: owner.draftScope, x: markerX, y: markerY,
  });
  assert.equal(linked.status, 201, linked.data?.code);
  const unattached = await f.exportScene(f.owner, board.id);
  assert.equal(unattached.status, 200);
  assert.deepEqual(unattached.data.linkedCopyIds, []);
  assert.ok(unattached.data.objects.every(object => object.id !== markerId));
  await commit(owner, { kind: 'update', objectId: markerId, patch: { frameParentId: first.id },
    expectedFrameLayout: { x: markerX, y: markerY, parentId: null } });
  const overlapping = { ...shape('Objet de même calque', first), x: markerX, y: markerY };
  await commit(owner, { kind: 'create', object: overlapping });

  const before = await f.call(f.owner, path);
  assert.equal(before.data.objects.find(object => object.id === included.id).linkUrl, internalLink);
  const response = await f.exportScene(f.owner, board.id);
  assert.equal(response.status, 200, response.data?.code);
  assert.deepEqual(Object.keys(response.data).sort(), ['linkedCopyIds', 'objects', 'sequence']);
  const { sequence, objects, linkedCopyIds } = response.data;
  assert.deepEqual(sequence.frames, [rank(second), rank(first)]);
  assert.deepEqual(objects.map(object => object.id), [second.id, first.id, included.id, markerId, overlapping.id]);
  assert.deepEqual(linkedCopyIds, [markerId]);
  assert.ok(objects.every(object => !Object.hasOwn(object, 'linkUrl')));
  const exported = JSON.stringify(response.data);
  for (const secret of [omitted.id, omitted.text, omittedChild.text, outside.id, outside.text, privateNote, privateStage,
    sourceBoard.id, original.id, original.text, internalLink]) {
    assert.ok(!exported.includes(secret), 'Une donnée hors périmètre a été incluse.');
  }
  assert.equal((await f.call(f.owner, path)).data.revision, before.data.revision);

  await commit(owner, { kind: 'delete', objectId: markerId });
  await commit(owner, { kind: 'create', object: { ...overlapping, id: markerId, text: 'Nouvelle forme native' } });
  const recreated = await f.exportScene(f.owner, board.id);
  assert.equal(recreated.status, 200, recreated.data?.code);
  assert.deepEqual(recreated.data.linkedCopyIds, []);
  assert.equal(recreated.data.objects.find(object => object.id === markerId).text, 'Nouvelle forme native');
  assert.deepEqual(recreated.data.objects.map(object => object.id), [second.id, first.id, included.id, overlapping.id, markerId]);
});

test('classification permits board reads while restricting editable exports to its owner', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const created = await f.call(f.owner, '/api/organizations', 'POST', { name: 'Organisation de recette' });
  assert.equal(created.status, 201);
  const organizationPath = '/api/organizations/' + created.data.organization.id;
  const space = await f.call(f.owner, organizationPath + '/spaces', 'POST', { name: 'Espace privé de recette' });
  assert.equal(space.status, 201);
  const invite = await f.call(f.owner, organizationPath + '/invites', 'POST');
  assert.equal(invite.status, 201);
  assert.equal((await f.call(f.reader, '/api/organization-invites/redeem', 'POST', { token: invite.data.token })).status, 200);
  const spaceId = space.data.space.id;
  assert.equal((await f.call(f.owner, '/api/spaces/' + spaceId + '/members/' + f.reader.id, 'PUT', { role: 'viewer' })).status, 200);

  const label = { id: 'restricted', name: 'Accès restreint', color: 'red', description: '', guidelineUrl: null, restrictReplication: true };
  const catalogPath = organizationPath + '/classification';
  const draft = await f.call(f.owner, catalogPath, 'PUT', { expectedVersion: 0, catalog: { defaultId: label.id, labels: [label] } });
  assert.equal(draft.status, 200, draft.data?.code);
  const published = await f.call(f.owner, catalogPath + '/publish', 'POST', { expectedVersion: draft.data.state.version });
  assert.equal(published.status, 200, published.data?.code);
  const createdBoard = await f.call(f.owner, '/api/boards', 'POST', { name: 'Présentation classifiée', spaceId });
  assert.equal(createdBoard.status, 201, createdBoard.data?.code);
  const boardId = createdBoard.data.board.id;
  const root = frame('Cadre classifié');
  const owner = await f.open(boardId);
  await commit(owner, { kind: 'create', object: root });
  await commit(owner, { kind: 'create', object: shape('Texte à accès restreint', root) });

  const regular = await f.call(f.reader, boardPath(boardId));
  assert.equal(regular.status, 200);
  assert.equal(regular.data.board.role, 'viewer');
  assert.equal(regular.data.board.classification.restrictReplication, true);
  assert.equal(regular.data.objects.length, 2);
  const blocked = await f.exportScene(f.reader, boardId);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.code, 'board_replication_restricted');
  assert.equal(Object.hasOwn(blocked.data, 'sequence'), false);
  const allowed = await f.exportScene(f.owner, boardId);
  assert.equal(allowed.status, 200);
  assert.equal(allowed.data.objects[1].text, 'Texte à accès restreint');
});
