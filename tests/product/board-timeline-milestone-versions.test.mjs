import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const milestonePath = id => `${boardPath(id)}/timeline-milestones`;
const versionPath = (id, versionId) => `${boardPath(id)}/versions${versionId ? `/${versionId}` : ''}`;
const milestone = (title, date = '2028-02-29') => ({ id: randomUUID(), date, title, color: 'violet' });
const empty = { version: 0, milestones: [] };
const MiB = 1024 * 1024;

async function fixture(t) {
  const database = await temporaryDatabase();
  const start = () => startServer(database.path, { staticDir: null, secureCookies: false });
  let app;
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  app = await start();
  const owner = await account(app.url, 'Alix propriétaire');

  async function call(path, { actor = owner, method = 'GET', body, pin = actor?.id, status = 200, code } = {}) {
    const response = await fetch(`${app.url}${path}`, {
      method, signal: AbortSignal.timeout(5000),
      headers: { ...(actor && { Cookie: actor.cookie }), ...(pin && { 'X-Canevif-Account': pin }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, `${method} ${path} ${data.code ?? ''}`);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    if (code) assert.equal(data.code, code);
    return data;
  }

  async function create(name) {
    const frame = { id: randomUUID(), type: 'frame', text: 'Zone de recette', x: 0, y: 0, w: 320, h: 240 };
    const { board } = await call('/api/boards/import', { method: 'POST', status: 201,
      body: { name, objects: [frame], presentationSequence: [{ id: frame.id, omitted: false }] } });
    return { id: board.id, frame, draftScope: (await call(boardPath(board.id))).draftScope };
  }

  function inspect(work) {
    const db = new DatabaseSync(database.path);
    try { return work(db); } finally { db.close(); }
  }

  return { owner, call, create, inspect,
    actor: name => account(app.url, name),
    put(id, draftScope, expectedVersion, milestones) {
      return call(milestonePath(id), { method: 'PUT', body: { expectedVersion, draftScope, milestones } });
    },
    async save(id, name, options) {
      const { version } = await call(versionPath(id), { method: 'POST', body: { name }, status: 201, ...options });
      return version;
    },
    async restore(id, versionId, options) {
      const { board } = await call(versionPath(id, versionId), { method: 'POST', status: 201, ...options });
      return board;
    },
    async restart() { await app.close(); app = undefined; app = await start(); },
  };
}

test('only named private versions return their captured timeline and restore an independent copy', { timeout: 18_000 }, async t => {
  const f = await fixture(t);
  const [reader, outsider] = await Promise.all([f.actor('Léa lectrice'), f.actor('Noa sans accès')]);
  const { id, frame, draftScope } = await f.create('Versions du calendrier');
  await f.call(`${boardPath(id)}/share`, { method: 'POST', body: { email: reader.email, role: 'viewer' } });
  const emptyVersion = await f.save(id, 'Calendrier vide');
  const first = [milestone('Jalon historique à garder privé'), milestone('Livraison', '2030-06-20')];
  assert.deepEqual(await f.put(id, draftScope, 0, first), { version: 1, milestones: first });
  const captured = await f.save(id, 'Calendrier approuvé');
  const current = [{ ...first[0], title: 'Jalon désormais actualisé', date: '2029-03-01', color: 'amber' }];
  assert.deepEqual(await f.put(id, draftScope, 1, current), { version: 2, milestones: current });
  const updated = await f.save(id, 'Calendrier révisé');
  assert.equal(emptyVersion.revision, captured.revision);
  assert.equal(captured.revision, updated.revision);

  const detail = versionPath(id, captured.id);
  await f.call(detail, { actor: reader, status: 403, code: 'forbidden' });
  await f.call(detail, { actor: outsider, status: 404, code: 'board_not_found' });
  await f.call(detail, { pin: reader.id, status: 403, code: 'version_account_changed' });
  const unrelated = await f.create('Autre tableau');
  await f.call(versionPath(unrelated.id, captured.id), { status: 404, code: 'version_not_found' });

  const replays = `${boardPath(id)}/replays`;
  const { replay } = await f.call(replays, { method: 'POST', body: { versionId: captured.id }, status: 201 });
  const shared = await f.call(`${replays}/${replay.id}`, { actor: reader });
  assert.deepEqual(shared.objects, [frame]);
  assert.equal(Object.hasOwn(shared, 'timelineMilestones'), false);
  assert.doesNotMatch(JSON.stringify(shared), /Jalon historique/u);

  const automaticId = `auto-${randomUUID()}`;
  f.inspect(db => {
    const inserted = db.prepare(`INSERT INTO board_auto_versions
      (id, board_id, name, revision, created_at, thumbnail_color, object_count, byte_count, snapshot)
      SELECT ?, board_id, 'Version automatique de recette', revision, ?, thumbnail_color, object_count, byte_count, snapshot
      FROM board_versions WHERE id = ?`).run(automaticId, new Date().toISOString(), captured.id);
    assert.equal(inserted.changes, 1);
  });

  await f.restart();
  const before = await f.call(detail);
  assert.deepEqual(before.timelineMilestones, first);
  assert.deepEqual(before.objects, [frame]);
  assert.deepEqual((await f.call(versionPath(id, updated.id))).timelineMilestones, current);
  assert.deepEqual((await f.call(versionPath(id, emptyVersion.id))).timelineMilestones, []);
  const automatic = await f.call(versionPath(id, automaticId));
  assert.equal(automatic.version.kind, 'automatic');
  assert.equal(Object.hasOwn(automatic, 'timelineMilestones'), false);

  const restored = await f.restore(id, captured.id);
  assert.notEqual(restored.id, id);
  assert.equal(restored.role, 'owner');
  await f.call(milestonePath(restored.id), { actor: reader, status: 404, code: 'board_not_found' });
  assert.deepEqual(await f.call(milestonePath(restored.id)), { version: 1, milestones: first });
  const restoredScope = (await f.call(boardPath(restored.id))).draftScope;
  assert.notEqual(restoredScope, draftScope);
  assert.deepEqual(await f.put(restored.id, restoredScope, 1, []), { version: 2, milestones: [] });
  assert.deepEqual(await f.call(milestonePath(id), { actor: reader }), { version: 2, milestones: current });
  assert.deepEqual((await f.call(detail)).timelineMilestones, first);
  const restoredEmpty = await f.restore(id, emptyVersion.id);
  const restoredAutomatic = await f.restore(id, automaticId);
  assert.deepEqual(await f.call(milestonePath(restoredEmpty.id)), empty);
  assert.deepEqual(await f.call(milestonePath(restoredAutomatic.id)), empty);
  assert.deepEqual(f.inspect(db => db.prepare('PRAGMA foreign_key_check').all()), []);
});

test('named milestone sidecars roll back atomically and add their UTF-8 bytes to the manual quota', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { id, draftScope } = await f.create('Quota des versions avec jalons');
  const milestones = [milestone('Échéance · 🌿')];
  await f.put(id, draftScope, 0, milestones);
  f.inspect(db => db.exec(`CREATE TRIGGER test_abort_timeline_capture AFTER INSERT ON board_version_timeline_milestones
    BEGIN SELECT RAISE(ABORT, 'Synthetic timeline capture failure'); END`));
  await f.save(id, 'Capture interrompue', { status: 500 });
  assert.deepEqual(await f.call(versionPath(id)), { versions: [], manage: true });
  f.inspect(db => {
    assert.equal(db.prepare('SELECT count(*) AS count FROM board_version_timeline_milestones').get().count, 0);
    db.exec('DROP TRIGGER test_abort_timeline_capture');
  });

  const captured = await f.save(id, 'Capture complète');
  f.inspect(db => db.exec(`CREATE TRIGGER test_abort_timeline_restore AFTER INSERT ON board_timeline_milestones
    BEGIN SELECT RAISE(ABORT, 'Synthetic timeline restore failure'); END`));
  await f.restore(id, captured.id, { status: 500 });
  assert.deepEqual((await f.call('/api/boards')).boards.map(board => board.id), [id]);
  assert.equal(f.inspect(db => db.prepare('SELECT count(*) AS count FROM board_version_restores').get().count), 0);

  const last = f.inspect(db => {
    db.exec('DROP TRIGGER test_abort_timeline_restore');
    const row = db.prepare(`SELECT v.byte_count, v.snapshot, p.presentation, t.milestones FROM board_versions v
      JOIN board_version_presentations p ON p.version_id = v.id JOIN board_version_timeline_milestones t ON t.version_id = v.id
      WHERE v.id = ?`).get(captured.id);
    assert.equal(Buffer.byteLength(row.snapshot), row.byte_count);
    assert.ok(Buffer.byteLength(row.milestones) > row.milestones.length);
    const combined = row.byte_count + Buffer.byteLength(row.presentation) + Buffer.byteLength(row.milestones);
    // Account for a second capture without allocating 64 MiB of synthetic snapshots.
    let remaining = 64 * MiB - 2 * combined + 1;
    const insert = db.prepare(`INSERT INTO board_versions
      (id, board_id, created_by, name, revision, created_at, thumbnail_color, object_count, byte_count, snapshot)
      VALUES (?, ?, ?, 'Version historique de recette', 0, '2026-01-01T00:00:00.000Z', '#ffffff', 0, ?, '[]')`);
    let last;
    while (remaining > 0) {
      last = randomUUID();
      const part = Math.min(16 * MiB, remaining);
      insert.run(last, id, f.owner.id, part);
      remaining -= part;
    }
    return last;
  });
  await f.save(id, 'Un octet de trop', { status: 409, code: 'version_quota' });
  assert.equal(f.inspect(db => db.prepare('SELECT count(*) AS count FROM board_version_timeline_milestones').get().count), 1);
  f.inspect(db => { db.prepare('UPDATE board_versions SET byte_count = byte_count - 1 WHERE id = ?').run(last); });
  const exact = await f.save(id, 'Quota exact');
  assert.deepEqual((await f.call(versionPath(id, exact.id))).timelineMilestones, milestones);
  const copy = await f.restore(id, captured.id);
  assert.deepEqual(await f.call(milestonePath(copy.id)), { version: 1, milestones });
  assert.deepEqual(f.inspect(db => db.prepare('PRAGMA foreign_key_check').all()), []);
});
