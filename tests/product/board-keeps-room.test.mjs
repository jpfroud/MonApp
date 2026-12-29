import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { boardCopyLinks } from '../../server/board-copy-links.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase, outsideRoom } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, reader, outsider] = await Promise.all(['Nour', 'Camille', 'Luc', 'Robin'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id, Origin: app.url } });
  async function ok(user, path, method, body, status = 200) {
    const response = await call(user, path, method, body);
    assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(response.data)}`);
    return response.data;
  }
  const { organization: org } = await ok(owner, '/api/organizations', 'POST', { name: 'Studio Horizon' }, 201);
  const room = async name => outsideRoom(database.path)((await ok(owner, `/api/organizations/${org.id}/spaces`, 'POST', { name }, 201)).space);
  const [design, research] = [await room('Équipe design'), await room('Recherche')];
  for (const user of [editor, reader]) {
    const { token } = await ok(owner, `/api/organizations/${org.id}/invites`, 'POST', undefined, 201);
    await ok(user, '/api/organization-invites/redeem', 'POST', { token });
  }
  const setRole = (space, user, role) => ok(owner, `/api/spaces/${space.id}/members/${user.id}`, role ? 'PUT' : 'DELETE', role ? { role } : undefined);
  await setRole(design, editor, 'editor');
  await setRole(design, reader, 'viewer');
  const create = async (user, name, spaceId) => (await ok(user, '/api/boards', 'POST', { name, ...(spaceId && { spaceId }) }, 201)).board;
  const status = async (user, board) => (await call(user, `/api/boards/${board.id}`)).status;
  const role = async (user, board) => (await ok(user, `/api/boards/${board.id}?metadata=1`, 'GET')).board.role;
  async function draftScope(user, board) { return (await ok(user, `/api/boards/${board.id}?metadata=1`, 'GET')).draftScope; }
  async function move(user, board, space) {
    const body = { destinationSpaceId: space.id, draftScope: await draftScope(user, board) };
    const { preview } = await ok(user, `/api/boards/${board.id}/space-move/preview`, 'POST', body);
    const send = () => call(user, `/api/boards/${board.id}/space-move`, 'POST', { ...body, previewToken: preview.token });
    return { preview, send };
  }
  return { app, database, owner, editor, reader, outsider, org, design, research, call, ok, setRole, create, status, role, move };
}

test('a copy goes to the chosen room, with its members, and only where its author may create', { timeout: 20_000 }, async t => {
  const { owner, editor, reader, outsider, org, design, research, call, ok, setRole, create, status, role } = await fixture(t);
  const board = await create(editor, 'Plan', design.id);
  const duplicate = body => call(editor, `/api/boards/${board.id}/duplicate`, 'POST', body);
  const { data: { board: copy }, status: created } = await duplicate({ name: 'Plan bis', spaceId: design.id });
  assert.equal(created, 201);
  assert.deepEqual([copy.name, copy.organizationId, copy.spaceId], ['Plan bis', org.id, design.id]);
  assert.equal(await role(reader, copy), 'viewer');
  assert.equal(await status(owner, copy), 404, 'le propriétaire de l’espace n’entre pas dans un salon dont il n’est pas membre');

  const { board: alone } = (await duplicate({ spaceId: null })).data;
  assert.deepEqual([alone.organizationId, alone.spaceId], [org.id, undefined]);
  assert.equal(await status(reader, alone), 404);

  assert.equal((await duplicate({ spaceId: research.id })).status, 404);
  await setRole(research, editor, 'viewer');
  assert.equal((await duplicate({ spaceId: research.id })).status, 403);
  assert.equal((await duplicate({ spaceId: 5 })).status, 400);
  assert.equal((await call(reader, `/api/boards/${board.id}/duplicate`, 'POST', { spaceId: design.id })).status, 403);

  // Un contenu d’organisation ne part pas dans une autre par une copie ; un tableau personnel, lui, peut y entrer.
  const { organization: other } = await ok(editor, '/api/organizations', 'POST', { name: 'Autre' }, 201);
  const { space: foreign } = await ok(editor, `/api/organizations/${other.id}/spaces`, 'POST', { name: 'Ailleurs' }, 201);
  assert.equal((await duplicate({ spaceId: foreign.id })).status, 404);
  const personal = await create(editor, 'Personnel');
  const { board: entered } = await ok(editor, `/api/boards/${personal.id}/duplicate`, 'POST', { spaceId: design.id }, 201);
  assert.equal(await role(reader, entered), 'viewer');
  assert.equal(await status(reader, personal), 404);
  assert.equal(await status(outsider, entered), 404);
});

test('internal links of a copy lead to the same place in the copy', { timeout: 20_000 }, async t => {
  const { app, editor, create, ok } = await fixture(t);
  const board = await create(editor, 'Liens');
  const target = randomUUID();
  const inside = `${new URL(app.url).origin}/?board=${board.id}#object=${target}`;
  const elsewhere = 'https://example.test/?board=' + board.id;
  const live = connectBoard(app.url, board.id, editor.cookie);
  await live.open;
  const { draftScope } = await live.next(event => event.type === 'snapshot');
  for (const [id, link] of [[target, elsewhere], [randomUUID(), inside]]) {
    const op = { id: randomUUID(), kind: 'create', object: { id, type: 'sticky', x: 0, y: 0, w: 180, h: 100, text: 'Voir', linkUrl: link } };
    live.send({ type: 'op', op, draftScope });
    const answer = await live.next(event => event.op?.id === op.id || event.opId === op.id);
    assert.equal(answer.type, 'op', JSON.stringify(answer));
  }
  await live.close();
  const { board: copy } = await ok(editor, `/api/boards/${board.id}/duplicate`, 'POST', {}, 201);
  const links = (await ok(editor, `/api/boards/${copy.id}`, 'GET')).objects.map(object => object.linkUrl);
  assert.deepEqual(links.sort(), [elsewhere, inside.replace(board.id, copy.id)].sort());
  assert.ok((await ok(editor, `/api/boards/${board.id}`, 'GET')).objects.some(object => object.linkUrl === inside), 'l’original ne change pas');
});

test('only links to a place of the source board are redirected, rich text included', () => {
  const rewrite = boardCopyLinks('source', 'copie', 'https://canevif.test');
  const kept = ['https://canevif.test/?board=autre', 'https://canevif.test/?board=source#comment=1', 'https://canevif.test/aide?board=source',
    'https://canevif.test/?board=source&replay=1', 'pas une adresse'];
  assert.deepEqual(rewrite({ runs: kept.map(link => ({ link })), text: 'https://canevif.test/?board=source' }),
    { runs: kept.map(link => ({ link })), text: 'https://canevif.test/?board=source' });
  assert.deepEqual(rewrite({ version: 1, label: { runs: [{ link: 'https://canevif.test/?board=source#object=a' }] } }),
    { version: 1, label: { runs: [{ link: 'https://canevif.test/?board=copie#object=a' }] } });
});

test('restoring returns to the announced room, or stays private when the room or its access is gone', { timeout: 20_000 }, async t => {
  const { owner, editor, reader, design, research, call, ok, setRole, create, status, role } = await fixture(t);
  async function guest(board) {
    const { token } = await ok(editor, `/api/boards/${board.id}/invite`, 'POST', { role: 'viewer' }, 201);
    await ok(owner, '/api/invites/redeem', 'POST', { token });
    assert.equal(await role(owner, board), 'viewer');
  }
  const restore = (board, body) => ok(editor, `/api/boards/${board.id}/restore`, 'POST', body);
  const archived = async () => (await ok(editor, '/api/boards/archived', 'GET')).boards;

  const board = await create(editor, 'Atelier', design.id);
  await guest(board);
  await ok(editor, `/api/boards/${board.id}`, 'DELETE');
  assert.deepEqual((await archived())[0].space, { id: design.id, name: design.name });
  assert.equal((await restore(board, { returnToSpaceId: design.id })).board.spaceId, design.id);
  assert.equal(await role(reader, board), 'viewer');
  assert.equal(await status(owner, board), 404, 'une invitation personnelle ne revient pas');

  // Une page plus ancienne annonce un retour privé : il le reste.
  await ok(editor, `/api/boards/${board.id}`, 'DELETE');
  assert.equal((await restore(board, {})).board.spaceId, undefined);
  assert.equal(await status(reader, board), 404);

  const left = await create(editor, 'Quitté', design.id);
  await ok(editor, `/api/boards/${left.id}`, 'DELETE');
  assert.equal((await call(reader, `/api/boards/${left.id}/restore`, 'POST', { returnToSpaceId: design.id })).status, 404);
  await setRole(design, editor, null);
  assert.equal((await archived())[0].space, undefined);
  assert.equal((await restore(left, { returnToSpaceId: design.id })).board.spaceId, undefined);
  assert.equal(await status(reader, left), 404);

  await setRole(design, editor, 'editor');
  const other = await create(editor, 'Autre salon', design.id);
  await ok(editor, `/api/boards/${other.id}`, 'DELETE');
  assert.equal((await restore(other, { returnToSpaceId: research.id })).board.spaceId, undefined, 'un autre salon que celui du tableau ne le reçoit pas');
});

test('a board without room and a personal board move into a room exactly as announced', { timeout: 20_000 }, async t => {
  const { app, database, owner, editor, reader, outsider, org, design, research, call, ok, setRole, create, status, role, move } = await fixture(t);
  // Tableau d’organisation sans salon : celui que laissaient la copie et la restauration.
  const source = await create(editor, 'Plan', design.id);
  const { board: stranded } = await ok(editor, `/api/boards/${source.id}/duplicate`, 'POST', {}, 201);
  const listed = await ok(editor, `/api/boards/${stranded.id}/space-move`, 'GET');
  assert.deepEqual(listed, { source: null, destinations: [{ id: design.id, name: design.name }] });
  const first = await move(editor, stranded, design);
  assert.deepEqual([first.preview.source, first.preview.access.gained, first.preview.canMove], [null, 1, true]);
  assert.equal((await first.send()).data.board.spaceId, design.id);
  assert.equal((await first.send()).data.changed, false, 'le même envoi répété ne déplace qu’une fois');
  assert.equal(await role(reader, stranded), 'viewer');

  // Tableau personnel : invité membre gardé, invité extérieur retiré, membres du salon ajoutés.
  const personal = await create(owner, 'Personnel');
  for (const [user, given] of [[editor, 'commenter'], [outsider, 'editor']]) {
    const { token } = await ok(owner, `/api/boards/${personal.id}/invite`, 'POST', { role: given }, 201);
    await ok(user, '/api/invites/redeem', 'POST', { token });
  }
  const { token: pending } = await ok(owner, `/api/boards/${personal.id}/invite`, 'POST', { role: 'viewer' }, 201);
  await setRole(research, reader, 'editor');
  assert.deepEqual((await ok(owner, `/api/boards/${personal.id}/space-move`, 'GET')).destinations,
    [design, research].map(({ id, name }) => ({ id, name, organizationName: org.name })).sort((a, b) => a.name < b.name ? -1 : 1));
  const observer = connectBoard(app.url, personal.id, outsider.cookie);
  await observer.open;
  const closed = once(observer.socket, 'close');

  // Une copie liée interne suit le tableau ; celle d’un autre tableau personnel s’arrête, et l’aperçu le compte.
  const elsewhere = await create(owner, 'Autre personnel');
  const notes = {};
  for (const board of [personal, elsewhere]) {
    const live = connectBoard(app.url, board.id, owner.cookie);
    await live.open;
    const { draftScope } = await live.next(event => event.type === 'snapshot');
    notes[board.id] = randomUUID();
    const op = { id: randomUUID(), kind: 'create', object: { id: notes[board.id], type: 'sticky', x: 0, y: 0, w: 180, h: 100, text: 'Source' } };
    live.send({ type: 'op', op, draftScope });
    await live.next(event => event.type === 'op' && event.op?.id === op.id);
    await live.close();
  }
  const copies = {};
  for (const source of [personal, elsewhere]) {
    const sourceObjectId = notes[source.id];
    copies[source.id] = randomUUID();
    await ok(owner, `/api/boards/${personal.id}/synced-copies`, 'POST', { id: copies[source.id], sourceBoardId: source.id, sourceObjectId,
      draftScope: (await ok(owner, `/api/boards/${personal.id}?metadata=1`, 'GET')).draftScope, x: 300, y: 0 }, 201);
  }
  const { preview, send } = await move(owner, personal, research);
  assert.deepEqual([preview.access, preview.invitationsToExpire, preview.entersOrganization],
    [{ gained: 1, lost: 1, promoted: 0, demoted: 0, unchanged: 1 }, 1, true]);
  assert.equal(preview.syncedCopiesToCut, 1);
  const moved = await send();
  assert.deepEqual([moved.status, moved.data.board.organizationId, moved.data.board.spaceId], [200, org.id, research.id]);
  assert.equal((await send()).data.changed, false);
  assert.deepEqual([await role(reader, personal), await role(editor, personal), await status(outsider, personal)], ['editor', 'commenter', 404]);
  assert.equal((await closed)[0], 1008);
  assert.equal((await call(outsider, '/api/invites/redeem', 'POST', { token: pending })).status, 404);
  const { copies: linked } = await ok(owner, `/api/boards/${personal.id}/synced-copies`, 'GET');
  const available = id => linked.find(item => item.id === id)?.source !== undefined;
  assert.deepEqual([available(copies[personal.id]), available(copies[elsewhere.id])], [true, false]);
  const db = new DatabaseSync(database.path);
  t.after(() => db.close());
  assert.deepEqual({ ...db.prepare('SELECT count(*) AS grants FROM organization_board_grants WHERE board_id = ?').get(personal.id) }, { grants: 1 });
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  const { events } = await ok(owner, `/api/organizations/${org.id}/audit`, 'GET');
  const move1 = events.find(event => event.type === 'board.moved' && event.boardId === personal.id);
  assert.deepEqual([move1.spaceId, move1.placement], [research.id, undefined]);

  // Refus : autre rôle, salon sans droit d’y créer, salon d’une autre organisation.
  for (const user of [reader, editor]) assert.equal((await call(user, `/api/boards/${personal.id}/space-move`, 'GET')).status, 403);
  const mine = await create(reader, 'À Luc');
  const body = { destinationSpaceId: design.id, draftScope: (await ok(reader, `/api/boards/${mine.id}?metadata=1`, 'GET')).draftScope };
  assert.equal((await call(reader, `/api/boards/${mine.id}/space-move/preview`, 'POST', body)).status, 403);
  const theirs = await create(outsider, 'À Robin');
  const foreign = { destinationSpaceId: design.id, draftScope: (await ok(outsider, `/api/boards/${theirs.id}?metadata=1`, 'GET')).draftScope };
  assert.equal((await call(outsider, `/api/boards/${theirs.id}/space-move/preview`, 'POST', foreign)).status, 404);
});
