import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://visites.example.test:8443';
const { host } = new URL(origin);
const environment = { CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_VISITOR_LINKS: '1', CANEVIF_VISITOR_CONTRIBUTION: '1' };

async function fixture(t) {
  const database = await temporaryDatabase();
  const saved = Object.keys(environment).map(name => [name, process.env[name]]);
  let app;
  try {
    Object.assign(process.env, environment);
    app = await startServer(database.path, { secureCookies: true });
  } finally {
    for (const [name, value] of saved) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
  const db = new DatabaseSync(database.path);
  t.after(async () => { db.close(); await app.close(); await database.close(); });

  function call(path, { cookie, account, visit, scope, method = 'GET', body, requestOrigin = origin } = {}) {
    const json = body && JSON.stringify(body);
    const headers = { Host: host, Origin: requestOrigin, ...(cookie && { Cookie: cookie }), ...(account && { 'X-Canevif-Account': account }),
      ...(visit && { 'X-Canevif-Visit': visit }), ...(scope && { 'X-Canevif-Visit-Scope': scope }),
      ...(json && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(json) }) };
    return new Promise((resolve, reject) => {
      const outgoing = httpRequest(`${app.url}${path}`, { method, headers, timeout: 5000 }, async response => {
        try {
          const chunks = await Array.fromAsync(response);
          const raw = Buffer.concat(chunks).toString('utf8');
          resolve({ status: response.statusCode, data: raw ? JSON.parse(raw) : undefined, cookie: response.headers['set-cookie']?.[0].split(';')[0] });
        } catch (error) { reject(error); }
      });
      outgoing.on('error', reject);
      outgoing.on('timeout', () => outgoing.destroy(new Error(`Délai dépassé : ${path}`)));
      outgoing.end(json);
    });
  }

  function readScope(cookie, linkId) {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(`${app.url.replace('http', 'ws')}/api/visitors/live`, { headers: { Host: host, Origin: origin, Cookie: cookie } });
      socket.once('error', reject);
      socket.once('open', () => socket.send(JSON.stringify({ type: 'join', linkId })));
      socket.once('message', raw => { resolve(JSON.parse(raw.toString()).scope); socket.close(); });
    });
  }

  return {
    db, call,
    async account(name) {
      const response = await call('/api/auth/register', { method: 'POST', body: { name, email: `${randomUUID()}@votes.example.test`, password: randomUUID() } });
      return { account: response.data.user.id, cookie: response.cookie };
    },
    async board(owner) { return (await call('/api/boards', { ...owner, method: 'POST', body: { name: 'Priorités' } })).data.board.id; },
    async link(owner, board, role) {
      const issued = await call(`/api/boards/${board}/visitor-link`, { ...owner, method: 'POST', body: { durationHours: 1, role } });
      assert.equal(issued.status, 201);
      return issued.data;
    },
    async visitor({ token, link }) {
      const admission = await call('/api/visitors/redeem', { method: 'POST', body: { token } });
      return { cookie: admission.cookie, visit: link.id, scope: await readScope(admission.cookie, link.id) };
    },
    object: (board, id, extra) => db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, 1)')
      .run(board, id, JSON.stringify({ id, type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: `Texte ${id}`, ...extra })),
  };
}


const votes = '/api/visitors/voting';
const presenting = '/api/visitors/presentation';

/** Un tableau, un vote terminé sur deux post-it et un plan de trois étapes, dont la dernière est masquée. */
async function room(t) {
  const f = await fixture(t);
  const owner = await f.account('Nour');
  const board = await f.board(owner);
  f.object(board, 'alpha');
  f.object(board, 'secret', { x: 1000 });
  f.object(board, 'beta', { x: 400 });
  f.db.prepare('INSERT INTO board_presentation_outline_paragraph_writes (board_id) VALUES (?)').run(board);
  f.db.prepare('INSERT INTO board_presentation_outlines (board_id, steps) VALUES (?, ?)').run(board, JSON.stringify([
    { id: 'beta', generation: 1 }, { id: 'alpha', generation: 1 }, { id: 'secret', generation: 1, hidden: true }]));
  f.db.prepare('DELETE FROM board_presentation_outline_paragraph_writes WHERE board_id = ?').run(board);
  const voting = body => f.call(`/api/boards/${board}/voting`, { ...owner, method: 'POST', body });
  const vote = async choices => {
    const id = randomUUID();
    assert.equal((await voting({ action: 'start', id, name: 'Priorités', votes: 4, closers: 'owner', kinds: ['sticky'], objectIds: null })).status, 200);
    assert.equal((await voting({ action: 'vote', id, expectedVersion: 0, votes: choices })).status, 200);
    return { id, close: () => voting({ action: 'close', id }) };
  };
  const privateRound = () => f.db.prepare('INSERT INTO private_workshop_rounds VALUES (?, ?, ?, 1, 0, 0, ?)').run(randomUUID(), board, owner.account, new Date().toISOString());
  return { ...f, owner, board, newBoard: f.board, voting, vote, privateRound };
}

test('a guest reads finished votes: totals only, never a name, a text or a covered object', async t => {
  const f = await room(t);
  for (const role of ['contribute', 'read']) {
    const issued = await f.link(f.owner, f.board, role);
    const guest = await f.visitor(issued);
    const known = await f.call(`${votes}/history`, guest);
    assert.equal(known.status, 200, `${role} ${JSON.stringify([known.data, guest.scope])}`);
    const before = known.data.sessions.length;
    const round = await f.vote(['alpha', 'alpha', 'beta', 'secret']);
    assert.equal('open' in known.data, false);
    // Un lien en lecture sait qu’un vote est ouvert, et rien d’autre.
    assert.deepEqual((await f.call(`${votes}/history`, guest)).data, { ...known.data, open: true }, 'un vote en cours ne figure pas');
    assert.equal((await f.call(`${votes}/${round.id}`, guest)).status, 404, 'aucun total pendant le vote');
    await round.close();

    const { sessions, open } = (await f.call(`${votes}/history`, guest)).data;
    assert.equal(open, undefined);
    assert.equal(sessions[0].id, round.id);
    assert.deepEqual(Object.keys(sessions[0]), ['id', 'name', 'openedAt', 'closedAt'], 'aucun nombre à comparer au classement');
    const answer = await f.call(`${votes}/${round.id}`, guest);
    assert.deepEqual(answer.data.session.entries, [{ objectId: 'alpha', count: 2, voters: 1, kind: 'sticky' }, { objectId: 'beta', count: 1, voters: 1, kind: 'sticky' }]);
    assert.equal(answer.data.session.voteCount, 3, 'le total ne trahit pas la voix cachée');
    assert.deepEqual([answer.data.session.voters, answer.data.session.omitted], [null, 0]);
    for (const secret of ['secret', 'Texte', 'Nour', f.owner.account]) assert.equal(JSON.stringify([sessions, answer.data]).includes(secret), false, secret);
    assert.equal((await f.call(`/api/boards/${f.board}/visitor-link/${issued.link.id}`, { ...f.owner, method: 'DELETE' })).status < 300, true);
  }
});

test('a vote on covered content alone, or on content erased since, tells a guest nothing', async t => {
  const f = await room(t);
  const guest = await f.visitor(await f.link(f.owner, f.board, 'contribute'));
  const covered = await f.vote(['secret', 'secret']);
  await covered.close();
  const empty = await f.vote([]);
  await empty.close();
  const read = async id => (await f.call(`${votes}/${id}`, guest)).data.session;
  const totals = ({ entries, voteCount, voters, omitted, withheld }) => ({ entries, voteCount, voters, omitted, withheld });
  assert.deepEqual(totals(await read(covered.id)), totals(await read(empty.id)), 'comme si personne n’avait voté');
  const followed = (await f.call(`${votes}?session=${covered.id}`, guest)).data.closed;
  assert.deepEqual([followed.entries, followed.voteCount, followed.voters], [[], 0, null], 'ni par le vote suivi en direct');

  const erased = await f.vote(['alpha', 'secret']);
  await erased.close();
  f.db.prepare('UPDATE board_objects SET deleted = 1 WHERE board_id = ? AND id IN (?, ?)').run(f.board, 'alpha', 'secret');
  assert.deepEqual((await read(erased.id)).entries, []);
});

test('a reading guest neither votes nor keeps reading once the link ends', async t => {
  const f = await room(t);
  const issued = await f.link(f.owner, f.board, 'read');
  const guest = await f.visitor(issued);
  const round = await f.vote(['alpha']);
  assert.equal((await f.call(votes, { ...guest, method: 'POST', body: { action: 'vote', id: round.id, expectedVersion: 0, votes: ['alpha'] } })).status, 401);
  await round.close();
  const read = visitor => Promise.all([`${votes}/history`, `${votes}/${round.id}`].map(async path => (await f.call(path, visitor)).status));
  assert.deepEqual(await read(guest), [200, 200]);
  assert.deepEqual(await read({ ...guest, scope: 'a'.repeat(64) }), [401, 401]);
  f.privateRound();
  assert.deepEqual(await read(guest), [200, 200], 'le mode privé laisse lire les totaux d’un vote terminé');
  f.db.prepare('DELETE FROM private_workshop_rounds').run();
  const expiry = f.db.prepare('SELECT expires_at FROM board_visitor_links WHERE id = ?').get(issued.link.id).expires_at;
  f.db.prepare('UPDATE board_visitor_links SET expires_at = ? WHERE id = ?').run(Date.now() - 1, issued.link.id);
  assert.deepEqual(await read(guest), [401, 401], 'lien expiré');
  f.db.prepare('UPDATE board_visitor_links SET expires_at = ? WHERE id = ?').run(expiry, issued.link.id);
  await f.call(`/api/boards/${f.board}/visitor-link/${issued.link.id}`, { ...f.owner, method: 'DELETE' });
  assert.deepEqual(await read(guest), [401, 401], 'lien retiré');
});

test('finished votes stay closed to a guest without a right to this board', async t => {
  const f = await room(t);
  const round = await f.vote(['alpha']);
  await round.close();
  const issued = await f.link(f.owner, f.board, 'contribute');
  const guest = await f.visitor(issued);
  const both = visitor => Promise.all([`${votes}/history`, `${votes}/${round.id}`, presenting].map(async path => (await f.call(path, visitor)).status));
  assert.deepEqual(await both(guest), [200, 200, 200]);
  assert.deepEqual(await both({ ...guest, scope: 'a'.repeat(64) }), [401, 401, 401]);
  assert.deepEqual(await both({ ...guest, scope: undefined }), [401, 401, 401]);
  assert.deepEqual(await both({ ...guest, visit: undefined }), [401, 401, 401]);
  assert.deepEqual(await both({}), [401, 401, 401]);
  for (const path of [`${votes}/history`, `${votes}/${round.id}`, presenting]) assert.equal((await f.call(path, { ...guest, method: 'POST', body: {} })).status, 404);

  const stranger = await f.account('Robin');
  const foreign = await f.visitor(await f.link(stranger, await f.newBoard(stranger), 'contribute'));
  assert.equal((await f.call(`${votes}/${round.id}`, foreign)).status, 404, 'un autre tableau');
  assert.deepEqual((await f.call(`${votes}/history`, foreign)).data.sessions, []);
  assert.deepEqual((await f.call(presenting, foreign)).data, { plan: false, steps: [] });

  f.privateRound();
  assert.deepEqual(await both(guest), [200, 200, 409], 'mode privé : totaux des votes terminés, jamais le plan');
  const { session } = (await f.call(`${votes}/${round.id}`, guest)).data;
  assert.deepEqual(session.entries.map(({ objectId }) => objectId), ['alpha']);
  for (const secret of ['secret', 'Texte', 'Nour', f.owner.account]) assert.equal(JSON.stringify(session).includes(secret), false, secret);
  f.db.prepare('DELETE FROM private_workshop_rounds').run();
  assert.deepEqual(await both(guest), [200, 200, 200]);

  const expiry = f.db.prepare('SELECT expires_at FROM board_visitor_links WHERE id = ?').get(issued.link.id).expires_at;
  f.db.prepare('UPDATE board_visitor_links SET expires_at = ? WHERE id = ?').run(Date.now() - 1, issued.link.id);
  assert.deepEqual(await both(guest), [401, 401, 401], 'lien expiré');
  f.db.prepare('UPDATE board_visitor_links SET expires_at = ? WHERE id = ?').run(expiry, issued.link.id);
  await f.call(`/api/boards/${f.board}/visitor-link/${issued.link.id}`, { ...f.owner, method: 'DELETE' });
  assert.deepEqual(await both(guest), [401, 401, 401], 'lien retiré');
});

test('a contributing guest presents the plan alone, without its covered steps; a reading guest does not', async t => {
  const f = await room(t);
  const issued = await f.link(f.owner, f.board, 'contribute');
  const guest = await f.visitor(issued);
  const before = f.db.prepare('SELECT revision FROM boards WHERE id = ?').get(f.board).revision;
  assert.deepEqual((await f.call(presenting, guest)).data, { plan: true, steps: [{ id: 'beta' }, { id: 'alpha' }] });
  const round = await f.vote(['alpha']);
  assert.equal((await f.call(presenting, guest)).status, 200, 'un vote ouvert continue, présentation ou non');
  assert.equal((await f.call(`/api/boards/${f.board}/voting`, f.owner)).data.active.id, round.id);
  for (const action of ['close', 'delete']) assert.equal((await f.call(votes, { ...guest, method: 'POST', body: { action, id: round.id } })).status, 403);
  assert.equal(f.db.prepare('SELECT revision FROM boards WHERE id = ?').get(f.board).revision, before, 'rien ne s’écrit');
  await f.call(`/api/boards/${f.board}/visitor-link/${issued.link.id}`, { ...f.owner, method: 'DELETE' });

  const reader = await f.visitor(await f.link(f.owner, f.board, 'read'));
  const refused = await f.call(presenting, reader);
  assert.equal(refused.status, 401);
  assert.equal(JSON.stringify(refused.data).includes('beta'), false);
});

test('without a plan, a guest presents the areas in the order members see', async t => {
  const f = await fixture(t);
  const owner = await f.account('Nour');
  const board = await f.board(owner);
  for (const [id, x] of [['une', 0], ['deux', 900], ['trois', 1800]]) f.object(board, id, { type: 'frame', x, w: 400, h: 300 });
  const guest = await f.visitor(await f.link(owner, board, 'contribute'));
  const { sequence } = (await f.call(`/api/boards/${board}/presentation-sequence`, owner)).data;
  assert.equal(sequence.frames.length, 3);
  assert.deepEqual((await f.call(presenting, guest)).data, { plan: false, steps: sequence.frames.map(({ id }) => ({ id })) });
});
