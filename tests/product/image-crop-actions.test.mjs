import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const square = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAF0lEQVR4nAXBAQEAAACCIKb33EAkQxUHQdUHepwfNGcAAAAASUVORK5CYII=';
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const full = { left: 0, top: 0, width: 2, height: 2 };
const crop = { left: 1, top: 0, width: 1, height: 1 };
const predecessor = process.env.CANEVIF_IMAGE_CROP_PREVIOUS_SERVER;
const ok = (result) => {
  assert.equal(result.status, 200, result.data?.message);
  return result.data;
};

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const close = [() => database.close(), () => app.close()];
  t.after(async () => { for (const cleanup of close.reverse()) await cleanup(); });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Iris', 'Alix'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, headers = {}) => request(app.url, path, {
    cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id, ...headers },
  });
  const image = { id: randomUUID(), type: 'image', x: 30, y: 20, w: 100, h: 100, url: square,
    imageAlt: 'Quadrants colorés', linkUrl: 'https://links.example.test/quadrants', layer: 6 };
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Recadrage HTTP', objects: [image] });
  assert.equal(imported.status, 201);
  const path = '/api/boards/' + imported.data.board.id;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    ok(await call(owner, path + '/share', 'POST', { email: member.email, role }));
  }
  const scene = async (user = owner) => ok(await call(user, path));
  const ownerScope = (await scene(owner)).draftScope;
  const editorScope = (await scene(editor)).draftScope;
  const endpoint = path + '/image-crops/' + image.id;
  const invoke = (user, method = 'GET', body, more = {}) => call(user, endpoint, method, body,
    { 'X-Canevif-Draft-Scope': user === editor ? editorScope : ownerScope, ...more });
  async function live(user, url = app.url) {
    const socket = connectBoard(url, imported.data.board.id, user.cookie, [['account', user.id]]);
    close.push(() => socket.close());
    await socket.open;
    const initial = await socket.next(message => message.type === 'snapshot');
    return {
      async update(patch) {
        const op = { id: randomUUID(), kind: 'update', objectId: image.id, patch };
        socket.send({ type: 'op', op, draftScope: initial.draftScope });
        const entry = await socket.next(message => message.op?.id === op.id || message.opId === op.id);
        assert.equal(entry.type, 'op', entry.message);
        return entry;
      },
      async write(body) {
        const op = { id: randomUUID(), ...body };
        socket.send({ type: 'op', op, draftScope: initial.draftScope });
        const entry = await socket.next(message => message.op?.id === op.id || message.opId === op.id);
        assert.equal(entry.type, 'op', entry.message);
        return entry;
      },
      committed: (revision) => socket.next(message => message.type === 'op' && message.revision === revision),
    };
  }
  async function oldOwner() {
    const { createCanevifServer } = await import(pathToFileURL(resolve(predecessor)).href);
    const old = createCanevifServer({ dbPath: database.path, staticDir: null, secureCookies: false });
    old.server.listen(0, '127.0.0.1');
    await once(old.server, 'listening');
    close.push(old.close);
    return live(owner, 'http://127.0.0.1:' + old.server.address().port);
  }
  function purge(revision) {
    const sql = new DatabaseSync(database.path);
    try {
      assert.equal(sql.prepare('DELETE FROM board_operations WHERE board_id = ? AND revision = ?')
        .run(imported.data.board.id, revision).changes, 1);
    } finally { sql.close(); }
  }
  return { owner, editor, viewer, invoke, live, scene, image, oldOwner, purge,
    archive: async () => ok(await call(owner, path + '/native-archive')) };
}

const write = proof => ({ requestId: randomUUID(), proof, crop, outputUrl: pixel });
const visible = scene => ({ revision: scene.revision, objects: scene.objects });

test('crop HTTP protects the source, persists one visible edit, and applies exact undo and redo', async t => {
  const f = await fixture(t);
  const before = visible(await f.scene());
  const source = ok(await f.invoke(f.owner));
  assert.equal(source.originalUrl, square);
  assert.equal(source.pixelWidth, 2);
  assert.equal(source.pixelHeight, 2);
  assert.deepEqual(source.crop, full);
  assert.ok(source.proof);
  const request = write(source.proof);

  const asViewer = await f.invoke(f.viewer);
  assert.equal(asViewer.status, 403);
  assert.equal(JSON.stringify(asViewer.data).includes(square), false);
  assert.equal((await f.invoke(f.owner, 'GET', undefined, { 'X-Canevif-Account': f.editor.id })).status, 403);
  const otherAccount = await f.invoke(f.editor, 'PUT', request);
  assert.equal(otherAccount.status, 409);
  assert.equal(otherAccount.data.code, 'image_crop_changed');
  const outOfBounds = { ...request, requestId: randomUUID(), crop: { ...crop, left: 2 } };
  assert.equal((await f.invoke(f.owner, 'PUT', outOfBounds)).status, 400);
  assert.deepEqual(visible(await f.scene()), before);

  const readerLive = await f.live(f.viewer);
  const { receipt } = ok(await f.invoke(f.owner, 'PUT', request));
  assert.equal(receipt.requestId, request.requestId);
  assert.equal(receipt.objectId, f.image.id);
  assert.equal(receipt.revision, before.revision + 1);
  assert.equal(receipt.action, 'crop');
  const seen = await readerLive.committed(receipt.revision);
  assert.deepEqual(seen.op.patch, { x: 80, y: 20, w: 50, h: 50, url: pixel });
  const after = visible(await f.scene(f.viewer));
  assert.deepEqual(after, { revision: receipt.revision, objects: [{ ...f.image, ...seen.op.patch }] });
  assert.equal(JSON.stringify(seen).includes(square), false);
  const portable = await f.archive();
  assert.deepEqual(portable.objects, after.objects);
  assert.equal(JSON.stringify(portable).includes(square), false);
  assert.deepEqual(ok(await f.invoke(f.owner, 'PUT', request)), { receipt });
  assert.deepEqual(visible(await f.scene()), after);

  const recrop = ok(await f.invoke(f.owner));
  assert.deepEqual(recrop.crop, crop);
  assert.equal(recrop.version, receipt.version);
  assert.equal(recrop.originalUrl, square);
  const undone = ok(await f.invoke(f.owner, 'PUT', { requestId: randomUUID(), action: 'undo', previousId: receipt.requestId })).receipt;
  assert.equal(undone.action, 'undo');
  assert.equal(undone.revision, receipt.revision + 1);
  assert.notEqual(undone.version, receipt.version);
  assert.deepEqual(visible(await f.scene()), { revision: undone.revision, objects: before.objects });
  assert.deepEqual(ok(await f.invoke(f.owner)).crop, full);
  const redone = ok(await f.invoke(f.owner, 'PUT', { requestId: randomUUID(), action: 'redo', previousId: undone.requestId })).receipt;
  assert.equal(redone.action, 'redo');
  assert.equal(redone.revision, undone.revision + 1);
  assert.notEqual(redone.version, undone.version);
  assert.deepEqual(visible(await f.scene()), { revision: redone.revision, objects: after.objects });

  const member = await f.live(f.owner);
  const stale = write(ok(await f.invoke(f.owner)).proof);
  const locked = await member.update({ locked: true });
  assert.equal((await f.invoke(f.owner)).data.code, 'object_locked');
  assert.equal((await f.invoke(f.owner, 'PUT', stale)).status, 409);
  assert.equal((await f.scene()).revision, locked.revision);
});

test('legacy replacement invalidates the first crop proof even with identical bytes and a purged receipt',
  { skip: !predecessor }, async t => {
    const f = await fixture(t);
    const source = ok(await f.invoke(f.owner));
    const owner = await f.oldOwner();
    const replacement = await owner.update({ url: square });
    f.purge(replacement.revision);
    const stale = await f.invoke(f.owner, 'PUT', write(source.proof));
    assert.equal(stale.status, 409, stale.data?.message);
    assert.equal(stale.data.code, 'image_crop_changed');
    assert.deepEqual(visible(await f.scene()), { revision: replacement.revision, objects: [f.image] });
    const refreshed = ok(await f.invoke(f.owner));
    assert.deepEqual(refreshed.crop, full);
    const saved = ok(await f.invoke(f.owner, 'PUT', write(refreshed.proof)));
    assert.equal(saved.receipt.revision, replacement.revision + 1);
  });

test('successive crops undo and redo in order, and a legacy write breaks the chain', async t => {
  const f = await fixture(t);
  const initial = visible(await f.scene());
  const perform = async (action, previousId) => ok(await f.invoke(f.owner, 'PUT', {
    requestId: randomUUID(), action, previousId,
  })).receipt;
  const expectState = async (receipt, objects) => {
    assert.deepEqual(visible(await f.scene()), { revision: receipt.revision, objects });
  };
  const first = ok(await f.invoke(f.owner, 'PUT', write(ok(await f.invoke(f.owner)).proof))).receipt;
  const afterFirst = visible(await f.scene());
  const secondRequest = { ...write(ok(await f.invoke(f.owner)).proof), crop: { ...crop, left: 0, top: 1 } };
  const second = ok(await f.invoke(f.owner, 'PUT', secondRequest)).receipt;
  const afterSecond = visible(await f.scene());
  assert.notDeepEqual(afterSecond.objects, afterFirst.objects);

  const undoneSecond = await perform('undo', second.requestId);
  await expectState(undoneSecond, afterFirst.objects);
  const undoneFirst = await perform('undo', first.requestId);
  await expectState(undoneFirst, initial.objects);
  const redoneFirst = await perform('redo', undoneFirst.requestId);
  await expectState(redoneFirst, afterFirst.objects);
  const redoneSecond = await perform('redo', undoneSecond.requestId);
  await expectState(redoneSecond, afterSecond.objects);
  assert.deepEqual(ok(await f.invoke(f.owner)).crop, secondRequest.crop);

  const old = predecessor ? await f.oldOwner() : await f.live(f.owner);
  const replacement = await old.update({ url: afterSecond.objects[0].url });
  const denied = await f.invoke(f.owner, 'PUT', { requestId: randomUUID(), action: 'undo', previousId: redoneSecond.requestId });
  assert.equal(denied.status, 409);
  assert.equal(denied.data.code, 'image_crop_changed');
  await expectState(replacement, afterSecond.objects);
});

/** Recadre deux fois, à travers des suppressions que Ctrl+Z défait. */
test('une image recadrée puis supprimée revient avec son original, et ses recadrages s’annulent et se rétablissent encore', async t => {
  const f = await fixture(t);
  const initial = visible(await f.scene()).objects;
  const page = await f.live(f.owner);
  const perform = async (action, previousId) => ok(await f.invoke(f.owner, 'PUT', { requestId: randomUUID(), action, previousId })).receipt;
  const current = async () => visible(await f.scene()).objects;
  const again = async () => {
    const [object] = await current();
    await page.write({ kind: 'delete', objectId: object.id });
    await page.write({ kind: 'create', object });
  };
  const first = ok(await f.invoke(f.owner, 'PUT', write(ok(await f.invoke(f.owner)).proof))).receipt;
  const cropped = await current();
  await again();
  const source = ok(await f.invoke(f.owner));
  assert.equal(source.originalUrl, square);
  assert.deepEqual(source.crop, crop);
  // Nouveau recadrage après le retour, annulé, puis le premier, d’avant la suppression.
  const second = ok(await f.invoke(f.owner, 'PUT', { ...write(source.proof), crop: { ...crop, left: 0, top: 1 } })).receipt;
  const recropped = await current();
  const undoneSecond = await perform('undo', second.requestId);
  assert.deepEqual(await current(), cropped);
  await again();
  const undoneFirst = await perform('undo', first.requestId);
  assert.deepEqual(await current(), initial);
  await again();
  const redoneFirst = await perform('redo', undoneFirst.requestId);
  assert.deepEqual(await current(), cropped);
  const redoneSecond = await perform('redo', undoneSecond.requestId);
  assert.deepEqual(await current(), recropped);
  // Sans nouvelle suppression, toute la suite se défait encore.
  await perform('undo', redoneSecond.requestId);
  await perform('undo', redoneFirst.requestId);
  assert.deepEqual(await current(), initial);
  assert.ok(redoneFirst.generation > first.generation);
});

test('le recadrage s’annule après un déplacement défait, pas quand l’image est ailleurs ou d’un autre auteur', async t => {
  const f = await fixture(t);
  const initial = visible(await f.scene()).objects;
  const page = await f.live(f.owner);
  const undo = previousId => f.invoke(f.owner, 'PUT', { requestId: randomUUID(), action: 'undo', previousId });
  const { receipt } = ok(await f.invoke(f.owner, 'PUT', write(ok(await f.invoke(f.owner)).proof)));
  const [{ x }] = (await f.scene()).objects;
  await page.update({ x: x + 40 });
  assert.equal((await undo(receipt.requestId)).data.code, 'image_crop_changed');
  await page.update({ x });
  ok(await undo(receipt.requestId));
  assert.deepEqual(visible(await f.scene()).objects, initial);

  // Quelqu’un d’autre a recadré à l’identique avant la suppression : l’étape de la première personne ne vaut plus.
  const mine = ok(await f.invoke(f.owner, 'PUT', write(ok(await f.invoke(f.owner)).proof))).receipt;
  const theirs = ok(await f.invoke(f.editor, 'PUT', { ...write(ok(await f.invoke(f.editor)).proof), crop: { ...crop, top: 1 } })).receipt;
  ok(await f.invoke(f.editor, 'PUT', { requestId: randomUUID(), action: 'undo', previousId: theirs.requestId }));
  const [object] = (await f.scene()).objects;
  await page.write({ kind: 'delete', objectId: object.id });
  await page.write({ kind: 'create', object });
  assert.equal((await undo(mine.requestId)).data.code, 'image_crop_changed');
});
