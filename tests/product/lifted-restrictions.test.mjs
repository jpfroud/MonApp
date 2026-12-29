import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { installAdministration } from '../support/contracts.mjs';
import { account, outsideRoom, request, startServer, temporaryDatabase } from './support.mjs';

const level = (id, name, restrictReplication) => ({ id, name, description: '', color: 'red', guidelineUrl: null, restrictReplication });
const labels = [level('libre', 'Libre', false), level('interne', 'Interne', false), level('prive', 'Privé', true), level('secret', 'Très secret', true)];

/** Deux espaces ; la propriétaire du tableau est membre des deux, et la direction du premier n’ouvre pas son tableau. */
async function fixture(t) {
  const database = await temporaryDatabase();
  createStore(database.path).close();
  assert.equal(installAdministration(database.path), true);
  const app = await startServer(database.path);
  const db = new DatabaseSync(database.path);
  t.after(async () => { db.close(); await app.close(); await database.close(); });
  const [owner, admin, elsewhere] = [await account(app.url, 'Autrice'), await account(app.url, 'Direction'), await account(app.url, 'Ailleurs')];
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id } });
  const ok = async (...args) => { const { status, data } = await call(...args); assert.ok(status < 300, `${args[2] ?? 'GET'} ${args[1]} ${status} ${data?.code}`); return data; };
  const space = async (person, name) => {
    const { organization } = await ok(person, '/api/organizations', 'POST', { name });
    db.prepare("INSERT INTO organization_members VALUES (?, ?, 'member')").run(organization.id, owner.id);
    const path = `/api/organizations/${organization.id}`;
    const room = outsideRoom(database.path)((await ok(person, `${path}/spaces`, 'POST', { name: `Salon ${name}` })).space);
    await ok(person, `/api/spaces/${room.id}/members/${owner.id}`, 'PUT', { role: 'editor', expectedRole: null });
    return { id: organization.id, path, room };
  };
  const [from, to] = [await space(admin, 'Départ'), await space(elsewhere, 'Arrivée')];
  const { state } = await ok(admin, `${from.path}/classification`, 'PUT', { expectedVersion: 0, catalog: { labels, defaultId: 'interne' } });
  await ok(admin, `${from.path}/classification/publish`, 'POST', { expectedVersion: state.version });
  const board = async name => {
    const { board: { id } } = await ok(owner, '/api/boards', 'POST', { name, spaceId: from.room.id });
    assert.equal((await call(admin, `/api/boards/${id}`)).status, 404, 'the administrator does not open it');
    return { id, path: `/api/boards/${id}` };
  };
  const assign = async ({ path }, labelId, reason = null) => {
    const [{ classification }, { draftScope }] = [await ok(owner, `${path}/classification`), await ok(owner, path)];
    return call(owner, `${path}/classification`, 'PUT', { expectedVersion: classification.version, catalogVersion: classification.catalogVersion, labelId, reason, draftScope });
  };
  const leave = async ({ path }) => {
    const { draftScope } = await ok(owner, path);
    const { preview } = await ok(owner, `${path}/space-move/preview`, 'POST', { destinationSpaceId: to.room.id, draftScope });
    return ok(owner, `${path}/space-move`, 'POST', { destinationSpaceId: to.room.id, draftScope, previewToken: preview.token });
  };
  const audit = async type => (await ok(admin, `${from.path}/audit?type=${type}`)).events;
  const csv = async (query = 'details=classification') => (await (await fetch(`${app.url}${from.path}/audit/export?${query}`, { headers: { Cookie: admin.cookie, 'X-Canevif-Account': admin.id } })).text())
    .slice(1).trimEnd().split('\r\n').map(line => line.split(',').map(cell => cell.replace(/^"|"$/gu, '')));
  return { owner, admin, db, call, ok, from, board, assign, leave, audit, csv };
}
const rows = ([header, ...lines]) => lines.map(line => Object.fromEntries(header.map((name, index) => [name, line[index]])));
const named = id => { const { name } = labels.find(label => label.id === id); return { id, name }; };

test('the space reads that a restriction fell, from which level to which, and that the board then left', { timeout: 40_000 }, async t => {
  const f = await fixture(t);
  const board = await f.board('Dossier');
  for (const [labelId, reason] of [['prive', null], ['secret', null], ['prive', 'Relu']]) assert.equal((await f.assign(board, labelId, reason)).status, 200);
  assert.deepEqual(await f.audit('board.restriction.lifted'), [], 'between two restricted levels, nothing fell');
  assert.equal((await f.assign(board, 'libre', 'Motif confidentiel')).status, 200);

  const [lift, ...others] = await f.audit('board.restriction.lifted');
  assert.equal(others.length, 0);
  assert.deepEqual([lift.actorId, lift.boardId, lift.boardWithheld], [f.owner.id, null, true]);
  assert.deepEqual(lift.classification, { previous: named('prive'), label: named('libre'), lifted: { restrictions: ['copy'] } }, 'before and after, not the reason');
  const changes = await f.audit('board.classification.changed');
  assert.equal(changes.length, 4);
  assert.ok(changes.every(({ classification }) => Object.keys(classification).join() === 'label'), 'ordinary changes stay as reserved as before');

  await f.leave(board);
  const [gone] = await f.audit('board.moved_out');
  assert.deepEqual([gone.boardId, gone.classification], [board.id,
    { previous: named('prive'), label: named('libre'), reason: null, lifted: { restrictions: ['copy'], at: lift.createdAt, actorId: f.owner.id } }]);

  const lines = rows(await f.csv());
  const line = type => lines.find(row => row.type === type);
  assert.deepEqual([line('board.restriction.lifted').restrictions_lifted, line('board.restriction.lifted').previous_classification_name, line('board.restriction.lifted').classification_name], ['copy', 'Privé', 'Libre']);
  assert.deepEqual([line('board.moved_out').restriction_lifted_at_utc, line('board.moved_out').restriction_lifted_by], [lift.createdAt, f.owner.id]);
  assert.equal(JSON.stringify(lines).includes('Motif confidentiel'), false);
});

test('a level the analysis had set stays unnamed to who does not open the board, on the departure too', { timeout: 40_000 }, async t => {
  const f = await fixture(t);
  const board = await f.board('Analysé');
  assert.equal((await f.assign(board, 'secret')).status, 200);
  f.db.prepare("INSERT INTO board_automatic_classifications (board_id, organization_id, base_label_id) VALUES (?, ?, 'interne')").run(board.id, f.from.id);
  assert.equal((await f.assign(board, 'interne', 'Relu')).status, 200);
  const [lift] = await f.audit('board.restriction.lifted');
  assert.deepEqual(lift.classification, { label: named('interne'), lifted: { automatic: true } });
  await f.leave(board);
  const [gone] = await f.audit('board.moved_out');
  assert.deepEqual(gone.classification, { previous: null, label: named('interne'), reason: null, lifted: { automatic: true, at: lift.createdAt, actorId: f.owner.id } });
  assert.equal(JSON.stringify([await f.audit('board.restriction.lifted'), gone, rows(await f.csv()).filter(row => row.type !== 'board.classification.changed')]).includes('secret'), false);
  assert.equal(rows(await f.csv()).find(row => row.type === 'board.restriction.lifted').restrictions_lifted, 'automatic');
});

test('a board that never was restricted leaves without a word about it', { timeout: 40_000 }, async t => {
  const f = await fixture(t);
  const board = await f.board('Ordinaire');
  await f.leave(board);
  assert.equal(Object.hasOwn((await f.audit('board.moved_out'))[0], 'classification'), false);
});

test('the file marks every line whose board is withheld, as the page does', { timeout: 40_000 }, async t => {
  const f = await fixture(t);
  await f.board('Fermé');
  const { board: own } = await f.ok(f.admin, '/api/boards', 'POST', { name: 'Ouvert', spaceId: f.from.room.id });
  for (const query of ['details=classification', '']) {
    const lines = rows(await f.csv(query));
    assert.deepEqual(lines.filter(row => row.type === 'board.created').map(row => [row.board_id, row.board_withheld]), [[own.id, ''], ['', 'true']], query);
    assert.equal(lines.find(row => row.type === 'space.created').board_withheld, '', 'a line without a board is not one that hides it');
  }
});

test('lifting in a loop is refused before it can push older lifts out, and leaves the board protected', { timeout: 40_000 }, async t => {
  const f = await fixture(t);
  const board = await f.board('En boucle');
  assert.equal((await f.assign(board, 'prive')).status, 200);
  const line = f.db.prepare(`INSERT INTO organization_audit (id, organization_id, type, actor_id, created_at) VALUES (?, ?, 'board.restriction.lifted', ?, ?)`);
  for (let index = 0; index < 100; index++) line.run(crypto.randomUUID(), f.from.id, f.owner.id, new Date().toISOString());
  const refused = await f.assign(board, 'libre', 'Encore');
  assert.deepEqual([refused.status, refused.data.code], [429, 'restriction_lift_limited']);
  assert.equal((await f.ok(f.owner, `${board.path}/classification`)).classification.labelId, 'prive');
});
