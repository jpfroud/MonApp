/** Place des fichiers après une mise à jour : ce qu’un espace a posé avec la 1.0.3 reste, et un espace seul dispose de toute la place. */
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { account, connectBoard, request } from '../../product/support.mjs';
import { folder, root, serviceBase } from './support.mjs';

const exec = promisify(execFile);
const mebibyte = 1024 * 1024;

async function serve(t, code, base) {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', `
    const { createCanevifServer } = await import(${JSON.stringify(`file://${join(code, 'server/index.mjs')}`)});
    const app = createCanevifServer({ authRateLimit: false });
    await app.desksReady;
    process.once('message', async () => { await app.close(); process.exit(); });
    app.server.listen(0, '127.0.0.1', () => process.send(app.server.address().port));`],
  { cwd: code, env: { ...process.env, CANEVIF_DB: base.address() }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  t.after(() => child.kill('SIGKILL'));
  const [port] = await Promise.race([once(child, 'message'), once(child, 'exit').then(([status]) => { throw new Error(`Serveur arrêté : ${status}`); })]);
  return { url: `http://127.0.0.1:${port}`, async stop() { const gone = once(child, 'exit'); child.send('fin'); await gone; } };
}

async function space(url, person, name) {
  const { data } = await request(url, '/api/organizations', { method: 'POST', cookie: person.cookie, headers: { 'X-Canevif-Account': person.id }, body: { name } });
  return data.organization?.id ?? data.id;
}
async function board(url, person, organizationId) {
  const { status, data } = await request(url, '/api/boards', { method: 'POST', cookie: person.cookie, headers: { 'X-Canevif-Account': person.id }, body: { name: 'Fichiers', organizationId } });
  assert.equal(status, 201, JSON.stringify(data));
  const id = data.board?.id ?? data.id;
  const page = connectBoard(url, id, person.cookie);
  const { draftScope } = await page.next(({ type }) => type === 'snapshot');
  page.socket.terminate();
  return { id, draftScope };
}
async function put(url, person, { id, draftScope }, size) {
  const response = await fetch(`${url}/api/boards/${id}/attachments/${randomUUID()}`, { method: 'PUT', body: Buffer.alloc(size, 65), headers: { 'X-Canevif-Language': 'fr', Cookie: person.cookie,
    'X-Canevif-Account': person.id, 'X-Canevif-Draft-Scope': draftScope, 'Content-Type': 'application/octet-stream', 'X-Canevif-File-Name': 'notes.txt' } });
  return { status: response.status, data: await response.json() };
}

test('450 Mio posés par un seul espace en 1.0.3 : il dépose encore, jusqu’à la borne ; sa part ne joue qu’avec un autre espace', { timeout: 240_000 }, async t => {
  const former = join(folder, `avant-${randomUUID()}`);
  await exec('git', ['worktree', 'add', '--detach', former, '46bd670c'], { cwd: root });
  t.after(async () => { await exec('git', ['worktree', 'remove', '--force', former], { cwd: root }); await rm(former, { recursive: true, force: true }); });
  await symlink(join(root, 'node_modules'), join(former, 'node_modules'));
  const base = await serviceBase(t, { migrated: false });
  await exec(process.execPath, ['server/postgres/manage.mjs', 'migrate', '--database', base.owner, '--account', 'service_canevif'], { cwd: former, env: process.env });

  const old = await serve(t, former, base);
  const owner = await account(old.url, 'Propriétaire'), other = await account(old.url, 'Voisin');
  const first = await space(old.url, owner, 'Seul espace');
  let left = 450 * mebibyte, place;
  while (left) {
    if (!place || place.files === 5) place = { ...await board(old.url, owner, first), files: 0 };
    const size = Math.min(8 * mebibyte, left);
    assert.equal((await put(old.url, owner, place, size)).status, 201);
    place.files++;
    left -= size;
  }
  await old.stop();
  await base.manage('migrate');

  const { url } = await serve(t, root, base);
  const more = await board(url, owner, first);
  assert.equal((await put(url, owner, more, 8 * mebibyte)).status, 201, 'un espace seul ne perd rien');

  const neighbour = await board(url, other, await space(url, other, 'Voisins'));
  assert.equal((await put(url, owner, more, mebibyte)).status, 201, 'un espace sans fichier ne retient rien');
  assert.equal((await put(url, other, neighbour, mebibyte)).status, 201);
  const refused = await put(url, owner, more, mebibyte);
  assert.equal(refused.data.code, 'attachment_share_full');
  assert.match(refused.data.message, /Rien n’est retiré\..*augmenter la place/u);
  const list = await request(url, `/api/boards/${more.id}/attachments`, { cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id } });
  assert.equal(list.data.files.length, 2, 'ce qui était posé reste');
  assert.equal((await put(url, other, neighbour, 8 * mebibyte)).status, 201);
});
