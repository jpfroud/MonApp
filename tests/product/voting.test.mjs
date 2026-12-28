import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { votingAction } from '../../server/voting.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const db = new DatabaseSync(database.path);
  t.after(async () => { db.close(); await app.close(); await database.close(); });
  return {
    db, url: app.url,
    account: name => account(app.url, name),
    async board(owner) {
      const created = await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Priorités' } });
      return created.data.board.id;
    },
    object(boardId, id, object = {}) {
      db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, 1)')
        .run(boardId, id, JSON.stringify({ id, type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: id, ...object }));
    },
    remove: (boardId, id, deleted = 1) => db.prepare('UPDATE board_objects SET deleted = ? WHERE board_id = ? AND id = ?').run(deleted, boardId, id),
    voting: (user, boardId, body, suffix = '') => request(app.url, `/api/boards/${boardId}/voting${suffix}`, {
      cookie: user.cookie, method: body ? 'POST' : 'GET', body, headers: { 'X-Canevif-Account': user.id } }),
    activities: (user, boardId, body, suffix = '') => request(app.url, `/api/boards/${boardId}/activities${suffix}`, {
      cookie: user.cookie, method: body ? 'POST' : 'GET', body, headers: { 'X-Canevif-Account': user.id } }),
    async share(owner, boardId, user, role) {
      const shared = await request(app.url, `/api/boards/${boardId}/share`, { cookie: owner.cookie, method: 'POST', body: { email: user.email, role } });
      assert.equal(shared.status, 200);
    },
  };
}

const opening = (patch = {}) => ({ action: 'start', id: randomUUID(), name: 'Que livrer d’abord ?', votes: 3, closers: 'owner',
  kinds: ['sticky'], objectIds: null, ...patch });
const ballot = (id, votes, expectedVersion = 0) => ({ action: 'vote', id, expectedVersion, votes });

test('voting input accepts only bounded and known settings', () => {
  const valid = opening();
  assert.deepEqual(votingAction(valid).settings.voting, { votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null });
  assert.deepEqual(votingAction({ ...valid, objectIds: ['b', 'a', 'b'] }).settings.voting.objectIds, ['a', 'b']);
  for (const patch of [{ votes: 0 }, { votes: 21 }, { votes: 1.5 }, { closers: 'visitors' }, { kinds: [] }, { kinds: ['connector'] }, { kinds: ['sticky', 'sticky'] },
    { objectIds: [] }, { objectIds: ['a b'] }, { objectIds: Array.from({ length: 201 }, (_, index) => `o${index}`) }, { name: ' ' }, { name: 'n'.repeat(81) },
    { id: 'x' }, { extra: 1 }]) {
    assert.throws(() => votingAction({ ...valid, ...patch }), { status: 400 }, JSON.stringify(patch));
  }
  assert.throws(() => votingAction(ballot(valid.id, Array(21).fill('a'))), { status: 400 });
  assert.throws(() => votingAction({ action: 'reveal', id: valid.id }), { status: 400 });
});

test('members vote within their rights and closure ranks the objects', async t => {
  const f = await fixture(t);
  const [owner, editor, viewer, outsider] = await Promise.all(['Nour', 'Luc', 'Mina', 'Robin'].map(f.account));
  const board = await f.board(owner);
  await f.share(owner, board, editor, 'editor');
  await f.share(owner, board, viewer, 'viewer');
  for (const id of ['alpha', 'beta', 'gamma']) f.object(board, id);
  f.object(board, 'zone', { type: 'frame' });

  const session = opening();
  assert.equal((await f.voting(outsider, board)).status, 404);
  assert.equal((await f.voting(outsider, board, session)).status, 404);
  for (const user of [editor, viewer]) assert.equal((await f.voting(user, board, session)).status, 403);
  assert.equal((await request(f.url, `/api/boards/${board}/voting`, { cookie: owner.cookie })).status, 403);
  assert.deepEqual((await f.voting(owner, board)).data, { active: null, canManage: true, last: null });
  assert.equal((await f.voting(owner, board, session)).data.active.name, session.name);
  assert.equal((await f.voting(owner, board, session)).status, 200, 'une réponse perdue se rejoue');
  assert.equal((await f.voting(owner, board, { ...session, votes: 5 })).data.code, 'voting_id_conflict');
  assert.equal((await f.voting(owner, board, opening())).data.code, 'voting_open');

  assert.equal((await f.voting(viewer, board, ballot(session.id, ['alpha', 'alpha', 'beta', 'beta']))).data.code, 'voting_limit');
  assert.equal((await f.voting(viewer, board, ballot(session.id, ['zone']))).status, 400);
  const first = await f.voting(viewer, board, ballot(session.id, ['beta', 'alpha', 'beta']));
  assert.deepEqual(first.data.active.mine, { version: 1, votes: ['alpha', 'beta', 'beta'] });
  assert.equal((await f.voting(viewer, board, ballot(session.id, ['beta', 'alpha', 'beta']))).data.active.mine.version, 1, 'un renvoi ne vote pas deux fois');
  assert.equal((await f.voting(viewer, board, ballot(session.id, ['gamma']))).data.code, 'voting_ballot_changed');
  assert.equal((await f.voting(editor, board, ballot(session.id, ['beta']))).data.active.voters, 2);
  await f.voting(owner, board, ballot(session.id, ['alpha']));
  assert.equal((await f.voting(owner, board, ballot(session.id, [], 1))).data.active.voters, 2, 'un bulletin vidé ne compte plus');
  assert.equal((await f.voting(owner, board, ballot(session.id, ['alpha'], 2))).data.active.voters, 3);

  assert.equal((await f.voting(editor, board, { action: 'close', id: session.id })).data.code, 'voting_close_forbidden');
  assert.equal((await f.voting(viewer, board, { action: 'close', id: session.id })).status, 403);
  assert.equal((await f.voting(owner, board, { action: 'delete', id: session.id })).data.code, 'voting_open');
  assert.equal((await f.voting(owner, board, undefined, `/${session.id}`)).status, 404, 'aucun résultat avant la clôture');
  const closed = await f.voting(owner, board, { action: 'close', id: session.id });
  assert.equal(closed.data.active, null);
  assert.equal(closed.data.last.id, session.id);
  assert.equal((await f.voting(viewer, board, ballot(session.id, ['gamma'], 1))).data.code, 'voting_closed');
  const { session: results } = (await f.voting(viewer, board, undefined, `/${session.id}`)).data;
  assert.deepEqual([results.voters, results.voteCount, results.omitted, results.withheld], [3, 5, 0, false]);
  assert.deepEqual(results.entries, [
    { label: 'beta', count: 3, voters: 2, objectId: 'beta', kind: 'sticky' },
    { label: 'alpha', count: 2, voters: 2, objectId: 'alpha', kind: 'sticky' },
  ]);

  const shared = opening({ closers: 'editors', objectIds: ['zone'], kinds: [] });
  await f.voting(owner, board, shared);
  assert.equal((await f.voting(editor, board)).data.active.canClose, true);
  assert.equal((await f.voting(viewer, board)).data.active.canClose, false);
  assert.equal((await f.voting(viewer, board, ballot(shared.id, ['alpha']))).status, 400, 'hors de la sélection');
  assert.equal((await f.voting(viewer, board, ballot(shared.id, ['zone']))).status, 200);
  assert.equal((await f.voting(viewer, board, { action: 'close', id: shared.id })).status, 403);
  assert.equal((await f.voting(editor, board, { action: 'close', id: shared.id })).status, 200);
  assert.deepEqual((await f.voting(viewer, board, undefined, '/history')).data.sessions.map(({ id, voters, voteCount }) => [id, voters, voteCount]),
    [[shared.id, 1, 1], [session.id, 3, 5]]);
  assert.equal((await f.voting(editor, board, { action: 'delete', id: session.id })).status, 403);
  assert.equal((await f.voting(owner, board, { action: 'delete', id: session.id })).status, 200);
  assert.equal((await f.voting(owner, board, undefined, `/${session.id}`)).status, 404);
  assert.equal((await f.voting(owner, board, session)).data.active, null, 'une session supprimée ne renaît pas');
});

test('a deleted object gives its votes back and never reaches the results', async t => {
  const f = await fixture(t);
  const [owner, editor, viewer] = await Promise.all(['Nour', 'Luc', 'Mina'].map(f.account));
  const board = await f.board(owner);
  for (const user of [editor, viewer]) await f.share(owner, board, user, 'viewer');
  for (const id of ['alpha', 'beta', 'gamma']) f.object(board, id);
  const session = opening({ votes: 2 });
  await f.voting(owner, board, session);
  for (const user of [editor, viewer]) await f.voting(user, board, ballot(session.id, ['beta', 'gamma']));
  await f.voting(owner, board, ballot(session.id, ['alpha', 'beta']));
  f.remove(board, 'alpha');
  assert.deepEqual((await f.voting(owner, board)).data.active.mine, { version: 1, votes: ['beta'], spent: 2 });
  assert.deepEqual((await f.voting(owner, board, ballot(session.id, ['beta', 'gamma'], 1))).data.active.mine.votes, ['beta', 'gamma']);
  f.remove(board, 'alpha', 0);
  assert.deepEqual((await f.voting(owner, board)).data.active.mine.votes, ['beta', 'gamma'], 'la restauration ne dépasse pas la limite');
  f.remove(board, 'gamma');
  await f.voting(owner, board, { action: 'close', id: session.id });
  const { entries } = (await f.voting(owner, board, undefined, `/${session.id}`)).data.session;
  assert.deepEqual(entries.map(entry => [entry.objectId, entry.count]), [['beta', 3]]);
});

test('deleting an object never changes the number of voters, which would tell who had chosen it', async t => {
  const f = await fixture(t);
  const [owner, ...others] = await Promise.all(['Nour', 'Luc', 'Mina', 'Robin', 'Zoé'].map(f.account));
  const board = await f.board(owner);
  for (const user of others) await f.share(owner, board, user, 'viewer');
  for (const id of ['alpha', 'beta', 'gamma']) f.object(board, id);
  const session = opening();
  assert.equal((await f.voting(owner, board, session)).data.active.voters, 0);
  const voters = async () => (await f.voting(others[0], board)).data.active.voters;
  for (const [index, user] of others.entries()) await f.voting(user, board, ballot(session.id, [index % 2 ? 'alpha' : 'beta']));
  assert.equal(await voters(), 4);
  f.remove(board, 'alpha');
  assert.equal(await voters(), 4);
  f.remove(board, 'beta');
  assert.equal(await voters(), 4);
  assert.equal((await f.voting(owner, board, ballot(session.id, ['gamma']))).data.active.voters, 5);
  f.remove(board, 'alpha', 0);
  assert.equal(await voters(), 5);
  f.remove(board, 'alpha');
  await f.voting(owner, board, { action: 'close', id: session.id });
  assert.equal((await f.voting(owner, board, undefined, `/${session.id}`)).data.session.voters, 1);
});

test('voting and ordinary activities never overlap nor show each other', async t => {
  const f = await fixture(t);
  const owner = await f.account('Nour');
  const board = await f.board(owner);
  f.object(board, 'alpha');
  const question = { action: 'start', id: randomUUID(), kind: 'text', prompt: 'Une idée ?', settings: {} };
  await f.activities(owner, board, question);
  assert.equal((await f.voting(owner, board, opening())).data.code, 'activity_open');
  await f.activities(owner, board, { action: 'close', id: question.id });
  const session = opening();
  await f.voting(owner, board, session);
  assert.equal((await f.activities(owner, board)).data.activity.id, question.id);
  assert.equal((await f.activities(owner, board, { ...question, id: randomUUID() })).data.code, 'voting_open');
  for (const action of [{ action: 'close', id: session.id }, { action: 'answer', id: session.id, expectedResponseVersion: 0, value: 'alpha' }]) {
    assert.equal((await f.activities(owner, board, action)).data.code, 'activity_changed');
  }
  await f.voting(owner, board, ballot(session.id, ['alpha']));
  await f.voting(owner, board, { action: 'close', id: session.id });
  assert.deepEqual((await f.activities(owner, board, undefined, '/history')).data.entries.map(entry => entry.id), [question.id]);
  assert.equal((await f.activities(owner, board, undefined, `/${session.id}`)).status, 404);
  const { draftScope } = (await request(f.url, `/api/boards/${board}`, { cookie: owner.cookie })).data;
  assert.equal((await f.activities(owner, board, { format: 'table', requestId: randomUUID(), draftScope, x: 0, y: 0 }, `/${session.id}`)).data.code, 'activity_changed');
});

test('a session closed by the previous release exposes no ballot', async t => {
  const f = await fixture(t);
  const [owner, editor] = await Promise.all(['Nour', 'Luc'].map(f.account));
  const board = await f.board(owner);
  await f.share(owner, board, editor, 'editor');
  for (const id of ['alpha', 'beta']) f.object(board, id);
  const session = opening();
  await f.voting(owner, board, session);
  await f.voting(editor, board, ballot(session.id, ['alpha', 'beta']));
  // L’image 856a63a compte chaque bulletin comme une réponse libre.
  const stored = f.db.prepare('SELECT value FROM board_activity_responses WHERE activity_id = ?').get(session.id);
  assert.equal(JSON.parse(stored.value), 'alpha beta');
  f.db.prepare('UPDATE board_activities SET closed_at = opened_at, results = ? WHERE id = ?')
    .run(JSON.stringify({ responseCount: 1, entries: [{ label: 'alpha beta', count: 1 }] }), session.id);
  const read = await f.voting(owner, board, undefined, `/${session.id}`);
  assert.equal(read.data.session.entries, null);
  assert.equal(JSON.stringify(read.data).includes('alpha'), false);
  await f.voting(owner, board, opening());
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_activity_responses').get().total, 0);
});

/** Échoue si une réponse contient l’un des éléments qui désignent le votant ou son choix. */
function assertHidden(value, secrets, label) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  for (const secret of secrets) assert.equal(text.includes(secret), false, `${label} révèle ${secret}`);
}

test('no member, owner included, can link a voter to a vote through the API, the live channel, storage or logs', async t => {
  const logged = [];
  for (const method of ['log', 'info', 'warn', 'error']) t.mock.method(console, method, (...values) => { logged.push(values.map(String).join(' ')); });
  const f = await fixture(t);
  const [owner, editor, viewer] = await Promise.all(['Nour Animation', 'Luc Bulletin', 'Mina Bulletin'].map(f.account));
  const board = await f.board(owner);
  await f.share(owner, board, editor, 'editor');
  await f.share(owner, board, viewer, 'viewer');
  for (const id of ['choix-de-luc', 'choix-de-mina', 'choix-neutre']) f.object(board, id);
  const socket = new WebSocket(`${f.url.replace('http', 'ws')}/api/boards/${board}/live`, { headers: { Cookie: owner.cookie, Origin: f.url } });
  await new Promise((resolve, reject) => { socket.once('message', resolve); socket.once('error', reject); });
  const live = [];
  socket.on('message', raw => live.push(raw.toString()));
  t.after(() => socket.terminate());

  const path = `/api/boards/${board}`;
  const pinned = (target, options = {}) => request(f.url, target, { cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id }, ...options });
  /** Ce qu’une archive et les versions emportent du tableau : rien ne doit y changer entre avant et après le vote. */
  async function exported() {
    const [archive, versions] = await Promise.all([pinned(`${path}/native-archive`), pinned(`${path}/versions`)]);
    assert.deepEqual([archive.status, versions.status], [200, 200]);
    const { exportedAt, ...scene } = archive.data;
    return { scene, versions: versions.data };
  }
  const beforeVote = await exported();
  const session = opening();
  await f.voting(owner, board, session);
  const marker = logged.length;
  await f.voting(editor, board, ballot(session.id, ['choix-de-luc']));
  await f.voting(viewer, board, ballot(session.id, ['choix-de-mina', 'choix-neutre']));
  await f.voting(viewer, board, ballot(session.id, ['choix-de-mina', 'choix-de-mina', 'choix-de-mina', 'choix-de-mina'], 1));

  const during = (await f.voting(owner, board)).data;
  assert.deepEqual(during.active.mine, { version: 0, votes: [] });
  assert.equal(during.active.voters, 2);
  assertHidden(during, ['choix-de', editor.id, viewer.id, editor.name, viewer.name, editor.email], 'la session ouverte');
  const refused = await f.voting(owner, board, { ...ballot(session.id, ['choix-neutre']), voterId: viewer.id });
  assert.equal(refused.status, 400, 'personne ne vote au nom d’un autre');
  for (const [target, status] of [[`${path}/activities`, 200], [`${path}/activities/history`, 200], [`${path}/workshop`, 200], [`${path}/activities/${session.id}`, 404],
    [`${path}/voting/${session.id}`, 404], [`${path}/voting/history`, 200], [`${path}/history`, 200], [path, 200], ['/api/notifications', 200]]) {
    const response = await pinned(target);
    assert.equal(response.status, status, target);
    const { objects, events, ...rest } = response.data;
    assertHidden(rest, ['choix-de'], target);
  }
  assert.deepEqual(await exported(), beforeVote, 'une archive prise pendant le vote ne dit rien des bulletins');
  const copy = await pinned(`${path}/duplicate`, { method: 'POST', body: {} });
  assert.equal(copy.status, 201);
  assert.deepEqual((await f.voting(owner, copy.data.board.id)).data, { active: null, canManage: true, last: null });

  // Une panne pendant un vote laisse une ligne au journal, sans le votant ni son choix.
  f.db.exec("CREATE TRIGGER panne BEFORE UPDATE ON board_activity_responses BEGIN SELECT RAISE(ABORT, 'panne provoquée'); END");
  const failed = await f.voting(editor, board, ballot(session.id, ['choix-neutre'], 1));
  f.db.exec('DROP TRIGGER panne');
  assert.equal(failed.status, 500);
  assertHidden(failed.data, ['choix-', editor.id], 'une panne');
  assert.equal(logged.length, marker + 1, 'la panne est journalisée');
  await f.voting(owner, board, ballot(session.id, ['choix-neutre']));

  await f.voting(owner, board, { action: 'close', id: session.id });
  const { session: results } = (await f.voting(owner, board, undefined, `/${session.id}`)).data;
  assert.deepEqual(Object.keys(results).sort(), ['closedAt', 'entries', 'id', 'name', 'omitted', 'openedAt', 'voteCount', 'voters', 'votes', 'withheld']);
  for (const entry of results.entries) assert.deepEqual(Object.keys(entry).sort(), ['count', 'kind', 'label', 'objectId', 'voters']);
  assertHidden(results, [editor.id, viewer.id, editor.name, viewer.name, editor.email, viewer.email], 'le résultat');
  // À égalité, l’ordre ne dépend pas de l’ordre d’arrivée des bulletins.
  assert.deepEqual(results.entries.map(entry => entry.objectId), ['choix-neutre', 'choix-de-luc', 'choix-de-mina']);
  assert.deepEqual(await exported(), beforeVote);

  for (const table of ['board_activity_responses', 'board_activity_guest_responses']) {
    assert.equal(f.db.prepare(`SELECT count(*) AS total FROM ${table}`).get().total, 0, `${table} oublie les bulletins`);
  }
  // La réponse suit sur la même connexion tout message envoyé avant elle.
  socket.ping();
  await once(socket, 'pong');
  assertHidden(live.filter(message => !message.includes('"type":"snapshot"')).join('\n'), ['choix-de', session.id], 'le canal en direct');
  assertHidden(logged.slice(marker).join('\n'), ['choix-', editor.id, viewer.id, editor.name, viewer.name, editor.email], 'le journal');
});

test('the totals are kept from the first voter, without a name, an account or a ballot', async t => {
  const f = await fixture(t);
  const [owner, editor, viewer] = await Promise.all(['Nour Animation', 'Luc Bulletin', 'Mina Bulletin'].map(f.account));
  const board = await f.board(owner);
  for (const user of [editor, viewer]) await f.share(owner, board, user, 'viewer');
  for (const id of ['alpha', 'beta']) f.object(board, id);
  const ballots = [[viewer, ['beta', 'beta']], [owner, ['alpha', 'beta']], [editor, ['alpha', 'alpha', 'alpha']]];
  for (const [voters, voteCount, ranking] of [
    [0, 0, []],
    [1, 2, [['beta', 2, 1]]],
    [2, 4, [['beta', 3, 2], ['alpha', 1, 1]]],
    [3, 7, [['alpha', 4, 2], ['beta', 3, 2]]],
  ]) {
    const session = opening();
    await f.voting(owner, board, session);
    for (const [user, votes] of ballots.slice(0, voters)) assert.equal((await f.voting(user, board, ballot(session.id, votes))).status, 200);
    const { mine, ...open } = (await f.voting(editor, board)).data.active;
    assert.equal(open.voters, voters);
    assert.deepEqual(mine.votes, voters === 3 ? ballots[2][1] : [], 'chacun ne relit que son bulletin');
    assertHidden(open, ['alpha', 'beta'], `le vote en cours à ${voters}`);
    assert.equal((await f.voting(editor, board, undefined, `/${session.id}`)).status, 404, 'aucun total avant la clôture');

    const closed = await f.voting(owner, board, { action: 'close', id: session.id });
    const stored = f.db.prepare('SELECT results FROM board_activities WHERE id = ?').get(session.id).results;
    assert.deepEqual(Object.keys(JSON.parse(stored)).sort(), ['entries', 'responseCount', 'voteCount']);
    const read = [];
    for (const reader of [owner, viewer]) {
      const { session: results } = (await f.voting(reader, board, undefined, `/${session.id}`)).data;
      assert.deepEqual([results.voters, results.voteCount, results.withheld], [voters, voteCount, false]);
      assert.deepEqual(results.entries.map(entry => [entry.objectId, entry.count, entry.voters]), ranking);
      const { sessions } = (await f.voting(reader, board, undefined, '/history')).data;
      assert.deepEqual([sessions[0].id, sessions[0].voters, sessions[0].voteCount], [session.id, voters, voteCount]);
      read.push(results, sessions);
    }
    assertHidden([closed.data, read, stored], [owner, editor, viewer].flatMap(user => [user.id, user.name, user.email]), `le résultat à ${voters}`);
    assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_activity_responses').get().total, 0, 'aucun bulletin ne reste');
  }
});

test('a session closed when small totals were withheld stays without totals', async t => {
  const f = await fixture(t);
  const [owner, viewer] = await Promise.all(['Nour', 'Mina'].map(f.account));
  const board = await f.board(owner);
  await f.share(owner, board, viewer, 'viewer');
  f.object(board, 'alpha');
  const session = opening();
  await f.voting(owner, board, session);
  f.db.prepare('UPDATE board_activities SET closed_at = opened_at, results = ? WHERE id = ?')
    .run(JSON.stringify({ responseCount: 2, withheld: true, entries: [] }), session.id);
  for (const reader of [owner, viewer]) {
    const { session: results } = (await f.voting(reader, board, undefined, `/${session.id}`)).data;
    assert.deepEqual([results.voters, results.voteCount, results.entries, results.withheld], [2, null, [], true]);
    assert.deepEqual((await f.voting(reader, board, undefined, '/history')).data.sessions.map(({ voters, voteCount }) => [voters, voteCount]), [[2, null]]);
  }
});

test('a person who loses access can no longer vote nor read, and excluding people does not isolate a ballot', async t => {
  const f = await fixture(t);
  const [owner, editor, viewer] = await Promise.all(['Nour', 'Luc', 'Mina'].map(f.account));
  const board = await f.board(owner);
  for (const user of [editor, viewer]) await f.share(owner, board, user, 'viewer');
  for (const id of ['alpha', 'beta']) f.object(board, id);
  const session = opening();
  await f.voting(owner, board, session);
  await f.voting(owner, board, ballot(session.id, ['alpha']));
  await f.voting(editor, board, ballot(session.id, ['alpha']));
  await f.voting(viewer, board, ballot(session.id, ['beta']));
  const revoked = await request(f.url, `/api/boards/${board}/share?email=${encodeURIComponent(editor.email)}`, { cookie: owner.cookie, method: 'DELETE' });
  assert.equal(revoked.status, 200);
  assert.equal((await f.voting(editor, board)).status, 404);
  assert.equal((await f.voting(editor, board, ballot(session.id, ['beta'], 1))).status, 404);
  await f.voting(owner, board, { action: 'close', id: session.id });
  const { session: results } = (await f.voting(owner, board, undefined, `/${session.id}`)).data;
  assert.deepEqual([results.voters, results.entries.map(entry => [entry.objectId, entry.count])], [3, [['alpha', 2], ['beta', 1]]], 'un vote donné reste compté');
});

test('one hundred and twenty people vote at the same time without losing a vote', { timeout: 60_000 }, async t => {
  const f = await fixture(t);
  const owner = await f.account('Nour');
  const board = await f.board(owner);
  const ids = Array.from({ length: 10 }, (_, index) => `note-${index}`);
  for (const id of ids) f.object(board, id);
  const insertUser = f.db.prepare('INSERT INTO users (id, name, email, password_hash) SELECT ?, ?, ?, password_hash FROM users WHERE id = ?');
  const voters = Array.from({ length: 120 }, (_, index) => {
    const id = randomUUID();
    insertUser.run(id, `Votant ${index}`, `votant-${index}@votes.example.test`, owner.id);
    f.db.prepare("INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, 'viewer')").run(board, id);
    const token = randomBytes(32).toString('base64url');
    f.db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(createHash('sha256').update(token).digest('hex'), id, Date.now() + 3_600_000);
    return { id, index, cookie: `${owner.cookie.split('=')[0]}=${token}` };
  });
  const session = opening();
  await f.voting(owner, board, session);
  const responses = await Promise.all(voters.map(async voter => {
    const choice = ids[voter.index % ids.length];
    const first = await f.voting(voter, board, ballot(session.id, [choice]));
    assert.equal(first.status, 200, JSON.stringify(first.data));
    return f.voting(voter, board, ballot(session.id, [choice, choice, ids[0]], 1));
  }));
  assert.ok(responses.every(response => response.status === 200));
  await f.voting(owner, board, { action: 'close', id: session.id });
  const { session: results } = (await f.voting(owner, board, undefined, `/${session.id}`)).data;
  assert.deepEqual([results.voters, results.voteCount], [120, 360]);
  assert.deepEqual(results.entries[0], { label: 'note-0', count: 144, voters: 120, objectId: 'note-0', kind: 'sticky' });
  assert.ok(results.entries.slice(1).every(entry => entry.count === 24 && entry.voters === 12));
});

test('the number of people still voting counts those present with votes left, without a name', async t => {
  const f = await fixture(t);
  const [owner, viewer] = await Promise.all(['Nour', 'Mina'].map(f.account));
  const board = await f.board(owner);
  await f.share(owner, board, viewer, 'viewer');
  for (const id of ['alpha', 'beta']) f.object(board, id);
  const sockets = [];
  t.after(() => sockets.forEach(socket => socket.terminate()));
  const enter = async user => {
    const socket = new WebSocket(`${f.url.replace('http', 'ws')}/api/boards/${board}/live`, { headers: { Cookie: user.cookie, Origin: f.url } });
    sockets.push(socket);
    await once(socket, 'message');
  };
  // Le compte se partage une seconde entre toutes les pages.
  const remaining = async expected => {
    let state;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      state = (await f.voting(viewer, board)).data.active;
      if (state.remaining === expected) return state;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return assert.equal(state.remaining, expected);
  };
  await enter(owner);
  const session = opening({ votes: 2 });
  await f.voting(owner, board, session);
  await remaining(1);
  await enter(viewer);
  await remaining(2);
  await f.voting(viewer, board, ballot(session.id, ['alpha']));
  await remaining(2);
  await f.voting(viewer, board, ballot(session.id, ['alpha', 'beta'], 1));
  const state = await remaining(1);
  assert.ok(!JSON.stringify(state).match(/Nour|Mina/u));
  // Supprimer un objet ne dit pas combien de personnes, ni laquelle, avaient voté pour lui.
  f.remove(board, 'beta');
  await new Promise(resolve => setTimeout(resolve, 1_100));
  const spent = (await f.voting(viewer, board)).data.active;
  assert.equal(spent.remaining, 1);
  assert.deepEqual(spent.mine, { version: 2, votes: ['alpha'], spent: 2 }, 'la page sait que le serveur la compte comme ayant fini');
  // Elle n’en dit rien non plus quand cette personne rejoue ensuite, ni quand elle retire tout.
  f.object(board, 'gamma');
  await f.voting(viewer, board, ballot(session.id, ['alpha', 'alpha'], 2));
  f.remove(board, 'alpha');
  const again = await f.voting(viewer, board, ballot(session.id, ['gamma'], 3));
  assert.deepEqual(again.data.active.mine, { version: 4, votes: ['gamma'], spent: 2 });
  assert.equal((await f.voting(viewer, board, ballot(session.id, ['gamma'], 3))).data.active.mine.version, 4, 'une réponse perdue se rejoue');
  await new Promise(resolve => setTimeout(resolve, 1_100));
  assert.equal((await f.voting(viewer, board)).data.active.remaining, 1);
  await f.voting(owner, board, { action: 'close', id: session.id });
  assert.deepEqual((await f.voting(owner, board, undefined, `/${session.id}`)).data.session.entries.map(({ objectId, count }) => [objectId, count]), [['gamma', 1]]);
});

test('a vote accepts exactly two hundred chosen objects, one of them locked during the vote', async t => {
  const f = await fixture(t);
  const owner = await f.account('Nour');
  const board = await f.board(owner);
  const ids = Array.from({ length: 201 }, (_, index) => `note-${index}`);
  for (const id of ids) f.object(board, id);
  const choose = objectIds => opening({ votes: 1, kinds: [], objectIds });
  for (const refused of [[], ids]) assert.equal((await f.voting(owner, board, choose(refused))).status, 400);
  const session = choose(ids.slice(0, 200));
  assert.equal((await f.voting(owner, board, session)).status, 200);
  f.db.prepare("UPDATE board_objects SET payload = json_set(payload, '$.locked', json('true')) WHERE board_id = ? AND id = 'note-199'").run(board);
  assert.notEqual((await f.voting(owner, board, ballot(session.id, ['note-200']))).status, 200, 'an object left out');
  assert.equal((await f.voting(owner, board, ballot(session.id, ['note-199']))).status, 200);
});

test('le texte d’une étape masquée n’entre pas dans les résultats, même une fois l’objet supprimé', async t => {
  const f = await fixture(t);
  const owner = await f.account('Nour');
  const board = await f.board(owner);
  f.object(board, 'secret', { text: 'Le nom du lauréat' });
  f.object(board, 'connu', { text: 'Budget', x: 5_000 });
  const round = opening();
  assert.equal((await f.voting(owner, board, round)).status, 200);
  assert.equal((await f.voting(owner, board, ballot(round.id, ['secret', 'connu']))).status, 200);
  f.db.prepare('INSERT INTO board_presentation_outlines (board_id, steps) VALUES (?, ?)').run(board, JSON.stringify([{ id: 'secret', generation: 1, hidden: true }]));
  assert.equal((await f.voting(owner, board, { action: 'close', id: round.id })).status, 200);
  f.remove(board, 'secret');
  const { data } = await f.voting(owner, board, undefined, `/${round.id}`);
  assert.doesNotMatch(JSON.stringify(data), /lauréat/u);
  assert.deepEqual(data.session.entries.map(({ label }) => label).sort(), ['Budget', 'Contenu masqué']);
});
