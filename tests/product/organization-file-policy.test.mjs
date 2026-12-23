import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { migrateWorkspaceAdministration } from '../../scripts/migrate-workspace-administration.mjs';
import { attachmentKinds } from '../../server/attachment-kinds.mjs';
import { createStore } from '../../server/store.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const code = ({ status, data }) => `${status} ${data?.code ?? ''}`.trim();
const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n');
const text = Buffer.from('Des notes de réunion.');
const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x87, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d]);

async function workspace(t, { installed = true } = {}) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { await app?.close(); await database.close(); });
  createStore(database.path).close();
  if (installed) await migrateWorkspaceAdministration(database.path, `${database.path}.avant`, { legacyDrained: true, rollbackReady: true });
  app = await startServer(database.path);
  const people = {};
  for (const name of ['owner', 'admin', 'member', 'guest', 'outsider']) people[name] = await account(app.url, name);
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-MonApp-Account': person.id } });
  const ok = async (...args) => { const answer = await call(...args); assert.ok(answer.status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${code(answer)}`); return answer.data; };
  const { organization } = await ok(people.owner, '/api/organizations', 'POST', { name: 'Atelier' });
  const path = `/api/organizations/${organization.id}`;
  const enter = async (person, role) => ok(person, '/api/organization-invites/redeem', 'POST',
    { token: (await ok(people.owner, `${path}/invites`, 'POST', role ? { role } : {})).token });
  await enter(people.admin);
  await enter(people.member);
  await enter(people.guest, installed ? 'guest' : undefined);
  if (installed) await ok(people.owner, `${path}/administrators/${people.admin.id}`, 'PUT', { role: 'administrator', expectedRole: 'member' });
  const { space } = await ok(people.owner, `${path}/spaces`, 'POST', { name: 'Recherche' });
  for (const person of [people.member, people.guest]) await ok(people.owner, `/api/spaces/${space.id}/members/${person.id}`, 'PUT', { role: 'editor', expectedRole: null });
  const { board } = await ok(people.owner, '/api/boards', 'POST', { name: 'Partagé', spaceId: space.id });
  const at = `/api/boards/${board.id}`;
  const scopeOf = async person => (await ok(person, at)).draftScope;
  const raw = (person, target, options = {}) => fetch(`${app.url}${target}`, { ...options, headers: { Cookie: person.cookie, 'X-MonApp-Account': person.id, ...options.headers } });
  async function upload(person, name, bytes, target = at) {
    const id = randomUUID();
    const { draftScope } = await ok(person, target);
    const answer = await raw(person, `${target}/attachments/${id}`, { method: 'PUT', body: bytes,
      headers: { 'X-MonApp-Draft-Scope': draftScope, 'X-MonApp-File-Name': encodeURIComponent(name), 'Content-Type': 'application/octet-stream' } });
    return { status: answer.status, id, ...(await answer.json()) };
  }
  const file = async (person, id, method = 'GET', section = 'attachments', body) => {
    const answer = await raw(person, `${at}/${section}/${id}`, { method, ...(body !== undefined && { body: typeof body === 'object' && !Buffer.isBuffer(body) ? JSON.stringify(body) : body }),
      headers: { ...(method !== 'GET' && method !== 'HEAD' && { 'X-MonApp-Draft-Scope': await scopeOf(person), 'If-Match': '"1"',
        'Content-Type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json' }) } });
    const bytes = Buffer.from(await answer.arrayBuffer());
    return { status: answer.status, bytes, data: answer.ok ? undefined : bytes.length ? JSON.parse(bytes) : undefined };
  };
  const rule = async (person, mode, kinds = [], expectedRevision) => call(person, `${path}/file-policy`, 'PUT',
    { mode, kinds, expectedRevision: expectedRevision ?? (await ok(people.owner, `${path}/file-policy`)).policy.revision });
  return { ...people, app, database, call, ok, organization, path, space, board, at, upload, file, rule };
}

test('without the optional contract, the setting does not exist and no file is closed', async t => {
  const f = await workspace(t, { installed: false });
  assert.equal(code(await f.call(f.owner, `${f.path}/file-policy`)), '404 not_found');
  assert.equal(code(await f.call(f.owner, `${f.path}/file-policy`, 'PUT', { mode: 'none', kinds: [], expectedRevision: 0 })), '404 not_found');
  const { id, file } = await f.upload(f.owner, 'plan.pdf', pdf);
  assert.equal((await f.file(f.guest, id)).status, 200);
  assert.equal('blocked' in file, false);
});

test('who may read and change the setting', async t => {
  const f = await workspace(t);
  const setting = `${f.path}/file-policy`;
  assert.deepEqual((await f.ok(f.owner, setting)).policy, { mode: 'all', kinds: [], revision: 0, mayLoosen: true });
  assert.equal((await f.ok(f.admin, setting)).policy.mayLoosen, false);
  for (const [person, refusal] of [[f.member, '403 forbidden'], [f.guest, '403 forbidden'], [f.outsider, '404 organization_not_found']]) {
    assert.equal(code(await f.call(person, setting)), refusal);
    assert.equal(code(await f.rule(person, 'none')), refusal);
  }
  const pinless = await request(f.app.url, setting, { cookie: f.owner.cookie, method: 'PUT', body: { mode: 'none', kinds: [], expectedRevision: 0 } });
  assert.equal(code(pinless), '403 membership_account_changed');

  // Un administrateur ferme, seul le propriétaire rouvre, même au moyen d’un mode qui laisserait passer un type futur.
  assert.equal((await f.rule(f.admin, 'except', ['pdf'])).status, 200);
  assert.equal(code(await f.rule(f.admin, 'all')), '403 file_policy_owner_only');
  assert.equal(code(await f.rule(f.admin, 'except', ['video'])), '403 file_policy_owner_only');
  assert.equal((await f.rule(f.admin, 'only', attachmentKinds.filter(kind => kind !== 'pdf'))).status, 200);
  assert.equal(code(await f.rule(f.admin, 'except', ['pdf'])), '403 file_policy_owner_only');
  assert.equal((await f.rule(f.admin, 'none')).status, 200);
  assert.equal(code(await f.rule(f.admin, 'only', ['image'])), '403 file_policy_owner_only');
  const { policy } = (await f.rule(f.owner, 'only', ['video', 'image'])).data;
  assert.deepEqual(policy, { mode: 'only', kinds: ['image', 'video'], revision: 4, mayLoosen: true });
  assert.equal((await f.rule(f.owner, 'only', ['image', 'video'])).data.policy.revision, 4, 'rien ne change, rien n’est écrit');

  assert.equal(code(await f.rule(f.owner, 'all', [], 3)), '409 file_policy_changed');
  for (const body of [{ mode: 'only', kinds: [] }, { mode: 'all', kinds: ['pdf'] }, { mode: 'only', kinds: ['pdf', 'pdf'] }, { mode: 'only', kinds: ['exe'] }, { mode: 'autre', kinds: [] },
    { mode: 'all', kinds: [], extra: true }]) {
    assert.equal(code(await f.call(f.owner, setting, 'PUT', { expectedRevision: 4, ...body })), '400 invalid_request', JSON.stringify(body));
  }
  const { events } = await f.ok(f.owner, `${f.path}/audit`);
  assert.equal(events.filter(({ type }) => type === 'organization.file_policy.changed').length, 4);
});

test('a closed type is refused to a guest on every path, and to nobody else', async t => {
  const f = await workspace(t);
  const document = await f.upload(f.owner, 'plan.pdf', pdf);
  const notes = await f.upload(f.owner, 'notes.txt', text);
  const film = await f.upload(f.owner, 'film.webm', webm);
  const own = await f.upload(f.guest, 'le-mien.pdf', pdf);
  assert.deepEqual([document, notes, film, own].map(({ status }) => status), [201, 201, 201, 201]);
  assert.equal((await f.file(f.guest, document.id)).status, 200, 'ouvert par défaut');
  assert.equal((await f.rule(f.owner, 'except', ['pdf', 'video'])).status, 200);

  const list = await f.ok(f.guest, `${f.at}/attachments`);
  assert.deepEqual(Object.fromEntries(list.files.map(({ name, blocked }) => [name, blocked])), { 'plan.pdf': true, 'notes.txt': undefined, 'film.webm': true, 'le-mien.pdf': true });
  assert.ok((await f.ok(f.member, `${f.at}/attachments`)).files.every(file => !('blocked' in file)));

  const refused = '403 attachment_blocked';
  assert.equal((await f.file(f.guest, document.id, 'HEAD')).status, 403);
  for (const [id, method, section, body] of [
    [document.id, 'GET'], [own.id, 'GET'], [film.id, 'GET'], [document.id, 'DELETE'], [own.id, 'DELETE'],
    [document.id, 'GET', 'attachment-previews'],
    [film.id, 'GET', 'attachment-transcripts'],
    [film.id, 'PUT', 'attachment-transcripts', { expectedVersion: null, cues: [{ startMs: 0, endMs: 500, text: 'Bonjour' }] }],
    [film.id, 'DELETE', 'attachment-transcripts', { expectedVersion: randomUUID() }],
    [document.id, 'POST', 'attachment-pages', {}],
  ]) assert.equal(code(await f.file(f.guest, id, method, section, body)), refused, `${method} ${section ?? 'attachments'}`);
  assert.deepEqual((await f.file(f.guest, notes.id)).bytes, text, 'un type ouvert reste ouvert');
  for (const person of [f.owner, f.member]) assert.deepEqual((await f.file(person, document.id)).bytes, pdf);
  assert.notEqual(code(await f.file(f.member, document.id, 'POST', 'attachment-pages', {})), refused);

  // Retiré par un membre, un fichier fermé ne se rétablit pas non plus.
  assert.equal((await f.file(f.member, document.id, 'DELETE')).status, 200);
  assert.equal((await f.ok(f.guest, `${f.at}/attachments`)).deleted[0].blocked, true);
  assert.equal(code(await f.file(f.guest, document.id, 'PATCH', 'attachments', { action: 'restore' })), refused);

  // Le même fichier, dans un tableau personnel de cette personne, n’est pas concerné.
  const personal = (await f.ok(f.guest, '/api/boards', 'POST', { name: 'Personnel' })).board;
  await f.upload(f.guest, 'plan.pdf', pdf, `/api/boards/${personal.id}`);
  assert.equal('blocked' in (await f.ok(f.guest, `/api/boards/${personal.id}/attachments`)).files[0], false);
});

test('the checked type decides, not the name, and a conversion closes files at once', async t => {
  const f = await workspace(t);
  assert.equal((await f.upload(f.owner, 'plan.txt', pdf)).status, 415, 'un PDF renommé n’entre pas');
  const { id } = await f.upload(f.owner, 'plan.pdf', pdf);
  const db = new DatabaseSync(f.database.path);
  t.after(() => db.close());
  db.prepare('UPDATE board_attachments SET name = ? WHERE id = ?').run('notes.txt', id);
  assert.equal((await f.rule(f.owner, 'only', ['text'])).status, 200);
  assert.equal(code(await f.file(f.guest, id)), '403 attachment_blocked');

  assert.equal((await f.file(f.member, id)).status, 200);
  await f.ok(f.owner, `${f.path}/administrators/${f.member.id}`, 'PUT', { role: 'guest', expectedRole: 'member' });
  assert.equal(code(await f.file(f.member, id)), '403 attachment_blocked');
  await f.ok(f.owner, `${f.path}/administrators/${f.member.id}`, 'PUT', { role: 'member', expectedRole: 'guest' });
  assert.equal((await f.file(f.member, id)).status, 200);

  // Un type inconnu de cette version suit le mode.
  db.prepare('UPDATE board_attachments SET media_type = ? WHERE id = ?').run('application/x-futur', id);
  assert.equal(code(await f.file(f.guest, id)), '403 attachment_blocked');
  assert.equal((await f.rule(f.owner, 'except', ['pdf'])).status, 200);
  assert.equal((await f.file(f.guest, id)).status, 200);
});
