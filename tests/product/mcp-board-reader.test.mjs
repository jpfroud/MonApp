import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { account, connectBoard, startServer, temporaryDatabase } from './support.mjs';

const script = fileURLToPath(new URL('../../scripts/canevif-mcp.mjs', import.meta.url));
const version = '2025-11-25';
const grant = { label: 'Lecture MCP synthétique', lifetime: '1h' };
const boardPath = id => '/api/boards/' + id;

function wireClient(t, origin, boardId, token, options = {}) {
  const environment = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => ['SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP'].includes(name.toUpperCase())));
  const child = spawn(process.execPath, [script], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...environment, CANEVIF_MCP_ORIGIN: origin, CANEVIF_MCP_BOARD_ID: boardId, CANEVIF_MCP_READ_TOKEN: token, ...options } });
  const events = new EventEmitter();
  const messages = [];
  let stdout = '';
  let stderr = '';
  let nextId = 0;
  const exited = once(child, 'close');
  const processExit = once(child, 'exit');
  child.stdin.on('error', () => {});
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', line => {
    stdout += line + '\n';
    messages.push(JSON.parse(line));
    events.emit('line');
  });
  async function close() {
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), 2_000).unref();
    try { return (await exited)[0]; } finally { clearTimeout(timer); }
  }
  t.after(close);
  function emit(message) { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n'); }
  async function reply(id) {
    const signal = AbortSignal.timeout(8_000);
    for (;;) {
      const row = messages.find(message => message.id === id);
      if (row) return row;
      await once(events, 'line', { signal });
    }
  }
  function send(method, params) {
    const id = ++nextId;
    emit({ id, method, params });
    return id;
  }
  function request(method, params) {
    const id = send(method, params);
    return { id, reply: reply(id) };
  }
  async function initialize(protocolVersion = version) {
    const { result } = await request('initialize', { protocolVersion, capabilities: {},
      clientInfo: { name: 'client-indépendant', version: '1' } }).reply;
    assert.equal(result.protocolVersion, version);
    assert.deepEqual(result.capabilities, { tools: {} });
    emit({ method: 'notifications/initialized' });
  }
  return {
    child, close, emit, reply, request, initialize, messages, processExit,
    stopReading() { lines.close(); child.stdout.pause(); },
    begin: (name, args) => send('tools/call', { name, arguments: args }),
    get stdout() { return stdout; }, get stderr() { return stderr; },
    async call(name, args) { return (await request('tools/call', { name, arguments: args }).reply).result; },
  };
}

async function fixture(t) {
  const db = await temporaryDatabase();
  let time = Date.now();
  const app = await startServer(db.path, { staticDir: null, secureCookies: false, boardReadGrantNow: () => time });
  t.after(async () => { try { await app.close(); } finally { await db.close(); } });
  const owner = await account(app.url, 'Propriétaire synthétique');
  async function call(path, { method = 'GET', body, status = 200 } = {}) {
    const response = await fetch(app.url + path, { method, signal: AbortSignal.timeout(5_000),
      headers: { Cookie: owner.cookie, Origin: app.url, 'X-Canevif-Account': owner.id,
        ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }) });
    assert.equal(response.status, status);
    return response.json();
  }
  return { app, owner, call, advance: delta => { time += delta; },
    issue: id => call(boardPath(id) + '/read-grants', { method: 'POST', status: 201, body: grant }),
    create: async (name, extra) => (await call('/api/boards', { method: 'POST', status: 201, body: { name, ...extra } })).board };
}

function value(result) {
  assert.ok(result && !result.isError);
  const content = result.structuredContent;
  assert.deepEqual(result.content, [{ type: 'text', text: JSON.stringify(content) }]);
  return content;
}

test('stdio reads only the real delegated board and its confirmed pages, then enforces revoke and expiration', { timeout: 22_000 }, async t => {
  const f = await fixture(t);
  const note = { id: randomUUID(), type: 'sticky', text: 'Contenu synthétique 🔵', linkUrl: 'https://example.test/a',
    x: 10, y: 20, w: 240, h: 120 };
  const table = { id: randomUUID(), type: 'table', text: 'canevif/table\n[["Cellule confidentielle de recette"]]',
    x: 10, y: 160, w: 280, h: 220 };
  const objects = [note, table, ...Array.from({ length: 49 }, (_, index) => ({ ...note, id: randomUUID(), text: 'Note ' + index }))];
  const { board } = await f.call('/api/boards/import', { method: 'POST', status: 201, body: { name: 'Tableau synthétique', objects } });
  const { token, grant: issued } = await f.issue(board.id);
  const client = wireClient(t, f.app.url, board.id, token);
  assert.deepEqual((await client.request('ping').reply).result, {});
  assert.equal((await client.request('tools/list').reply).error.code, -32002);
  await client.initialize('2024-11-05');
  const { tools } = (await client.request('tools/list').reply).result;
  assert.deepEqual(tools.map(tool => tool.name), ['board_read', 'board_list_items', 'board_list_changes']);
  assert.ok(tools.every(tool => tool.annotations.readOnlyHint && !tool.annotations.destructiveHint));
  assert.equal((await client.request('tools/call', { name: 'delete_board' }).reply).error.code, -32602);
  assert.equal((await client.call('board_read', { boardId: randomUUID() })).isError, true);
  assert.equal(value(await client.call('board_read')).board.id, board.id);

  const first = value(await client.call('board_list_items'));
  assert.equal(first.items.length, 50);
  assert.ok(first.nextCursor);
  assert.ok(first.items.every(item => !Object.hasOwn(item, 'text') && !Object.hasOwn(item, 'linkUrl')));
  const second = value(await client.call('board_list_items', { cursor: first.nextCursor }));
  assert.equal(second.items.length, 1);
  assert.equal(second.nextCursor, null);
  const ids = [...first.items, ...second.items].map(item => item.id);
  assert.equal(new Set(ids).size, objects.length);

  const withText = wireClient(t, f.app.url, board.id, token, { CANEVIF_MCP_TEXT: '1' });
  await withText.initialize();
  const textItems = value(await withText.call('board_list_items')).items;
  assert.equal(textItems.find(item => item.id === note.id).text, note.text);
  assert.equal(Object.hasOwn(textItems.find(item => item.id === table.id), 'text'), false);

  const live = connectBoard(f.app.url, board.id, f.owner.cookie);
  t.after(() => live.close());
  await live.open;
  const { draftScope, revision } = await live.next(event => event.type === 'snapshot');
  const newNote = { ...note, id: randomUUID() };
  const op = { id: randomUUID(), kind: 'create', object: newNote };
  live.send({ type: 'op', op, draftScope });
  const accepted = await live.next(event => (event.op?.id ?? event.opId) === op.id);
  assert.equal(accepted.type, 'op');
  assert.deepEqual(value(await client.call('board_list_changes', { after: revision })), {
    afterRevision: revision, throughRevision: accepted.revision,
    changes: [{ revision: accepted.revision, kind: 'create', objectId: newNote.id }], nextCursor: null,
  });
  assert.equal((await client.call('board_list_changes', { after: revision, cursor: first.nextCursor })).isError, true);
  assert.equal((await client.call('board_list_changes', { cursor: first.nextCursor })).isError, true);

  const another = await f.create('Tableau hors périmètre');
  const wrong = wireClient(t, f.app.url, another.id, token);
  await wrong.initialize();
  assert.equal((await wrong.call('board_read')).isError, true);
  await f.call(boardPath(board.id) + '/read-grants/' + issued.id, { method: 'DELETE' });
  assert.equal((await client.call('board_list_items', { cursor: first.nextCursor })).isError, true);
  assert.equal((await withText.call('board_read')).isError, true);

  const { token: expiringToken } = await f.issue(board.id);
  const expiring = wireClient(t, f.app.url, board.id, expiringToken);
  await expiring.initialize();
  value(await expiring.call('board_read'));
  f.advance(60 * 60_000 + 1);
  assert.equal((await expiring.call('board_read')).isError, true);
  for (const connection of [client, withText, wrong, expiring]) {
    assert.equal(await connection.close(), 0);
    assert.ok(!connection.stdout.includes(token) && !connection.stdout.includes(expiringToken));
    assert.ok(!connection.stdout.includes(f.owner.id) && !connection.stderr);
  }
  await live.close();
});

test('the bridge loses a real organization delegation as the board becomes restricted', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const { organization } = await f.call('/api/organizations', { method: 'POST', status: 201, body: { name: 'Organisation synthétique' } });
  const path = '/api/organizations/' + organization.id;
  const { space } = await f.call(path + '/spaces', { method: 'POST', status: 201, body: { name: 'Espace de lecture' } });
  const open = { id: 'public', name: 'Diffusion autorisée', color: 'blue', description: '', guidelineUrl: null };
  const restricted = { ...open, id: 'restricted', name: 'Accès interne', restrictReplication: true };
  const { state } = await f.call(path + '/classification', { method: 'PUT',
    body: { expectedVersion: 0, catalog: { labels: [open, restricted], defaultId: open.id } } });
  await f.call(path + '/classification/publish', { method: 'POST', body: { expectedVersion: state.version } });
  const board = await f.create('Tableau classifié', { spaceId: space.id });
  const { token } = await f.issue(board.id);
  const client = wireClient(t, f.app.url, board.id, token);
  await client.initialize();
  value(await client.call('board_read'));
  const { draftScope } = await f.call(boardPath(board.id));
  const { classification } = await f.call(boardPath(board.id) + '/classification');
  await f.call(boardPath(board.id) + '/classification', { method: 'PUT',
    body: { expectedVersion: classification.version, catalogVersion: classification.catalogVersion, labelId: restricted.id, draftScope } });
  assert.equal((await client.call('board_list_items')).isError, true);
  assert.equal((await client.call('board_list_changes')).isError, true);
  assert.equal((await f.call(boardPath(board.id))).board.role, 'owner');
});

async function localServer(t, listener) {
  const server = createServer(listener);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });
  return 'http://127.0.0.1:' + server.address().port;
}

test('stdio confines HTTP destinations, suppresses upstream errors, and bounds or cancels pending reads', { timeout: 19_000 }, async t => {
  const token = 'canevif_read_' + randomBytes(32).toString('base64url');
  const boardId = randomUUID();
  let redirects = 0;
  const other = await localServer(t, (_request, response) => { redirects++; response.end(); });
  let mode = 'redirect';
  const started = Promise.withResolvers();
  const cancelled = Promise.withResolvers();
  const origin = await localServer(t, (request, response) => {
    assert.equal(request.method, 'GET');
    assert.equal(request.url, '/api/v1/boards/' + boardId);
    assert.ok(request.headers.authorization === 'Bearer ' + token);
    assert.equal(request.headers.cookie, undefined);
    if (mode === 'redirect') {
      response.writeHead(302, { Location: other });
      response.end(token);
    } else if (mode === 'denied') {
      response.writeHead(401, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ message: token }));
    } else if (mode === 'oversized') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(Buffer.alloc(561 * 1024, 97));
    } else if (mode === 'cancel') {
      started.resolve();
      response.once('close', cancelled.resolve);
    }
  });
  const invalid = wireClient(t, 'http://192.0.2.1:8080', boardId, token);
  assert.equal(await invalid.close(), 1);
  assert.equal(invalid.stdout, '');
  assert.ok(!invalid.stderr.includes(token));

  const client = wireClient(t, origin, boardId, token, { HTTP_PROXY: other, NODE_USE_ENV_PROXY: '1' });
  await client.initialize();
  assert.equal((await client.call('board_read')).isError, true);
  assert.equal(redirects, 0);
  mode = 'denied';
  const denied = await client.call('board_read');
  assert.deepEqual(denied, { isError: true, content: [{ type: 'text', text: 'La délégation de lecture est indisponible.' }] });
  mode = 'oversized';
  assert.match((await client.call('board_read')).content[0].text, /taille autorisée/u);
  mode = 'cancel';
  const operation = client.begin('board_read');
  await started.promise;
  client.emit({ method: 'notifications/cancelled', params: { requestId: operation, reason: token } });
  await cancelled.promise;
  await client.request('ping').reply;
  assert.ok(client.messages.every(message => message.id !== operation));
  mode = 'timeout';
  assert.match((await client.call('board_read')).content[0].text, /a expiré/u);
  assert.equal(redirects, 0);
  assert.ok(!client.stdout.includes(token) && !client.stderr.includes(token));
});

test('malformed and oversized stdio do not disclose the configured credential', { timeout: 7_000 }, async t => {
  const token = 'canevif_read_' + randomBytes(32).toString('base64url');
  const client = wireClient(t, 'http://127.0.0.1:1', randomUUID(), token);
  client.child.stdin.write('{invalide\n');
  assert.equal((await client.reply(undefined)).error.code, -32700);
  client.emit({ id: 1, method: 'initialize', params: { protocolVersion: version, capabilities: {},
    clientInfo: { name: 'client borné', version: '1' } } });
  await client.reply(1);
  client.child.stdin.write('x'.repeat(16 * 1024 + 1) + '\n');
  assert.equal(await client.close(), 1);
  assert.ok(!client.stdout.includes(token) && !client.stderr.includes(token));
});

test('stdio shuts down if a client closes its input and stops draining a large reply', { timeout: 8_000 }, async t => {
  const token = 'canevif_read_' + randomBytes(32).toString('base64url');
  const boardId = randomUUID();
  const body = JSON.stringify({ revision: 1, items: Array.from({ length: 50 }, () => ({
    id: randomUUID(), type: 'sticky', text: '🚀'.repeat(240), x: 0, y: 0, w: 240, h: 120,
  })), nextCursor: null });
  let pages = 0;
  const wrote = Promise.withResolvers();
  const origin = await localServer(t, (_request, response) => {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(body, () => { if (++pages === 2) wrote.resolve(); });
  });
  const client = wireClient(t, origin, boardId, token, { CANEVIF_MCP_TEXT: '1' });
  await client.initialize();
  client.stopReading();
  client.begin('board_list_items');
  client.begin('board_list_items');
  async function bounded(promise, message, milliseconds) {
    let timer;
    try {
      return await Promise.race([promise, new Promise((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(message)), milliseconds);
      })]);
    } finally { clearTimeout(timer); }
  }
  try {
    await bounded(wrote.promise, 'Les deux requêtes doivent atteindre la fixture HTTP.', 2_000);
    if (!client.child.stdout.readableLength) {
      await bounded(once(client.child.stdout, 'readable'), 'La passerelle doit commencer une réponse sur stdout.', 2_000);
    }
    client.child.stdin.end();
    const [code, signal] = await bounded(client.processExit, 'La passerelle doit quitter sans attendre une lecture de stdout.', 3_500);
    assert.ok(signal === 'SIGKILL' || (signal === null && (code === 0 || code === 1)));
  } finally { client.child.stdout.resume(); }
});
