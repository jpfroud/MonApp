import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { createBoardVersionCaptureExecutor, createBoardVersionReader } from '../../server/board-version-capture.mjs';
import { createCanevifServer } from '../../server/index.mjs';
import { createStore } from '../../server/store.mjs';
import { request, startServer, temporaryDatabase } from './support.mjs';

const frame = (text, x) => ({ id: randomUUID(), type: 'frame', text, x, y: 0, w: 300, h: 220 });
const rank = ({ id }, omitted = false) => ({ id, omitted });
const milestone = { id: randomUUID(), title: 'Jalon d’origine · été', date: '2028-02-29', color: 'violet' };
const hasCode = code => error => error.code === code;

async function fixture(t) {
  const database = await temporaryDatabase();
  const store = createStore(database.path);
  t.after(async () => { try { store.close(); } finally { await database.close(); } });
  function user(name) {
    const account = store.createUser(name, `${randomUUID()}@example.test`, 'inutilisable-fixture');
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    store.replaceSession(null, tokenHash, account.id, Date.now(), Date.now() + 60_000);
    return { ...account, tokenHash, cookie: `canevif_session=${token}` };
  }
  const owner = user('Propriétaire en cours de capture');
  function create(objects = [], options) {
    const { id } = store.importBoard(owner.id, 'Tableau à capturer', objects, options);
    return id;
  }
  function prepare(id) { return store.versions.prepareNamedCapture(id, owner.id, owner.tokenHash); }
  function commit(id, anchor, capture, name = 'Capture de recette') {
    return store.versions.saveNamedCapture(id, owner.id, owner.tokenHash, name, anchor, capture);
  }
  return { database, store, user, owner, create, prepare, commit };
}

test('named capture reads the scene and sidecars from one WAL snapshot and preserves a newer auto job', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const [first, second] = [frame('Ouverture', 0), frame('Clôture', 440)];
  const id = f.create([first, second], { presentationSequence: [rank(second), rank(first)], background: 'night', timelineMilestones: [milestone] });
  const { anchor, byteBudget } = f.prepare(id);
  const reader = new DatabaseSync(f.database.path, { readOnly: true });
  let capture;
  try {
    const read = createBoardVersionReader(reader);
    reader.exec('BEGIN DEFERRED');
    assert.equal(reader.prepare('SELECT revision FROM boards WHERE id = ?').get(id).revision, 0);
    assert.equal(f.store.applyOperation(id, f.owner.id, {
      id: randomUUID(), kind: 'update', objectId: first.id, patch: { x: 75 },
    }, anchor.draftScope).revision, 1);
    f.store.boardAppearance.update(id, f.owner.id, { draftScope: anchor.draftScope, background: 'mint' });
    const sequence = f.store.presentationSequences.read(id, f.owner.id);
    f.store.presentationSequences.set(id, f.owner.id, { draftScope: anchor.draftScope, expectedVersion: sequence.version,
      frames: [rank(first), rank(second, true)] });
    f.store.timelineMilestones.update(id, f.owner.id, { draftScope: anchor.draftScope, expectedVersion: 1, milestones: [] });
    capture = read(id, anchor, byteBudget);
    reader.exec('COMMIT');
  } finally { reader.close(); }

  const version = f.commit(id, anchor, capture);
  assert.equal(version.revision, 0);
  assert.deepEqual(f.store.versions.preview(id, f.owner.id, version.id), { version, objects: [first, second],
    presentation: { frameIds: [second.id, first.id], background: 'night' }, timelineMilestones: [milestone] });
  assert.equal(f.store.versions.nextAutomatic(Date.now() + 3_601_000), id);

  const executor = createBoardVersionCaptureExecutor(f.database.path);
  try {
    const latest = await executor.capture(id, anchor, { byteBudget });
    const latestVersion = f.commit(id, anchor, latest);
    assert.equal(latestVersion.revision, 1);
    assert.deepEqual(f.store.versions.preview(id, f.owner.id, latestVersion.id), { version: latestVersion,
      objects: [{ ...first, x: 75 }, second], presentation: { frameIds: [first.id], background: 'mint' }, timelineMilestones: [] });
    assert.equal(f.store.versions.nextAutomatic(Date.now() + 3_601_000), undefined);
    const restored = f.store.versions.restore(id, f.owner.id, version.id);
    assert.deepEqual(f.store.snapshot(restored.id, f.owner.id).objects, [first, second]);
    assert.deepEqual(f.store.timelineMilestones.read(restored.id, f.owner.id).milestones, [milestone]);
  } finally { await executor.close(); }
});

test('a delayed named capture routes a shape format by the frozen scene after the live shape is removed', async t => {
  const f = await fixture(t);
  const shape = { id: randomUUID(), type: 'ellipse', text: 'Repère', x: 0, y: 0, w: 70, h: 40 };
  const textFormats = [{ objectId: shape.id, format: { version: 1, label: { basis: shape.text,
    runs: [{ start: 0, end: 6, bold: true }] } } }];
  const { id } = f.store.importBoard(f.owner.id, 'Capture de forme', [shape], { shapeLabels: true, textFormats }, undefined,
    { kind: 'member', accountId: f.owner.id, accountPins: [f.owner.id], sessionHash: f.owner.tokenHash });
  const { anchor, byteBudget } = f.prepare(id);
  const executor = createBoardVersionCaptureExecutor(f.database.path);
  try {
    const capture = await executor.capture(id, anchor, { byteBudget });
    const deleted = f.store.applyOperation(id, f.owner.id, { id: randomUUID(), kind: 'delete', objectId: shape.id }, anchor.draftScope);
    assert.ok(deleted.revision > capture.revision);
    const version = f.commit(id, anchor, capture);
    const preview = f.store.versions.preview(id, f.owner.id, version.id, undefined, { textFormats: true, shapeLabels: true });
    assert.deepEqual(preview.objects, [shape]);
    assert.deepEqual(preview.textFormats, textFormats);
    const db = new DatabaseSync(f.database.path, { readOnly: true });
    try {
      assert.equal(db.prepare('SELECT count(*) AS count FROM board_version_rich_text WHERE version_id = ?').get(version.id).count, 0);
      assert.equal(db.prepare('SELECT count(*) AS count FROM board_version_shape_rich_text WHERE version_id = ?').get(version.id).count, 1);
    } finally { db.close(); }
  } finally { await executor.close(); }
});

test('the writer rejects captures after an ownership round trip, archive and session revocation', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const next = f.user('Autre propriétaire');
  const id = f.create([frame('Éléments privés', 0)]);
  f.store.grant(id, f.owner.id, next.email, 'editor');
  const executor = createBoardVersionCaptureExecutor(f.database.path);
  try {
    const { anchor } = f.prepare(id);
    const capture = await executor.capture(id, anchor);
    f.store.transferOwnership(id, f.owner.id, next.id);
    assert.throws(() => f.commit(id, anchor, capture), hasCode('forbidden'));
    await assert.rejects(() => executor.capture(id, anchor), hasCode('forbidden'));
    f.store.transferOwnership(id, next.id, f.owner.id);
    const restoredOwner = f.prepare(id).anchor;
    assert.equal(restoredOwner.draftScope, anchor.draftScope);
    assert.notEqual(restoredOwner.ownershipGeneration, anchor.ownershipGeneration);
    assert.throws(() => f.commit(id, anchor, capture), hasCode('version_capture_changed'));
    await assert.rejects(() => executor.capture(id, anchor), hasCode('version_capture_changed'));

    const owned = await executor.capture(id, restoredOwner);
    f.store.archiveBoard(id, f.owner.id);
    assert.throws(() => f.commit(id, restoredOwner, owned), hasCode('board_not_found'));
    await assert.rejects(() => executor.capture(id, restoredOwner), hasCode('board_not_found'));
    f.store.restoreArchivedBoard(id, f.owner.id);
    assert.throws(() => f.commit(id, restoredOwner, owned), hasCode('version_capture_changed'));
    await assert.rejects(() => executor.capture(id, restoredOwner), hasCode('version_capture_changed'));

    const restored = f.prepare(id).anchor;
    const beforeRevocation = await executor.capture(id, restored);
    const otherSession = randomBytes(32).toString('hex');
    f.store.replaceSession(f.owner.tokenHash, otherSession, f.owner.id, Date.now(), Date.now() + 60_000);
    assert.throws(() => f.commit(id, restored, beforeRevocation), hasCode('unauthorized'));
    assert.throws(() => f.prepare(id), hasCode('unauthorized'));
    assert.deepEqual(f.store.versions.list(id, f.owner.id), []);
  } finally { await executor.close(); }
});

test('version capture bounds requests, releases aborted slots and rechecks quota at commit', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const id = f.create();
  const { anchor } = f.prepare(id);
  const executor = createBoardVersionCaptureExecutor(f.database.path);
  try {
    const controller = new AbortController();
    const reason = new Error('Arrêt de la demande de recette');
    const active = assert.rejects(executor.capture(id, anchor, { signal: controller.signal }), error => error === reason);
    const queued = executor.capture(id, anchor);
    const empty = executor.capture(id, anchor, { byteBudget: 3 });
    const shortQuota = assert.rejects(empty, hasCode('version_quota'));
    await assert.rejects(executor.capture(id, anchor), hasCode('version_capture_busy'));
    controller.abort(reason);
    await active;
    const capture = await queued;
    assert.equal(capture.snapshot, '[]');
    await shortQuota;

    for (let index = 1; index <= 19; index++) f.store.versions.save(id, f.owner.id, `Version ${index}`);
    f.commit(id, anchor, capture);
    assert.throws(() => f.commit(id, anchor, capture), hasCode('version_quota'));
    assert.equal(f.store.versions.list(id, f.owner.id).length, 20);
    const duringClose = assert.rejects(executor.capture(id, anchor), hasCode('version_capture_unavailable'));
    await executor.close();
    await duringClose;
    await assert.rejects(executor.capture(id, anchor), hasCode('version_capture_unavailable'));
  } finally { await executor.close(); }
});

test('simultaneous HTTP saves contend for the last version slot', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const id = f.create([frame('Dernière version', 0)]);
  for (let index = 1; index <= 19; index++) f.store.versions.save(id, f.owner.id, `Version ${index}`);
  const app = await startServer(f.database.path, { staticDir: null });
  try {
    const path = `/api/boards/${id}/versions`;
    const results = await Promise.all(['Recette A', 'Recette B'].map(name =>
      request(app.url, path, { method: 'POST', cookie: f.owner.cookie, body: { name } })));
    assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
    assert.equal(results.find(result => result.status === 409).data.code, 'version_quota');
    const list = await request(app.url, path, { cookie: f.owner.cookie });
    assert.equal(list.status, 200);
    assert.equal(list.data.versions.length, 20);
  } finally { await app.close(); }
});

test('a warmed reader uses one worker without keeping SQLite open between requests', { timeout: 12_000 }, async () => {
  const database = await temporaryDatabase();
  let store = createStore(database.path);
  const executor = createBoardVersionCaptureExecutor(database.path);
  const workers = new Set();
  const postMessage = Worker.prototype.postMessage;
  Worker.prototype.postMessage = function (...args) {
    if (args[0]?.type === 'capture') workers.add(this.threadId);
    return postMessage.apply(this, args);
  };
  try {
    const owner = store.createUser('Propriétaire de recette', `${randomUUID()}@example.test`, 'inutilisable-fixture');
    const id = store.importBoard(owner.id, 'Tableau du lecteur préchargé', [frame('Zone stable', 0)]).id;
    const sessionHash = randomBytes(32).toString('hex');
    const time = Date.now();
    store.replaceSession(null, sessionHash, owner.id, time, time + 60_000);
    const { anchor } = store.versions.prepareNamedCapture(id, owner.id, sessionHash);
    executor.warm();
    executor.warm();
    const first = await executor.capture(id, anchor);
    const second = await executor.capture(id, anchor);
    assert.deepEqual(first, second);
    assert.equal(workers.size, 1);

    store.close();
    store = null;
    await database.close();
    await assert.rejects(executor.capture(id, anchor), hasCode('version_capture_unavailable'));
    assert.equal(workers.size, 1);
  } finally {
    Worker.prototype.postMessage = postMessage;
    try { await executor.close(); } finally {
      try { store?.close(); } finally { await database.close(); }
    }
  }
});

test('HTTP disconnect and server shutdown cancel a running version reader before it can commit', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const id = f.create([frame('Capture interrompue', 0)]);
  const app = createCanevifServer({ dbPath: f.database.path, staticDir: null });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const url = `http://127.0.0.1:${app.server.address().port}`;
  const path = `/api/boards/${id}/versions`;
  let response;
  app.server.prependListener('request', (req, res) => {
    if (req.method === 'POST' && req.url === path) response = res;
  });

  async function interruptWorker(interrupt) {
    const boundary = Promise.withResolvers();
    const postMessage = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (...args) {
      const result = postMessage.apply(this, args);
      if (args[0]?.type === 'capture') {
        Worker.prototype.postMessage = postMessage;
        queueMicrotask(() => {
          try { boundary.resolve(interrupt()); } catch (error) { boundary.reject(error); }
        });
      }
      return result;
    };
    try {
      const result = request(url, path, { method: 'POST', cookie: f.owner.cookie, body: { name: 'Recette annulée' } })
        .then(value => ({ value }), error => ({ error }));
      const [outcome] = await Promise.all([result, boundary.promise]);
      assert.deepEqual(f.store.versions.list(id, f.owner.id), []);
      return outcome;
    } finally { Worker.prototype.postMessage = postMessage; }
  }

  try {
    const disconnected = await interruptWorker(() => response.destroy());
    assert.ok(disconnected.error);
    const closed = await interruptWorker(() => app.close());
    assert.equal(closed.value?.status, 503);
    assert.equal(closed.value?.data.code, 'version_capture_unavailable');
  } finally { await app.close(); }
});
