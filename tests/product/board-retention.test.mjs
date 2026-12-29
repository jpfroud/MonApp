import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { archiveRecoveryWindow } from '../../server/board-archive.mjs';
import { createStore } from '../../server/store.mjs';
import { account, outsideRoom, request, startServer, temporaryDatabase } from './support.mjs';

const hour = 3600_000;
const epoch = Date.UTC(2027, 3, 10, 12, 0, 0);
const boardPath = id => '/api/boards/' + id;
const organizationPath = id => '/api/organizations/' + id;

test('only the pinned organization owner reviews archive deadlines and changes a current archive hold', async t => {
  const database = await temporaryDatabase();
  let time = epoch;
  const app = await startServer(database.path, { staticDir: null, archiveOptions: { now: () => time } });
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [admin, member, outsider] = await Promise.all(['Gouvernance', 'Propriétaire du tableau', 'Autre espace'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, pin = actor?.id) => request(app.url, path, { cookie: actor?.cookie, method, body,
    headers: { Origin: app.url, ...(pin && { 'X-Canevif-Account': pin }) } });
  const { organization } = (await call(admin, '/api/organizations', 'POST', { name: 'Archives de recette' })).data;
  const orgPath = organizationPath(organization.id), retention = orgPath + '/retention';
  const { token } = (await call(admin, orgPath + '/invites', 'POST', {})).data;
  assert.equal((await call(member, '/api/organization-invites/redeem', 'POST', { token })).status, 200);
  const space = outsideRoom(database.path)((await call(admin, orgPath + '/spaces', 'POST', { name: 'Espace privé' })).data.space);
  const { space: own } = (await call(admin, orgPath + '/spaces', 'POST', { name: 'Salon de gouvernance' })).data;
  assert.equal((await call(admin, '/api/spaces/' + space.id + '/members/' + member.id, 'PUT', { role: 'editor' })).status, 200);

  async function archive(actor, name, spaceId) {
    const { board } = (await call(actor, '/api/boards', 'POST', { name, spaceId })).data;
    assert.equal((await call(actor, boardPath(board.id), 'DELETE')).status, 200);
    return board;
  }
  const first = await archive(member, 'Projet à préserver', space.id);
  time += 1;
  const later = await archive(admin, 'Projet témoin', own.id);
  const personal = await archive(admin, 'Hors organisation');
  assert.equal((await call(admin, boardPath(first.id))).status, 404);
  // Fermé à qui administre, ce tableau n’a dans la liste qu’une référence, propre à cette personne.
  const closed = (await call(admin, retention)).data.boards.find(({ name }) => name === first.name).id;
  assert.match(closed, /^[0-9a-f]{32}$/u);
  const heldPath = retention + '/' + closed;
  for (const id of [first.id, 'f'.repeat(32)]) assert.equal((await call(admin, retention + '/' + id, 'PUT', { held: true, expectedVersion: 1 })).data.code, 'board_not_found');
  for (const path of [boardPath(closed), orgPath + '/audit?affected=' + closed]) assert.notEqual((await call(admin, path)).data.events?.length ?? 0, 1);
  assert.equal((await call(admin, boardPath(closed))).status, 404);
  assert.equal((await call(null, retention)).status, 401);
  assert.equal((await call(admin, retention, 'GET', undefined, member.id)).data.code, 'board_retention_account_changed');
  assert.equal((await call(member, retention)).status, 403);
  assert.equal((await call(member, heldPath, 'PUT', { held: true, expectedVersion: 1 })).status, 403);
  assert.equal((await call(outsider, retention)).status, 404);
  assert.equal((await call(admin, retention + '/' + personal.id, 'PUT', { held: true, expectedVersion: 0 })).status, 404);
  assert.equal((await call(admin, retention + '?limit=1&limit=2')).status, 400);

  const initialPage = (await call(admin, retention + '?limit=1')).data;
  assert.deepEqual(initialPage.boards.map(row => row.id), [later.id]);
  assert.ok(initialPage.nextCursor);
  const earlier = await call(admin, retention + '?limit=1&cursor=' + initialPage.nextCursor);
  assert.deepEqual(earlier.data, { boards: [{ id: closed, name: first.name, state: 'recoverable', version: 1,
    archivedAt: new Date(epoch).toISOString(), recoveryDeadline: new Date(epoch + archiveRecoveryWindow).toISOString(), heldAt: null }],
  nextCursor: null });
  const input = { held: true, expectedVersion: earlier.data.boards[0].version };
  // Le repère de page ne porte pas non plus l’identifiant, et la suite reprend au bon endroit.
  time += 1;
  await archive(member, 'Dernier fermé', space.id);
  const pages = [];
  for (let cursor = ''; cursor !== null;) {
    const { data } = await call(admin, retention + '?limit=1' + (cursor && '&cursor=' + cursor));
    pages.push(data);
    cursor = data.nextCursor;
  }
  assert.deepEqual(pages.map(({ boards: [{ name }] }) => name), ['Dernier fermé', later.name, first.name]);
  const clear = JSON.stringify(pages) + pages.map(({ nextCursor }) => nextCursor && Buffer.from(nextCursor, 'base64url').toString()).join();
  assert.equal(clear.includes(first.id), false);
  // Un repère inventé ne range pas ce tableau par rapport à un identifiant choisi : la réponse ne dépend que de l’instant.
  const forged = async id => (await call(admin, retention + '?cursor=' + Buffer.from(JSON.stringify([epoch, id])).toString('base64url'))).data;
  const answer = await forged('0');
  assert.deepEqual(answer.boards.map(({ id }) => id), [closed]);
  for (const id of ['8', 'g', first.id, first.id + '0', later.id]) assert.deepEqual(await forged(id), answer, id);

  // A stale archive decision may not affect the same board after a restore and rearchive.
  assert.equal((await call(member, boardPath(first.id) + '/restore', 'POST')).status, 200);
  assert.equal((await call(member, boardPath(first.id), 'DELETE')).status, 200);
  assert.equal((await call(admin, heldPath, 'PUT', input)).data.code, 'board_retention_changed');
  assert.equal((await call(admin, heldPath, 'PUT', { ...input, recovered: true })).status, 400);
  const current = (await call(admin, retention)).data.boards.find(row => row.id === closed);
  assert.equal(current.version, 3);

  const sql = new DatabaseSync(database.path);
  try {
    sql.exec(`CREATE TRIGGER test_retention_audit_failure BEFORE INSERT ON organization_audit
      WHEN NEW.type = 'board.retention_hold.placed' BEGIN SELECT RAISE(ABORT, 'fixture audit failure'); END`);
    const invalid = await call(admin, heldPath, 'PUT', { held: true, expectedVersion: current.version });
    assert.equal(invalid.status, 500);
    assert.deepEqual((await call(admin, retention)).data.boards.find(row => row.id === closed), current);
    sql.exec('DROP TRIGGER test_retention_audit_failure');
  } finally { sql.close(); }

  const placed = await call(admin, heldPath, 'PUT', { held: true, expectedVersion: current.version });
  assert.equal(placed.status, 200);
  assert.equal(placed.data.board.state, 'held');
  assert.equal(placed.data.board.version, 4);
  assert.deepEqual((await call(admin, heldPath, 'PUT', { held: true, expectedVersion: 4 })).data, placed.data);
  const frozen = placed.data.board;
  time += archiveRecoveryWindow;
  const atDeadline = (await call(admin, retention)).data.boards;
  assert.deepEqual(atDeadline.find(row => row.id === closed), frozen);
  assert.equal(atDeadline.find(row => row.id === later.id).state, 'expired');
  assert.equal((await call(member, boardPath(first.id) + '/restore', 'POST')).status, 404);
  const release = await call(admin, heldPath, 'PUT', { held: false, expectedVersion: 4 });
  assert.equal(release.status, 200);
  assert.equal(release.data.board.state, 'expired');
  assert.equal(release.data.board.heldAt, null);
  const audit = (await call(admin, orgPath + '/audit?type=board.retention_hold.placed&type=board.retention_hold.released')).data.events;
  assert.deepEqual(audit.map(({ type, actorId, boardId }) => ({ type, actorId, boardId })), [
    { type: 'board.retention_hold.released', actorId: admin.id, boardId: null },
    { type: 'board.retention_hold.placed', actorId: admin.id, boardId: null },
  ]);
});

test('hold leaves ordinary cleanup and quotas bounded and prevents previous maintenance from destroying retained data', async t => {
  const database = await temporaryDatabase();
  let time = epoch, store;
  const limits = { perBoardCount: 1, totalCount: 10, perBoardBytes: 64_000, totalBytes: 640_000 };
  const open = create => create(database.path, { now: () => time, limits }, { now: () => time });
  store = open(createStore);
  const sql = new DatabaseSync(database.path);
  t.after(async () => { try { sql.close(); store?.close(); } finally { await database.close(); } });
  const owner = store.createUser('Archives retenues', randomUUID() + '@example.test', 'fixture-inutilisable');
  const sessionHash = randomUUID(), sessionStart = Date.now();
  store.replaceSession(null, sessionHash, owner.id, sessionStart, sessionStart + 300_000);
  const principal = { accountId: owner.id, sessionHash };
  const org = store.organizations.create(owner.id, 'Équipe de recette');
  const space = store.organizations.createSpace(org.id, owner.id, 'Espace de recette');
  function populate(name) {
    const board = store.createBoard(owner.id, name, space.id);
    const { draftScope } = store.snapshot(board.id, owner.id);
    const object = { id: randomUUID(), type: 'sticky', text: name, x: 10, y: 10, w: 200, h: 150 };
    store.applyOperation(board.id, owner.id, { id: randomUUID(), kind: 'create', object }, draftScope);
    const file = store.attachments.put(board.id, owner.id, draftScope,
      { id: randomUUID(), name: 'Document.txt', bytes: Buffer.from('Pièce jointe synthétique') }).file;
    return { board, file, object };
  }
  const protectedBoard = populate('Démo avec gel');
  const other = populate('Cycle ordinaire');
  time += hour;
  for (const { board } of [protectedBoard, other]) assert.deepEqual([...store.versions.captureAutomatic(board.id, time)], [board.id]);
  const frozenBoard = protectedBoard.board.id;
  const named = store.versions.save(frozenBoard, owner.id, 'Archive nommée');
  store.archiveBoard(frozenBoard, owner.id);
  function setHold(held) {
    const { version } = store.boardRetention.list(org.id, principal, { limit: 20, cursor: null }).boards.find(row => row.id === frozenBoard);
    return store.boardRetention.setHold(org.id, frozenBoard, principal, { held, expectedVersion: version });
  }
  setHold(true);
  store.restoreArchivedBoard(frozenBoard, owner.id);
  const liveHeld = store.boardRetention.list(org.id, principal, { limit: 20, cursor: null }).boards.find(row => row.id === frozenBoard);
  assert.equal(liveHeld.archivedAt, null);
  const { draftScope } = store.snapshot(frozenBoard, owner.id);
  store.applyOperation(frozenBoard, owner.id, { id: randomUUID(), kind: 'update', objectId: protectedBoard.object.id, patch: { x: 40 } }, draftScope);
  store.attachments.remove(frozenBoard, owner.id, draftScope, protectedBoard.file.id, protectedBoard.file.version);
  time += hour;
  assert.deepEqual([...store.versions.captureAutomatic(frozenBoard, time)], []);
  store.archiveBoard(frozenBoard, owner.id);
  store.archiveBoard(other.board.id, owner.id);
  time += archiveRecoveryWindow;
  assert.equal(store.attachments.pruneExpired(), 1);
  assert.equal(store.versions.expireAutomatic(time), other.board.id);
  assert.equal(store.versions.expireAutomatic(time), undefined);

  const count = (table, boardId = frozenBoard) => sql.prepare(`SELECT count(*) AS amount FROM ${table} WHERE board_id = ?`).get(boardId).amount;
  assert.equal(count('board_attachments'), 1);
  assert.equal(count('board_attachments', other.board.id), 0);
  assert.equal(count('board_versions'), 1);
  assert.equal(count('board_auto_versions'), 1);
  assert.ok(sql.prepare('SELECT blob_id FROM board_attachments WHERE board_id = ?').get(frozenBoard).blob_id);
  for (const statement of [
    'DELETE FROM boards WHERE id = ?',
    'DELETE FROM board_attachments WHERE board_id = ?',
    'UPDATE board_attachments SET blob_id = NULL WHERE board_id = ?',
    'DELETE FROM board_versions WHERE board_id = ?',
    'DELETE FROM board_auto_versions WHERE board_id = ?',
  ]) assert.throws(() => sql.prepare(statement).run(frozenBoard), /board_retention_hold/u);

  // Optional comparison against the same immutable old server used by the row-layout rollback recipe.
  if (process.env.CANEVIF_T213_T212_SERVER) {
    const { createStore: previous } = await import(pathToFileURL(resolve(process.env.CANEVIF_T213_T212_SERVER)).href);
    store.close();
    store = open(previous);
    assert.throws(() => store.attachments.pruneExpired(), /board_retention_hold/u);
    assert.throws(() => store.versions.expireAutomatic(time), /board_retention_hold/u);
    store.close();
    store = open(createStore);
    t.diagnostic('Les purges du serveur T212 exact ont respecté le gel.');
  }
  assert.equal(setHold(false).board.state, 'expired');
  assert.ok(sql.prepare('SELECT 1 FROM board_versions WHERE id = ?').get(named.id));
  assert.equal(count('board_attachments'), 1);
  assert.equal(count('board_auto_versions'), 1);
});
