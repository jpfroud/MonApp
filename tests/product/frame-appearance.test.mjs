import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { syncedCopyContent } from '../../server/board-synced-copies.mjs';
import { frameTitleText } from '../../server/frame-appearance.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const frame = { id: 'zone', type: 'frame', text: 'Atelier', x: 100, y: 80, w: 360, h: 220 };

const previous = process.env.CANEVIF_FRAME_APPEARANCE_PREVIOUS_VALIDATION;

test('the previous archive validator accepts original zones and refuses the new title and border fields', { skip: !previous }, async () => {
  const { boardObjectInput } = await import(pathToFileURL(previous).href);
  assert.deepEqual(boardObjectInput(frame), frame);
  assert.throws(() => boardObjectInput({ ...frame, frameTitleHidden: true }));
  assert.throws(() => boardObjectInput({ ...frame, linePattern: 'dashed' }));
});

function styleOperation(patch, expected, observedRevision = 0) {
  return { id: randomUUID(), kind: 'update', objectId: frame.id, patch,
    expectedFrameLayout: { x: frame.x, y: frame.y, parentId: null, frameAppearance: { observedRevision, style: expected } } };
}

test('a zone protects its observed style fields while preserving its branch and participation rights', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Jo', 'Ari'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, extra) => request(app.url, path, {
    cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id, ...extra },
  });
  const child = { id: 'note', type: 'sticky', text: 'Idée', x: 135, y: 110, w: 120, h: 100, frameParentId: frame.id };
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Zone de recette', objects: [frame, child] });
  assert.equal(imported.status, 201);
  const { board } = imported.data;
  const path = `/api/boards/${board.id}`;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: member.email, role })).status, 200);
  }
  async function open(actor) {
    const socket = connectBoard(app.url, board.id, actor.cookie, [['account', actor.id]]);
    sockets.push(socket);
    await socket.open;
    const snapshot = await socket.next(message => message.type === 'snapshot');
    assert.equal(snapshot.frameAppearance, true);
    return { socket, scope: snapshot.draftScope };
  }
  const [author, peer, reader] = await Promise.all([open(owner), open(editor), open(viewer)]);
  async function send(client, op, draftScope = client.scope) {
    client.socket.send({ type: 'op', op, draftScope });
    return client.socket.next(message => message.opId === op.id || message.op?.id === op.id);
  }
  const border = styleOperation({ linePattern: 'dashed', strokeWidth: 4 }, { linePattern: 'solid', strokeWidth: 1 });
  assert.equal((await send(reader, border, author.scope)).code, 'write_scope_changed');
  const applied = await send(author, border);
  assert.equal(applied.type, 'op', applied.code);
  assert.equal(applied.revision, 1);
  assert.equal(applied.op.expectedFrameLayout, undefined);
  author.socket.send({ type: 'op', op: border, draftScope: author.scope });
  const replay = await author.socket.next(message => message.type === 'ack' && message.opId === border.id);
  assert.equal(replay.revision, applied.revision);
  assert.equal((await send(peer, styleOperation({ linePattern: 'dotted' }, { linePattern: 'solid' }))).code, 'frame_layout_changed');
  const background = await send(peer, styleOperation({ fill: '#00000000' }, { fill: '#ffffffc9' }));
  assert.equal(background.revision, 2);
  const title = await send(author, styleOperation({ frameTitleHidden: true, fontSize: 24 }, { frameTitleHidden: false, fontSize: 14 }));
  assert.equal(title.revision, 3);
  assert.equal((await send(author, { id: randomUUID(), kind: 'update', objectId: frame.id, patch: { linePattern: 'solid' } })).code, 'invalid_request');
  const invalidGuard = await send(author, styleOperation({ stroke: '#834fcc' }, { fill: '#00000000' }, 3));
  assert.equal(invalidGuard.code, 'invalid_request');
  const invalidTarget = await send(author, { ...styleOperation({ frameTitleHidden: true }, { frameTitleHidden: false }, 3), objectId: child.id,
    expectedFrameLayout: { x: child.x, y: child.y, parentId: frame.id, frameAppearance: { observedRevision: 3, style: { frameTitleHidden: false } } } });
  assert.equal(invalidTarget.code, 'invalid_request');

  const archive = await call(owner, `${path}/native-archive`, 'GET', undefined, { 'X-Canevif-Native-Archive-Version': '2' });
  assert.equal(archive.status, 200);
  const formatted = { ...frame, linePattern: 'dashed', strokeWidth: 4, fill: '#00000000', frameTitleHidden: true, fontSize: 24 };
  assert.deepEqual(archive.data.objects.find(object => object.id === frame.id), formatted);
  assert.deepEqual(archive.data.objects.find(object => object.id === child.id), child);
  const copy = await call(owner, '/api/boards/import', 'POST', { name: 'Copie de recette', objects: archive.data.objects });
  assert.equal(copy.status, 201);
  const restored = await call(owner, `/api/boards/${copy.data.board.id}`);
  assert.deepEqual(restored.data.objects.find(object => object.id === frame.id), formatted);
  assert.equal(syncedCopyContent(formatted).text, undefined);
  const reset = await send(author, styleOperation({ frameTitleHidden: false, linePattern: 'solid' }, { frameTitleHidden: true, linePattern: 'dashed' }, 3));
  assert.equal(reset.revision, 4);
  const defaults = await call(viewer, path);
  const restoredDefault = defaults.data.objects.find(object => object.id === frame.id);
  assert.equal(Object.hasOwn(restoredDefault, 'frameTitleHidden'), false);
  assert.equal(Object.hasOwn(restoredDefault, 'linePattern'), false);
});

test('a frame title stays on one line, without the breaks typed, pasted or already saved', () => {
  for (const [saved, shown] of [[undefined, ''], ['', ''], ['Nouveau', 'Nouveau'], [' Nouveau ', ' Nouveau '], ['Nouveau\n', 'Nouveau'], ['Nouveau \r\n\n', 'Nouveau'],
    ['\nNouveau', 'Nouveau'], ['Phase 1\nDécouvrir', 'Phase 1 Découvrir'], ['Phase 1 \n\n  Découvrir\n', 'Phase 1 Découvrir'], ['\n \n', '']]) {
    assert.equal(frameTitleText(saved), shown, JSON.stringify(saved));
  }
  // Un titre enregistré plein de lignes vides ne fige pas la page qui l’ouvre.
  const start = performance.now();
  assert.equal(frameTitleText(`a${'\n'.repeat(8190)}b`), 'a b');
  assert.ok(performance.now() - start < 500);
});
