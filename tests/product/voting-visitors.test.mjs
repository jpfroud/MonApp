import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://votes.example.test:8443';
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
    async visitor({ token, link }, contributes = true) {
      const admission = await call('/api/visitors/redeem', { method: 'POST', body: { token } });
      return { cookie: admission.cookie, visit: link.id, ...(contributes && { scope: await readScope(admission.cookie, link.id) }) };
    },
    async erase(owner, board, objectId) {
      const socket = new WebSocket(`${app.url.replace('http', 'ws')}/api/boards/${board}/live`, { headers: { Host: host, Origin: origin, Cookie: owner.cookie } });
      const id = randomUUID();
      await new Promise((resolve, reject) => {
        socket.once('error', reject);
        socket.on('message', raw => {
          const message = JSON.parse(raw.toString());
          if (message.type === 'snapshot') socket.send(JSON.stringify({ type: 'op', op: { id, kind: 'delete', objectId } }));
          else if (message.type === 'error') reject(new Error(raw.toString()));
          else if (raw.toString().includes(id)) resolve();
        });
      });
      socket.close();
    },
    object: (board, id, object = {}) => db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, 1)')
      .run(board, id, JSON.stringify({ id, type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: `Texte ${id}`, ...object })),
  };
}

const visitorPath = '/api/visitors/voting';
const opening = () => ({ action: 'start', id: randomUUID(), name: 'Priorités', votes: 2, closers: 'editors', kinds: ['sticky'], objectIds: null });
const ballot = (id, votes, expectedVersion = 0) => ({ action: 'vote', id, expectedVersion, votes });

test('visitors who come, vote for nothing and leave never close a vote to the room', async t => {
  const f = await fixture(t);
  const owner = await f.account('Nour');
  const board = await f.board(owner);
  f.object(board, 'alpha');
  const issued = await f.link(owner, board, 'contribute');
  const voting = body => f.call(`/api/boards/${board}/voting`, { ...owner, method: 'POST', body });
  const session = opening();
  assert.equal((await voting(session)).status, 200);
  const rows = () => f.db.prepare('SELECT count(*) AS total FROM board_activity_guest_responses').get().total;
  const cast = async (...ballots) => {
    const visitor = await f.visitor(issued);
    const answers = [];
    for (const body of ballots) answers.push(await f.call(visitorPath, { ...visitor, method: 'POST', body }));
    return answers;
  };
  assert.equal((await cast(ballot(session.id, [])))[0].status, 200);
  assert.equal(rows(), 0);
  assert.deepEqual((await cast(ballot(session.id, ['alpha']), ballot(session.id, [], 1))).map(({ status }) => status), [200, 200]);
  const [kept] = f.db.prepare('SELECT * FROM board_activity_guest_responses').all();
  const { ordinal, participant_id, ...common } = kept;
  const fill = value => {
    const fields = Object.keys(common);
    const insert = f.db.prepare(`INSERT INTO board_activity_guest_responses (participant_id, ${fields.join(', ')}) VALUES (?, ${fields.map(() => '?').join(', ')})`);
    for (let count = rows(); count < 2000; count += 1) insert.run(randomUUID(), ...Object.values({ ...common, value }));
  };
  fill('""');
  assert.equal((await cast(ballot(session.id, ['alpha'])))[0].status, 200, 'les bulletins vides rendent la place');
  fill('"alpha"');
  assert.equal((await cast(ballot(session.id, ['alpha'])))[0].data.code, 'voting_voter_limit');
  assert.equal((await voting(ballot(session.id, ['alpha']))).status, 200, 'un membre vote encore');
});

test('a contributing visitor votes without running the session and nobody can trace the ballot', async t => {
  const f = await fixture(t);
  const [owner, other] = await Promise.all([f.account('Nour'), f.account('Robin')]);
  const [board, elsewhere] = await Promise.all([f.board(owner), f.board(other)]);
  for (const id of ['alpha', 'beta']) f.object(board, id);
  const issued = await f.link(owner, board, 'contribute');
  const [first, second] = await Promise.all([f.visitor(issued), f.visitor(issued)]);
  const voting = body => f.call(`/api/boards/${board}/voting`, { ...owner, method: body ? 'POST' : 'GET', body });
  const visit = (visitor, body) => f.call(visitorPath, { ...visitor, method: body ? 'POST' : 'GET', body });

  assert.deepEqual((await visit(first)).data, { active: null, closed: null });
  const session = opening();
  assert.equal((await visit(first, session)).status, 403, 'un visiteur ne lance pas');
  assert.equal((await voting(session)).status, 200);
  for (const action of ['close', 'delete']) assert.equal((await visit(first, { action, id: session.id })).status, 403);
  assert.equal((await f.call(visitorPath, { ...first, scope: undefined })).status, 401);
  assert.equal((await f.call(visitorPath, { ...first, scope: second.scope })).status, 401);
  assert.equal((await f.call(visitorPath, { ...first, method: 'POST', body: ballot(session.id, ['alpha']), requestOrigin: 'https://autre.example.test' })).status, 403);
  assert.equal((await f.call(`/api/boards/${board}/voting`, { cookie: first.cookie })).status, 401);

  assert.deepEqual((await visit(first, ballot(session.id, ['alpha', 'alpha']))).data.active.mine, { version: 1, votes: ['alpha', 'alpha'] });
  assert.equal((await visit(second, ballot(session.id, ['alpha', 'beta', 'beta']))).data.code, 'voting_limit');
  assert.equal((await visit(second, ballot(session.id, ['beta']))).status, 200);
  assert.deepEqual((await visit(first)).data.active.mine.votes, ['alpha', 'alpha']);
  await voting(ballot(session.id, ['beta']));

  // Un vote et une note du même visiteur ne partagent aucun identifiant.
  const note = await f.call('/api/visitors/notes', { ...first, method: 'POST', body: { id: randomUUID(), kind: 'create',
    object: { id: randomUUID(), type: 'sticky', x: 400, y: 0, w: 160, h: 160, text: 'Une idée', color: '#fff1a8' } } });
  assert.equal(note.status, 200, JSON.stringify(note.data));
  const authors = f.db.prepare('SELECT author_id, session_hash FROM board_visitor_contribution_authors').all();
  const voters = f.db.prepare('SELECT participant_id FROM board_activity_guest_responses').all().map(row => row.participant_id);
  assert.equal(voters.length, 2);
  for (const { author_id: author, session_hash: session } of authors) for (const voter of voters) assert.ok(author !== voter && !session.includes(voter.slice(0, 8)));

  const during = JSON.stringify((await voting()).data);
  for (const secret of ['alpha', ...voters, first.scope, second.scope]) assert.equal(during.includes(secret), false, secret);
  assert.equal((await f.call(`${visitorPath}?session=${session.id}`, first)).data.closed, null, 'aucun total avant la clôture');
  await voting({ action: 'close', id: session.id });
  assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_activity_guest_responses').get().total, 0);

  const { active, closed } = (await f.call(`${visitorPath}?session=${session.id}`, first)).data;
  assert.equal(active, null);
  assert.deepEqual(closed, { id: session.id, name: 'Priorités', voters: 3, voteCount: 4, withheld: false,
    entries: [{ objectId: 'beta', count: 2, voters: 2 }, { objectId: 'alpha', count: 2, voters: 1 }] });

  const alone = [{ objectId: 'alpha', count: 1, voters: 1 }];
  for (const [voters, entries] of [[[], []], [[[first, 'alpha']], alone], [[[first, 'alpha'], [second, 'beta']], [...alone, { objectId: 'beta', count: 1, voters: 1 }]]]) {
    const small = opening();
    await voting(small);
    for (const [visitor, choice] of voters) await visit(visitor, ballot(small.id, [choice]));
    await voting({ action: 'close', id: small.id });
    const result = { id: small.id, name: 'Priorités', voters: voters.length, voteCount: voters.length, withheld: false, entries };
    for (const visitor of [first, second]) assert.deepEqual((await f.call(`${visitorPath}?session=${small.id}`, visitor)).data.closed, result);
    assert.equal(f.db.prepare('SELECT count(*) AS total FROM board_activity_guest_responses').get().total, 0);
  }

  // Close quand les totaux de moins de trois votants n’étaient pas gardés.
  const earlier = opening();
  await voting(earlier);
  f.db.prepare('UPDATE board_activities SET closed_at = opened_at, results = ? WHERE id = ?').run(JSON.stringify({ responseCount: 2, withheld: true, entries: [] }), earlier.id);
  assert.deepEqual((await f.call(`${visitorPath}?session=${earlier.id}`, first)).data.closed,
    { id: earlier.id, name: 'Priorités', voters: 2, voteCount: null, withheld: true, entries: [] });

  const foreign = await f.visitor(await f.link(other, elsewhere, 'contribute'));
  assert.deepEqual((await f.call(`${visitorPath}?session=${session.id}`, foreign)).data, { active: null, closed: null }, 'un autre tableau n’en voit rien');
});

test('a read-only visitor and a visitor during a private round cannot vote', async t => {
  const f = await fixture(t);
  const owner = await f.account('Nour');
  const [readable, workshop] = await Promise.all([f.board(owner), f.board(owner)]);
  for (const board of [readable, workshop]) f.object(board, 'alpha');
  const voting = (board, body) => f.call(`/api/boards/${board}/voting`, { ...owner, method: 'POST', body });
  const reader = await f.visitor(await f.link(owner, readable, 'read'), false);
  const session = opening();
  await voting(readable, session);
  for (const scope of [undefined, 'a'.repeat(64)]) {
    assert.equal((await f.call(visitorPath, { ...reader, scope })).status, 401);
    assert.equal((await f.call(visitorPath, { ...reader, scope, method: 'POST', body: ballot(session.id, ['alpha']) })).status, 401);
  }

  const guest = await f.visitor(await f.link(owner, workshop, 'contribute'));
  const open = opening();
  await voting(workshop, open);
  // Le mode privé attend désormais la fin du vote. Une manche lancée avant cette règle arrête encore le visiteur.
  const round = await f.call(`/api/boards/${workshop}/private-workshop`, { ...owner, method: 'POST', body: { action: 'start', anonymous: true, allowOthersToClose: false } });
  assert.deepEqual([round.status, round.data.code], [409, 'private_voting_open']);
  f.db.prepare('INSERT INTO private_workshop_rounds VALUES (?, ?, ?, 1, 0, 0, ?)').run(randomUUID(), workshop, owner.account, new Date().toISOString());
  assert.equal((await f.call(visitorPath, { ...guest, method: 'POST', body: ballot(open.id, ['alpha']) })).data.code, 'visitor_private_workshop');
  await voting(workshop, { action: 'close', id: open.id });
  assert.equal((await voting(workshop, opening())).data.code, 'voting_private_round');
});

for (const [order, removals] of [['l’objet puis son étape', ['porte', 'etape']], ['l’étape puis l’objet qu’elle portait', ['etape', 'porte']]]) {
  test(`un vote clos avant le masquage ne rend pas le texte d’un objet masqué puis supprimé : ${order}`, async t => {
    const f = await fixture(t);
    const owner = await f.account('Nour');
    const board = await f.board(owner);
    const issued = await f.link(owner, board, 'contribute');
    const guest = await f.visitor(issued);
    f.object(board, 'etape', { w: 400, h: 400, text: 'Le nom du lauréat' });
    f.object(board, 'porte', { x: 20, y: 20, w: 100, h: 100, text: 'Son prénom' });
    f.object(board, 'connu', { x: 5_000, text: 'Budget' });
    const id = randomUUID();
    const vote = body => f.call(`/api/boards/${board}/voting`, { ...owner, method: 'POST', body });
    assert.equal((await vote({ action: 'start', id, name: 'Qui ?', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null })).status, 200);
    assert.equal((await vote({ action: 'vote', id, expectedVersion: 0, votes: ['etape', 'porte', 'connu'] })).status, 200);
    assert.equal((await vote({ action: 'close', id })).status, 200);
    f.db.prepare('INSERT INTO board_presentation_outlines (board_id, steps) VALUES (?, ?)').run(board, JSON.stringify([{ id: 'etape', generation: 1, hidden: true }]));
    for (const objectId of removals) await f.erase(owner, board, objectId);

    const { data } = await f.call(`/api/boards/${board}/voting/${id}`, owner);
    assert.deepEqual(data.session.entries.map(({ label }) => label).sort(), ['Budget', 'Contenu masqué', 'Contenu masqué']);
    assert.deepEqual(data.session.entries.map(({ count }) => count), [1, 1, 1], 'les voix restent');
    for (const path of ['', `?session=${id}`, '/history', `/${id}`]) {
      const read = await f.call(`${visitorPath}${path}`, guest);
      assert.equal(read.status, 200, path);
      assert.doesNotMatch(JSON.stringify(read.data), /lauréat|prénom|Budget/u, path);
    }
  });
}
