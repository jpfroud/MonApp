import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const pathOf = board => `/api/boards/${board.id}`;
const copiesOf = board => `${pathOf(board)}/synced-copies`;
const note = (text, id = randomUUID()) => ({ id, type: 'sticky', text, x: 40, y: 60, w: 180, h: 100 });
const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5R2LQAAAAASUVORK5CYII=';

async function fixture(t) {
  const database = await temporaryDatabase();
  const launch = () => startServer(database.path, { secureCookies: false, staticDir: null });
  const sockets = [];
  let service;
  async function stop() {
    try { await Promise.all(sockets.splice(0).map(live => live.close())); }
    finally { await service?.close(); service = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  service = await launch();

  async function call(actor, path, { method = 'GET', status = 200, body, compact, tag } = {}) {
    const response = await fetch(service.url + path, {
      method, signal: AbortSignal.timeout(5_000),
      headers: {
        Cookie: actor.cookie, 'X-Canevif-Account': actor.id,
        ...(method !== 'GET' && { Origin: service.url }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(compact && { 'X-Canevif-Projection': 'compact' }), ...(tag && { 'If-None-Match': tag }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const raw = await response.text();
    const data = raw ? JSON.parse(raw) : undefined;
    assert.equal(response.status, status, `${method} ${path} ${data?.code ?? ''}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return { data, raw, tag: response.headers.get('etag') };
  }

  async function create(owner, name, objects) {
    const { data } = await call(owner, objects ? '/api/boards/import' : '/api/boards', {
      method: 'POST', status: 201, body: { name, ...(objects && { objects }) },
    });
    return data.board;
  }

  async function writer(owner, board) {
    const live = connectBoard(service.url, board.id, owner.cookie);
    sockets.push(live);
    await live.open;
    const { draftScope } = await live.next(event => event.type === 'snapshot');
    assert.ok(draftScope);
    return async fields => {
      const op = { id: randomUUID(), ...fields };
      live.send({ type: 'op', op, draftScope });
      const event = await live.next(message => message.op?.id === op.id || message.opId === op.id);
      assert.equal(event.type, 'op', event.code);
      return event.revision;
    };
  }

  async function link(owner, target, source, original) {
    const { data: { draftScope } } = await call(owner, pathOf(target));
    const { data } = await call(owner, copiesOf(target), { method: 'POST', status: 201,
      body: { id: randomUUID(), sourceBoardId: source.id, sourceObjectId: original.id, draftScope, x: 330, y: 250 } });
    return data.copyId;
  }

  function withDatabase(action, readOnly) {
    const db = new DatabaseSync(database.path, { readOnly });
    try { return action(db); }
    finally { db.close(); }
  }

  return {
    call, create, writer, link,
    actor: name => account(service.url, name),
    share: (owner, board, reader) => call(owner, `${pathOf(board)}/share`, {
      method: 'POST', body: { email: reader.email, role: 'viewer' },
    }),
    inspect: action => withDatabase(action, true),
    async restart(mutate) {
      await stop();
      if (mutate) withDatabase(mutate, false);
      service = await launch();
    },
  };
}

function material(board, original) {
  const { type, text, fill, textColor } = original;
  return { source: { boardId: board.id, objectId: original.id }, content: { type, text, fill, textColor } };
}

function bodyFor(compact, ids, projection) {
  if (!compact) return { copies: ids.map(id => ({ id, ...projection })) };
  return {
    copies: ids.map(id => projection ? { id, material: 0 } : { id }),
    materials: projection ? [projection] : [],
  };
}

async function read(f, actor, board, expected, { compact = false, tag } = {}) {
  const result = await f.call(actor, copiesOf(board), { compact, tag });
  assert.match(result.tag, /^"linked-[a-f0-9]{64}"$/u);
  if (tag) assert.notEqual(result.tag, tag);
  assert.deepEqual(result.data, expected);
  return result.tag;
}

async function unchanged(f, actor, board, tag, compact = false) {
  const result = await f.call(actor, copiesOf(board), { compact, tag, status: 304 });
  assert.equal(result.tag, tag);
  assert.equal(result.raw, '');
}

function versions(db, board, original) {
  return db.prepare(`SELECT generation, revision FROM board_synced_copy_source_versions
    WHERE board_id = ? AND id = ? ORDER BY generation`).all(board.id, original.id)
    .map(row => ({ ...row }));
}

test('scalar copy validators ignore ordinary board writes and follow visible source fields in both variants', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const [owner, reader] = await Promise.all(['Propriétaire de recette', 'Lecteur de recette'].map(f.actor));
  const board = await f.create(owner, 'Éditions et original sur le même tableau');
  await f.share(owner, board, reader);
  const write = await f.writer(owner, board);
  const original = { ...note('Texte initial de la copie'), fill: '#fae3a0', textColor: '#172533' };
  const sourceGeneration = await write({ kind: 'create', object: original });
  const id = await f.link(owner, board, board, original);
  const modes = [false, true];
  const tags = [];
  for (const compact of modes) tags.push(await read(f, reader, board, bodyFor(compact, [id], material(board, original)), { compact }));

  const unrelated = note('Note indépendante');
  const image = { id: randomUUID(), type: 'image', x: 12, y: 20, w: 20, h: 20, url: pixel };
  await write({ kind: 'create', object: unrelated });
  await write({ kind: 'update', objectId: unrelated.id, patch: { text: 'Modification indépendante' } });
  await write({ kind: 'delete', objectId: unrelated.id });
  await write({ kind: 'create', object: image });
  await write({ kind: 'update', objectId: image.id, patch: { x: 173 } });
  await write({ kind: 'update', objectId: original.id, patch: { x: 920, y: -120, w: 218, h: 110, layer: 4 } });
  await write({ kind: 'update', objectId: original.id, patch: { tags: ['Signal de recette'] }, expectedTags: [] });
  await write({ kind: 'update', objectId: id, patch: { x: 412, y: 292 } });
  await write({ kind: 'update', objectId: original.id, patch: { text: original.text, fill: original.fill } });
  assert.deepEqual(f.inspect(db => versions(db, board, original)), [{ generation: sourceGeneration, revision: 1 }]);
  for (const [index, compact] of modes.entries()) await unchanged(f, reader, board, tags[index], compact);

  const edits = [{ text: 'Nouveau texte rendu' }, { fill: '#449faf', textColor: '#102f35' }];
  let revised = original;
  for (const patch of edits) {
    await write({ kind: 'update', objectId: original.id, patch });
    revised = { ...revised, ...patch };
    for (const [index, compact] of modes.entries()) {
      tags[index] = await read(f, reader, board, bodyFor(compact, [id], material(board, revised)), { compact, tag: tags[index] });
      await unchanged(f, reader, board, tags[index], compact);
    }
  }
  assert.deepEqual(f.inspect(db => versions(db, board, original)), [{ generation: sourceGeneration, revision: 3 }]);
  const laterTarget = await f.create(owner, 'Autre destination du même original');
  const otherId = await f.link(owner, laterTarget, board, original);
  await read(f, owner, laterTarget, bodyFor(true, [otherId], material(board, revised)), { compact: true });
  for (const [index, compact] of modes.entries()) await unchanged(f, reader, board, tags[index], compact);
  assert.deepEqual(f.inspect(db => versions(db, board, original)), [{ generation: sourceGeneration, revision: 3 }]);
});

test('startup backfills existing scalar links and preserves committed source epochs and reader isolation', { timeout: 22_000 }, async t => {
  const f = await fixture(t);
  const [owner, both, targetOnly] = await Promise.all(['Propriétaire', 'Lecteur autorisé', 'Lecteur de la destination'].map(f.actor));
  const original = { ...note('Origine synthétique importée', 'note-origine-importee'), fill: '#fac537', textColor: '#182931' };
  const source = await f.create(owner, 'Origine existante avant la migration', [original]);
  const target = await f.create(owner, 'Destination avec un lien existant');
  await f.share(owner, source, both);
  await f.share(owner, target, both);
  await f.share(owner, target, targetOnly);
  const ids = [await f.link(owner, target, source, original), await f.link(owner, target, source, original)];

  await f.restart(db => {
    const previous = versions(db, source, original);
    assert.equal(previous.length, 1);
    assert.ok(previous[0].generation < 0, 'Une origine issue d’un import a une génération négative.');
    db.exec(`
      DROP TRIGGER board_synced_copy_watch_source;
      DROP TRIGGER board_synced_copy_change_source;
      DROP TRIGGER board_synced_copy_retire_source;
      DROP TABLE board_synced_copy_source_versions;
      DROP TABLE board_synced_copy_migrations;
    `);
    const { count } = db.prepare('SELECT count(*) AS count FROM board_synced_copies WHERE board_id = ?').get(target.id);
    assert.equal(count, ids.length);
  });
  const afterMigration = f.inspect(db => versions(db, source, original));
  assert.deepEqual(afterMigration, [{ generation: -1, revision: 1 }]);

  const compact = true;
  const neutral = bodyFor(compact, ids);
  const hiddenTag = await read(f, targetOnly, target, neutral, { compact });
  const initial = await read(f, both, target, bodyFor(compact, ids, material(source, original)), { compact });
  const revised = { ...original, text: 'Origine modifiée après migration' };
  const write = await f.writer(owner, source);
  await write({ kind: 'update', objectId: original.id, patch: { text: revised.text } });
  const updated = await read(f, both, target, bodyFor(compact, ids, material(source, revised)), { compact, tag: initial });
  await unchanged(f, targetOnly, target, hiddenTag, compact);

  await f.restart(db => {
    const baseline = versions(db, source, original);
    assert.deepEqual(baseline, [{ generation: -1, revision: 2 }]);
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare("UPDATE board_objects SET payload = json_set(payload, '$.text', ?) WHERE board_id = ? AND id = ?")
        .run('Modification annulée dans la recette', source.id, original.id);
      assert.deepEqual(versions(db, source, original), [{ generation: -1, revision: 3 }]);
    } finally { db.exec('ROLLBACK'); }
    assert.deepEqual(versions(db, source, original), baseline);
  });
  assert.deepEqual(f.inspect(db => versions(db, source, original)), [{ generation: -1, revision: 2 }]);
  const current = await read(f, both, target, bodyFor(compact, ids, material(source, revised)), { compact, tag: updated });

  const resumed = await f.writer(owner, source);
  await resumed({ kind: 'delete', objectId: original.id });
  const gone = await read(f, both, target, neutral, { compact, tag: current });
  const replacement = { ...original, text: 'Nouvelle génération au même identifiant' };
  const replacementGeneration = await resumed({ kind: 'create', object: replacement });
  await unchanged(f, both, target, gone, compact);
  assert.deepEqual(f.inspect(db => versions(db, source, original)), []);

  const newTarget = await f.create(owner, 'Destination du nouvel original');
  const newCopy = await f.link(owner, newTarget, source, replacement);
  await read(f, owner, newTarget, bodyFor(compact, [newCopy], material(source, replacement)), { compact });
  await unchanged(f, both, target, gone, compact);
  assert.deepEqual(f.inspect(db => versions(db, source, original)), [{ generation: replacementGeneration, revision: 1 }]);
});
