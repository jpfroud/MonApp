import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  const start = () => startServer(database.path, { staticDir: null, secureCookies: false });
  app = await start();
  const owner = await account(app.url, 'Propriétaire de recette');
  async function call(path, actor = owner, { method = 'GET', body, pin = actor?.id } = {}) {
    const headers = { ...(actor && { Cookie: actor.cookie }), ...(pin && { 'X-Canevif-Account': pin }) };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${app.url}${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(5_000),
    });
    const raw = await response.text();
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return { status: response.status, data: JSON.parse(raw), raw, length: response.headers.get('Content-Length') };
  }
  function inspect(work) {
    const db = new DatabaseSync(database.path);
    try { return work(db); } finally { db.close(); }
  }
  return {
    owner, call, inspect, url: () => app.url, actor: name => account(app.url, name),
    async restart() { await app.close(); app = undefined; app = await start(); },
  };
}

const frame = (text, x = 0) => ({ id: randomUUID(), type: 'frame', text, x, y: 0, w: 320, h: 240 });

test('publishing a version gives current members only a revocable replay without opening private version access', { timeout: 15_000 }, async t => {
  const { owner, call, inspect, actor, restart } = await fixture(t);
  const [reader, editor, outsider] = await Promise.all([actor('Lecteur'), actor('Éditrice'), actor('Compte extérieur')]);
  const [start, end, omitted] = [frame('Ouverture de la séance'), frame('Décision', 400), frame('Annexe', 800)];
  const objects = [start, end, omitted, { id: randomUUID(), type: 'card', text: 'Vérifier le résultat', x: 30, y: 30, w: 190, h: 120 }];
  const imported = await call('/api/boards/import', owner, { method: 'POST', body: {
    name: 'Parcours de recette', objects, background: 'night',
    presentationSequence: [{ id: end.id, omitted: false }, { id: omitted.id, omitted: true }, { id: start.id, omitted: false }],
  } });
  assert.equal(imported.status, 201);
  const { id: boardId } = imported.data.board;
  const board = `/api/boards/${boardId}`;
  const versions = `${board}/versions`;
  const replays = `${board}/replays`;
  const replayPath = id => `${replays}/${id}`;
  const grant = (member, role) => call(`${board}/share`, owner, { method: 'POST', body: { email: member.email, role } });
  assert.equal((await grant(reader, 'viewer')).status, 200);
  assert.equal((await grant(editor, 'editor')).status, 200);

  const notePath = `${board}/presenter-notes/${start.id}`;
  const privateText = 'Note personnelle de présentation';
  const note = await call(notePath);
  assert.equal(note.status, 200);
  assert.equal((await call(notePath, owner, { method: 'PUT', body: {
    text: privateText, expectedVersion: note.data.note.version, frameRevision: note.data.note.frameRevision,
  } })).status, 200);

  const captured = await call(versions, owner, { method: 'POST', body: { name: 'Synthèse de la réunion' } });
  assert.equal(captured.status, 201);
  const { version } = captured.data;
  const detail = `${versions}/${version.id}`;
  inspect(db => {
    // A legacy row may still contain an account assignment. The replay output must discard it.
    const row = db.prepare('SELECT snapshot FROM board_versions WHERE id = ?').get(version.id);
    const old = JSON.parse(row.snapshot);
    old.find(object => object.type === 'card').cardAssigneeId = reader.id;
    const snapshot = JSON.stringify(old);
    db.prepare('UPDATE board_versions SET snapshot = ?, byte_count = ? WHERE id = ?')
      .run(snapshot, Buffer.byteLength(snapshot), version.id);
  });
  const original = (await call(detail)).data;
  const { timelineMilestones, ...publicRecording } = original;
  assert.deepEqual(timelineMilestones, []);
  assert.deepEqual(original.presentation, { frameIds: [end.id, start.id], background: 'night' });
  assert.equal((await call(detail, reader)).status, 403);
  assert.deepEqual((await call(replays, reader)).data, { replays: [] });
  assert.equal((await call(replayPath(version.id), reader)).status, 404);
  assert.equal((await call(replays, outsider)).status, 404);
  assert.equal((await call(replays, null)).status, 401);
  const unpinned = await call(replays, reader, { pin: null });
  assert.equal(unpinned.status, 403);
  assert.equal(unpinned.data.code, 'replay_account_changed');
  assert.equal((await call(replays, reader, { pin: owner.id })).status, 403);

  const { data: current } = await call(board);
  assert.equal((await call(`${board}/appearance`, owner, { method: 'PATCH', body: {
    background: 'mint', draftScope: current.draftScope,
  } })).status, 200);
  const publish = (publisher = owner, path = replays) => call(path, publisher, { method: 'POST', body: { versionId: version.id } });
  for (const member of [reader, editor]) assert.equal((await publish(member)).status, 403);
  assert.equal((await publish(outsider)).status, 404);
  const unrelated = await call('/api/boards', owner, { method: 'POST', body: { name: 'Tableau distinct' } });
  assert.equal(unrelated.status, 201);
  const otherReplays = `/api/boards/${unrelated.data.board.id}/replays`;
  assert.equal((await publish(owner, otherReplays)).status, 404);

  const pair = await Promise.all([publish(), publish()]);
  assert.deepEqual(pair.map(result => result.status).sort(), [200, 201]);
  const release = pair.find(result => result.status === 201).data;
  const { replay } = release;
  assert.deepEqual(pair.find(result => result.status === 200).data, { replay, created: false });
  assert.equal(release.created, true);
  assert.equal(replay.versionId, version.id);
  assert.equal(replay.name, version.name);
  assert.equal(replay.frameCount, 2);
  assert.ok(Number.isFinite(Date.parse(replay.createdAt)));
  assert.deepEqual((await call(replays, reader)).data, { replays: [replay] });

  const replayUrl = replayPath(replay.id);
  const meta = `${replayUrl}?metadata=1`;
  assert.deepEqual((await call(meta, reader)).data, { replay });
  assert.equal((await call(`${meta}&metadata=1`, reader)).status, 400);
  const full = await call(replayUrl, reader);
  assert.equal(full.status, 200);
  assert.equal(Number(full.length), Buffer.byteLength(full.raw));
  assert.deepEqual(full.data, { replay, ...publicRecording });
  assert.equal(full.raw.includes(privateText) || full.raw.includes('cardAssigneeId'), false);
  assert.equal((await call(replayUrl, editor)).raw, full.raw);
  assert.equal((await call(`${otherReplays}/${replay.id}`, owner)).status, 404);
  assert.equal((await call(replayUrl, outsider)).status, 404);
  assert.equal((await call(detail, editor)).status, 403);
  assert.equal((await call(replayUrl, editor, { method: 'DELETE' })).status, 403);

  assert.equal((await call(`${board}/share?email=${encodeURIComponent(reader.email)}`, owner, { method: 'DELETE' })).status, 200);
  assert.equal((await call(replayUrl, reader)).status, 404);
  assert.equal((await call(meta, reader)).status, 404);
  assert.equal((await call(replayUrl, editor)).raw, full.raw);
  await restart();
  assert.equal((await call(replayUrl, editor)).raw, full.raw);
  for (let attempt = 0; attempt < 2; attempt++) {
    const removed = await call(replayUrl, owner, { method: 'DELETE' });
    assert.equal(removed.status, 200);
    assert.deepEqual(removed.data, { ok: true });
  }
  assert.equal((await call(replayUrl, editor)).status, 404);
  assert.equal((await call(meta, editor)).status, 404);
  assert.deepEqual((await call(replays, editor)).data, { replays: [] });
  assert.deepEqual((await call(detail)).data, original);

  const publishedAgain = await publish();
  assert.equal(publishedAgain.status, 201);
  const next = publishedAgain.data.replay;
  assert.notEqual(next.id, replay.id);
  assert.equal((await call(replayUrl)).status, 404);
  assert.deepEqual((await call(replayPath(next.id))).data, { replay: next, ...publicRecording });
  const countReplays = db => db.prepare('SELECT count(*) AS count FROM board_version_replays WHERE board_id = ?').get(boardId).count;
  inspect(db => {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE boards SET archived = 1 WHERE id = ?').run(boardId);
      assert.equal(countReplays(db), 0, 'The database trigger also covers an archive write from a previous runtime.');
    } finally { db.exec('ROLLBACK'); }
    assert.equal(countReplays(db), 1);
  });
  assert.equal((await call(board, owner, { method: 'DELETE' })).status, 200);
  assert.equal((await call(replayPath(next.id))).status, 404);
  assert.equal(inspect(countReplays), 0);
  assert.equal((await call(`${board}/restore`, owner, { method: 'POST' })).status, 200);
  assert.deepEqual((await call(replays)).data, { replays: [] });
  assert.equal((await call(replayPath(next.id))).status, 404);
  assert.deepEqual((await call(detail)).data, original);
  assert.equal((await call(board)).data.revision, version.revision);
  assert.deepEqual(inspect(db => db.prepare('PRAGMA foreign_key_check').all()), []);
});

test('organization audit records one publication and one withdrawal without storing replay content', { timeout: 12_000 }, async t => {
  const { owner, call, url } = await fixture(t);
  const org = await call('/api/organizations', owner, { method: 'POST', body: { name: 'Organisation de recette' } });
  assert.equal(org.status, 201);
  const orgPath = `/api/organizations/${org.data.organization.id}`;
  const space = await call(`${orgPath}/spaces`, owner, { method: 'POST', body: { name: 'Espace de recette' } });
  assert.equal(space.status, 201);
  const spaceId = space.data.space.id;
  const created = await call('/api/boards', owner, { method: 'POST', body: { name: 'Restitution de recette', spaceId } });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const board = `/api/boards/${boardId}`;
  const title = 'Contenu du tableau confidentiel';
  const connection = connectBoard(url(), boardId, owner.cookie);
  try {
    await connection.open;
    await connection.next(message => message.type === 'snapshot');
    const operation = { id: randomUUID(), kind: 'create', object: frame(title) };
    connection.send({ type: 'op', op: operation });
    await connection.next(message => message.type === 'op' && message.op.id === operation.id);
  } finally { await connection.close(); }

  const name = 'Nom de version confidentiel';
  const saved = await call(`${board}/versions`, owner, { method: 'POST', body: { name } });
  assert.equal(saved.status, 201);
  const replays = `${board}/replays`;
  const command = { method: 'POST', body: { versionId: saved.data.version.id } };
  const published = await call(replays, owner, command);
  assert.equal(published.status, 201);
  assert.equal((await call(replays, owner, command)).status, 200);
  const replayUrl = `${replays}/${published.data.replay.id}`;
  assert.equal((await call(replayUrl, owner, { method: 'DELETE' })).status, 200);
  assert.equal((await call(replayUrl, owner, { method: 'DELETE' })).status, 200);

  const audit = await call(`${orgPath}/audit`);
  assert.equal(audit.status, 200);
  const replayEvents = audit.data.events.filter(event => event.type.startsWith('board.replay.'));
  assert.deepEqual(replayEvents.map(event => event.type).sort(), ['board.replay.published', 'board.replay.revoked']);
  assert.ok(replayEvents.every(event => event.actorId === owner.id && event.boardId === boardId && event.spaceId === spaceId));
  for (const privateValue of [title, name, published.data.replay.id, saved.data.version.id]) assert.equal(audit.raw.includes(privateValue), false);
});
