import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createStore } from '../../server/store.mjs';
import { visitorSessionHash } from '../../server/visitor-links.mjs';
import { accepted, create, sticky, visitorServer } from '../support/visitor-guests.mjs';
import { temporaryDatabase } from './support.mjs';

const ended = { status: 401 };
const isReady = ({ type }) => type === 'ready';

async function workshop(t, role) {
  const server = await visitorServer(t);
  const owner = await server.account('Membre de recette');
  const boardId = await server.board(owner, 'Atelier dont le droit change', [sticky(0, 0)]);
  const link = await server.link(owner, boardId, role);
  const path = `/api/boards/${boardId}/visitor-link`;
  return { server, owner, boardId, link, path,
    objects: async () => (await server.scene(owner, boardId)).objects.length,
    change: (right, person = owner, id = link.id, extra = {}) => server.call(`${path}/${id}`, { ...person, method: 'PATCH', body: { role: right, ...extra } }) };
}

test('a right reduced while a guest writes refuses the rest on the server, in both tabs, and lets the guest keep reading', async t => {
  const { server, owner, link, path, objects, change } = await workshop(t, 'contribute');
  const guest = await server.guest(link);
  await accepted(guest.edit([create(sticky(0, 300))]));
  const tabs = [await guest.live(), await guest.live()];
  const closings = tabs.map(({ ws }) => once(ws, 'close'));

  // Des gestes partent sans attendre, avant et après le changement : chacun est enregistré en entier ou refusé.
  const early = Array.from({ length: 6 }, (_, index) => guest.edit([create(sticky(300, index * 200))]));
  const reduced = change('read');
  const late = Array.from({ length: 6 }, (_, index) => guest.edit([create(sticky(600, index * 200))]));
  const answers = await Promise.all([...early, ...late]);
  const { data } = await reduced;
  assert.equal(data.link.id, link.id);
  assert.equal(data.link.role, undefined);
  for (const { status, data: { code } } of answers) assert.ok(status === 200 || code === 'visitor_read_only', `${status} ${code}`);
  assert.equal(await objects(), 2 + answers.filter(({ status }) => status === 200).length);
  const after = await objects();
  assert.equal((await guest.edit([create(sticky(900, 0))])).data.code, 'visitor_read_only');
  assert.equal((await guest.history('undo', randomUUID())).data.code, 'visitor_read_only');
  assert.equal(await objects(), after);

  // Les deux pages se relient ; aucune n’apprend que la visite est finie.
  for (const [index, closing] of closings.entries()) {
    assert.equal((await closing)[0], 1012);
    assert.equal(tabs[index].frames.some(({ type }) => type === 'ended'), false);
  }
  const again = await guest.live();
  assert.equal(again.ready.writable, false);
  assert.equal(again.ready.presence, undefined, 'un lecteur ne se montre pas');
  assert.notEqual(again.ready.scope, tabs[0].ready.scope);
  const board = await guest.read({ 'X-Canevif-Visit-Scope': undefined });
  assert.equal(board.role, undefined);
  assert.equal(board.contribution, undefined);
  assert.equal(board.objects.length, after);
  const scoped = { cookie: guest.cookie, headers: { ...guest.headers, 'X-Canevif-Visit-Scope': tabs[0].ready.scope } };
  assert.equal((await server.call('/api/visitors/voting', scoped)).data.code, 'visitor_read_only');

  // L’adresse donnée reste la même, pour le propriétaire comme pour une nouvelle personne.
  assert.equal((await server.call(path, owner)).data.token, link.token);
  const newcomer = await server.guest(link, { contributes: false });
  assert.equal((await newcomer.read()).role, undefined);
  assert.equal((await newcomer.edit([create(sticky(900, 0))])).data.code, 'visitor_read_only');
});

test('a widened right lets a reader write at once, with the same visit, and keeps the undo stack through a round trip', async t => {
  const { server, link, objects, change } = await workshop(t, null);
  const reader = await server.guest(link, { contributes: false });
  const page = await reader.live();
  // La continuité d’une lecture n’ouvre aucune écriture, même après l’élargissement.
  const closing = once(page.ws, 'close');
  assert.equal((await change('contribute')).data.link.role, 'contribute');
  assert.equal((await closing)[0], 1012);
  reader.headers['X-Canevif-Visit-Scope'] = page.ready.scope;
  assert.equal((await reader.edit([create(sticky(0, 300))])).data.code, 'visitor_access_unavailable');
  const live = await reader.live();
  assert.deepEqual({ writable: live.ready.writable, presence: live.ready.presence }, { writable: true, presence: 1 });
  reader.headers['X-Canevif-Visit-Scope'] = live.ready.scope;
  assert.equal((await reader.read()).role, 'contribute');
  const written = await accepted(reader.edit([create(sticky(0, 300))]));
  assert.equal(await objects(), 2);

  assert.equal((await change('read')).status, 200);
  assert.equal((await reader.history('undo', written.operationId)).data.code, 'visitor_read_only');
  assert.equal((await change('contribute')).status, 200);
  await accepted(reader.history('undo', written.operationId));
  assert.equal(await objects(), 1);
});

test('only the owner changes the right, and a cut, expired or unknown link never comes back that way', async t => {
  const { server, owner, boardId, link, path, change } = await workshop(t, null);
  const stranger = await server.account('Autre personne');
  assert.equal((await change('contribute', stranger)).status, 404);
  assert.equal((await change('contribute', owner, randomUUID())).data.code, 'visitor_link_changed');
  assert.equal((await server.call(`${path}/${link.id}`, { ...owner, method: 'PATCH', body: { role: 'contribute' }, headers: { Origin: 'https://ailleurs.example.test' } })).status, 403);
  const guest = await server.guest(link, { contributes: false });
  assert.equal((await guest.read()).role, undefined, 'aucun refus n’a changé le droit');

  assert.equal((await change('contribute')).status, 200);
  const live = await guest.live();
  assert.equal((await server.call(`${path}/${link.id}`, { ...owner, method: 'DELETE' })).status, 200);
  assert.deepEqual(await live.next(({ type }) => type === 'ended'), { type: 'ended' });
  assert.equal((await change('read')).data.code, 'visitor_link_changed');
  assert.equal((await server.call('/api/visitors/redeem', { method: 'POST', body: { token: link.token } })).status, 404);
  assert.equal((await guest.read()).code, 'visitor_access_unavailable');

  const second = await server.link(owner, boardId);
  const late = await server.guest(second);
  assert.equal((await change('read', owner, second.id)).status, 200);
  const db = server.database();
  try { db.prepare('UPDATE board_visitor_links SET created_at = 1, expires_at = 2 WHERE id = ?').run(second.id); }
  finally { db.close(); }
  assert.equal((await change('contribute', owner, second.id)).data.code, 'visitor_link_changed');
  assert.equal((await late.read()).code, 'visitor_access_unavailable');
  assert.equal((await server.call('/api/visitors/redeem', { method: 'POST', body: { token: second.token } })).status, 404);
});

test('a secret phrase stays required, and a link whose address is no longer known is replaced instead', async t => {
  const { server, owner, link, path, change } = await workshop(t, null);
  const passphrase = 'Une phrase de recette';
  assert.equal((await server.call(`${path}/${link.id}`, { ...owner, method: 'PATCH', body: { passphrase } })).status, 200);
  const enter = body => server.call('/api/visitors/redeem', { method: 'POST', body: { token: link.token, ...body } });
  for (const role of ['contribute', 'read']) {
    assert.equal((await change(role)).data.link.protected, true);
    assert.equal((await enter({})).data.code, 'visitor_passphrase_required');
    assert.equal((await enter({ passphrase })).data.role, role === 'read' ? undefined : role);
  }
  const db = server.database();
  try { db.prepare("UPDATE board_visitor_links SET token_hash = 'autre-cle' WHERE id = ?").run(link.id); }
  finally { db.close(); }
  assert.equal((await change('contribute')).data.code, 'visitor_link_replacement_required');
});

test('a contribution link closed with its option does not reopen for reading', async t => {
  const database = await temporaryDatabase();
  const opened = [];
  t.after(async () => { for (const store of opened) store.close(); await database.close(); });
  const open = visitorContributionEnabled => {
    const store = createStore(database.path, undefined, undefined, undefined, { visitorLinksEnabled: true, visitorContributionEnabled });
    opened.push(store);
    return store;
  };
  const store = open(true);
  const owner = store.createUser('Nour', 'nour@example.test', 'fixture-unused');
  const board = store.createBoard(owner.id, 'Tableau dont l’option se ferme');
  const { link, token } = store.visitorLinks.create(board.id, owner.id, 3_600_000, null, 'contribute');
  opened.pop().close();
  const closed = open(false);
  assert.throws(() => closed.visitorLinks.changeRole(board.id, owner.id, link.id, { role: 'read' }), { code: 'visitor_link_replacement_required' });
  assert.throws(() => closed.visitorLinks.redeem(token), { status: 404 });
});

test('a right changed or a link cut by another process reaches the visits open here', async t => {
  const { server, owner, link, path, change } = await workshop(t, 'contribute');
  const guest = await server.guest(link);
  const live = await guest.live();
  const replica = await server.replica();
  const closing = once(live.ws, 'close');
  assert.equal((await replica.from(() => change('read'))).status, 200);
  assert.equal((await guest.edit([create(sticky(0, 300))])).data.code, 'visitor_read_only');
  assert.equal((await closing)[0], 1012);
  const reader = await guest.live();
  assert.equal(reader.ready.writable, false);
  assert.equal((await replica.from(() => server.call(`${path}/${link.id}`, { ...owner, method: 'DELETE' }))).status, 200);
  assert.deepEqual(await reader.next(({ type }) => type === 'ended'), { type: 'ended' });
});

const root = fileURLToPath(new URL('../..', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 256 * 1024 * 1024 });
const known = commit => { try { git('cat-file', '-e', `${commit}^{commit}`); return true; } catch { return false; } };

for (const commit of ['21e63d8', 'e45dd7c']) {
  test(`${commit} refuses a link whose right changed and never gives the former right back`, { skip: known(commit) ? false : `Historique Git sans ${commit}` }, async t => {
    const directory = await mkdtemp(join(tmpdir(), `canevif-${commit}-`));
    const database = await temporaryDatabase();
    const opened = new Set();
    t.after(async () => {
      for (const store of opened) store.close();
      await Promise.all([database.close(), rm(directory, { recursive: true, force: true })]);
    });
    await writeFile(join(directory, 'release.tar'), git('archive', commit, 'server', 'package.json'));
    execFileSync('tar', ['-xf', 'release.tar'], { cwd: directory });
    await symlink(join(root, 'node_modules'), join(directory, 'node_modules'));
    const previous = (await import(pathToFileURL(join(directory, 'server/store.mjs')).href)).createStore;
    const open = (factory = createStore) => {
      const store = factory(database.path, undefined, undefined, undefined, { visitorLinksEnabled: true, visitorContributionEnabled: true });
      opened.add(store);
      return store;
    };
    const close = store => { opened.delete(store); store.close(); };

    const store = open();
    const owner = store.createUser('Nour', 'nour@example.test', 'fixture-unused');
    const links = ['contribute', 'read'].map(role => {
      const board = store.createBoard(owner.id, `Tableau ${role}`);
      const issued = store.visitorLinks.create(board.id, owner.id, 3_600_000, null, role);
      const cookie = `__Host-canevif_visitor=${store.visitorLinks.redeem(issued.token).token}`;
      const sessionHash = visitorSessionHash({ headers: { cookie } });
      return { ...issued, board, was: role, becomes: role === 'read' ? 'contribute' : 'read',
        read: target => target.visitorLinks.snapshot(sessionHash, null, issued.link.id) };
    });
    for (const { board, link, becomes } of links) store.visitorLinks.changeRole(board.id, owner.id, link.id, { role: becomes });
    const later = links.map(({ token, link, becomes }) => ({ id: link.id, becomes,
      sessionHash: visitorSessionHash({ headers: { cookie: `__Host-canevif_visitor=${store.visitorLinks.redeem(token).token}` } }) }));
    // Un aller et retour rend au lien son premier droit : la visite ouverte continue avec lui, l’adresse n’ouvre plus rien.
    const board = store.createBoard(owner.id, 'Tableau aller et retour');
    const returned = store.visitorLinks.create(board.id, owner.id, 3_600_000, null, 'read');
    const cookie = `__Host-canevif_visitor=${store.visitorLinks.redeem(returned.token).token}`;
    for (const role of ['contribute', 'read']) store.visitorLinks.changeRole(board.id, owner.id, returned.link.id, { role });
    close(store);

    const old = open(previous);
    for (const { token, read } of links) {
      assert.throws(() => old.visitorLinks.redeem(token), { status: 404 });
      assert.throws(() => read(old), ended);
    }
    // Entrée après le changement, une visite garde le droit actuel, jamais plus.
    for (const { id, becomes, sessionHash } of later) assert.equal(old.visitorLinks.snapshot(sessionHash, null, id).role ?? 'read', becomes);
    assert.throws(() => old.visitorLinks.redeem(returned.token), { status: 404 });
    assert.equal(old.visitorLinks.snapshot(visitorSessionHash({ headers: { cookie } }), null, returned.link.id).role, undefined);
    close(old);

    const back = open();
    for (const { token, read, becomes } of links) {
      assert.equal(read(back).role ?? 'read', becomes);
      assert.equal(back.visitorLinks.redeem(token).role ?? 'read', becomes);
    }
  });
}
