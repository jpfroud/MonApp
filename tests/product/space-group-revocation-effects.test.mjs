import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { privateWorkshopAction } from '../../server/private-workshop.mjs';
import { createStore } from '../../server/store.mjs';
import { operationInput } from '../../server/validation.mjs';
import { temporaryDatabase } from './support.mjs';

const email = () => `${randomUUID()}@example.test`;
const cooldownMs = 86_400_000;
const pendingNote = (roundId, noteId, text) => ({ action: 'save-note', roundId, noteId, text, x: 31, y: 57 });
const createObject = () => operationInput({ id: randomUUID(), kind: 'create',
  object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 160, h: 100 } });

function storedState(db) {
  const rows = sql => db.prepare(sql).all().map(row => ({ ...row }));
  return {
    members: rows('SELECT * FROM board_members ORDER BY board_id, user_id'),
    scopes: rows('SELECT * FROM board_draft_scopes ORDER BY board_id, user_id'),
    notes: rows('SELECT * FROM private_workshop_notes ORDER BY ordinal'),
    rounds: rows('SELECT * FROM private_workshop_rounds ORDER BY id'),
    requests: rows('SELECT * FROM board_access_requests ORDER BY board_id, requester_id'),
    notifications: rows('SELECT * FROM notifications ORDER BY ordinal'),
    favorites: rows('SELECT * FROM board_favorites ORDER BY board_id, user_id'),
    group: rows('SELECT * FROM scim_groups ORDER BY id'),
    groupMembers: rows('SELECT * FROM scim_group_members ORDER BY group_id, user_id'),
    audit: rows('SELECT * FROM scim_group_audit ORDER BY ordinal'),
    boards: rows('SELECT id, revision, updated_at FROM boards ORDER BY id'),
  };
}

test('space group revocation reconciles private notes, draft scopes, requests and notifications atomically', async t => {
  const database = await temporaryDatabase();
  let store;
  let db;
  t.after(async () => {
    try { db?.close(); }
    finally { try { store?.close(); } finally { await database.close(); } }
  });

  store = createStore(database.path);
  const owner = store.createUser('Propriétaire de recette', email(), 'unused-fixture');
  const organization = store.organizations.create(owner.id, 'Organisation de recette');
  const scope = { id: randomUUID(), organizationId: organization.id, oidcIssuer: null };
  store.close();
  store = undefined;
  store = createStore(database.path, undefined, undefined, undefined, { directoryScope: scope });
  db = new DatabaseSync(database.path);

  function provision(displayName) {
    const userName = email();
    const { id } = store.scimDirectory.create(scope, { userName, displayName, externalId: null, active: true });
    return { id, email: userName };
  }

  const removed = provision('Accès par groupe seulement');
  const retained = provision('Accès direct conservé');
  const group = store.scimGroups.create(scope, { displayName: 'Groupe de révocation', members: [removed.id, retained.id] });
  const editing = store.organizations.createSpace(organization.id, owner.id, 'Espace d’édition');
  const commenting = store.organizations.createSpace(organization.id, owner.id, 'Espace de commentaires');
  const outside = store.organizations.createSpace(organization.id, owner.id, 'Espace témoin');
  const workshopBoard = store.createBoard(owner.id, 'Tableau d’atelier', editing.id);
  const requestBoard = store.createBoard(owner.id, 'Tableau des demandes', commenting.id);
  const witness = store.createBoard(owner.id, 'Tableau témoin', outside.id);
  store.grant(workshopBoard.id, owner.id, retained.email, 'viewer');
  store.organizations.changeSpaceMember(outside.id, owner.id, removed.id, 'editor');
  store.changeSpaceGroupGrant(editing.id, owner.id, group.id, 'editor', null);
  store.changeSpaceGroupGrant(commenting.id, owner.id, group.id, 'commenter', null);

  const changes = (board, actor, input) => store.privateWorkshop.change(board.id, actor.id, privateWorkshopAction(input));
  function startRound(board) {
    return changes(board, owner, { action: 'start', anonymous: true, allowOthersToClose: false, allowSelfReveal: true }).state.round.id;
  }

  const round = startRound(workshopBoard);
  const publishedId = randomUUID();
  changes(workshopBoard, removed, pendingNote(round, publishedId, 'Note déjà publiée'));
  assert.equal(changes(workshopBoard, removed, { action: 'reveal-own', roundId: round }).commits.length, 1);
  changes(workshopBoard, removed, pendingNote(round, randomUUID(), 'Brouillon à effacer lors du retrait'));
  changes(workshopBoard, retained, pendingNote(round, randomUUID(), 'Brouillon à effacer lors du déclassement'));
  changes(workshopBoard, owner, pendingNote(round, randomUUID(), 'Brouillon du propriétaire à conserver'));
  const witnessRound = startRound(witness);
  changes(witness, removed, pendingNote(witnessRound, randomUUID(), 'Brouillon du tableau témoin'));

  assert.equal(store.accessRequests.submit(requestBoard.id, removed.id, 'editor'), owner.id);
  assert.equal(store.accessRequests.submit(requestBoard.id, retained.id, 'editor'), owner.id);
  const pending = store.accessRequests.list(requestBoard.id, owner.id);
  assert.equal(pending.length, 2);
  // Exercise both sides of the expiry predicate without waiting for a live deadline.
  db.prepare('UPDATE board_access_requests SET expires_at = ? WHERE board_id = ? AND requester_id = ?')
    .run(Date.now() - 1, requestBoard.id, retained.id);

  function notify(board, members) {
    const result = store.createComment(board.id, owner.id, { text: 'Commentaire de recette', objectId: null, parentId: null,
      mentions: members.map(member => member.id) });
    assert.deepEqual(result.notificationRecipients.toSorted(), members.map(member => member.id).toSorted());
  }
  notify(workshopBoard, [removed, retained]);
  notify(witness, [removed]);
  for (const member of [removed, retained]) store.setFavorite(workshopBoard.id, member.id, true);
  store.setFavorite(witness.id, removed.id, true);

  const before = storedState(db);
  const oldRemovedScope = store.access(workshopBoard.id, removed.id).draft_scope;
  const oldRetainedScope = store.access(workshopBoard.id, retained.id).draft_scope;
  const witnessScope = store.access(witness.id, removed.id).draft_scope;
  assert.ok(oldRemovedScope && oldRetainedScope && witnessScope);
  const patch = [{ kind: 'replace-members', members: [] }];
  const callbacks = [];
  const revoke = () => store.scimGroups.patch(scope, group.id, patch, event => callbacks.push(event));

  db.exec(`CREATE TRIGGER fail_revocation_audit BEFORE INSERT ON scim_group_audit
    WHEN NEW.type = 'scim.group.updated' BEGIN SELECT RAISE(ABORT, 'group revocation audit failpoint'); END;`);
  assert.throws(revoke, /group revocation audit failpoint/u);
  assert.deepEqual(callbacks, []);
  assert.deepEqual(storedState(db), before);
  assert.deepEqual(store.scimGroups.read(scope, group.id).members.toSorted(), [removed.id, retained.id].toSorted());
  assert.equal(store.access(workshopBoard.id, removed.id).draft_scope, oldRemovedScope);
  assert.equal(store.privateWorkshop.read(workshopBoard.id, removed.id).notes.length, 1);
  db.exec('DROP TRIGGER fail_revocation_audit');

  const mutationStarted = Date.now();
  assert.deepEqual(revoke().members, []);
  const mutationEnded = Date.now();
  assert.equal(callbacks.length, 1);
  const [event] = callbacks;
  const targetIds = [workshopBoard.id, requestBoard.id].toSorted();
  assert.deepEqual(event.boardIds.toSorted(), targetIds);
  assert.deepEqual(event.spaceAccounts.toSorted(), [removed.id, retained.id].toSorted());
  assert.equal(event.changes.length, 2);
  const removedChange = event.changes.find(change => change.userId === removed.id);
  const retainedChange = event.changes.find(change => change.userId === retained.id);
  assert.deepEqual(removedChange.boardIds.toSorted(), targetIds);
  assert.deepEqual(removedChange.revokedBoardIds.toSorted(), targetIds);
  assert.equal(removedChange.notificationsChanged, true);
  assert.deepEqual(retainedChange.boardIds.toSorted(), targetIds);
  assert.deepEqual(retainedChange.revokedBoardIds, [requestBoard.id]);
  assert.equal(retainedChange.notificationsChanged, false);

  assert.equal(store.access(workshopBoard.id, removed.id), null);
  assert.equal(store.access(requestBoard.id, removed.id), null);
  assert.equal(store.access(requestBoard.id, retained.id), null);
  assert.equal(store.access(workshopBoard.id, retained.id)?.role, 'viewer');
  assert.equal(store.access(workshopBoard.id, retained.id)?.draft_scope, null);
  assert.equal(store.access(witness.id, removed.id)?.draft_scope, witnessScope);
  assert.throws(() => store.applyOperation(workshopBoard.id, removed.id, createObject(), oldRemovedScope), { code: 'board_not_found' });
  assert.throws(() => store.applyOperation(workshopBoard.id, retained.id, createObject(), oldRetainedScope), { code: 'forbidden' });
  assert.deepEqual(store.accessRequests.list(requestBoard.id, owner.id), []);

  const after = storedState(db);
  assert.deepEqual(after.boards, before.boards);
  assert.deepEqual(after.rounds, before.rounds);
  assert.deepEqual(after.scopes, before.scopes.filter(row => row.board_id !== workshopBoard.id || row.user_id === owner.id));
  const discarded = (row) => row.round_id === round && row.status === 'pending' && row.user_id !== owner.id;
  assert.equal(before.notes.filter(discarded).length, 2);
  assert.deepEqual(after.notes, before.notes.map(row => discarded(row)
    ? { ...row, status: 'discarded', text: null, x: null, y: null } : row));
  const newRequest = after.requests.find(row => row.requester_id === removed.id);
  const originalRequest = before.requests.find(row => row.requester_id === removed.id);
  assert.ok(newRequest && originalRequest);
  assert.deepEqual(newRequest, { ...originalRequest, state: 'decided', expires_at: newRequest.expires_at });
  assert.ok(newRequest.expires_at >= mutationStarted + cooldownMs && newRequest.expires_at <= mutationEnded + cooldownMs);
  assert.deepEqual(after.requests.find(row => row.requester_id === retained.id), before.requests.find(row => row.requester_id === retained.id));
  const revokedRows = row => row.board_id === workshopBoard.id && row.recipient_id === removed.id;
  assert.deepEqual(after.notifications, before.notifications.filter(row => !revokedRows(row)));
  assert.deepEqual(after.favorites, before.favorites.filter(row => row.board_id !== workshopBoard.id || row.user_id !== removed.id));
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});
