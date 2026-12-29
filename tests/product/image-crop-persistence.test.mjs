import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createStore } from '../../server/store.mjs';
import { operationInput } from '../../server/validation.mjs';
import { connectBoard, temporaryDatabase } from './support.mjs';

const square = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAF0lEQVR4nAXBAQEAAACCIKb33EAkQxUHQdUHepwfNGcAAAAASUVORK5CYII=';
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

async function fixture(t) {
  const database = await temporaryDatabase();
  const store = createStore(database.path);
  const cleanups = [];
  t.after(async () => {
    try { for (const close of cleanups.reverse()) await close(); }
    finally { try { store.close(); } finally { await database.close(); } }
  });
  function member(name) {
    const user = store.createUser(name, `${randomUUID()}@example.test`, 'fixture-inutilisable');
    const token = randomBytes(32).toString('base64url');
    const sessionHash = createHash('sha256').update(token).digest('hex');
    const now = Date.now();
    store.replaceSession(null, sessionHash, user.id, now, now + 60_000);
    return { user, cookie: `canevif_session=${token}`, principal: { kind: 'member', accountId: user.id, accountPins: [user.id], sessionHash } };
  }
  const owner = member('Lou édite les images');
  const reader = member('Noa lit le tableau');
  const board = store.createBoard(owner.user.id, 'Image de recette');
  store.grant(board.id, owner.user.id, reader.user.email, 'viewer');
  const draftScope = store.snapshot(board.id, owner.user.id).draftScope;
  const image = { id: randomUUID(), type: 'image', x: 30, y: 20, w: 100, h: 100, url: square,
    imageAlt: 'Quadrants colorés', linkUrl: 'https://links.example.test/quadrants', layer: 6 };
  const apply = operation => store.applyOperation(board.id, owner.user.id, operationInput({ id: randomUUID(), ...operation }), draftScope);
  apply({ kind: 'create', object: image });
  const read = (actor = owner) => store.readImageCropSource(board.id, actor.user.id, image.id, draftScope, actor.principal);
  const snapshot = (actor = owner) => store.snapshot(board.id, actor.user.id);
  const archive = () => store.nativeArchiveScene(board.id, owner.user.id, owner.principal);
  const save = input => store.savePreparedImageCrop(board.id, owner.user.id, input, owner.principal);
  const command = ({ patch, crop, ...changes } = {}) => {
    const before = read();
    return { id: randomUUID(), objectId: image.id, draftScope, generation: before.generation, observedRevision: before.observedRevision, editStamp: before.editStamp,
      expectedCropRevision: before.crop?.cropRevision ?? null, visibleDigest: before.visibleDigest,
      patch: { x: 30, y: 20, w: 50, h: 50, url: pixel, ...patch },
      crop: { sourceWidth: 2, sourceHeight: 2, left: 0, top: 0, width: 1, height: 1, ...crop }, ...changes };
  };
  function inspect(operation) {
    const sql = new DatabaseSync(database.path);
    try { return operation(sql); } finally { sql.close(); }
  }
  async function oldApp(modulePath) {
    const { createCanevifServer } = await import(pathToFileURL(resolve(modulePath)).href);
    const old = createCanevifServer({ dbPath: database.path, staticDir: null, secureCookies: false });
    old.server.listen(0, '127.0.0.1');
    await once(old.server, 'listening');
    cleanups.push(old.close);
    const base = `http://127.0.0.1:${old.server.address().port}`;
    return async actor => {
      const ws = connectBoard(base, board.id, actor.cookie, [['account', actor.user.id]]);
      cleanups.push(() => ws.close());
      await ws.open;
      const snapshot = await ws.next(message => message.type === 'snapshot');
      return { snapshot, write(op, retry = false) {
        ws.send({ type: 'op', op, draftScope: snapshot.draftScope });
        return ws.next(message => retry ? message.type === 'ack' && message.opId === op.id : message.op?.id === op.id || message.opId === op.id);
      } };
    };
  }
  const reset = () => store.restoreDeletedObject(board.id, owner.user.id, {
    deletionRevision: snapshot().revision, operationId: randomUUID(), draftScope,
  }, owner.principal);
  return { owner, reader, board, image, read, snapshot, archive, save, command, inspect, apply, oldApp, reset };
}

const predecessor = process.env.CANEVIF_IMAGE_CROP_PREVIOUS_SERVER;
test('a previous app preserves an image source on move and rejection, invalidates equal bytes and keeps the invalidation after journal purge', {
  skip: !predecessor,
}, async t => {
  const f = await fixture(t);
  const created = f.save(f.command());
  const initial = f.read().crop;
  assert.equal(initial.originalUrl, square);
  assert.equal(initial.cropRevision, created.receipt.revision);
  const open = await f.oldApp(predecessor);
  const [owner, reader] = await Promise.all([open(f.owner), open(f.reader)]);
  assert.equal(owner.snapshot.objects[0].url, pixel);
  assert.equal(JSON.stringify(reader.snapshot).includes(square), false);

  const move = { id: randomUUID(), kind: 'update', objectId: f.image.id, patch: { x: 60 } };
  assert.equal((await owner.write(move)).type, 'op');
  assert.deepEqual(f.read().crop, initial);
  assert.equal(f.read().object.x, 60);
  const replace = { id: randomUUID(), kind: 'update', objectId: f.image.id, patch: { url: pixel } };
  assert.equal((await reader.write(replace)).code, 'forbidden');
  assert.deepEqual(f.read().crop, initial);
  const replaced = await owner.write(replace);
  assert.equal(replaced.type, 'op');
  assert.equal(replaced.op.patch.url, pixel);
  assert.equal(f.read().crop, null);

  f.save(f.command({ patch: { x: 60 }, crop: { sourceWidth: 1, sourceHeight: 1 } }));
  const newSource = f.read().crop;
  assert.equal(newSource.originalUrl, pixel);
  assert.notEqual(newSource.sourceRevision, initial.sourceRevision);
  const replay = await owner.write(replace, true);
  assert.equal(replay.type, 'ack');
  assert.equal(replay.revision, replaced.revision);
  assert.deepEqual(f.read().crop, newSource);

  const last = await owner.write({ ...replace, id: randomUUID() });
  assert.equal(last.type, 'op');
  assert.equal(f.read().crop, null);
  f.inspect(sql => {
    assert.equal(sql.prepare('DELETE FROM board_operations WHERE board_id = ? AND revision = ?').run(f.board.id, last.revision).changes, 1);
    assert.equal(sql.prepare('SELECT 1 FROM board_image_crops WHERE board_id = ? AND object_id = ?').get(f.board.id, f.image.id), undefined);
  });
  assert.equal(f.read().crop, null);
  assert.equal(f.read().object.url, pixel);
});

test('the prepared projection gets one receipt, preserves metadata and rolls back when the private write fails', async t => {
  const f = await fixture(t);
  assert.throws(() => f.read(f.reader), { code: 'forbidden' });
  const before = f.snapshot();
  assert.throws(() => f.save(f.command({ crop: { left: 2 } })), { code: 'invalid_request' });
  assert.deepEqual(f.snapshot(), before);
  const command = f.command();
  const result = f.save(command);
  assert.deepEqual(f.save(command), { receipt: result.receipt });
  assert.throws(() => f.save({ ...command, patch: { ...command.patch, x: 89 } }), { code: 'operation_id_conflict' });
  const visible = { ...f.image, ...command.patch };
  assert.deepEqual(f.snapshot(f.reader).objects, [visible]);
  assert.deepEqual(f.archive().objects, [visible]);
  assert.equal(JSON.stringify(result).includes(square), false);
  assert.equal(JSON.stringify(f.snapshot()).includes(square), false);
  const published = f.read();
  const invalid = f.command({ patch: { url: gif } });
  assert.throws(() => f.save(invalid), { code: 'invalid_request' });
  assert.deepEqual(f.read(), published);
  assert.equal(f.inspect(sql => sql.prepare('SELECT 1 FROM board_operations WHERE operation_id = ?').get(invalid.id)), undefined);

  const obsolete = f.command();
  f.apply({ kind: 'update', objectId: f.image.id, patch: { x: 38 } });
  assert.throws(() => f.save(obsolete), { code: 'image_crop_changed' });
  assert.deepEqual(f.read().crop, published.crop);
  const revised = f.save(f.command({ patch: { x: 40 } }));
  assert.equal(f.read().crop.cropRevision, revised.receipt.revision);
  assert.equal(f.read().crop.sourceRevision, published.crop.sourceRevision);
  assert.equal(f.read().crop.originalUrl, square);
});

// Avant la 1.0.6, la partie rognée était perdue au retour de l’image (lot 136).
test('recovery returns the original of a cropped image, while leaving the image type or its generation drops it', async t => {
  const f = await fixture(t);
  f.save(f.command());
  const old = f.read();
  f.apply({ kind: 'delete', objectId: f.image.id });
  assert.throws(() => f.read(), { code: 'object_not_found' });
  f.reset();
  const restored = f.read();
  assert.notEqual(restored.generation, old.generation);
  assert.equal(restored.object.url, pixel);
  assert.equal(restored.crop.originalUrl, square);
  assert.deepEqual([restored.crop.left, restored.crop.top, restored.crop.width, restored.crop.height], [old.crop.left, old.crop.top, old.crop.width, old.crop.height]);
  f.save(f.command());

  f.inspect(sql => {
    const updateType = sql.prepare("UPDATE board_objects SET payload = json_set(payload, '$.type', ?) WHERE board_id = ? AND id = ?");
    updateType.run('rect', f.board.id, f.image.id);
    updateType.run('image', f.board.id, f.image.id);
  });
  assert.equal(f.read().crop, null);
  f.save(f.command({ crop: { sourceWidth: 1, sourceHeight: 1 } }));
  const secondIncarnation = f.read().generation;
  f.inspect(sql => {
    const changeGeneration = sql.prepare('UPDATE board_objects SET created_revision = ? WHERE board_id = ? AND id = ?');
    changeGeneration.run(secondIncarnation + 1, f.board.id, f.image.id);
    changeGeneration.run(secondIncarnation, f.board.id, f.image.id);
  });
  assert.equal(f.read().crop, null);
});
