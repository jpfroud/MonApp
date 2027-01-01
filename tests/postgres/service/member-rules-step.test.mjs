/**
 * Étape 0007, les règles des membres : posée pendant qu’une version publiée sert, elle la laisse servir, à côté de la version d’ici puis seule après un retour ;
 * les réglages attendent la remontée. Une sauvegarde d’avant l’étape se restaure, une sauvegarde d’après garde les réglages.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { account, request } from '../../product/support.mjs';
import { serve } from './pod-servers.mjs';
import { folder, query, root, serviceBase } from './support.mjs';

const exec = promisify(execFile);
/** Les versions publiées d’où l’on monte. */
const published = [['1.0.4', 'f89b4010'], ['1.0.5', '1fe58579']];
const closed = { editorsInvite: false, membersCreateRooms: false };

for (const [version, publishedCommit] of published) test(`les règles des membres : la ${version} à côté, retour vers elle, remontée, sauvegardes`, { timeout: 240_000 }, async t => {
  const former = join(folder, `avant-${randomUUID()}`);
  await exec('git', ['worktree', 'add', '--detach', former, publishedCommit], { cwd: root });
  t.after(async () => { await exec('git', ['worktree', 'remove', '--force', former], { cwd: root }); await rm(former, { recursive: true, force: true }); });
  await symlink(join(root, 'node_modules'), join(former, 'node_modules'));
  const base = await serviceBase(t, { migrated: false });
  await exec(process.execPath, ['server/postgres/manage.mjs', 'migrate', '--database', base.owner, '--account', 'service_canevif', '--contract', 'workspace-administration'], { cwd: former, env: process.env });

  const call = (server, person, path, method = 'GET', body) => request(server.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id } });
  const ok = async (...args) => { const { status, data } = await call(...args); assert.ok(status < 300, `${args[3] ?? 'GET'} ${args[2]} ${status} ${data?.code}`); return data; };
  const stop = async server => { server.child.kill('SIGTERM'); await once(server.child, 'exit'); };
  const kept = async (name = base.name) => (await query(name, 'SELECT revision::int, editors_invite::int, members_create_rooms::int FROM organization_member_rules'));
  const dump = async file => { await exec('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--file=${file}`, '-h', folder, '-U', 'canevif', base.name]); return file; };
  const restored = async file => {
    const fresh = await serviceBase(t, { migrated: false });
    await exec('pg_restore', ['-h', folder, '-U', 'service_proprietaire', `--dbname=${fresh.name}`, '--no-owner', '--no-privileges', '--exit-on-error', '--single-transaction', file]);
    await fresh.manage('migrate');
    return fresh;
  };

  let old = await serve(t, base.address(), 'pod-ancien', { code: former });
  const [admin, member, guest] = [await account(old.url, 'Admin'), await account(old.url, 'Membre'), await account(old.url, 'Lecteur')];
  const { organization } = await ok(old, admin, '/api/organizations', 'POST', { name: 'Studio' });
  const path = `/api/organizations/${organization.id}`;
  for (const person of [member, guest]) await ok(old, person, '/api/organization-invites/redeem', 'POST', { token: (await ok(old, admin, `${path}/invites`, 'POST', {})).token });
  const before = await dump(join(base.files, 'avant.dump'));

  // L’étape se pose pendant le service ; l’ancienne version continue, la nouvelle arrive à côté.
  assert.match((await base.manage('migrate')).stdout, /0007-regles-des-membres/u);
  const fresh = await serve(t, base.address(), 'pod-neuf');
  const { space } = await ok(fresh, member, `${path}/spaces`, 'POST', { name: 'Salon de Membre' });
  const { board } = await ok(old, member, '/api/boards', 'POST', { name: 'Atelier', spaceId: space.id });
  const { space: room } = await ok(fresh, admin, `${path}/spaces`, 'POST', { name: 'Salon commun' });
  const { board: shared } = await ok(fresh, admin, '/api/boards', 'POST', { name: 'Partagé', spaceId: room.id });
  await ok(fresh, admin, `/api/boards/${shared.id}/share`, 'POST', { email: member.email, role: 'editor' });
  const { token } = await ok(fresh, member, `/api/boards/${shared.id}/invite`, 'POST', { role: 'viewer' });
  // L’ancienne version ne sait pas vérifier l’auteur de ce lien : elle le refuse, elle n’ouvre rien.
  assert.equal((await call(old, guest, '/api/invites/redeem', 'POST', { token })).status, 404);
  await ok(fresh, guest, '/api/invites/redeem', 'POST', { token });
  assert.equal((await ok(old, guest, `/api/boards/${shared.id}`)).board.role, 'viewer');

  assert.equal((await ok(fresh, admin, `${path}/member-rules`, 'PUT', { ...closed, expectedRevision: 0 })).rules.revision, 1);
  const saved = [{ revision: 1, editors_invite: 0, members_create_rooms: 0 }];
  assert.deepEqual(await kept(), saved);
  const after = await dump(join(base.files, 'apres.dump'));

  // Retour : l’ancienne version seule, redémarrée sur cette base, sans rien taper.
  await stop(fresh);
  await stop(old);
  old = await serve(t, base.address(), 'pod-ancien', { code: former });
  assert.equal((await ok(old, member, `/api/boards/${board.id}`)).board.name, 'Atelier');
  await ok(old, admin, `${path}/audit`);
  assert.equal((await call(old, member, `/api/boards/${shared.id}/invite`, 'POST', { role: 'viewer' })).status, 403);
  assert.equal((await call(old, member, `${path}/spaces`, 'POST', { name: 'Refusé' })).status, 403);
  await ok(old, admin, `${path}/spaces`, 'POST', { name: 'Autre salon' });
  assert.deepEqual(await kept(), saved);
  assert.doesNotMatch(old.child.said, /Error/u);
  await stop(old);

  // Remontée : rien à poser, et les réglages valent encore.
  assert.match((await base.manage('migrate')).stdout, /already up to date/u);
  const again = await serve(t, base.address(), 'pod-neuf');
  const refused = async (server, status) => {
    assert.equal((await call(server, member, `${path}/spaces`, 'POST', { name: 'Encore' })).status, status);
    assert.equal((await call(server, member, `/api/boards/${shared.id}/invite`, 'POST', { role: 'viewer' })).status, status);
  };
  await refused(again, 403);
  assert.deepEqual({ ...(await ok(again, admin, `${path}/member-rules`)).rules }, { ...closed, revision: 1 });
  await stop(again);

  const full = await restored(after);
  assert.deepEqual(await kept(full.name), saved);
  await refused(await serve(t, full.address()), 403);
  const early = await restored(before);
  assert.deepEqual(await kept(early.name), []);
  const reopened = await serve(t, early.address());
  assert.deepEqual((await ok(reopened, admin, `${path}/member-rules`)).rules, { editorsInvite: true, membersCreateRooms: true, revision: 0 });
  await ok(reopened, member, `${path}/spaces`, 'POST', { name: 'Permis' });
});
