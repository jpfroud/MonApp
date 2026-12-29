import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase, outsideRoom } from './support.mjs';

const boardsPath = '/api/boards';
const pathOf = (id) => `${boardsPath}/${id}`;

async function fixture(t) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user?.cookie, method, body });
  return {
    database,
    call,
    account: (name) => account(app.url, name),
    open: (user, boardId) => connectBoard(app.url, boardId, user.cookie),
    async search(user, query) {
      const response = await call(user, '/api/search', 'POST', { query });
      assert.equal(response.status, 200);
      return response.data.results;
    },
    async restart() { await app.close(); app = await startServer(database.path, { secureCookies: true }); },
  };
}

test('description and status follow effective board rights on HTTP, realtime, search and audit', { timeout: 15000 }, async (t) => {
  const f = await fixture(t);
  const [admin, owner, editor, viewer, external] = await Promise.all(['Rania', 'Camille', 'Amin', 'Lou', 'Robin'].map(f.account));
  const org = (await f.call(admin, '/api/organizations', 'POST', { name: 'Organisation des essais' })).data.organization;
  const orgPath = `/api/organizations/${org.id}`;
  for (const participant of [owner, editor, viewer]) {
    const token = (await f.call(admin, `${orgPath}/invites`, 'POST')).data.token;
    assert.equal((await f.call(participant, '/api/organization-invites/redeem', 'POST', { token })).status, 200);
  }
  const space = outsideRoom(f.database.path)((await f.call(admin, `${orgPath}/spaces`, 'POST', { name: 'Préparation' })).data.space);
  const roster = `/api/spaces/${space.id}/members`;
  for (const [participant, role] of [[owner, 'editor'], [editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await f.call(admin, `${roster}/${participant.id}`, 'PUT', { role })).status, 200);
  }

  const initial = (await f.call(owner, boardsPath, 'POST', { name: 'Plan de recette', spaceId: space.id })).data.board;
  assert.equal(initial.description, null);
  assert.equal(initial.status, null);
  const path = pathOf(initial.id);
  const snapshot = async (user) => (await f.call(user, path)).data;
  const otherOrg = (await f.call(external, '/api/organizations', 'POST', { name: 'Autre organisation' })).data.organization;
  const otherSpace = (await f.call(external, `/api/organizations/${otherOrg.id}/spaces`, 'POST', { name: 'Dossiers privés' })).data.space;
  const otherBoard = (await f.call(external, boardsPath, 'POST', { name: 'Protocole externe', spaceId: otherSpace.id })).data.board;
  await f.call(external, pathOf(otherBoard.id), 'PATCH', { description: 'Équinoxe de l’autre organisation', status: 'outdated' });
  assert.equal((await f.call(external, path, 'PATCH', { status: 'approved' })).status, 404);
  assert.equal((await f.call(admin, path)).status, 404);
  assert.equal((await f.call(admin, path, 'PATCH', { status: 'approved' })).status, 404);
  assert.equal((await f.call(viewer, path, 'PATCH', { status: 'done' })).status, 403);
  assert.equal((await f.call(editor, path, 'PATCH', { name: 'Titre interdit', status: 'done' })).status, 403);
  assert.equal((await snapshot(viewer)).board.status, null);

  const peer = f.open(viewer, initial.id);
  t.after(() => peer.close());
  await peer.open;
  assert.equal((await peer.next(({ type }) => type === 'snapshot')).board.status, null);
  const description = 'Équinoxe\nObjectifs de la réunion et parcours à vérifier.';
  const updated = await f.call(editor, path, 'PATCH', { description: `  ${description}  `, status: 'in-review' });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.board.role, 'editor');
  const live = await peer.next(({ type }) => type === 'board-details');
  assert.deepEqual(live, { type: 'board-details', name: initial.name, description, status: 'in-review', updatedAt: updated.data.board.updatedAt });
  assert.equal((await snapshot(viewer)).board.description, description);
  assert.equal((await snapshot(viewer)).revision, 0);
  assert.equal((await f.call(viewer, `${path}?metadata=1`)).data.board.status, 'in-review');
  const dashboard = (await f.call(viewer, boardsPath)).data.boards;
  assert.deepEqual(dashboard.map(({ id, organizationId, spaceId, description, status }) => [id, organizationId, spaceId, description, status]),
    [[initial.id, org.id, space.id, live.description, 'in-review']]);
  assert.deepEqual((await f.call(admin, boardsPath)).data.boards, []);
  assert.deepEqual((await f.search(viewer, 'plan equin')).map(({ boardId, excerpt, boardStatus }) => [boardId, excerpt, boardStatus]),
    [[initial.id, 'Équinoxe Objectifs de la réunion et parcours à vérifier.', 'in-review']]);
  assert.equal((await f.search(viewer, 'plan'))[0].excerpt, initial.name);
  assert.deepEqual((await f.search(external, 'equinoxe')).map(({ boardId, boardStatus }) => [boardId, boardStatus]), [[otherBoard.id, 'outdated']]);
  assert.deepEqual(await f.search(admin, 'equinoxe'), []);

  const auditPath = `${orgPath}/audit`;
  const firstAudit = (await f.call(admin, auditPath)).data.events.filter(event => event.type === 'board.details_changed');
  assert.equal(firstAudit.length, 1);
  assert.equal(firstAudit[0].actorId, editor.id);
  assert.deepEqual([firstAudit[0].boardId, firstAudit[0].boardWithheld], [null, true], 'the administrator does not open this board');
  assert.equal(firstAudit[0].spaceId, space.id);
  assert.equal(firstAudit[0].role, null);
  assert.ok(!JSON.stringify(firstAudit).includes('Équinoxe'));
  assert.ok(!JSON.stringify(firstAudit).includes('in-review'));
  assert.equal((await f.call(editor, path, 'PATCH', { description, status: 'in-review' })).data.board.updatedAt, live.updatedAt);
  assert.equal((await f.call(admin, auditPath)).data.events.filter(event => event.type === 'board.details_changed').length, 1);

  const probe = new DatabaseSync(f.database.path);
  try {
    probe.exec(`CREATE TRIGGER reject_details_fixture BEFORE INSERT ON organization_audit WHEN NEW.type = 'board.details_changed'
      BEGIN SELECT RAISE(ABORT, 'Synthetic metadata audit failure'); END;`);
    assert.equal((await f.call(owner, path, 'PATCH', { name: 'Alternance', description: 'Cicindèle', status: 'done' })).status, 500);
    assert.equal((await snapshot(viewer)).board.name, initial.name);
    assert.equal((await snapshot(viewer)).board.description, description);
    assert.deepEqual(await f.search(viewer, 'cicindele'), []);
    assert.equal((await f.search(viewer, 'equinoxe'))[0].boardStatus, 'in-review');
  } finally {
    probe.exec('DROP TRIGGER reject_details_fixture');
    probe.close();
  }

  const independent = await Promise.all([
    f.call(owner, path, 'PATCH', { name: 'Plan accepté' }), f.call(editor, path, 'PATCH', { status: 'approved' }),
  ]);
  assert.deepEqual(independent.map(({ status }) => status), [200, 200]);
  const merged = (await snapshot(viewer)).board;
  assert.deepEqual([merged.name, merged.status, merged.description], ['Plan accepté', 'approved', description]);
  const titleEvent = await peer.next(({ type, name }) => type === 'board-details' && name === 'Plan accepté');
  assert.equal(titleEvent.description, description);
  assert.equal((await snapshot(viewer)).revision, 0);
  assert.equal((await f.call(admin, `${roster}/${viewer.id}`, 'DELETE')).status, 200);
  assert.deepEqual((await f.call(viewer, boardsPath)).data.boards, []);
  assert.deepEqual(await f.search(viewer, 'equinoxe'), []);
});

test('existing boards migrate and details persist through copies, restarts and archive recovery', { timeout: 15000 }, async (t) => {
  const f = await fixture(t);
  const owner = await f.account('Sasha');
  const object = { id: 'note', type: 'sticky', x: 0, y: 0, w: 80, h: 80, text: 'Bourdon' };
  const name = 'Cahier ancien';
  const imported = await f.call(owner, `${boardsPath}/import`, 'POST', { name, objects: [object] });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = pathOf(boardId);
  const old = new DatabaseSync(f.database.path);
  try { old.exec('DROP TABLE board_details'); } finally { old.close(); }
  await f.restart();
  const migrated = (await f.call(owner, path)).data;
  assert.deepEqual(migrated.objects, [object]);
  assert.equal(migrated.board.description, null);
  assert.equal(migrated.board.status, null);
  assert.deepEqual(await f.search(owner, 'cahier'), [{ kind: 'board', boardId, boardName: name, sourceId: boardId, excerpt: name }]);

  for (const value of [{}, { name: null }, { status: 'in progress' }, { description: false }, { description: 'x'.repeat(2001) }]) {
    assert.equal((await f.call(owner, path, 'PATCH', value)).status, 400);
  }
  const description = 'Les mosaïques préparées pour le projet';
  assert.equal((await f.call(owner, path, 'PATCH', { description, status: 'draft' })).status, 200);
  const clone = await f.call(owner, `${path}/duplicate`, 'POST', {});
  const portable = await f.call(owner, `${boardsPath}/import`, 'POST', { name: 'Autre cahier', objects: [object], description, status: 'done' });
  assert.equal(clone.data.board.description, description);
  assert.equal(clone.data.board.status, 'draft');
  assert.equal(portable.status, 201);
  assert.equal(portable.data.board.description, description);
  assert.equal(portable.data.board.status, 'done');
  const version = (await f.call(owner, `${path}/versions`, 'POST', { name: 'Première version' })).data.version;
  const versionCopy = await f.call(owner, `${path}/versions/${version.id}`, 'POST', { name: 'Version recréée' });
  assert.equal(versionCopy.status, 201);
  assert.equal(versionCopy.data.board.description, null);
  assert.equal(versionCopy.data.board.status, null);
  assert.deepEqual((await f.call(owner, pathOf(versionCopy.data.board.id))).data.objects, [object]);

  await f.restart();
  const descriptionHits = async () => (await f.search(owner, 'mosaiques')).map(({ boardId }) => boardId).sort();
  const all = [boardId, clone.data.board.id, portable.data.board.id].sort();
  assert.deepEqual(await descriptionHits(), all);
  assert.equal((await f.call(owner, path, 'DELETE')).status, 200);
  assert.equal((await f.call(owner, path)).status, 404);
  assert.deepEqual(await descriptionHits(), all.filter(id => id !== boardId));
  const restored = await f.call(owner, `${path}/restore`, 'POST', {});
  assert.equal(restored.status, 200);
  assert.equal(restored.data.board.description, description);
  assert.equal(restored.data.board.status, 'draft');
  assert.deepEqual(await descriptionHits(), all);
  const cleared = await f.call(owner, path, 'PATCH', { description: ' \n ', status: null });
  assert.equal(cleared.data.board.description, null);
  assert.equal(cleared.data.board.status, null);
  assert.deepEqual(await descriptionHits(), all.filter(id => id !== boardId));
  assert.equal((await f.call(owner, path)).data.revision, migrated.revision);
});
