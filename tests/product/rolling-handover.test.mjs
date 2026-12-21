import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { connect } from 'node:net';
import { createMonAppServer } from '../../server/index.mjs';
import { publishRollingAssets } from '../../server/rolling-assets.mjs';
import { startRolling } from '../../server/rolling.mjs';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { account, connectBoard, request, temporaryDatabase } from './support.mjs';

async function distribution(dbPath) {
  const dist = join(dirname(dbPath), 'dist');
  await mkdir(join(dist, 'assets'), { recursive: true });
  return dist;
}

test('Linux handover keeps existing sessions, forwards the old origin and replays one pending operation once',
  { skip: process.platform !== 'linux', timeout: 30000 }, async t => {
  const db = await temporaryDatabase();
  createStore(db.path).close();
  const dist = await distribution(db.path);
  const children = new Set();
  const clients = [];
  t.after(async () => {
    await Promise.all(clients.map(client => client.close()));
    await Promise.all([...children].map(async child => {
      const stopped = once(child, 'exit');
      child.kill('SIGTERM');
      await stopped;
    }));
    await db.close();
  });
  async function launch() {
    const child = fork(new URL('../support/rolling-release-worker.mjs', import.meta.url), [db.path, dist], {
      env: { PATH: process.env.PATH },
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    });
    children.add(child);
    child.once('exit', () => children.delete(child));
    const { port } = await new Promise((resolve, reject) => {
      child.once('message', resolve);
      child.once('error', reject);
      child.once('exit', code => reject(new Error('Launch failed ' + code)));
    });
    const url = 'http://127.0.0.1:' + port;
    assert.equal((await request(url, '/api/ready')).status, 200);
    return { child, url };
  }
  const old = await launch();
  const { cookie, id } = await account(old.url, 'Test');
  const created = await request(old.url, '/api/boards', { cookie, method: 'POST', body: { name: 'Bascule' } });
  const boardId = created.data.board.id;
  async function join(url) {
    const client = connectBoard(url, boardId, cookie);
    clients.push(client);
    await client.open;
    const state = await client.next(frame => frame.type === 'snapshot');
    return { client, state };
  }
  const { client, state } = await join(old.url);
  const closed = once(client.socket, 'close');
  const op = { id: randomUUID(), kind: 'create',
    object: { id: randomUUID(), type: 'sticky', text: 'Préservé', w: 200, h: 150, x: 8, y: 8 } };
  client.send({ type: 'op', draftScope: state.draftScope, op });
  const next = await launch();
  assert.equal((await closed)[0], 1012);
  for (const { url } of [old, next]) {
    assert.equal((await request(url, '/api/auth/me', { cookie })).data.user.id, id);
  }
  const a = await join(old.url);
  const b = await join(next.url);
  assert.equal(a.state.draftScope, state.draftScope);
  a.client.send({ type: 'op', draftScope: state.draftScope, op });
  const other = { ...op, id: randomUUID(), object: { ...op.object, id: randomUUID(), x: 360 } };
  a.client.send({ type: 'op', draftScope: state.draftScope, op: other });
  await b.client.next(frame => frame.type === 'op' && frame.op?.id === other.id);
  const saved = await request(next.url, '/api/boards/' + boardId, { cookie });
  assert.equal(saved.data.revision, 2);
  assert.equal(saved.data.objects.filter(object => object.id === op.object.id).length, 1);
  await a.client.close();
  const stopped = once(old.child, 'exit');
  old.child.kill('SIGTERM');
  assert.equal((await stopped)[0], 0);
  assert.equal((await request(next.url, '/api/ready')).status, 200);
});

test('Linux rejects a failed transfer, resumes admission and fences incomplete headers after cutover',
  { skip: process.platform !== 'linux', timeout: 25000 }, async t => {
  const db = await temporaryDatabase();
  createStore(db.path).close();
  const running = [];
  t.after(async () => {
    for (const app of running.reverse()) {
      await app.coordinator?.stop();
      await app.close();
    }
    await db.close();
  });
  const staticDir = await distribution(db.path);
  const rollingAsset = await publishRollingAssets(staticDir, db.path);
  async function launch(fail = false, profile) {
    const app = createMonAppServer({ dbPath: db.path, staticDir, rollingAsset });
    if (profile) app.handoverProfile = profile;
    running.push(app);
    if (fail) app.importPending = () => { throw new Error('Rejected candidate'); };
    app.coordinator = await startRolling(app, { dbPath: db.path, host: '127.0.0.1', port: 0 });
    return app;
  }
  const old = await launch();
  const port = old.server.address().port;
  const url = 'http://127.0.0.1:' + port;
  const actor = await account(url, 'Test');
  await assert.rejects(launch(false, '0'.repeat(64)), /Rolling handover refused/);
  assert.equal((await request(url, '/api/ready')).status, 200);
  await assert.rejects(launch(true), /Rejected candidate/);
  const resumed = await request(url, '/api/auth/me', { cookie: actor.cookie });
  assert.equal(resumed.data.user.id, actor.id);
  const partial = connect(port, '127.0.0.1');
  partial.on('error', () => {});
  const received = [];
  partial.on('data', chunk => received.push(chunk));
  const finished = new Promise(resolve => partial.once('close', resolve));
  await once(partial, 'connect');
  partial.write('POST /api/boards HTTP/1.1\r\nHost: 127.0.0.1:' + port + '\r\nCookie: ' + actor.cookie + '\r\n');
  await request(url, '/api/ready');
  const current = await launch();
  if (!partial.destroyed) partial.end('Content-Type: application/json\r\nContent-Length: 15\r\n\r\n{"name":"test"}');
  await finished;
  assert.doesNotMatch(Buffer.concat(received).toString(), /HTTP\/1.1 2/);
  assert.equal(current.ready(), true);
  assert.equal(old.ready(), false);
});

test('the V13 appearance switch does not invalidate the rolling handover profile', async t => {
  const db = await temporaryDatabase();
  createStore(db.path).close();
  const running = [];
  t.after(async () => {
    try { await Promise.all(running.map(app => app.close())); }
    finally { await db.close(); }
  });
  const base = { MONAPP_PUBLIC_ORIGIN: 'https://canevif.example.test', MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1',
    MONAPP_OIDC_ISSUER: 'https://id.example.test', MONAPP_OIDC_CLIENT_ID: 'fixture', MONAPP_OIDC_CLIENT_SECRET: 'synthetic-fixture' };
  const make = settings => {
    const env = { ...settings, MONAPP_OIDC_AUTO_LOGIN: '0', MONAPP_OIDC_CLIENT_SECRET_FILE: undefined,
      MONAPP_VISITOR_HISTORY_V13_STYLES: settings.MONAPP_VISITOR_HISTORY_V13_STYLES };
    const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
    const apply = values => {
      for (const [key, value] of Object.entries(values)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    };
    try {
      apply(env);
      const app = createMonAppServer({ dbPath: db.path, secureCookies: true, rollingAsset: async () => null });
      running.push(app);
      return app;
    } finally { apply(previous); }
  };
  const implicit = make(base);
  const off = make({ ...base, MONAPP_VISITOR_HISTORY_V13_STYLES: '0' });
  const on = make({ ...base, MONAPP_VISITOR_HISTORY_V13_STYLES: '1' });
  assert.equal(implicit.handoverProfile, off.handoverProfile);
  assert.equal(off.handoverProfile, on.handoverProfile);
  assert.notEqual(on.handoverProfile, make({ ...base, MONAPP_VISITOR_CONTRIBUTION: '0' }).handoverProfile);
});
