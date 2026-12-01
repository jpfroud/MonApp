import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rmdir, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { backupMonApp } from '../../scripts/backup.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('import validates the whole archive and creates a private board that can be backed up', { timeout: 15_000 }, async (t) => {
  const source = await temporaryDatabase();
  const destination = await temporaryDatabase();
  const app = await startServer(source.path);
  t.after(async () => { await app.close(); await source.close(); await destination.close(); });
  const [owner, other] = await Promise.all([account(app.url, 'Alex'), account(app.url, 'Jo')]);
  const object = { id: randomUUID(), type: 'sticky', x: 10, y: 30, w: 150, h: 100, text: 'Retrouver le tableau', color: '#fff3ad' };
  const payload = { name: 'Tableau restauré', objects: [object] };
  const create = (body) => request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body });
  const malformed = await create({ ...payload, objects: [object, object] });
  assert.equal(malformed.status, 400);
  assert.deepEqual((await request(app.url, '/api/boards', { cookie: owner.cookie })).data.boards, []);

  const imported = await create(payload);
  assert.equal(imported.status, 201);
  const path = `/api/boards/${imported.data.board.id}`;
  const before = await request(app.url, path, { cookie: owner.cookie });
  assert.deepEqual(before.data.objects, [object]);
  assert.equal(before.data.members.length, 1);
  assert.equal((await request(app.url, path, { cookie: other.cookie })).status, 404);

  await backupMonApp(source.path, destination.path);
  await assert.rejects(backupMonApp(source.path, destination.path), { code: 'EEXIST' });
  const restored = await startServer(destination.path);
  try {
    const recovered = await request(restored.url, path, { cookie: owner.cookie });
    assert.deepEqual(recovered.data, before.data);
  } finally {
    await restored.close();
  }
});

test('competing backups publish one complete file without overwriting on the workspace volume', { timeout: 15_000 }, async (t) => {
  const source = await temporaryDatabase();
  const workspace = resolve('.local');
  await mkdir(workspace, { recursive: true });
  const directory = await mkdtemp(join(workspace, 'backup-publish-'));
  const output = join(directory, 'copie de recette.sqlite');
  const app = await startServer(source.path);
  let restored;
  t.after(async () => {
    await restored?.close();
    await app.close();
    await source.close();
    for (const path of [output, `${output}-wal`, `${output}-shm`]) {
      await unlink(path).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
    await rmdir(directory);
  });

  const owner = await account(app.url, 'Maë');
  const board = await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Dossier de reprise' } });
  assert.equal(board.status, 201);

  const results = await Promise.allSettled([backupMonApp(source.path, output), backupMonApp(source.path, output)]);
  assert.deepEqual(results.filter(result => result.status === 'fulfilled').map(result => result.value), [output]);
  assert.deepEqual(results.filter(result => result.status === 'rejected').map(result => result.reason.code), ['EEXIST']);
  assert.deepEqual(await readdir(directory), ['copie de recette.sqlite']);

  restored = await startServer(output);
  const recovered = await request(restored.url, `/api/boards/${board.data.board.id}`, { cookie: owner.cookie });
  assert.equal(recovered.status, 200);
  assert.deepEqual(recovered.data.board, board.data.board);
});

test('secure mode uses an authenticated, scoped, single-use invitation', { timeout: 15_000 }, async (t) => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, guest, another] = await Promise.all([account(app.url, 'Sasha'), account(app.url, 'Hugo'), account(app.url, 'Ari')]);
  const created = await request(app.url, '/api/boards', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Réunion privée' },
  });
  const path = `/api/boards/${created.data.board.id}`;
  assert.equal((await request(app.url, `${path}?metadata=1`, { cookie: owner.cookie })).data.directGrants, false);
  assert.equal((await request(app.url, `${path}/share`, {
    cookie: owner.cookie, method: 'POST', body: { role: 'editor', email: guest.email },
  })).data.code, 'invite_required');
  assert.equal((await request(app.url, `${path}/invite`, {
    cookie: guest.cookie, method: 'POST', body: { role: 'viewer' },
  })).status, 404);
  const issued = await request(app.url, `${path}/invite`, {
    cookie: owner.cookie, method: 'POST', body: { role: 'commenter' },
  });
  assert.equal(issued.status, 201);
  assert.match(issued.data.token, /^[0-9a-f]{64}$/);
  assert.ok(Date.parse(issued.data.expiresAt) > Date.now());

  const redeem = (cookie) => request(app.url, '/api/invites/redeem', {
    cookie, method: 'POST', body: { token: issued.data.token },
  });
  assert.equal((await redeem()).status, 401);
  const [left, right] = await Promise.all([redeem(guest.cookie), redeem(another.cookie)]);
  assert.deepEqual([left.status, right.status].sort(), [200, 404]);
  const accepted = left.status === 200 ? left : right;
  assert.equal(accepted.data.board.role, 'commenter');
  assert.equal(accepted.data.board.id, created.data.board.id);
});
