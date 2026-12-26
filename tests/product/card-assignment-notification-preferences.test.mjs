import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const endpoint = '/api/notifications/preferences';
const hint = { type: 'notifications-changed' };
const card = text => ({ id: randomUUID(), type: 'card', x: 10, y: 20, w: 240, h: 120, text });

test('opting out of assignment notices survives restart without hiding assignments or suppressing mentions', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const connections = [];
  const start = () => startServer(database.path, { secureCookies: false, staticDir: null });
  let app;
  async function stop() {
    try { await Promise.all(connections.splice(0).map(client => client.close())); }
    finally { await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  app = await start();
  const [owner, reader, other] = await Promise.all([
    account(app.url, 'Propriétaire des attributions'), account(app.url, 'Destinataire des mentions'), account(app.url, 'Autre destinataire'),
  ]);
  async function call(path, { actor = owner, pin = actor?.id, method = 'GET', body, status = 200, code } = {}) {
    const response = await request(app.url, path, { cookie: actor?.cookie, method, body, headers: {
      Origin: app.url, ...(pin && { 'X-Canevif-Account': pin }),
    } });
    assert.equal(response.status, status, response.data?.code);
    if (code) assert.equal(response.data.code, code);
    return response.data;
  }
  const preferences = (actor, options) => call(endpoint, { actor, ...options });
  const setPreferences = (actor, cardAssignments, options) => preferences(actor, { method: 'PUT', body: { cardAssignments }, ...options });
  const inbox = actor => call('/api/notifications', { actor });
  const { board } = await call('/api/boards', { method: 'POST', status: 201, body: { name: 'Attributions et mentions' } });
  const path = '/api/boards/' + board.id;
  for (const actor of [reader, other]) {
    await call(path + '/share', { method: 'POST', body: { email: actor.email, role: 'viewer' } });
  }
  async function open(actor) {
    const live = connectBoard(app.url, board.id, actor.cookie);
    connections.push(live);
    const hints = [];
    live.socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      if (message.type === hint.type) hints.push(message);
    });
    await live.open;
    const { draftScope } = await live.next(event => event.type === 'snapshot');
    return {
      async apply(operation) {
        const op = { id: randomUUID(), ...operation };
        live.send({ type: 'op', op, draftScope });
        const result = await live.next(event => (event.op?.id ?? event.opId) === op.id);
        assert.equal(result.type, 'op', result.code);
        return result.revision;
      },
      async takeHints() {
        const marker = Buffer.from(randomUUID());
        const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
        live.socket.ping(marker);
        assert.deepEqual((await pong)[0], marker);
        return hints.splice(0);
      },
    };
  }
  let [writer, observing] = await Promise.all([open(owner), open(reader)]);
  const observingOther = await open(other);
  const assign = (object, recipient) => writer.apply({ kind: 'update', objectId: object.id, patch: { cardAssigneeId: recipient } });
  async function mention(text) {
    return (await call(path + '/comments', {
      method: 'POST', status: 201, body: { text, mentions: [reader.id] },
    })).comment;
  }

  await preferences(null, { pin: reader.id, status: 401, code: 'unauthorized' });
  await setPreferences(null, false, { pin: reader.id, status: 401, code: 'unauthorized' });
  await preferences(reader, { pin: null, status: 403, code: 'notification_preferences_account_changed' });
  await setPreferences(reader, false, { pin: owner.id, status: 403, code: 'notification_preferences_account_changed' });
  await setPreferences(reader, 'false', { status: 400, code: 'invalid_request' });
  assert.deepEqual(await preferences(reader), { cardAssignments: true });
  assert.deepEqual(await preferences(other), { cardAssignments: true });
  const original = card('Carte attribuée avant le réglage');
  const muted = card('Carte attribuée sans notification');
  const forOther = card('Carte attribuée à un autre compte');
  const fresh = card('Nouvelle attribution après réactivation');
  await writer.apply({ kind: 'create', object: original });
  const mutedGeneration = await writer.apply({ kind: 'create', object: muted });
  await writer.apply({ kind: 'create', object: forOther });
  await writer.apply({ kind: 'create', object: fresh });
  const firstComment = await mention('Mention existante');
  await assign(original, reader.id);
  const baseline = await inbox(reader);
  assert.deepEqual(baseline.notifications.map(item => [item.kind, item.commentId ?? item.objectId]),
    [['card-assignment', original.id], ['mention', firstComment.id]]);
  assert.equal(baseline.unreadCount, 2);
  assert.deepEqual(await observing.takeHints(), [hint, hint]);

  assert.deepEqual(await setPreferences(reader, false), { cardAssignments: false });
  assert.deepEqual(await preferences(other), { cardAssignments: true });
  const mutedRevision = await assign(muted, reader.id);
  const scene = await call(path, { actor: reader });
  assert.deepEqual(scene.objects.find(object => object.id === muted.id), { ...muted, cardAssigneeId: reader.id });
  assert.deepEqual(await observing.takeHints(), []);
  assert.deepEqual(await inbox(reader), baseline);
  await assign(forOther, other.id);
  assert.deepEqual(await observingOther.takeHints(), [hint]);
  assert.deepEqual((await inbox(other)).notifications.map(item => [item.kind, item.objectId]), [['card-assignment', forOther.id]]);
  assert.deepEqual(await observing.takeHints(), []);

  const laterComment = await mention('Mention reçue avec les attributions désactivées');
  assert.deepEqual(await observing.takeHints(), [hint]);
  const whenMuted = await inbox(reader);
  assert.equal(whenMuted.unreadCount, 3);
  assert.equal(whenMuted.notifications[0].kind, 'mention');
  assert.equal(whenMuted.notifications[0].commentId, laterComment.id);
  assert.deepEqual(whenMuted.notifications.slice(1), baseline.notifications);

  const sql = new DatabaseSync(database.path);
  try {
    assert.ok(sql.prepare('SELECT 1 FROM card_assignment_notification_opt_outs WHERE user_id = ?').get(reader.id));
    const oldInsert = sql.prepare(`INSERT INTO card_assignment_notifications
      (id, comment_anchor, recipient_id, board_id, object_id, object_generation, board_revision, author_id, created_at)
      VALUES (?, COALESCE((SELECT seq FROM sqlite_sequence WHERE name = 'notifications'), 0), ?, ?, ?, ?, ?, ?, ?)`);
    const result = oldInsert.run(randomUUID(), reader.id, board.id, muted.id, mutedGeneration, mutedRevision, owner.id, new Date().toISOString());
    assert.equal(result.changes, 0);
    assert.equal(sql.prepare('SELECT id FROM card_assignment_notifications WHERE board_id = ? AND board_revision = ?').get(board.id, mutedRevision), undefined);
  } finally { sql.close(); }
  assert.deepEqual(await inbox(reader), whenMuted);

  await stop();
  app = await start();
  [writer, observing] = await Promise.all([open(owner), open(reader)]);
  assert.deepEqual(await preferences(reader), { cardAssignments: false });
  assert.deepEqual(await inbox(reader), whenMuted);
  await assign(muted, null);
  await assign(muted, reader.id);
  assert.deepEqual(await observing.takeHints(), []);
  assert.deepEqual(await inbox(reader), whenMuted);

  assert.deepEqual(await setPreferences(reader, true), { cardAssignments: true });
  assert.deepEqual(await preferences(reader), { cardAssignments: true });
  assert.deepEqual(await inbox(reader), whenMuted);
  await assign(fresh, reader.id);
  assert.deepEqual(await observing.takeHints(), [hint]);
  const reenabled = await inbox(reader);
  assert.equal(reenabled.unreadCount, 4);
  assert.equal(reenabled.notifications[0].kind, 'card-assignment');
  assert.equal(reenabled.notifications[0].objectId, fresh.id);
  assert.deepEqual(reenabled.notifications.slice(1), whenMuted.notifications);
});
