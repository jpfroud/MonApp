import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  const start = () => startServer(database.path, { staticDir: null });
  app = await start();
  const owner = await account(app.url, 'Propriétaire de la présentation');
  const send = (path, method = 'GET', body, actor = owner) => request(app.url, path, { cookie: actor?.cookie, method, body });
  async function importBoard(objects, options) {
    const result = await send('/api/boards/import', 'POST', { name: 'Présentation de recette', objects, ...options });
    assert.equal(result.status, 201);
    return `/api/boards/${result.data.board.id}`;
  }
  const inspect = run => {
    const db = new DatabaseSync(database.path);
    try { return run(db); } finally { db.close(); }
  };
  return {
    owner, send, importBoard, inspect, createAccount: name => account(app.url, name),
    async restart() { await app.close(); app = undefined; app = await start(); },
  };
}

const frame = (text, x = 0) => ({ id: randomUUID(), type: 'frame', text, x, y: 0, w: 300, h: 200 });

test('a named version freezes the included root frames and background under existing version permissions', { timeout: 10_000 }, async t => {
  const f = await fixture(t);
  const reader = await f.createAccount('Lectrice de la présentation');
  const outsider = await f.createAccount('Compte extérieur');
  const [first, second, omitted] = [frame('Ouverture'), frame('Décision', 420), frame('Annexe', 840)];
  const nested = { ...frame('Détail imbriqué', 450), y: 20, w: 160, h: 120, frameParentId: second.id };
  const order = (frames, exclude) => frames.map(({ id }) => ({ id, omitted: exclude.includes(id) }));
  const path = await f.importBoard([first, second, omitted, nested], {
    background: 'night', presentationSequence: order([second, nested, omitted, first], [omitted.id]),
  });
  const versions = `${path}/versions`;
  const sequencePath = `${path}/presentation-sequence`;
  const snapshot = await f.send(path);
  const { draftScope } = snapshot.data;
  assert.equal((await f.send(`${path}/share`, 'POST', { email: reader.email, role: 'viewer' })).status, 200);

  async function save(name) {
    const result = await f.send(versions, 'POST', { name });
    assert.equal(result.status, 201);
    return result.data.version;
  }
  const before = await save('Avant la réorganisation');
  const previous = (await f.send(sequencePath)).data.sequence;
  assert.equal((await f.send(sequencePath, 'PATCH', {
    draftScope, expectedVersion: previous.version, frames: order([omitted, first, nested, second], [second.id]),
  })).status, 200);
  assert.equal((await f.send(`${path}/appearance`, 'PATCH', { draftScope, background: 'mint' })).status, 200);
  const after = await save('Après la réorganisation');
  assert.equal(after.revision, before.revision);

  const beforePath = `${versions}/${before.id}`;
  const afterPath = `${versions}/${after.id}`;
  assert.equal((await f.send(beforePath, 'GET', undefined, null)).status, 401);
  assert.equal((await f.send(beforePath, 'GET', undefined, reader)).status, 403);
  assert.equal((await f.send(beforePath, 'GET', undefined, outsider)).status, 404);
  const unrelated = await f.importBoard([frame('Autre tableau')]);
  assert.equal((await f.send(`${unrelated}/versions/${before.id}`)).status, 404);

  await f.restart();
  const prior = await f.send(beforePath);
  const later = await f.send(afterPath);
  assert.equal(prior.status, 200);
  assert.equal(later.status, 200);
  assert.deepEqual(prior.data.presentation, { frameIds: [second.id, first.id], background: 'night' });
  assert.deepEqual(later.data.presentation, { frameIds: [omitted.id, first.id], background: 'mint' });
  assert.deepEqual(prior.data.objects, later.data.objects);
  assert.ok(prior.data.objects.some(object => object.id === nested.id));
  assert.equal((await f.send(path)).data.revision, before.revision);
  const restored = await f.send(beforePath, 'POST');
  assert.equal(restored.status, 201);
  assert.equal(restored.data.board.role, 'owner');
  assert.equal((await f.send(`/api/boards/${restored.data.board.id}`, 'GET', undefined, reader)).status, 404);
  assert.deepEqual(f.inspect(db => db.prepare('PRAGMA foreign_key_check').all()), []);
});

test('a presentation and its snapshot commit together and the manual byte quota includes both', { timeout: 10_000 }, async t => {
  const f = await fixture(t);
  const path = await f.importBoard([frame('Ouverture')]);
  const versions = `${path}/versions`;
  const save = name => f.send(versions, 'POST', { name });
  f.inspect(db => db.exec(`CREATE TRIGGER test_version_presentation_failure AFTER INSERT ON board_version_presentations
    BEGIN SELECT RAISE(ABORT, 'Synthetic presentation capture failure'); END;`));
  assert.equal((await save('Capture interrompue')).status, 500);
  assert.deepEqual((await f.send(versions)).data, { versions: [], manage: true });
  f.inspect(db => {
    assert.equal(db.prepare('SELECT count(*) AS count FROM board_version_presentations').get().count, 0);
    db.exec('DROP TRIGGER test_version_presentation_failure');
  });
  const saved = await save('Préparation');
  assert.equal(saved.status, 201);

  const legacyId = f.inspect(db => {
    const MiB = 1024 * 1024;
    const current = db.prepare(`SELECT v.board_id, v.byte_count, octet_length(v.snapshot) AS snapshotBytes,
        octet_length(p.presentation) AS presentationBytes, octet_length(t.milestones) AS milestoneBytes
      FROM board_versions v JOIN board_version_presentations p ON p.version_id = v.id
      JOIN board_version_timeline_milestones t ON t.version_id = v.id WHERE v.id = ?`).get(saved.data.version.id);
    assert.equal(current.byte_count, current.snapshotBytes);
    assert.ok(current.presentationBytes > 0);
    assert.equal(current.milestoneBytes, 2);
    // Simulate legacy records near their byte quota without allocating 64 MiB of payloads.
    let remaining = 64 * MiB - 2 * (current.byte_count + current.presentationBytes + current.milestoneBytes) + 1;
    const insert = db.prepare(`INSERT INTO board_versions
      (id, board_id, created_by, name, revision, created_at, thumbnail_color, object_count, byte_count, snapshot)
      VALUES (?, ?, ?, 'Version sans parcours', 0, '2026-01-01T00:00:00.000Z', '#ffffff', 0, ?, '[]')`);
    let id;
    while (remaining > 0) {
      id = randomUUID();
      const bytes = Math.min(16 * MiB, remaining);
      insert.run(id, current.board_id, f.owner.id, bytes);
      remaining -= bytes;
    }
    return id;
  });
  const legacy = await f.send(`${versions}/${legacyId}`);
  assert.equal(legacy.status, 200);
  assert.equal(Object.hasOwn(legacy.data, 'presentation'), false);
  const rejected = await save('Un octet de trop');
  assert.equal(rejected.status, 409);
  assert.equal(rejected.data.code, 'version_quota');
  assert.equal(f.inspect(db => db.prepare('SELECT count(*) AS count FROM board_version_presentations').get().count), 1);
  f.inspect(db => db.prepare('UPDATE board_versions SET byte_count = byte_count - 1 WHERE id = ?').run(legacyId));
  const exact = await save('Exactement dans le quota');
  assert.equal(exact.status, 201);
  assert.equal(f.inspect(db => db.prepare('SELECT count(*) AS count FROM board_version_presentations').get().count), 2);
});
