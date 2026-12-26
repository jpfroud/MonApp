import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createBoardClassification } from '../../server/board-classification.mjs';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const pathOf = board => `/api/boards/${board.id}`;
const copiesOf = board => `${pathOf(board)}/synced-copies`;
const note = text => ({ id: randomUUID(), type: 'sticky', x: 24, y: 48, w: 180, h: 96, text });
const level = (id, name, color, restrictReplication = false) => ({ id, name, color, description: '', guidelineUrl: null, restrictReplication });
const ordinaryLevel = level('ordinaire', 'Ordinaire', 'neutral');
const restrictedLevel = level('reserve', 'Réservé', 'amber', true);
const promotedLevel = level('promotion', 'Niveau supérieur', 'violet');

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: false, staticDir: null });
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(live => live.close())); }
    finally {
      try { await app.close(); }
      finally { await database.close(); }
    }
  });

  async function call(actor, path, { method = 'GET', status = 200, body, tag, compact = false } = {}) {
    const response = await fetch(app.url + path, {
      method, signal: AbortSignal.timeout(5_000),
      headers: {
        Cookie: actor.cookie, 'X-Canevif-Account': actor.id,
        ...(method !== 'GET' && { Origin: app.url }), ...(body !== undefined && { 'Content-Type': 'application/json' }),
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

  async function writer(actor, board) {
    const live = connectBoard(app.url, board.id, actor.cookie);
    sockets.push(live);
    await live.open;
    const { draftScope } = await live.next(event => event.type === 'snapshot');
    assert.ok(draftScope);
    return async fields => {
      const op = { ...fields, id: randomUUID() };
      live.send({ type: 'op', op, draftScope });
      const committed = await live.next(event => event.op?.id === op.id || event.opId === op.id);
      assert.equal(committed.type, 'op', committed.code);
    };
  }

  async function assign(actor, board, labelId) {
    const path = pathOf(board);
    const { data: { classification } } = await call(actor, `${path}/classification`);
    const { data: { draftScope } } = await call(actor, path);
    const { data } = await call(actor, `${path}/classification`, { method: 'PUT', body: {
      expectedVersion: classification.version, catalogVersion: classification.catalogVersion, draftScope, labelId,
    } });
    assert.equal(data.classification.labelId, labelId);
    return data.classification;
  }

  function promote(source, organization, manual) {
    // Use the same domain transaction as the scheduler without waiting for a scan in this ACL test.
    const db = new DatabaseSync(database.path);
    try {
      const classifications = createBoardClassification(db);
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = classifications.applyAutomatic(source.id, organization.id, {
          catalogVersion: manual.catalogVersion, classificationVersion: manual.version, suggestedId: promotedLevel.id,
        });
        assert.equal(result.changed, true);
        assert.equal(result.label.restrictReplication, true);
        db.exec('COMMIT');
      } finally {
        if (db.isTransaction) db.exec('ROLLBACK');
      }
    } finally { db.close(); }
  }

  return { call, writer, assign, promote, actor: name => account(app.url, name) };
}

function compactBody(sources, visible) {
  const materials = [];
  const copies = sources.map(({ board, object, id }, index) => {
    if (!visible.includes(index)) return { id };
    const material = materials.length;
    materials.push({ source: { boardId: board.id, objectId: object.id }, content: { type: 'sticky', text: object.text } });
    return { id, material };
  });
  return { copies, materials };
}

test('one compact projection independently enforces current ownership, access, classification floors and source generations', { timeout: 24_000 }, async t => {
  const f = await fixture(t);
  const [admin, member] = await Promise.all([f.actor('Responsable organisation'), f.actor('Membre aux droits mixtes')]);
  const { data: { organization } } = await f.call(admin, '/api/organizations', {
    method: 'POST', status: 201, body: { name: 'Organisation de recette ACL groupée' },
  });
  const org = `/api/organizations/${organization.id}`;
  const { data: { token } } = await f.call(admin, `${org}/invites`, { method: 'POST', status: 201 });
  await f.call(member, '/api/organization-invites/redeem', { method: 'POST', body: { token } });
  const { data: { space } } = await f.call(admin, `${org}/spaces`, {
    method: 'POST', status: 201, body: { name: 'Espace des sources' },
  });
  const catalog = { labels: [ordinaryLevel, restrictedLevel, promotedLevel], defaultId: ordinaryLevel.id };
  const { data: { state: draft } } = await f.call(admin, `${org}/classification`, {
    method: 'PUT', body: { expectedVersion: 0, catalog },
  });
  await f.call(admin, `${org}/classification/publish`, { method: 'POST', body: { expectedVersion: draft.version } });

  async function create(name) {
    const { data: { board } } = await f.call(admin, '/api/boards', { method: 'POST', status: 201, body: { name, spaceId: space.id } });
    // Direct access only, so the ordinary source can be revoked without affecting the target.
    await f.call(admin, `${pathOf(board)}/share`, { method: 'POST', body: { email: member.email, role: 'viewer' } });
    return board;
  }

  const target = await create('Destination des copies liées');
  const { data: { draftScope } } = await f.call(admin, pathOf(target));
  const sources = [];
  for (const name of ['Source remise au membre', 'Source ordinaire', 'Source protégée par son plancher', 'Source archivée', 'Source remplacée']) {
    const board = await create(name);
    const write = await f.writer(admin, board);
    const object = note(`Texte de recette • ${name}`);
    await write({ kind: 'create', object });
    const { data: { copyId } } = await f.call(admin, copiesOf(target), { method: 'POST', status: 201, body: {
      id: randomUUID(), sourceBoardId: board.id, sourceObjectId: object.id, draftScope, x: 200 + sources.length * 220, y: 300,
    } });
    sources.push({ board, object, id: copyId, write });
  }
  const [owned, ordinary, floor, archived, replaced] = sources;
  await f.assign(admin, owned.board, restrictedLevel.id);
  await f.call(admin, `${pathOf(owned.board)}/ownership`, { method: 'POST', body: { userId: member.id } });
  const { data: { board: restrictedOwned } } = await f.call(member, pathOf(owned.board));
  assert.equal(restrictedOwned.role, 'owner');
  assert.equal(restrictedOwned.classification.restrictReplication, true);
  assert.equal((await f.call(member, pathOf(ordinary.board))).data.board.role, 'viewer');
  assert.equal((await f.call(admin, pathOf(owned.board))).data.board.role, 'editor');

  const project = options => f.call(member, copiesOf(target), { compact: true, ...options });
  async function visible(indices, tag) {
    const response = await project({ tag });
    assert.match(response.tag, /^"linked-[a-f0-9]{64}"$/u);
    if (tag) assert.notEqual(response.tag, tag);
    assert.deepEqual(response.data, compactBody(sources, indices));
    return response.tag;
  }
  async function unchanged(tag) {
    const response = await project({ tag, status: 304 });
    assert.equal(response.raw, '');
    assert.equal(response.tag, tag);
  }

  let tag = await visible([0, 1, 2, 3, 4]);
  const manual = await f.assign(admin, floor.board, restrictedLevel.id);
  tag = await visible([0, 1, 3, 4], tag);
  const adminProjection = await f.call(admin, copiesOf(target), { compact: true });
  assert.deepEqual(adminProjection.data, compactBody(sources, [1, 2, 3, 4]));
  f.promote(floor.board, organization, manual);
  const { data: { classification } } = await f.call(member, `${pathOf(floor.board)}/classification`);
  const { data: { board: readableFloor } } = await f.call(member, pathOf(floor.board));
  assert.equal(classification.labelId, promotedLevel.id);
  assert.notEqual(classification.labels.find(label => label.id === promotedLevel.id).restrictReplication, true);
  assert.equal(readableFloor.role, 'viewer');
  assert.equal(readableFloor.classification.restrictReplication, true);
  await unchanged(tag);
  assert.equal(await visible([0, 1, 3, 4]), tag);
  await floor.write({ kind: 'update', objectId: floor.object.id, patch: { text: 'Modification toujours hors projection' } });
  await unchanged(tag);

  await f.call(admin, pathOf(archived.board), { method: 'DELETE' });
  assert.equal((await f.call(member, pathOf(archived.board), { status: 404 })).data.code, 'board_not_found');
  tag = await visible([0, 1, 4], tag);
  await replaced.write({ kind: 'delete', objectId: replaced.object.id });
  tag = await visible([0, 1], tag);
  await replaced.write({ kind: 'create', object: { ...replaced.object, text: 'Autre génération du même identifiant' } });
  assert.equal((await f.call(member, pathOf(replaced.board))).data.board.role, 'viewer');
  await unchanged(tag);

  await f.call(admin, `${pathOf(ordinary.board)}/share?email=${encodeURIComponent(member.email)}`, { method: 'DELETE' });
  assert.equal((await f.call(member, pathOf(ordinary.board), { status: 404 })).data.code, 'board_not_found');
  assert.equal((await f.call(member, pathOf(target))).data.board.role, 'viewer');
  tag = await visible([0], tag);
  await ordinary.write({ kind: 'update', objectId: ordinary.object.id, patch: { text: 'Le retrait ne change pas le validateur neutre' } });
  await unchanged(tag);

  const ownerWrite = await f.writer(member, owned.board);
  owned.object.text = 'Le propriétaire conserve le contenu de sa source réservée';
  await ownerWrite({ kind: 'update', objectId: owned.object.id, patch: { text: owned.object.text } });
  tag = await visible([0], tag);
  await unchanged(tag);
});
