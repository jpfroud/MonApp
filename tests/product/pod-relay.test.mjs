/** Relais entre pods, sans pod : ce qui se décide avant de porter une demande. Le reste : tests/postgres/service/pod-relay.test.mjs. */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import { test } from 'node:test';
import { createBoardWriteQueues } from '../../server/activity-write-queue.mjs';
import { createPodRelay, followFrames, podBoard } from '../../server/pod-relay.mjs';
import { createPublicIngress, relayedFrom } from '../../server/public-ingress.mjs';

const board = randomUUID();

test('seules les demandes d’un tableau vont à son pod', () => {
  const at = (url, method = 'GET') => podBoard({ url, method });
  for (const url of [`/api/boards/${board}`, `/api/boards/${board}?x=1`, `/api/boards/${board}/comments`, `/api/boards/${board}/live?account=a`,
    `http://autre.test/api/boards/${board}`, `/api/x/../boards/${board}/comments`, `/api/boards/%${board.charCodeAt(0).toString(16)}${board.slice(1)}`]) assert.deepEqual(at(url), { board, open: false }, url);
  for (const section of ['access-requests', 'general-access', 'membership']) assert.deepEqual(at(`/api/boards/${board}/${section}`, 'POST'), { board, open: true });
  assert.deepEqual(at(`/api/v1/boards/${board}/sticky-notes`, 'POST'), { board, open: false, note: true });
  for (const [url, method] of [['/api/boards'], ['/api/boards/import', 'POST'], ['/api/boards/archived'], [`/api/boards/${board}/preview`], [`/api/boards/${board}/favorite`, 'PUT'], [`/api/v1/boards/${board}/sticky-notes/${board}`],
    ['/'], ['/alive'], [`//api/boards/${board}`], ['/api/boards/%'], ['http://[']]) assert.equal(at(url, method), undefined, url);
});

test('la page n’apprend son départ qu’entre deux trames, où que le réseau les coupe', () => {
  const frame = (length, code = 0x81) => Buffer.concat([length < 126 ? Buffer.from([code, length]) : length < 65536 ? Buffer.from([code, 126, length >> 8, length & 255])
    : Buffer.from([code, 127, 0, 0, 0, 0, 0, length >> 16, length >> 8 & 255, length & 255]), Buffer.alloc(length, 0x88)]);
  const sent = [0, 5, 125, 126, 300, 65_535, 70_000].map(length => frame(length));
  const bounds = new Set();
  let end = 0;
  for (const item of sent) bounds.add(end += item.length);
  const whole = Buffer.concat(sent);
  for (const cut of [1, 7, 4096]) {
    const frames = followFrames();
    assert.ok(frames.clean());
    for (let at = 0; at < whole.length; at += cut) {
      frames.pass(whole.subarray(at, at + cut));
      assert.equal(frames.clean(), bounds.has(Math.min(whole.length, at + cut)), `coupe ${cut} à ${at}`);
    }
  }
  const closed = followFrames();
  closed.pass(frame(2, 0x88));
  assert.equal(closed.clean(), false, 'rien ne suit une trame de fermeture');
});

test('une demande portée garde l’adresse de la page, jamais les facilités de l’ordinateur local', () => {
  const ingress = createPublicIngress({});
  const headers = { host: ['localhost'] };
  const near = { socket: { remoteAddress: '127.0.0.1' }, headersDistinct: headers };
  assert.equal(ingress.allowsLoopback(near), true);
  const carried = { ...near, [relayedFrom]: { client: '192.0.2.7', encrypted: true } };
  assert.equal(ingress.clientAddress(carried), '192.0.2.7');
  assert.equal(ingress.allowsLoopback(carried), false);
});

test('sans clé commune, ou trop courte, le relais refuse d’exister', () => {
  for (const keys of [undefined, [], [Buffer.alloc(16)], [Buffer.alloc(32), Buffer.alloc(8)]]) assert.throws(() => createPodRelay({ pods: { name: 'pod-a' }, keys }), { code: 'pods_refused' });
});

test('les réponses de deux tableaux ne s’enregistrent jamais ensemble', async () => {
  let current, guarded;
  const groups = [];
  const queues = createBoardWriteQueues(works => { groups.push([guarded, works.length]); return works.map(work => ({ ok: true, value: work() })); },
    { boardOf: () => current, guard: (name, work) => { const before = guarded; guarded = name; try { return work(); } finally { guarded = before; } } });
  const asked = [];
  for (const name of ['un', 'deux', 'un']) { current = name; asked.push(queues.write(() => name)); }
  assert.deepEqual(await Promise.all(asked), ['un', 'deux', 'un']);
  assert.deepEqual(groups, [['un', 2], ['deux', 1]]);
  queues.close();
  await assert.rejects(queues.write(() => 1), /closed/u);
});

/** Un pod sans base : il tient les tableaux de `mine`, `owner` dit où sont les autres. */
async function pod(t, name, { mine = [], owner, keys, others, limits, serve = () => {}, upgrade = () => {}, alive = () => true, cede = () => true }) {
  const held = new Set(mine);
  const probe = net.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const pods = { name, others, alive: () => alive(), lease: id => held.has(id) ? 1 : undefined, hold: () => () => {}, boards: () => [...held], guard: (_, work) => work(),
    enter: async id => held.has(id) ? { held: true, leave: () => {} } : { held: false, owner: owner() }, cede: async id => { held.delete(id); return cede(id); } };
  const rooms = { people: () => 0, movable: () => true, release: async () => {} };
  const relay = createPodRelay({ pods, address: '127.0.0.1', port, keys, clientAddress: () => '192.0.2.1', serve, upgrade, rooms, limits: { settle: 1500, ...limits } });
  await relay.listen();
  t.after(() => relay.close());
  return { relay, port };
}

test('une écriture sans corps dont la réponse se perd ne se refait pas', async t => {
  const keys = [randomBytes(32)];
  const links = new Set();
  let served = 0;
  const far = await pod(t, 'pod-a', { mine: [board], keys, serve: () => { served++; for (const link of links) link.destroy(); } });
  // Le chemin se coupe à l’instant où l’autre pod commence : son « continue » n’arrive jamais.
  const path = net.createServer(client => {
    const target = net.connect(far.port, '127.0.0.1');
    links.add(client);
    for (const [one, other] of [[client, target], [target, client]]) { one.pipe(other); one.on('error', () => {}); one.on('close', () => other.destroy()); }
  }).listen(0, '127.0.0.1');
  await once(path, 'listening');
  t.after(() => path.close());
  const near = await pod(t, 'pod-b', { keys, owner: () => ({ name: 'pod-a', address: '127.0.0.1', port: path.address().port }) });
  let outcome;
  const page = http.createServer((request, response) => {
    outcome = near.relay.request({ board }, request, response, { person: () => 'Nour', allowed: () => true, answer: () => {} }).then(() => 'portée', error => error.code);
    void outcome.then(() => response.end());
  }).listen(0, '127.0.0.1');
  await once(page, 'listening');
  t.after(() => { page.closeAllConnections(); page.close(); });
  await fetch(`http://127.0.0.1:${page.address().port}/api/boards/${board}/x`, { method: 'DELETE' });
  assert.equal(await outcome, 'board_moving');
  assert.equal(served, 1);
});

test('les en-têtes de Canevif passent d’un pod à l’autre, sauf la marque du relais, que seul un pod écrit', async t => {
  const keys = [randomBytes(32)];
  let received;
  const far = await pod(t, 'pod-a', { mine: [board], keys, serve: (request, response) => {
    received = request.headersDistinct;
    response.writeHead(200, { 'X-Canevif-Essai': 'reponse', 'x-canevif-relay': 'invention' }).end();
  } });
  const near = await pod(t, 'pod-b', { keys, owner: () => ({ name: 'pod-a', address: '127.0.0.1', port: far.port }) });
  const page = http.createServer((request, response) => {
    near.relay.request({ board }, request, response, { person: () => 'Nour', allowed: () => true, answer: () => {} }).catch(() => response.destroy());
  }).listen(0, '127.0.0.1');
  await once(page, 'listening');
  t.after(() => { page.closeAllConnections(); page.close(); });
  const answer = await fetch(`http://127.0.0.1:${page.address().port}/api/boards/${board}/x`, { headers: { 'X-Canevif-Account': 'compte', 'X-Canevif-Relay': '{"client":"moi"}' } });
  assert.deepEqual(received['x-canevif-account'], ['compte']);
  assert.equal(received['x-canevif-relay'].length, 1);
  assert.equal(JSON.parse(received['x-canevif-relay'][0]).client, '192.0.2.1');
  assert.equal(answer.headers.get('x-canevif-essai'), 'reponse');
  assert.equal(answer.headers.get('x-canevif-relay'), null);
});

test('pendant une cession, plus rien n’entre, et le droit se vérifie avant d’attendre', async t => {
  const working = Promise.withResolvers();
  const gone = Promise.withResolvers();
  const { relay } = await pod(t, 'pod-a', { mine: [board], keys: [randomBytes(32)], owner: () => undefined, cede: () => gone.promise });
  const response = { destroyed: false };
  const first = relay.request({ board }, {}, response, { person: () => 'Nour', allowed: () => true, answer: () => working.promise });
  await new Promise(setImmediate);
  const moved = relay.move(board);
  assert.equal(relay.leaves(board), true);
  let entered = false;
  const second = relay.request({ board }, {}, response, { person: () => 'Luc', allowed: () => true, answer: () => { entered = true; } });
  second.catch(() => {});
  assert.equal(await relay.request({ board }, {}, response, { person: () => undefined, allowed: () => true, answer: () => 'refus' }), 'refus');
  // Une adresse que la route juge seule ne vaut pas droit de lire pour les suivantes.
  const asked = relay.request({ board, open: true }, {}, response, { person: () => 'Ana', allowed: () => false, answer: () => {} });
  asked.catch(() => {});
  assert.equal(await relay.request({ board }, {}, response, { person: () => 'Ana', allowed: () => false, answer: () => 'refus' }), 'refus');
  working.resolve('faite');
  assert.equal(await first, 'faite');
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(relay.leaves(board), true);
  assert.equal(entered, false);
  gone.resolve(true);
  assert.equal(await moved, true);
  assert.equal(relay.leaves(board), false);
  await assert.rejects(second, { code: 'board_moving' });
  await assert.rejects(asked, { code: 'board_moving' });
});

test('deux demandes de suite prennent la même connexion entre pods, sans refaire la poignée de main', async t => {
  const keys = [randomBytes(32)];
  const doors = new Set();
  const far = await pod(t, 'pod-a', { mine: [board], keys, serve: (request, response) => { doors.add(request.socket.remotePort); response.end(request.url); } });
  const near = await pod(t, 'pod-b', { keys, owner: () => ({ name: 'pod-a', address: '127.0.0.1', port: far.port }) });
  const page = http.createServer((request, response) => void near.relay.request({ board }, request, response, { person: () => 'Nour', allowed: () => true, answer: () => {} })).listen(0, '127.0.0.1');
  await once(page, 'listening');
  t.after(() => { page.closeAllConnections(); page.close(); });
  for (let turn = 0; turn < 6; turn++) {
    const path = `/api/boards/${board}/${turn}`;
    assert.equal(await fetch(`http://127.0.0.1:${page.address().port}${path}`).then(answer => answer.text()), path);
  }
  assert.ok(doors.size <= 2, `${doors.size} connexions`); // La sonde du pod peut en prendre une.
});

test('l’autre pod disparaît au milieu d’un envoi : la connexion de la page sert encore à la demande suivante', async t => {
  const keys = [randomBytes(32)];
  const far = await pod(t, 'pod-a', { mine: [board], keys, serve: request => { request.once('data', () => request.socket.destroy()); } });
  const near = await pod(t, 'pod-b', { keys, owner: () => ({ name: 'pod-a', address: '127.0.0.1', port: far.port }) });
  const outcomes = [];
  const page = http.createServer((request, response) => {
    if (request.method === 'GET') return void response.end('suivante');
    void near.relay.request({ board }, request, response, { person: () => 'Nour', allowed: () => true, answer: () => {} }).catch(error => { outcomes.push(error.code); response.writeHead(503); response.end(); });
  }).listen(0, '127.0.0.1');
  await once(page, 'listening');
  t.after(() => { page.closeAllConnections(); page.close(); });
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  t.after(() => agent.destroy());
  const ask = (method, body) => new Promise((resolve, reject) => {
    const call = http.request({ port: page.address().port, host: '127.0.0.1', method, path: `/api/boards/${board}/x`, agent, headers: body ? { 'Content-Length': body.length } : {}, signal: AbortSignal.timeout(5000) }, response => {
      let text = '';
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => resolve([response.statusCode, text]));
    });
    call.on('error', reject);
    call.end(body);
  });
  assert.equal((await ask('POST', Buffer.alloc(8 * 1024 * 1024)))[0], 503);
  assert.deepEqual(outcomes, ['board_moving']);
  assert.deepEqual(await ask('GET'), [200, 'suivante']);
});

test('un pod occupé, dont la machine répond, n’est pas pris pour un pod injoignable', async t => {
  const keys = [randomBytes(32)];
  const far = await pod(t, 'pod-a', { mine: [board], keys, serve: (_, response) => response.end('lu') });
  let tries = 0;
  // La connexion s’ouvre aussitôt ; la poignée de main attend, comme derrière cent vingt autres pages.
  const busy = net.createServer(client => {
    tries++;
    client.pause();
    client.on('error', () => {});
    setTimeout(() => { const target = net.connect(far.port, '127.0.0.1'); target.on('error', () => {}); client.pipe(target).pipe(client); client.on('close', () => target.destroy()); }, 900);
  }).listen(0, '127.0.0.1');
  await once(busy, 'listening');
  t.after(() => busy.close());
  const near = await pod(t, 'pod-b', { keys, owner: () => ({ name: 'pod-a', address: '127.0.0.1', port: busy.address().port }), limits: { connect: 300 } });
  const page = http.createServer((request, response) => {
    near.relay.request({ board }, request, response, { person: () => 'Nour', allowed: () => true, answer: () => {} }).catch(error => { response.statusCode = 503; response.end(error.code); });
  }).listen(0, '127.0.0.1');
  await once(page, 'listening');
  t.after(() => { page.closeAllConnections(); page.close(); });
  const answer = await fetch(`http://127.0.0.1:${page.address().port}/api/boards/${board}`);
  assert.deepEqual([answer.status, await answer.text()], [200, 'lu']);
  assert.ok(tries <= 2, `${tries} connexions : la demande et la sonde, sans reprise`);
});

test('un pod en service muet ne passe pas pour avoir la même clé : on redemande, puis on refuse en le nommant', async t => {
  const keys = [randomBytes(32)];
  const mute = net.createServer(socket => { socket.on('error', () => {}); }).listen(0, '127.0.0.1');
  await once(mute, 'listening');
  t.after(() => mute.close());
  const far = await pod(t, 'pod-a', { keys });
  const asleep = { name: 'pod-m', address: '127.0.0.1', port: mute.address().port };
  let list = () => [asleep];
  const near = await pod(t, 'pod-b', { keys, others: async () => list(), limits: { connect: 300, agree: 2000 } });
  await assert.rejects(near.relay.agree(), error => error.code === 'shared_keys_unchecked' && error.message.includes('pod-m'));
  // La base ne répond pas : rien n’est su non plus.
  list = () => undefined;
  await assert.rejects(near.relay.agree(), { code: 'shared_keys_unchecked' });
  // Il se réveille avec la bonne clé.
  let turn = 0;
  list = () => turn++ ? [{ name: 'pod-a', address: '127.0.0.1', port: far.port }] : [asleep];
  await near.relay.agree();
  assert.ok(turn > 1);
});

test('un pod qui se joint lui-même à l’adresse d’un autre ne passe pas pour cet autre', async t => {
  const keys = [randomBytes(32)];
  let self;
  const near = await pod(t, 'pod-b', { keys, others: async () => [{ name: 'pod-a', address: '127.0.0.1', port: self }], limits: { connect: 300, agree: 1000 } });
  self = near.port;
  await assert.rejects(near.relay.agree(), error => error.code === 'shared_keys_unchecked' && error.message.includes('pod-a'));
});

/** Ce que le pod d’entrée garde pour une page arrêtée, alors que le pod du tableau a tout remis et n’en répond plus. */
async function kept(t, { serve, upgrade, live = false }) {
  const keys = [randomBytes(32)];
  const far = await pod(t, 'pod-a', { mine: [board], keys, serve, upgrade });
  const near = await pod(t, 'pod-b', { keys, owner: () => ({ name: 'pod-a', address: '127.0.0.1', port: far.port }) });
  const person = { person: () => 'Luc', allowed: () => true, right: () => ({ boardId: board, userId: 'Luc' }), answer: () => {}, here: () => {}, stranger: () => {} };
  const entry = http.createServer((request, response) => void near.relay.request({ board }, request, response, person));
  entry.on('upgrade', (request, socket, head) => void near.relay.connect(board, request, socket, head, person));
  entry.listen(0, '127.0.0.1');
  await once(entry, 'listening');
  t.after(() => { entry.closeAllConnections(); entry.close(); });
  const page = net.connect(entry.address().port, '127.0.0.1');
  t.after(() => page.destroy());
  page.on('error', () => {});
  page.pause();
  page.write(`GET /api/boards/${board}/live HTTP/1.1\r\nHost: x\r\n${live ? 'Connection: Upgrade\r\nUpgrade: websocket\r\n' : 'Connection: close\r\n'}\r\n`);
  return { near, async rest() {
    let bytes = 0;
    page.on('data', chunk => { bytes += chunk.length; });
    page.resume();
    await once(page, 'close');
    return bytes;
  } };
}
const until = async ready => { for (let step = 0; !ready(); step++) { assert.ok(step < 500, 'attente trop longue'); await new Promise(resolve => setTimeout(resolve, 10)); } };

for (const live of [false, true]) test(`${live ? 'une liaison' : 'une réponse'} que le pod du tableau a fini de remettre s’arrête chez celui qui la porte`, async t => {
  let near;
  let [sent, done] = [0, false];
  /** Par morceaux, jusqu’à ce que le pod d’entrée retienne des octets : la mémoire du système change d’une machine à l’autre. */
  function fill(stream, last) {
    if (near?.relay.carried()[0]?.waits()) return last(() => { done = true; });
    sent += 64_000;
    stream.write(Buffer.alloc(64_000), () => setTimeout(fill, 1, stream, last));
  }
  const held = await kept(t, { live,
    serve: (_, response) => fill(response, end => response.end(end)),
    upgrade: (_, socket) => { socket.on('error', () => {}); socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'); fill(socket, end => end()); } });
  near = held.near;
  await until(() => done && near.relay.carried()[0].waits());
  const [load] = near.relay.carried();
  assert.equal(load.right.userId, 'Luc');
  load.cut();
  assert.ok(await held.rest() < sent, 'la suite est partie');
  await until(() => !near.relay.carried().length);
});

test('une écriture qui n’a pas encore sa réponse n’est pas coupée : c’est peut-être elle qui retire le droit', async t => {
  const keys = [randomBytes(32)];
  const answer = Promise.withResolvers();
  const far = await pod(t, 'pod-a', { mine: [board], keys, serve: (_, response) => { void answer.promise.then(() => response.end('retiré')); } });
  const near = await pod(t, 'pod-b', { keys, owner: () => ({ name: 'pod-a', address: '127.0.0.1', port: far.port }) });
  const page = http.createServer((request, response) => void near.relay.request({ board }, request, response, { person: () => 'Luc', allowed: () => true, right: () => ({ boardId: board, userId: 'Luc' }), answer: () => {} })).listen(0, '127.0.0.1');
  await once(page, 'listening');
  t.after(() => { page.closeAllConnections(); page.close(); });
  const asked = fetch(`http://127.0.0.1:${page.address().port}/api/boards/${board}/share`, { method: 'DELETE' });
  await until(() => near.relay.carried().length);
  near.relay.carried()[0].cut();
  answer.resolve();
  assert.equal(await (await asked).text(), 'retiré');
});

test('une lecture coupée avant d’avoir rien montré se refait', async t => {
  const keys = [randomBytes(32)];
  let served = 0;
  const far = await pod(t, 'pod-a', { mine: [board], keys, serve: (_, response) => { if (++served > 1) response.end('lu'); } });
  const near = await pod(t, 'pod-b', { keys, owner: () => ({ name: 'pod-a', address: '127.0.0.1', port: far.port }) });
  const page = http.createServer((request, response) => void near.relay.request({ board }, request, response, { person: () => 'Nour', allowed: () => true, answer: () => {} })).listen(0, '127.0.0.1');
  await once(page, 'listening');
  t.after(() => { page.closeAllConnections(); page.close(); });
  const asked = fetch(`http://127.0.0.1:${page.address().port}/api/boards/${board}/synced-copies`);
  await until(() => served === 1);
  near.relay.carried()[0].cut();
  assert.equal(await (await asked).text(), 'lu');
  await until(() => !near.relay.carried().length);
});
