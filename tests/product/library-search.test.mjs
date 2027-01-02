import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { copyBase } from '../support/copies.mjs';
import { createLibrarySearch, librarySearchSchema, matchExpression } from '../../server/library-search.mjs';
import { completeSearchForms } from '../../server/library-search-completion.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const sticky = (id, text) => ({ id, type: 'sticky', x: 10, y: 20, w: 100, h: 80, text });

async function fixture(t, path = ':memory:') {
  let app = await startServer(path);
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(peer => peer.close()));
    await app.close();
  });
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user?.cookie, method, body });
  return {
    call,
    account: (name) => account(app.url, name),
    search: (user, query) => call(user, '/api/search', 'POST', { query }),
    async board(user, name, objects = []) {
      const result = await call(user, '/api/boards/import', 'POST', { name, objects });
      assert.equal(result.status, 201);
      return `/api/boards/${result.data.board.id}`;
    },
    async socket(user, path) {
      const peer = connectBoard(app.url, path.split('/').at(-1), user.cookie);
      sockets.push(peer);
      await peer.open;
      await peer.next(frame => frame.type === 'snapshot');
      return peer;
    },
    get url() { return app.url; },
    async stop() { await app.close(); },
    async restart(nextPath) { app = await startServer(nextPath); },
  };
}

async function mutate(peer, body) {
  const op = { id: randomUUID(), ...body };
  peer.send({ type: 'op', op });
  await peer.next(frame => frame.type === 'op' && frame.op.id === op.id);
}

function deferredSearch(url, user, query) {
  const bytes = Buffer.from(JSON.stringify({ query }));
  const req = httpRequest(`${url}/api/search`, { method: 'POST', headers: {
    Cookie: user.cookie, Origin: url, 'Content-Type': 'application/json', 'Content-Length': bytes.length,
  } });
  const result = once(req, 'response').then(async ([response]) => {
    const body = [];
    for await (const part of response) body.push(part);
    return { status: response.statusCode, data: JSON.parse(Buffer.concat(body)), cache: response.headers['cache-control'] };
  });
  req.write(bytes.subarray(0, 4));
  return { result, finish: () => req.end(bytes.subarray(4)) };
}

test('search joins effective access before its cap and checks access after receiving a request body', async (t) => {
  const f = await fixture(t);
  const [owner, reader] = await Promise.all([f.account('Nina'), f.account('Alix')]);
  await f.board(owner, 'Réunion privée ancienne', [sticky('older-private', 'Réunion invisible')]);
  const path = await f.board(owner, 'Réunion atelier', [sticky('visible', 'Re\u0301union portuaire')]);
  const boardId = path.split('/').at(-1);
  await f.board(owner, 'Réunion privée intercalée', [sticky('interleaved-private', 'Réunion invisible')]);
  const org = await f.call(owner, '/api/organizations', 'POST', { name: 'Collectif de recette' });
  const orgPath = `/api/organizations/${org.data.organization.id}`;
  const space = await f.call(owner, `${orgPath}/spaces`, 'POST', { name: 'Dossiers' });
  const spacePath = `/api/spaces/${space.data.space.id}/members/${reader.id}`;
  const invite = await f.call(owner, `${orgPath}/invites`, 'POST');
  assert.equal((await f.call(reader, '/api/organization-invites/redeem', 'POST', { token: invite.data.token })).status, 200);
  assert.equal((await f.call(owner, spacePath, 'PUT', { role: 'viewer' })).status, 200);
  const inherited = await f.call(owner, '/api/boards', 'POST', { name: 'Réunion organisation', spaceId: space.data.space.id });
  const inheritedId = inherited.data.board.id;
  assert.equal((await f.call(owner, `${path}/share`, 'POST', { email: reader.email, role: 'viewer' })).status, 200);
  const comment = await f.call(owner, `${path}/comments`, 'POST', { text: 'Réunion à venir', objectId: 'visible' });
  await f.board(owner, 'Réunion confidentielle', Array.from({ length: 36 }, (_, index) => sticky(`other-${index}`, 'Réunion invisible')));
  assert.equal((await f.search(null, 'réunion')).status, 401);

  const { status, data } = await f.search(reader, 'REUNION');
  assert.equal(status, 200);
  assert.deepEqual(data.results.map(hit => hit.sourceId), [comment.data.comment.id, inheritedId, 'visible', boardId]);
  assert.ok(data.results.every(hit => Object.keys(hit).sort().join(',') === 'boardId,boardName,excerpt,kind,sourceId'));
  assert.equal((await f.search(owner, 'réunion')).data.results.length, 30);
  assert.deepEqual((await f.search(reader, 'réunion" OR "confidentielle*')).data.results, []);
  assert.deepEqual((await f.search(reader, '() !! **')).data.results, []);
  assert.equal((await f.search(reader, 'x'.repeat(81))).status, 400);
  assert.equal((await f.search(reader, 'a b c d e f g h i')).status, 400);

  const pending = deferredSearch(f.url, reader, 'réunion');
  try {
    assert.equal((await f.call(owner, spacePath, 'DELETE')).status, 200);
    assert.equal((await f.call(owner, `${path}/share?email=${encodeURIComponent(reader.email)}`, 'DELETE')).status, 200);
  } finally { pending.finish(); }
  const denied = await pending.result;
  assert.deepEqual(denied, { status: 200, data: { results: [] }, cache: 'no-store' });
});

test('a pinned library read rejects a different or repeated account and keeps unpinned callers', async t => {
  const f = await fixture(t);
  const [first, second] = await Promise.all([f.account('Compte Atlas A'), f.account('Compte Atlas B')]);
  async function seed(actor, suffix) {
    const org = await f.call(actor, '/api/organizations', 'POST', { name: 'Équipe de recette ' + suffix });
    assert.equal(org.status, 201);
    const organization = org.data.organization.id;
    const space = await f.call(actor, '/api/organizations/' + organization + '/spaces', 'POST', { name: 'Espace ' + suffix });
    assert.equal(space.status, 201);
    const board = await f.call(actor, '/api/boards', 'POST', { name: 'Atlas de recette ' + suffix, spaceId: space.data.space.id });
    assert.equal(board.status, 201);
    return { organizations: organization, boards: board.data.board.id, results: board.data.board.id };
  }
  await seed(first, 'A');
  const expected = await seed(second, 'B');

  async function aggregate(path, method, body, pins) {
    const bytes = body === undefined ? undefined : JSON.stringify(body);
    const req = httpRequest(f.url + path, { method, signal: AbortSignal.timeout(5000), headers: {
      Cookie: second.cookie, Origin: f.url,
      ...(pins !== undefined && { 'X-Canevif-Account': pins }),
      ...(bytes !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bytes) }),
    } });
    req.end(bytes);
    const [response] = await once(req, 'response');
    const parts = [];
    for await (const part of response) parts.push(part);
    assert.equal(response.headers['cache-control'], 'no-store');
    return { status: response.statusCode, data: JSON.parse(Buffer.concat(parts)) };
  }

  for (const [path, key, method, body] of [
    ['/api/organizations', 'organizations', 'GET'],
    ['/api/boards', 'boards', 'GET'],
    ['/api/search', 'results', 'POST', { query: 'Atlas' }],
  ]) {
    for (const pins of [undefined, second.id]) {
      const result = await aggregate(path, method, body, pins);
      assert.equal(result.status, 200);
      assert.deepEqual(result.data[key].map(item => item.boardId ?? item.id), [expected[key]]);
    }
    for (const pins of [first.id, '', [second.id, second.id], second.id + ', ' + second.id]) {
      const result = await aggregate(path, method, body, pins);
      assert.equal(result.status, 403);
      assert.deepEqual(Object.keys(result.data).sort(), ['code', 'message']);
      assert.equal(result.data.code, 'library_account_changed');
    }
  }
});

test('search follows shared text mutations and inserts note content only on workshop reveal', async (t) => {
  const f = await fixture(t);
  const owner = await f.account('Amin');
  const path = await f.board(owner, 'Orchidée', [sticky('drawing', 'Pivoine'), { ...sticky('table', 'canevif/table\n[["Phi", "Marmotte"]]'), type: 'table' }]);
  const results = async (query) => {
    const response = await f.search(owner, query);
    assert.equal(response.status, 200);
    return response.data.results;
  };
  const comment = (await f.call(owner, `${path}/comments`, 'POST', { text: 'Papyrus', objectId: 'drawing' })).data.comment;
  const commentPath = `${path}/comments/${comment.id}`;
  assert.equal((await results('marmo'))[0].excerpt, 'Phi Marmotte');
  assert.equal((await results('papyrus'))[0].sourceId, comment.id);
  assert.equal((await f.call(owner, commentPath, 'PATCH', { text: 'Poupée', expectedVersion: 0 })).status, 200);
  assert.deepEqual(await results('papyrus'), []);
  assert.equal((await results('poupee'))[0].kind, 'comment');
  assert.equal((await f.call(owner, `${commentPath}?expectedVersion=1`, 'DELETE')).status, 200);
  assert.deepEqual(await results('poupee'), []);
  assert.equal((await f.call(owner, path, 'PATCH', { name: 'Tilleul' })).status, 200);
  assert.deepEqual(await results('orchidee'), []);
  assert.equal((await results('tilleul'))[0].kind, 'board');

  const peer = await f.socket(owner, path);
  await mutate(peer, { kind: 'update', objectId: 'drawing', patch: { x: 600 } });
  assert.equal((await results('pivoine'))[0].sourceId, 'drawing');
  await mutate(peer, { kind: 'update', objectId: 'drawing', patch: { text: 'Ancolie' } });
  assert.deepEqual(await results('pivoine'), []);
  assert.equal((await results('ancolie'))[0].sourceId, 'drawing');
  await mutate(peer, { kind: 'delete', objectId: 'drawing' });
  assert.deepEqual(await results('ancolie'), []);

  const workshop = (body) => f.call(owner, `${path}/private-workshop`, 'POST', body);
  const round = await workshop({ action: 'start', anonymous: true, allowOthersToClose: false });
  const roundId = round.data.round.id;
  assert.equal((await workshop({ action: 'save-note', roundId, noteId: 'private-note', text: 'Quartz', x: 30, y: 80 })).status, 200);
  assert.deepEqual(await results('quartz'), []);
  assert.equal((await workshop({ action: 'close', roundId })).status, 200);
  const hits = await results('quartz');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, 'object');
  assert.notEqual(hits[0].sourceId, 'private-note');
  await peer.close();
  assert.equal((await f.call(owner, path, 'DELETE')).status, 200);
  assert.deepEqual(await results('quartz'), []);
});

test('an existing database backfills visible rows and SQLite backup keeps the derived search consistent', async (t) => {
  const database = await temporaryDatabase();
  const backup = await temporaryDatabase();
  const f = await fixture(t, database.path);
  t.after(async () => { await database.close(); await backup.close(); });
  const owner = await f.account('Lou');
  const path = await f.board(owner, 'Zoé', [sticky('old-note', 'Écureuil')]);
  const archive = await f.board(owner, 'Ancien terrier', [sticky('old-archived', 'Chrysalide')]);
  assert.equal((await f.call(owner, archive, 'DELETE')).status, 200);
  const comment = await f.call(owner, `${path}/comments`, 'POST', { text: 'Étang' });
  assert.equal(comment.status, 201);
  await f.stop();

  const documents = db => db.prepare('SELECT * FROM library_search_documents ORDER BY document_id').all();
  const withoutIndex = new DatabaseSync(database.path);
  let existingDocuments;
  try {
    existingDocuments = documents(withoutIndex);
    withoutIndex.exec('DROP INDEX library_search_documents_first_by_board');
  } finally { withoutIndex.close(); }

  await f.restart(database.path);
  assert.equal((await f.search(owner, 'ecureuil')).data.results[0].sourceId, 'old-note');
  await f.stop();
  const old = new DatabaseSync(database.path);
  try {
    assert.deepEqual(documents(old), existingDocuments);
    const columns = old.prepare("PRAGMA index_info('library_search_documents_first_by_board')").all();
    assert.deepEqual(columns.map(column => column.name), ['board_id', 'document_id']);
    old.exec('DROP TABLE library_search_fts; DROP TABLE library_search_documents; DROP TABLE library_search_state;');
  } finally { old.close(); }
  await f.restart(database.path);
  assert.equal((await f.search(owner, 'zoe')).data.results[0].kind, 'board');
  assert.equal((await f.search(owner, 'ecureuil')).data.results[0].sourceId, 'old-note');
  assert.equal((await f.search(owner, 'etang')).data.results[0].sourceId, comment.data.comment.id);
  assert.deepEqual((await f.search(owner, 'chrysalide')).data.results, []);

  const clone = await f.call(owner, `${path}/duplicate`, 'POST');
  const named = await f.call(owner, `${path}/versions`, 'POST', { name: 'Au printemps' });
  const restored = await f.call(owner, `${path}/versions/${named.data.version.id}`, 'POST');
  assert.equal(clone.status, 201);
  assert.equal(restored.status, 201);
  const result = (await f.search(owner, 'ecureuil')).data.results;
  assert.equal(result.length, 3);
  assert.equal(new Set(result.map(hit => hit.boardId)).size, 3);
  assert.ok(result.every(hit => hit.sourceId === 'old-note'));
  await copyBase(database.path, backup.path);
  await f.stop();
  await f.restart(backup.path);
  assert.deepEqual((await f.search(owner, 'ecureuil')).data.results, result);
  assert.deepEqual((await f.search(owner, 'chrysalide')).data.results, []);
});

test('an account exhausts its search window without limiting another account', async (t) => {
  const f = await fixture(t);
  const [first, second] = await Promise.all([f.account('Eli'), f.account('Camille')]);
  for (let index = 0; index < 20; index++) {
    assert.deepEqual((await f.search(first, 'fiction')).data, { results: [] });
  }
  const rejected = await f.search(first, 'fiction');
  assert.equal(rejected.status, 429);
  assert.equal(rejected.data.code, 'rate_limited');
  assert.deepEqual((await f.search(second, 'fiction')).data, { results: [] });
});

test('the per-board object index generation follows committed object writes and board lifecycle changes only', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE boards (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT '', archived INTEGER NOT NULL DEFAULT 0) STRICT;
    CREATE TABLE board_members (board_id TEXT, user_id TEXT, PRIMARY KEY (board_id, user_id)) STRICT;
    CREATE TABLE board_objects (board_id TEXT REFERENCES boards(id), id TEXT, payload TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (board_id, id)) STRICT;
    CREATE TABLE board_details (board_id TEXT PRIMARY KEY, description TEXT, status TEXT) STRICT;
    CREATE TABLE comments (id TEXT PRIMARY KEY, board_id TEXT REFERENCES boards(id), body TEXT NOT NULL) STRICT;
    CREATE TABLE comment_revisions (comment_id TEXT PRIMARY KEY, deleted_at TEXT) STRICT;
    ${librarySearchSchema}
    INSERT INTO boards (id, name) VALUES ('board-a', 'Titre de recette'), ('board-b', 'Second tableau');
  `);
  function transaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const library = createLibrarySearch(db, transaction);
  const row = db.prepare('SELECT version FROM library_search_object_generations WHERE board_id = ?');
  const insert = db.prepare('INSERT INTO board_objects (board_id, id, payload) VALUES (?, ?, ?)');
  const update = db.prepare('UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?');
  const hits = db.prepare(`SELECT COUNT(*) AS n FROM library_search_fts
    JOIN library_search_documents d ON d.document_id = library_search_fts.rowid
    WHERE library_search_fts MATCH ? AND d.board_id = 'board-a' AND d.kind = 'object'`);
  const generation = (boardId = 'board-a') => row.get(boardId)?.version ?? 0;
  const initial = sticky('legacy', 'Pervenche');
  const other = sticky('second', 'Mimosa');
  insert.run('board-a', initial.id, JSON.stringify(initial));
  insert.run('board-a', other.id, JSON.stringify(other));
  library.initialize();
  assert.equal(hits.get('Pervenche').n, 1);
  assert.equal(hits.get('Mimosa').n, 1);
  assert.equal(generation(), 0);

  library.setBoard('board-a', 'Titre révisé');
  library.setComment('board-a', 'comment', 'Commentaire révisé');
  library.setObject('board-a', sticky('empty', '  '));
  library.setObject('board-a', { ...sticky('unsupported', 'Texte ignoré'), type: 'image' });
  library.removeObject('board-a', 'empty');
  assert.equal(generation(), 0);

  const edited = { ...initial, text: 'Gentiane' };
  assert.throws(() => transaction(() => {
    update.run(JSON.stringify(edited), 'board-a', edited.id);
    library.setObject('board-a', edited);
    assert.equal(generation(), 1);
    assert.equal(hits.get('Gentiane').n, 1);
    throw new Error('Rollback fixture');
  }), /Rollback fixture/u);
  assert.equal(generation(), 0);
  assert.equal(hits.get('Pervenche').n, 1);
  assert.equal(hits.get('Gentiane').n, 0);

  transaction(() => {
    update.run(JSON.stringify(edited), 'board-a', edited.id);
    library.setObject('board-a', edited);
  });
  assert.equal(generation(), 1);
  assert.equal(hits.get('Gentiane').n, 1);
  library.removeObject('board-a', initial.id);
  assert.equal(generation(), 2);
  assert.equal(hits.get('Gentiane').n, 0);
  library.removeObject('board-a', initial.id);
  assert.equal(generation(), 2);

  db.exec('UPDATE library_search_state SET version = 5');
  library.initialize();
  assert.equal(hits.get('Gentiane').n, 1);
  assert.equal(hits.get('Mimosa').n, 1);
  assert.equal(generation(), 2);
  transaction(() => {
    db.exec("UPDATE boards SET archived = 1 WHERE id = 'board-a'");
    library.removeBoard('board-a');
  });
  assert.equal(generation(), 3);
  assert.equal(hits.get('Gentiane').n, 0);
  transaction(() => {
    db.exec("UPDATE boards SET archived = 0 WHERE id = 'board-a'");
    library.restoreBoard('board-a', 'Titre révisé');
  });
  assert.equal(generation(), 4);
  assert.equal(hits.get('Gentiane').n, 1);
  assert.equal(hits.get('Mimosa').n, 1);
  assert.equal(generation('board-b'), 0);
});

test('a ligature and its two letters find each other, in titles and contents', async t => {
  const f = await fixture(t);
  const owner = await f.account('Nina');
  await f.board(owner, 'Œuvre du cœur', [sticky('ligature', 'Nœud à défaire'), sticky('letters', 'Une soeur, un curriculum vitae')]);
  for (const query of ['coeur', 'CŒUR', 'oeuvre', 'œuvre du coeur']) assert.deepEqual((await f.search(owner, query)).data.results.map(({ kind }) => kind), ['board'], query);
  assert.equal((await f.search(owner, 'noeud défaire')).data.results[0].excerpt, 'Nœud à défaire');
  for (const query of ['sœur', 'vitæ', 'soeu']) assert.deepEqual((await f.search(owner, query)).data.results.map(({ sourceId }) => sourceId), ['letters'], query);
  assert.deepEqual((await f.search(owner, 'choeur')).data.results, []);
  // Chaque mot garde sa graphie : « ë » n’est pas une ligature, et un titre peut mêler les deux.
  await f.board(owner, 'Vœux de Noël');
  await f.board(owner, 'Œuvre et coeur mêlés');
  assert.equal((await f.search(owner, 'voeux noël')).data.results[0].boardName, 'Vœux de Noël');
  assert.equal((await f.search(owner, 'oeuvre cœur mêlés')).data.results[0].boardName, 'Œuvre et coeur mêlés');
});

test('the spellings of a ligature never make a search much longer than eight plain words', () => {
  const words = query => matchExpression(query.split(' ')).match(/"[^"]*"/gu).length;
  assert.equal(words('a b c d e f g h'), 8);
  for (const query of ['œoe œoe œoe œoe a b c d', 'œoe œoe œoe œoe œoe œoe œoe œoe', 'coeur soeur noeud oeuvre boeuf oeuf voeu choeur', 'œoeæae œoeæae']) assert.ok(words(query) <= 32, `${query} : ${words(query)}`);
  assert.equal(matchExpression(['cœur']), '"cœur"* OR "coeur"*');
});

test('words are found in every writing system, inside a sentence without spaces too', async t => {
  const f = await fixture(t);
  const owner = await f.account('Mei');
  const notes = { zh: '我们需要在下周一之前完成设计评审，并把会议记录发给所有人。', ja: '月曜日の午前十時に「全体会議」を開きます。PowerPointで発表', th: 'เราต้องทำการออกแบบผลิตภัณฑ์ใหม่',
    hi: 'हमें नए उत्पाद की समीक्षा पूरी करनी है', dal: 'दल की बैठक', ar: 'اجتماع مُحَمَّد يوم الاثنين', ko: '다음 주에 회의를 진행합니다', vi: 'Hẹn gặp ở Đà Nẵng', pl: 'Łódź, ulica Długa', dal2: 'दाल चावल', bus: 'バスに乗る', plan: '我们的项目需要会议和设计以及记录', shirt: 'เสื้อสีแดง' };
  await f.board(owner, '北京会议计划', Object.entries(notes).map(([id, text]) => sticky(id, text)));
  // Une personne ne cherche que vingt fois en dix secondes : les dernières recherches partent d’un autre compte.
  const other = await f.account('Ken');
  await f.board(other, 'Suite', Object.entries(notes).map(([id, text]) => sticky(id, text)));
  let asked = 0;
  const found = async query => (await f.search(asked++ < 15 ? owner : other, query)).data.results.map(({ kind, sourceId }) => kind === 'object' ? sourceId : kind).sort();
  for (const [query, ids] of [['会议记录', ['zh']], ['记录', ['plan', 'zh']], ['会议', ['board', 'plan', 'zh']], ['計画', []], ['会議', ['ja']], ['全体', ['ja']], ['powerpoint', ['ja']], ['発表', ['ja']],
    ['ออกแบบ', ['th']], ['समीक्षा', ['hi']], ['दिल', []], ['दल', ['dal']], ['दाल', ['dal2']], ['バス', ['bus']], ['ハス', []], ['เสื้อ', ['shirt']], ['เสือ', []], ['项目 会议 设计 记录', ['plan']], ['محمد', ['ar']], ['회의', ['ko']], ['da nang', ['vi']], ['Đà Nẵng', ['vi']], ['lodz dluga', ['pl']], ['ŁÓDŹ', ['pl']]]) {
    assert.deepEqual(await found(query), ids, query);
  }
  const long = `${'前言'.repeat(60)}重要结论${'附录'.repeat(60)}`;
  await f.board(owner, 'Long', [sticky('long', long)]);
  assert.match((await f.search(owner, '重要结论')).data.results[0].excerpt, /重要结论/u);
});

test('a text stored by an earlier version is still found as it was', () => {
  assert.match(matchExpression(['समीक्षा']), /"समीक्षा"\*/u);
  for (const [term, form] of [['会议记录', '"会议记录"*'], ['Đà', '"đa"'], ['cœur', '"cœur"*']]) assert.ok(matchExpression([term]).split(' OR ').includes(form), matchExpression([term]));
});

test('texts indexed by an earlier version get their new form in the background, in small steps that resume where they stopped', async t => {
  const database = await temporaryDatabase();
  t.after(() => database.close());
  const f = await fixture(t, database.path);
  const owner = await f.account('Mei');
  const texts = { zh: '请把会议记录发给所有人', fr: 'Préparer la réunion', vi: 'Hẹn gặp ở Đà Nẵng', table: 'Ordinary text' };
  const path = await f.board(owner, '北京会议计划', Object.entries(texts).map(([id, text]) => sticky(id, text)));
  const comment = await f.call(owner, `${path}/comments`, 'POST', { x: 1, y: 1, text: '附录重要结论在此' });
  assert.equal(comment.status, 201);
  const db = new DatabaseSync(database.path);
  try {
    const documents = db.prepare('SELECT document_id, kind, source_id FROM library_search_documents ORDER BY document_id').all();
    const body = db.prepare('SELECT body FROM library_search_fts WHERE rowid = ?');
    // Comme une version d’avant les rangeait.
    for (const { document_id: id, kind, source_id: source } of documents) {
      db.prepare('INSERT OR REPLACE INTO library_search_fts (rowid, body) VALUES (?, ?)').run(id, kind === 'board' ? '北京会议计划' : kind === 'comment' ? '附录重要结论在此' : texts[source]);
    }
    const found = async query => (await f.search(owner, query)).data.results.length;
    assert.deepEqual([await found('记录'), await found('da nang'), await found('重要结论'), await found('会议')], [0, 0, 0, 0]);

    const store = () => createLibrarySearch(db, work => { db.exec('BEGIN IMMEDIATE'); try { const result = work(); db.exec('COMMIT'); return result; } catch (error) { db.exec('ROLLBACK'); throw error; } });
    const reached = () => db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'library_search_forms:a'").get()?.seq;
    const first = store().completeForms(2, 'a');
    assert.deepEqual([first.done, first.read], [false, 2]);
    // Un autre pod, ou le même après un arrêt, reprend au rang écrit ; un texte écrit entre-temps garde sa dernière forme.
    const next = store();
    let steps = 0;
    while (!next.completeForms(2, 'a').done) assert.ok(++steps < 20);
    assert.equal(reached(), documents.at(-1).document_id);
    assert.deepEqual([await found('记录'), await found('da nang'), await found('重要结论'), await found('会议'), await found('réunion')], [1, 1, 1, 2, 1]);
    const plain = documents.find(({ source_id: id }) => id === 'table');
    assert.doesNotMatch(body.get(plain.document_id)?.body ?? '', /canevif/u, 'a text that needs nothing is left alone');
    assert.deepEqual(store().completeForms(50, 'a'), { done: true, read: 0, written: 0 });
    // Retour à la version d’avant, une note y change, puis nouvelle version : elle seule se complète, et l’ancien rang s’oublie.
    const edited = documents.find(({ source_id: id }) => id === 'zh');
    db.prepare('INSERT OR REPLACE INTO library_search_fts (rowid, body) VALUES (?, ?)').run(edited.document_id, texts.zh);
    assert.equal(await found('记录'), 0);
    const later = store();
    assert.deepEqual([later.completeForms(50, 'b'), later.completeForms(50, 'b').done], [{ done: false, read: documents.length, written: 1 }, true]);
    assert.equal(await found('记录'), 1);
    assert.equal(reached(), undefined);
  } finally { db.close(); }
});

test('the background steps wait for their turn, keep to their time and survive a busy database', async () => {
  const calls = [], reports = [];
  let turn = false, work = completeSearchForms(() => { calls.push('never'); return { done: true }; }, { delay: 1, pause: 1, tends: () => turn });
  await wait(30);
  assert.deepEqual(calls, []);
  work.stop();
  turn = true;
  const sizes = [];
  await new Promise(done => {
    work = completeSearchForms(size => { sizes.push(size); const end = performance.now() + (sizes.length === 3 ? 40 : 0); while (performance.now() < end); if (sizes.length < 5) return { done: false }; done(); return { done: true }; }, { delay: 0, pause: 1 });
  });
  await wait(30);
  assert.equal(sizes.length, 5, 'nothing more once everything is done');
  assert.ok(sizes[1] > sizes[0] && sizes[3] < sizes[2], sizes.join());
  work = completeSearchForms(() => { throw new Error('busy'); }, { delay: 0, report: error => reports.push(error.message) });
  await wait(30);
  work.stop();
  assert.deepEqual(reports, ['busy']);
});

test('false matches of the former index never hide the right text', async t => {
  const f = await fixture(t);
  const owner = await f.account('Ravi');
  await f.board(owner, 'Plan', [sticky('right', 'दो लोग'), ...Array.from({ length: 320 }, (_, index) => sticky(`wrong-${index}`, `दे ${index}`))]);
  assert.deepEqual((await f.search(owner, 'दो')).data.results.map(({ sourceId }) => sourceId), ['right']);
});

test('a server completes the index by itself, under the name of its own version', async t => {
  const database = await temporaryDatabase();
  t.after(() => database.close());
  // Le tableau existe avant que le service qui complète démarre.
  const before = await startServer(database.path);
  const owner = await account(before.url, 'Mei');
  const created = await request(before.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: '北京会议计划', objects: [sticky('zh', '请把会议记录发给所有人')] } });
  assert.equal(created.status, 201);
  await before.close();
  const app = await startServer(database.path, { searchFormsOptions: { delay: 0, pause: 1 } });
  const db = new DatabaseSync(database.path);
  try {
    const reached = () => db.prepare("SELECT name, seq FROM sqlite_sequence WHERE name LIKE 'library_search_forms:%'").all();
    for (let tries = 0; tries < 200 && !reached()[0]?.seq; tries += 1) await wait(50);
    assert.equal(reached().length, 1);
    assert.match(reached()[0].name, /^library_search_forms:(?:[\da-f]{16})?$/u);
    assert.equal(reached()[0].seq, db.prepare('SELECT MAX(document_id) AS last FROM library_search_documents').get().last);
  } finally { db.close(); await app.close(); }
});
