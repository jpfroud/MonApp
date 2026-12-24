import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { backupMonApp } from '../../scripts/backup.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

test('a named version survives edits and restores independent private copies', { timeout: 15_000 }, async (t) => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  let live;
  t.after(async () => {
    await live?.close();
    await app.close();
    await database.close();
  });
  const [owner, editor, outsider] = await Promise.all([
    account(app.url, 'Mae'), account(app.url, 'Nour'), account(app.url, 'Ariel'),
  ]);
  const first = { id: randomUUID(), type: 'rect', shape: 'diamond', fill: '#aaccff', x: 10, y: 0, w: 80, h: 60 };
  const second = { id: randomUUID(), type: 'sticky', x: 140, y: 0, w: 80, h: 60, text: 'Suite' };
  const connector = { id: randomUUID(), type: 'connector', x: 10, y: 30, w: 130, h: 0, fromId: first.id, toId: second.id };
  const objects = [first, second, connector];
  const send = (path, method = 'GET', body, user = owner) => request(app.url, path, { cookie: user?.cookie, method, body });
  const imported = await send('/api/boards/import', 'POST', { name: 'Préparation', objects });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  const versions = `${path}/versions`;

  assert.equal((await send(`${path}/share`, 'POST', { email: editor.email, role: 'editor' })).status, 200);
  assert.equal((await send(`${path}/comments`, 'POST', { text: 'Note de revue privée', objectId: first.id })).status, 201);
  assert.deepEqual((await send(versions)).data.versions, []);
  assert.equal((await send(versions, 'POST', { name: '  ' })).status, 400);
  const saved = await send(versions, 'POST', { name: '  Avant la revue  ' });
  assert.equal(saved.status, 201);
  const version = saved.data.version;
  assert.equal(version.name, 'Avant la revue');
  assert.equal(version.revision, 0);
  assert.equal(version.objectCount, 3);
  assert.ok(Number.isFinite(Date.parse(version.createdAt)));
  const restore = `${versions}/${version.id}`;

  for (const [user, expected] of [[null, 401], [editor, 403], [outsider, 404]]) {
    assert.equal((await send(versions, 'GET', undefined, user)).status, expected);
    assert.equal((await send(restore, 'GET', undefined, user)).status, expected);
    assert.equal((await send(versions, 'POST', { name: 'Copie illégitime' }, user)).status, expected);
    assert.equal((await send(restore, 'POST', undefined, user)).status, expected);
  }

  live = connectBoard(app.url, boardId, editor.cookie);
  await live.open;
  await live.next(message => message.type === 'snapshot');
  const move = { id: randomUUID(), kind: 'update', objectId: first.id, patch: { x: 320 } };
  live.send({ type: 'op', op: move });
  await live.next(message => message.type === 'op' && message.op.id === move.id);
  const latest = await send(versions, 'POST', { name: 'Après la revue' });
  assert.equal(latest.status, 201);
  assert.equal(latest.data.version.revision, 1);
  assert.deepEqual((await send(versions)).data.versions, [latest.data.version, version]);
  assert.deepEqual((await send(restore)).data, { version, objects, timelineMilestones: [] });

  const other = await send('/api/boards', 'POST', { name: 'Autre tableau' });
  assert.equal((await send(`/api/boards/${other.data.board.id}/versions/${version.id}`, 'POST')).status, 404);
  assert.equal((await send(`/api/boards/${other.data.board.id}/versions/${version.id}`)).status, 404);
  assert.equal((await send(restore, 'POST', { name: '' })).status, 400);
  assert.equal((await send('/api/boards')).data.boards.length, 2);

  await live.close();
  live = undefined;
  await app.close();
  app = await startServer(database.path);
  assert.deepEqual((await send(versions)).data.versions, [latest.data.version, version]);
  const restored = await send(restore, 'POST');
  assert.equal(restored.status, 201);
  const copy = restored.data.board;
  assert.notEqual(copy.id, boardId);
  assert.equal(copy.name, 'Avant la revue (copie)');
  assert.equal(copy.role, 'owner');
  const snapshot = await send(`/api/boards/${copy.id}`);
  assert.equal(snapshot.status, 200);
  assert.equal(snapshot.data.revision, 0);
  assert.deepEqual(snapshot.data.objects, objects);
  assert.deepEqual(snapshot.data.members.map(member => member.userId), [owner.id]);
  assert.deepEqual(snapshot.data.comments, []);
  assert.equal((await send(`/api/boards/${copy.id}`, 'GET', undefined, editor)).status, 404);
  const original = await send(path);
  assert.equal(original.data.revision, 1);
  assert.equal(original.data.objects[0].x, 320);
  assert.equal(original.data.comments[0].text, 'Note de revue privée');
  assert.equal((await send(path, 'GET', undefined, editor)).data.board.role, 'editor');

  const repeated = await send(restore, 'POST', { name: 'Copie de travail' });
  assert.equal(repeated.status, 201);
  assert.notEqual(repeated.data.board.id, copy.id);
  assert.equal(repeated.data.board.name, 'Copie de travail');

  const provenance = new DatabaseSync(database.path, { readOnly: true });
  try {
    const lineage = provenance.prepare(`SELECT v.id, v.board_id, v.created_by, v.revision
      FROM board_version_restores r JOIN board_versions v ON v.id = r.version_id WHERE r.board_id = ?`).get(copy.id);
    assert.deepEqual({ ...lineage }, { id: version.id, board_id: boardId, created_by: owner.id, revision: 0 });
  } finally {
    provenance.close();
  }

  assert.equal((await send(path, 'DELETE')).status, 200);
  assert.equal((await send(restore, 'POST')).status, 404);
  assert.equal((await send(`/api/boards/${copy.id}`)).status, 200);
});

test('version retention is bounded without dropping earlier versions', { timeout: 15_000 }, async (t) => {
  const app = await startServer(':memory:');
  t.after(() => app.close());
  const owner = await account(app.url, 'Nadia');
  const send = (path, method = 'GET', body) => request(app.url, path, { cookie: owner.cookie, method, body });
  const created = await send('/api/boards', 'POST', { name: 'Tableau de contrôle' });
  const versions = `/api/boards/${created.data.board.id}/versions`;
  const ids = [];
  for (let index = 0; index < 20; index++) {
    const result = await send(versions, 'POST', { name: `Étape ${index + 1}` });
    assert.equal(result.status, 201);
    ids.push(result.data.version.id);
  }
  const overflow = await send(versions, 'POST', { name: 'Étape 21' });
  assert.equal(overflow.status, 409);
  assert.equal(overflow.data.code, 'version_quota');
  assert.deepEqual((await send(versions)).data.versions.map(version => version.id), ids.reverse());
});

test('failure to record restore provenance rolls back the new board', { timeout: 15_000 }, async (t) => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const owner = await account(app.url, 'Sacha');
  const send = (path, method = 'GET', body) => request(app.url, path, { cookie: owner.cookie, method, body });
  const source = await send('/api/boards/import', 'POST', {
    name: 'Tableau source', objects: [{ id: randomUUID(), type: 'rect', x: 0, y: 0, w: 20, h: 20 }],
  });
  const path = `/api/boards/${source.data.board.id}`;
  const before = (await send(path)).data;
  const version = await send(`${path}/versions`, 'POST', { name: 'Avant la copie' });
  assert.equal(version.status, 201);

  const fault = new DatabaseSync(database.path);
  try {
    fault.exec(`CREATE TRIGGER test_restore_failure BEFORE INSERT ON board_version_restores
      BEGIN SELECT RAISE(ABORT, 'Synthetic restore failure'); END;`);
    assert.equal((await send(`${path}/versions/${version.data.version.id}`, 'POST')).status, 500);
    assert.deepEqual((await send('/api/boards')).data.boards, [{ ...source.data.board, favorite: false }]);
    assert.deepEqual((await send(path)).data, before);
    assert.equal(fault.prepare('SELECT COUNT(*) AS count FROM board_objects').get().count, 1);
  } finally {
    fault.close();
  }
});

for (const [title, migrates] of [
  ['a named snapshot restores from a backup, as a private copy', false],
  ['an existing board migrates and a named snapshot restores from a SQLite backup', true],
]) test(title, { timeout: 15_000 }, async (t) => {
  const source = await temporaryDatabase();
  const backup = await temporaryDatabase();
  let app = await startServer(source.path);
  t.after(async () => { await app.close(); await source.close(); await backup.close(); });
  const [owner, viewer] = await Promise.all([account(app.url, 'Salomé'), account(app.url, 'Lou')]);
  const send = (path, method = 'GET', body, user = owner) => request(app.url, path, { cookie: user.cookie, method, body });
  const object = { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 140, h: 100, text: 'Avant la sauvegarde' };
  const created = await send('/api/boards/import', 'POST', { name: 'Tableau existant', objects: [object] });
  assert.equal(created.status, 201);
  const path = `/api/boards/${created.data.board.id}`;
  assert.equal((await send(`${path}/share`, 'POST', { email: viewer.email, role: 'viewer' })).status, 200);
  const before = (await send(path)).data;

  await app.close();
  if (migrates) {
    const legacy = new DatabaseSync(source.path);
    try {
      // Recreate the previous schema on the populated test fixture. The version tables are the only additions.
      legacy.exec('DROP TABLE board_version_restores; DROP TABLE board_versions;');
    } finally {
      legacy.close();
    }
  }

  app = await startServer(source.path);
  assert.deepEqual((await send(path)).data, before);
  assert.equal((await send(path, 'GET', undefined, viewer)).data.board.role, 'viewer');
  const listed = await send(`${path}/versions`);
  assert.equal(listed.status, 200);
  assert.deepEqual(listed.data.versions, []);
  const saved = await send(`${path}/versions`, 'POST', { name: 'Point de reprise' });
  assert.equal(saved.status, 201);
  assert.equal(await backupMonApp(source.path, backup.path), backup.path);

  assert.equal((await send(path, 'DELETE')).status, 200);
  assert.equal((await send(path)).status, 404);
  await app.close();

  app = await startServer(backup.path);
  assert.deepEqual((await send(path)).data, before);
  assert.deepEqual((await send(`${path}/versions`)).data.versions, [saved.data.version]);
  const restored = await send(`${path}/versions/${saved.data.version.id}`, 'POST');
  assert.equal(restored.status, 201);
  assert.equal(restored.data.board.name, 'Point de reprise (copie)');
  const copyPath = `/api/boards/${restored.data.board.id}`;
  const copy = await send(copyPath);
  assert.deepEqual(copy.data.objects, [object]);
  assert.deepEqual(copy.data.members.map(member => member.userId), [owner.id]);
  assert.equal((await send(copyPath, 'GET', undefined, viewer)).status, 404);
  assert.equal((await send(path, 'GET', undefined, viewer)).data.board.role, 'viewer');
});
