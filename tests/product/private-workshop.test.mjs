import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, designate, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, observer, outsider] = await Promise.all([
    account(app.url, 'Nour'), account(app.url, 'Luc'), account(app.url, 'Camille'), account(app.url, 'Robin'),
  ]);
  const created = await request(app.url, '/api/boards', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Rétrospective' },
  });
  const id = created.data.board.id;
  const path = `/api/boards/${id}`;

  function board(user, suffix = '', body, method = body ? 'POST' : 'GET') {
    return request(app.url, path + suffix, { cookie: user.cookie, method, body });
  }

  async function share(user, role) {
    const grant = await board(owner, '/share', { email: user.email, role });
    assert.equal(grant.status, 200);
  }

  await share(editor, 'editor');
  await share(observer, 'commenter');

  return {
    database, owner, editor, observer, outsider, board, share,
    animate: person => designate(app.url, id, owner, person),
    boardCopy: (user, id) => request(app.url, `/api/boards/${id}`, { cookie: user.cookie }),
    listed: async user => (await request(app.url, '/api/boards', { cookie: user.cookie })).data.boards.find(item => item.id === id),
    workshop: (user, body) => board(user, '/private-workshop', body),
    socket: (user) => connectBoard(app.url, id, user.cookie),
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

const start = (options = {}) => ({ action: 'start', anonymous: true, allowOthersToClose: false, ...options });
const note = (roundId, noteId, text) => ({ action: 'save-note', roundId, noteId, text, x: 40, y: 80 });

test('only authors see pending contributions and public batches preserve revision and anonymity', { timeout: 15_000 }, async (t) => {
  const { owner, editor, observer, outsider, animate, board, boardCopy, listed, share, workshop, socket } = await fixture(t);
  assert.equal((await workshop(outsider)).status, 404);
  assert.equal((await workshop(observer, start())).status, 403);
  const listener = socket(observer);
  t.after(() => listener.close());
  const frames = [];
  listener.socket.on('message', (raw) => frames.push(JSON.parse(raw.toString())));
  await listener.open;
  const initial = await listener.next(({ type }) => type === 'snapshot');
  assert.equal(initial.revision, 0);
  assert.equal(initial.privateRoundActive, false);

  assert.equal((await workshop(editor)).data.permissions.canStart, false);
  assert.equal((await workshop(editor, start())).status, 403, 'modifier le tableau ne suffit pas pour lancer une manche');
  await animate(editor);
  assert.equal((await workshop(editor)).data.permissions.canStart, true);
  const started = await workshop(editor, start());
  assert.equal(started.status, 200);
  const roundId = started.data.round.id;
  assert.equal(started.data.round.initiatorId, editor.id);
  assert.equal(started.data.round.allowSelfReveal, false);
  assert.deepEqual(await listener.next(({ type }) => type === 'private-workshop-changed'), {
    type: 'private-workshop-changed', active: true, anonymousRounds: 1,
  });
  assert.equal((await workshop(owner, start())).data.code, 'private_round_active');
  assert.equal((await workshop(observer)).data.round.id, roundId);
  assert.equal((await workshop(observer, note(roundId, 'observer-1', 'Refus'))).status, 403);
  const submitted = await workshop(editor, note(roundId, 'editor-1', 'Contribution de l’éditeur'));
  assert.deepEqual(submitted.data.notes, [{ id: 'editor-1', text: 'Contribution de l’éditeur', x: 40, y: 80 }]);
  await workshop(owner, note(roundId, 'owner-1', 'Première contribution'));
  await workshop(owner, note(roundId, 'owner-2', 'Deuxième contribution'));
  assert.deepEqual((await workshop(owner)).data.notes.map(({ id }) => id), ['owner-1', 'owner-2']);
  assert.deepEqual((await workshop(observer)).data.notes, []);
  const stolen = await workshop(owner, { action: 'delete-note', roundId, noteId: 'editor-1' });
  assert.equal(stolen.status, 404);
  const pendingBoard = await board(observer);
  assert.equal(pendingBoard.data.revision, 0);
  assert.equal(pendingBoard.data.privateRoundActive, true);
  assert.deepEqual(pendingBoard.data.objects, []);
  assert.equal((await board(observer, '?metadata=1')).data.privateRoundActive, true);
  assert.deepEqual((await board(owner, '/history')).data.history, []);
  const version = await board(owner, '/versions', { name: 'Avant la révélation' });
  const restored = await board(owner, `/versions/${version.data.version.id}`, { name: 'Copie privée' });
  assert.equal(restored.status, 201);
  const copied = await boardCopy(owner, restored.data.board.id);
  assert.deepEqual(copied.data.objects, []);
  assert.equal(copied.data.privateRoundActive, false);

  const beforeSetting = frames.filter(({ type }) => type === 'private-workshop-changed').length;
  assert.equal(beforeSetting, 1);
  const setting = await workshop(owner, { action: 'settings', roundId, allowSelfReveal: true });
  assert.equal(setting.data.round.allowSelfReveal, true);
  const first = await workshop(editor, { action: 'reveal-own', roundId });
  assert.deepEqual(first.data.notes, []);
  assert.equal((await listed(observer)).lastEditor, undefined, 'la liste ne lève pas l’anonymat');
  assert.equal((await workshop(editor, note(roundId, 'editor-1', 'Rejouée'))).data.code, 'private_note_closed');
  assert.equal((await workshop(editor, { action: 'reveal-own', roundId })).status, 200);
  await share(observer, 'viewer');
  const closed = await workshop(owner, { action: 'close', roundId });
  assert.equal(closed.data.round, null);
  assert.equal((await listed(observer)).lastEditor, undefined);
  await listener.next(({ type, revision }) => type === 'op' && revision === 3);
  await listener.next(({ type, active }) => type === 'private-workshop-changed' && !active);
  const publicFrames = frames.filter(({ type }) => type === 'ops');
  assert.deepEqual(publicFrames.map(({ operations }) => operations.map(({ revision }) => revision)), [[1], [2, 3]]);
  const live = publicFrames.flatMap(({ operations }) => operations);
  const snapshot = await board(observer);
  assert.equal(snapshot.data.revision, 3);
  assert.equal(snapshot.data.privateRoundActive, false);
  assert.deepEqual(snapshot.data.objects, live.map(({ op }) => op.object));
  assert.deepEqual(snapshot.data.objects.map(({ x, y }) => [x, y]), [[40, 80], [224, 80], [408, 80]]);
  assert.deepEqual(live.map(({ userId }) => userId), Array(3).fill('private-workshop'));
  assert.ok(live.every(({ op }) => !['editor-1', 'owner-1', 'owner-2'].includes(op.object.id)));
  assert.deepEqual((await board(observer, '/history')).data.history.map(({ userId, authorName, revision }) => ({
    userId, authorName, revision,
  })), [3, 2, 1].map((revision) => ({ userId: 'private-workshop', authorName: 'Participant anonyme', revision })));
  const oldRound = await workshop(editor, note(roundId, 'old-round', 'Tour passé'));
  assert.equal(oldRound.data.code, 'private_round_changed');
});

test('workshop permissions, revocation and archival preserve private note lifecycle after restart', { timeout: 15_000 }, async (t) => {
  const { database, owner, editor, observer, animate, board, share, workshop, restart } = await fixture(t);
  const started = await workshop(owner, start({ anonymous: false, allowOthersToClose: true }));
  const roundId = started.data.round.id;
  await workshop(editor, note(roundId, 'editor-kept', 'À publier'));
  await workshop(editor, note(roundId, 'editor-deleted', 'À supprimer'));
  assert.equal((await workshop(editor, { action: 'delete-note', roundId, noteId: 'editor-deleted' })).status, 200);
  assert.equal((await workshop(editor, { action: 'settings', roundId, allowSelfReveal: true })).status, 403);
  assert.equal((await workshop(editor, { action: 'reveal-own', roundId })).status, 403);
  assert.equal((await workshop(observer, { action: 'close', roundId })).status, 403);
  await share(observer, 'editor');
  await workshop(observer, note(roundId, 'observer-revoked', 'À effacer lors du retrait'));
  const revoked = await board(owner, `/share?email=${encodeURIComponent(observer.email)}`, undefined, 'DELETE');
  assert.equal(revoked.status, 200);
  assert.equal((await workshop(observer)).status, 404);
  await share(observer, 'editor');
  assert.deepEqual((await workshop(observer)).data.notes, []);
  assert.equal((await workshop(observer, note(roundId, 'observer-revoked', 'Ancien brouillon'))).data.code, 'private_note_closed');
  await restart();
  assert.deepEqual((await workshop(editor)).data.notes, [{ id: 'editor-kept', text: 'À publier', x: 40, y: 80 }]);
  assert.equal((await workshop(observer, { action: 'close', roundId })).status, 200);
  assert.deepEqual((await board(observer)).data.objects.map(({ text }) => text), ['À publier']);
  const [entry] = (await board(observer, '/history')).data.history;
  assert.equal(entry.userId, editor.id);
  assert.equal(entry.authorName, editor.name);

  await animate(editor);
  const next = await workshop(editor, start());
  assert.equal(next.status, 200);
  const nextId = next.data.round.id;
  await workshop(editor, note(nextId, 'draft-downgraded', 'À effacer après changement de rôle'));
  await share(editor, 'viewer');
  assert.deepEqual((await workshop(editor)).data.notes, []);
  assert.equal((await workshop(editor, { action: 'close', roundId: nextId })).status, 403);
  await workshop(owner, note(nextId, 'draft-archived', 'À effacer après archivage'));
  assert.equal((await board(owner, '/archive', {})).status, 200);
  assert.equal((await workshop(owner)).status, 404);
  const db = new DatabaseSync(database.path, { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT count(*) AS count FROM private_workshop_notes').get().count, 0);
    assert.equal(db.prepare('SELECT count(*) AS count FROM private_workshop_rounds').get().count, 0);
  } finally {
    db.close();
  }
});

test('if a private publication fails midway, no public note or revision escapes the transaction', { timeout: 15_000 }, async (t) => {
  const { database, owner, board, workshop } = await fixture(t);
  const started = await workshop(owner, start());
  const roundId = started.data.round.id;
  await workshop(owner, note(roundId, 'first', 'Première note'));
  await workshop(owner, note(roundId, 'second', 'Deuxième note'));
  const close = { action: 'close', roundId };

  const db = new DatabaseSync(database.path);
  try {
    db.exec(`CREATE TRIGGER test_publication_failure BEFORE INSERT ON board_operations
      WHEN NEW.revision = 2 BEGIN SELECT RAISE(ABORT, 'synthetic publication failure'); END;`);
    assert.equal((await workshop(owner, close)).status, 500);
    assert.equal((await board(owner)).data.revision, 0);
    assert.deepEqual((await board(owner)).data.objects, []);
    assert.deepEqual((await board(owner, '/history')).data.history, []);
    assert.deepEqual((await workshop(owner)).data.notes.map(({ id }) => id), ['first', 'second']);
    db.exec('DROP TRIGGER test_publication_failure;');
  } finally {
    db.close();
  }

  assert.equal((await workshop(owner, close)).status, 200);
  const published = await board(owner);
  assert.equal(published.data.revision, 2);
  // Manche sans auteurs, deux notes à la même place : leur ordre ne redit pas celui de l’écriture.
  assert.deepEqual(published.data.objects.map(({ text }) => text).sort(), ['Deuxième note', 'Première note']);
});
