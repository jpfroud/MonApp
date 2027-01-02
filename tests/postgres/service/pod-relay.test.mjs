/** Relais entre pods (server/pod-relay.mjs) : plusieurs serveurs complets sur la même base, des pages réparties, un tableau qui change de pod. */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdir, readFile, readlink } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { before, describe, test } from 'node:test';
import { WebSocket } from 'ws';
import { account, connectBoard, request } from '../../product/support.mjs';
import { holder, keyFolder, page, serve, stored, workshop } from './pod-servers.mjs';
import { query, serviceBase, until } from './support.mjs';

const options = { timeout: 120_000 };
const sticky = (text = 'Idée') => ({ id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 80, h: 60, text } });
async function open(server, board, cookie, headers) {
  const live = connectBoard(server.url, board, cookie, [], headers);
  await live.open;
  live.scope = (await live.next(({ type }) => type === 'snapshot')).draftScope;
  return live;
}
const add = (live, op) => live.send({ type: 'op', draftScope: live.scope, op });
/** Octets de cette liaison locale que le système garde, des deux côtés ; undefined si le serveur l’a coupée. */
async function inSystem({ localPort, remotePort }) {
  const hex = port => port.toString(16).toUpperCase().padStart(4, '0');
  const rows = (await Promise.all(['tcp', 'tcp6'].map(name => readFile(`/proc/net/${name}`, 'utf8').catch(() => '')))).join('').split('\n').map(line => line.trim().split(/\s+/u));
  const one = (from, to) => rows.find(row => row[1]?.endsWith(`:${hex(from)}`) && row[2]?.endsWith(`:${hex(to)}`) && row[3] === '01')?.[4].split(':').map(value => parseInt(value, 16));
  const [here, there] = [one(localPort, remotePort), one(remotePort, localPort)];
  return here && there ? here[1] + there[0] : undefined;
}
/** Rien de confirmé ne manque, rien n’est en double : une ligne par objet, une révision par écriture. */
async function verify(base, board, pages, others = 0) {
  const confirmed = pages.flatMap(item => [...item.confirmed]);
  const kept = await stored(base, board);
  for (const id of confirmed) assert.ok(kept.has(id), 'écriture confirmée perdue');
  // Au plus une écriture par page attend encore son accusé : tout le reste serait un double.
  assert.ok(kept.size <= confirmed.length + pages.length + others, `${kept.size} objets pour ${confirmed.length} accusés`);
  const [{ count }] = await query(base.name, 'SELECT count(*)::int AS count FROM board_operations WHERE board_id = $1', [board]);
  assert.equal(count, kept.size, 'une écriture enregistrée deux fois');
  return confirmed.length;
}

describe('relais entre pods', { concurrency: 4 }, () => {
  // Les deux comptes se créent avec la première base : ensemble, quatre essais les créeraient à la fois.
  before(async t => { await serviceBase({ after: () => {} }, { migrated: false }); });
  test('deux personnes sur deux pods partagent le même tableau : gestes, curseurs, commentaires, erreurs et droits', options, async t => {
    const { base, servers: [a, b], people, board } = await workshop(t);
    const near = await open(a, board, people[0].cookie);
    const far = await open(b, board, people[1].cookie);
    assert.equal(await holder(base, board), 'pod-a');
    const mine = sticky('Près');
    add(near, mine);
    await far.next(({ op }) => op?.id === mine.id);
    const theirs = sticky('Loin');
    add(far, theirs);
    await near.next(({ op }) => op?.id === theirs.id);
    far.send({ type: 'presence', x: 12, y: 34, active: true });
    await near.next(({ type, peers }) => type === 'presence' && peers?.some(({ userId, x, y }) => userId === people[1].id && x === 12 && y === 34));
    // Une demande HTTP passe par le même chemin, corps compris, et la salle de l’autre pod l’apprend.
    const said = await request(b.url, `/api/boards/${board}/comments`, { cookie: people[1].cookie, method: 'POST', body: { text: 'Bonjour', x: 0, y: 0 } });
    assert.equal(said.status, 201, JSON.stringify(said.data));
    await near.next(({ type, comment }) => type === 'comment' && comment.text === 'Bonjour');
    const whole = await request(b.url, `/api/boards/${board}`, { cookie: people[1].cookie });
    assert.deepEqual(whole.data.objects.map(({ id }) => id).sort(), [mine.object.id, theirs.object.id].sort());
    // Mêmes refus des deux côtés.
    const stranger = await account(b.url, 'Ana');
    const refusals = [];
    for (const [server, target] of [[a, board], [b, board], [a, randomUUID()], [b, randomUUID()]]) {
      const { status, data } = await request(server.url, `/api/boards/${target}/comments`, { cookie: stranger.cookie, method: 'POST', body: { text: 'Non', x: 0, y: 0 } });
      refusals.push({ status, data });
    }
    for (const refusal of refusals) assert.deepEqual(refusal, refusals[0]);
    assert.equal(refusals[0].status, 404);
    // Retiré du tableau par une demande faite sur un pod : la page servie par l’autre se ferme.
    const closed = once(far.socket, 'close');
    const removed = await request(b.url, `/api/boards/${board}/share?member=${people[1].id}`, { cookie: people[0].cookie, method: 'DELETE' });
    assert.equal(removed.status, 200, JSON.stringify(removed.data));
    // Le pod qui porte la page apprend aussi le retrait par la base : il peut la couper (1012) avant que l’adieu du pod du tableau (1008) ne le traverse.
    const [code] = await closed;
    assert.ok([1008, 1012].includes(code), `fermée avec ${code}`);
    const heard = [];
    far.socket.on('message', raw => heard.push(raw));
    const after = sticky('Après');
    add(near, after);
    await near.next(({ op }) => op?.id === after.id);
    // La page qui revient est refusée par les deux pods, et n’a rien reçu depuis sa coupure.
    for (const server of [a, b]) {
      const back = connectBoard(server.url, board, people[1].cookie);
      back.open.catch(() => {});
      const [, answer] = await once(back.socket, 'unexpected-response');
      assert.equal(answer.statusCode, 404);
      answer.destroy();
    }
    assert.equal(heard.length, 0);
    near.socket.terminate();
    far.socket.terminate();
  });

  test('un favori se met et se retire depuis chaque pod, que le tableau soit tenu ici, ailleurs ou nulle part', options, async t => {
    const { base, servers: [a, b], people: [{ cookie }], board } = await workshop(t);
    const star = async (server, id, method) => {
      const { status, data } = await request(server.url, `/api/boards/${id}/favorite`, { cookie, method });
      assert.deepEqual({ status, data }, { status: 200, data: { favorite: method === 'PUT' } });
      const { data: { boards } } = await request(a.url, '/api/boards', { cookie });
      assert.equal(Boolean(boards.find(item => item.id === id).favorite), method === 'PUT');
    };
    const { data: { board: { id: idle } } } = await request(a.url, '/api/boards', { cookie, method: 'POST', body: { name: 'Jamais ouvert' } });
    for (const server of [a, b]) for (const method of ['PUT', 'DELETE']) await star(server, idle, method);
    const live = await open(a, board, cookie);
    assert.equal(await holder(base, board), 'pod-a');
    for (const server of [a, b]) for (const method of ['PUT', 'DELETE']) await star(server, board, method);
    live.socket.terminate();
  });

  test('le port interne refuse sans clé, avec une autre clé, en clair, et ne sert que les tableaux de son pod', options, async t => {
    const { servers: [a, b], people, board } = await workshop(t);
    await open(a, board, people[0].cookie);
    const channel = { host: '127.0.0.1', port: a.door, ciphers: 'ECDHE-PSK-CHACHA20-POLY1305', minVersion: 'TLSv1.2', maxVersion: 'TLSv1.2', agent: false, checkServerIdentity: () => undefined };
    const ask = more => new Promise(resolve => {
      const call = https.request({ ...channel, method: 'GET', path: `/api/boards/${board}`, ...more }, response => { response.resume(); resolve(response.statusCode); });
      call.on('error', error => resolve(error.code));
      call.end();
    });
    const refused = answer => assert.match(String(answer), /^(EPROTO|ECONNRESET|ERR_SSL\w*)$/u);
    refused(await ask({ rejectUnauthorized: false, ciphers: 'DEFAULT', minVersion: undefined, maxVersion: undefined }));
    refused(await ask({ pskCallback: () => ({ psk: randomBytes(32), identity: 'pod-b' }) }));
    refused(await ask({ pskCallback: () => ({ psk: randomBytes(32), identity: `${a.keyName}.pod-b` }) }));
    assert.match(await new Promise(resolve => http.get(`http://127.0.0.1:${a.door}/api/boards/${board}`, response => resolve(String(response.statusCode))).on('error', error => resolve(error.code))), /ECONNRESET|EPIPE|HPE_/u);
    // Avec la clé : rien d’autre que les tableaux tenus ici, et seulement avec la provenance qu’un pod donne.
    const known = { pskCallback: () => ({ psk: a.key, identity: `${a.keyName}.pod-b` }) };
    const from = { 'x-canevif-relay': JSON.stringify({ client: '192.0.2.1', encrypted: false }), Cookie: people[0].cookie, Host: 'canevif.test' };
    assert.equal(await ask({ ...known, headers: from }), 200);
    assert.equal(await ask({ ...known, headers: { ...from, Cookie: '' } }), 401);
    assert.equal(await ask({ ...known, headers: { Cookie: people[0].cookie } }), 421);
    assert.equal(await ask({ ...known, headers: { ...from, 'x-canevif-relay': '{"client":"moi"}' } }), 421);
    for (const path of ['/', '/api/auth/me', '/api/boards', '/api/health', `/api/boards/${randomUUID()}`]) assert.equal(await ask({ ...known, headers: from, path }), 421, path);
    // Une lecture avec un corps ferme la connexion : rien de ce qui la suit ne se lit.
    assert.equal(await ask({ ...known, headers: { ...from, 'Content-Length': 5 } }), 'ECONNRESET');
    assert.equal(await ask({ ...known, headers: { ...from, 'Transfer-Encoding': 'chunked' } }), 'ECONNRESET');
    // Une connexion enregistrée ne se rejoue pas : chacune a ses propres clés.
    const recorded = [];
    const spy = net.createServer(client => {
      const target = net.connect(a.door, '127.0.0.1');
      client.on('data', chunk => { recorded.push(chunk); target.write(chunk); });
      target.pipe(client);
      client.on('error', () => {}); target.on('error', () => {}); client.on('close', () => target.destroy());
    });
    await new Promise(resolve => spy.listen(0, '127.0.0.1', resolve));
    t.after(() => spy.close());
    assert.equal(await ask({ ...known, headers: from, port: spy.address().port }), 200);
    const replayed = net.connect(a.door, '127.0.0.1');
    let answer = Buffer.alloc(0);
    replayed.on('data', chunk => { answer = Buffer.concat([answer, chunk]); });
    replayed.on('error', () => {});
    for (const chunk of recorded) { replayed.write(chunk); await pause(50); }
    if (!replayed.closed) await Promise.race([once(replayed, 'close'), pause(5000)]);
    assert.ok(replayed.closed || replayed.destroyed, 'le rejeu garde sa connexion');
    assert.ok(!answer.includes('HTTP/1.1'));
    // Une adresse détournée ne fait pas passer un jeton inventé pour une session.
    const { port } = new URL(b.url);
    for (const path of [`/api/v1/../boards/${board}`, `/api/v1/../boards/${board}/membership`]) assert.equal(await new Promise(resolve => http.get({ host: '127.0.0.1', port, path, headers: { Authorization: `Bearer canevif_note_${randomBytes(32).toString('base64url')}` } }, response => { response.resume(); resolve(response.statusCode); })), 401, path);
    // Le port public ignore la marque du relais.
    const marked = await fetch(`${a.url}/api/boards/${board}`, { headers: { 'x-canevif-relay': JSON.stringify({ client: '192.0.2.1' }) } });
    assert.equal(marked.status, 401);
  });

  test('un pod dont la clé diffère ne démarre pas, et le dit sans rien en montrer ; une rotation passe pod par pod', options, async t => {
    const base = await serviceBase(t);
    const [old, next, other] = Array.from({ length: 3 }, () => randomBytes(32).toString('hex'));
    const pod = (name, current, accepted) => serve(t, base.address(), name, { CANEVIF_KEYS: keyFolder(current, accepted) });
    let latest = await pod('pod-a', old);
    const differs = async starting => assert.rejects(starting, error => {
      assert.match(error.message, /CANEVIF_KEYS: this pod does not have the same key as pod-[a-z0-9]+\./u);
      for (const secret of [old, next, other]) assert.ok(!error.message.includes(secret.slice(0, 12)));
      return true;
    });
    // Une autre clé ; la nouvelle clé sans avoir commencé par la faire relire.
    await Promise.all([differs(pod('pod-x', other)), differs(pod('pod-y', next, old))]);
    // Les trois passages prévus, un pod à la fois, chacun avec les pods du passage d’avant.
    for (const [index, [current, accepted]] of [[old, next], [next, old], [next]].entries()) {
      const arrived = await pod(`pod-${index}`, current, accepted);
      latest.child.kill('SIGTERM');
      assert.equal((await once(latest.child, 'exit'))[0], 0, latest.child.said);
      latest = arrived;
    }
    await differs(pod('pod-z', old));
  });

  test('le réseau coupé entre deux pods vivants se lit au journal, puis son retour', options, async t => {
    const limits = { silence: 500, probe: 300, unreachable: 2500, handshake: 5000 };
    const { base, servers: [a, b], people, board } = await workshop(t, { limits });
    await open(a, board, people[0].cookie);
    const deaf = net.createServer(socket => socket.on('error', () => {})).listen(0, '127.0.0.1');
    await once(deaf, 'listening');
    t.after(() => deaf.close());
    // L’autre pod cherche désormais celui-ci à une porte qui ne répond pas ; son bail, lui, se renouvelle.
    await query(base.name, 'UPDATE cv_pods SET port = $1 WHERE name = $2', [deaf.address().port, 'pod-a']);
    const lines = text => b.child.said.split('\n').filter(line => line.includes(text));
    const knock = () => { const { socket, open: opened } = connectBoard(b.url, board, people[1].cookie); opened.catch(() => {}); return socket; };
    const waiting = [knock(), knock()];
    await until(() => lines('pod-a is alive but does not answer').length, 20_000);
    await pause(1500);
    assert.equal(lines('pod-a is alive but does not answer').length, 1, 'dit une fois, pas à chaque demande');
    for (const socket of waiting) socket.terminate();
    await query(base.name, 'UPDATE cv_pods SET port = $1 WHERE name = $2', [a.door, 'pod-a']);
    await until(async () => { const live = connectBoard(b.url, board, people[1].cookie); return Promise.race([live.open.then(() => true, () => false), pause(3000, false)]); }, 30_000);
    await until(() => lines('pod-a answers again').length, 10_000);
  });
  test('un corps joint à une lecture ne déborde pas sur la demande d’une autre personne', options, async t => {
    const { servers: [a, b], people, board } = await workshop(t);
    const near = await open(a, board, people[0].cookie);
    const { port } = new URL(b.url);
    for (const method of ['GET', 'HEAD']) for (const body of ['x'.repeat(5000), `GET /api/boards/${board} HTTP/1.1\r\nHost: x\r\n\r\n`]) {
      const raw = net.connect(port, '127.0.0.1');
      raw.on('error', () => {});
      raw.resume();
      raw.write(`${method} /api/boards/${board}/activities HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nCookie: ${people[0].cookie}\r\nContent-Length: ${body.length + 40}\r\n\r\n${body}`);
      await pause(150);
      const answers = await Promise.all(Array.from({ length: 5 }, () => fetch(`${b.url}/api/boards/${board}`, { headers: { Cookie: people[1].cookie }, signal: AbortSignal.timeout(5000) }).then(async answer => [answer.status, await answer.text()])));
      for (const answer of answers) { assert.equal(answer[0], 200); assert.deepEqual(answer, answers[0]); }
      raw.destroy();
    }
    near.socket.terminate();
  });

  test('un tableau archivé se rétablit depuis chaque pod', options, async t => {
    const { servers: [a, b], people, board } = await workshop(t);
    const by = (server, action, cookie = people[0].cookie) => request(server.url, `/api/boards/${board}/${action}`, { cookie, method: 'POST', body: {} });
    for (const server of [a, b]) {
      const archived = await by(a, 'archive');
      assert.equal(archived.status, 200, JSON.stringify(archived.data));
      await pause(4000); // Plus personne ne tient ce tableau.
      const stranger = await account(server.url, 'Ana');
      assert.equal((await by(server, 'restore', stranger.cookie)).status, 404);
      const restored = await by(server, 'restore');
      assert.equal(restored.status, 200, JSON.stringify(restored.data));
    }
  });

  test('des demandes qui n’avancent pas ne prennent ni la place des autres, ni la leur longtemps', options, async t => {
    const { servers: [a, b], people, board } = await workshop(t, { limits: { person: 2, stalled: 2500 } });
    const near = await open(a, board, people[0].cookie);
    const slow = () => {
      const call = http.request(`${b.url}/api/boards/${board}/comments`, { method: 'POST', headers: { Cookie: people[1].cookie, Origin: b.url, 'Content-Type': 'application/json', 'Content-Length': 100 } });
      const ended = new Promise(resolve => { call.on('response', answer => { answer.resume(); resolve(answer.statusCode); }); call.on('error', error => resolve(error.code)); });
      call.write('{');
      return ended;
    };
    const held = [slow(), slow()];
    await pause(500);
    const read = cookie => request(b.url, `/api/boards/${board}`, { cookie });
    assert.equal((await read(people[1].cookie)).status, 503);
    assert.equal((await read(people[0].cookie)).status, 200);
    assert.deepEqual(await Promise.all(held), [503, 503]);
    assert.equal((await read(people[1].cookie)).status, 200);
    near.socket.terminate();
  });

  test('un corps lourd passe entier, et une page qui ne lit plus ne retient pas les autres', options, async t => {
    const { servers: [a, b], people, board } = await workshop(t);
    const near = await open(a, board, people[0].cookie);
    const deaf = await open(b, board, people[1].cookie);
    const third = await open(b, board, people[0].cookie);
    deaf.socket._socket.pause();
    const text = 'x'.repeat(4000);
    /** Comme la vraie page : l’écriture suivante attend l’accusé. Sans lui, un serveur qui cale recevrait plus de 120 messages d’un coup et fermerait la page. */
    const save = async (writer, op) => {
      for (;;) {
        const reply = writer.fresh(({ opId, op: seen }) => opId === op.id || seen?.id === op.id, 10_000);
        add(writer, op);
        const { type, code } = await reply;
        if (type !== 'error') return op;
        assert.equal(code, 'rate_limited');
        await pause(300);
      }
    };
    let last;
    for (let turn = 0; turn < 150; turn++) {
      last = await save(near, sticky(text));
      // Une machine rapide dépasserait 120 messages dans la seconde : le serveur fermerait cette page.
      await pause(12);
    }
    await third.next(({ op }) => op?.id === last.id, 10_000);
    // Assez pour remplir les tampons du système : ce que la page sourde n’a pas, un pod le garde vraiment.
    const others = await Promise.all([0, 1, 2].map(rank => open(a, board, people[rank % 2].cookie)));
    let sent = 150 * text.length;
    const blocked = async () => { const kept = await inSystem(deaf.socket._socket); return kept === undefined ? Infinity : sent - kept; };
    for (const end = performance.now() + 60_000; await blocked() < 2_000_000;) {
      assert.ok(performance.now() < end, 'la page sourde n’a jamais été bloquée');
      for (let turn = 0; turn < 25; turn++) {
        await Promise.all([near, ...others].map(writer => save(writer, { id: randomUUID(), kind: 'update', objectId: last.object.id, patch: { text: text.slice(8) + randomBytes(4).toString('hex') } })));
        sent += 4 * text.length;
        await pause(30);
      }
    }
    t.diagnostic(`${Math.round(sent / 1e6)} Mo envoyés, dont ${Math.round((await inSystem(deaf.socket._socket) ?? 0) / 1e3)} Ko dans les tampons du système`);
    const asked = performance.now();
    const seen = sticky('Encore là');
    add(near, seen);
    await third.next(({ op }) => op?.id === seen.id, 5000);
    t.diagnostic(`vu par une autre page du même pod en ${Math.round(performance.now() - asked)} ms`);
    for (const live of others) live.socket.terminate();
    const whole = await request(b.url, `/api/boards/${board}`, { cookie: people[1].cookie });
    assert.equal(whole.data.objects.length, 151);
    for (const live of [near, deaf, third]) live.socket.terminate();
  });

  test('arrêt d’un pod pendant que dix pages écrivent : les tableaux passent à l’autre, rien ne se perd', options, async t => {
    const { base, servers, people, board } = await workshop(t);
    const first = await open(servers[0], board, people[0].cookie);
    const pages = Array.from({ length: 10 }, (_, index) => page([servers[index % 2], servers[1]], board, people[index % 2].cookie));
    await until(() => pages.every(({ confirmed }) => confirmed.size > 10));
    first.socket.close();
    const codes = pages.map(item => item.codes);
    // Des demandes HTTP continuent par l’autre pod : une cession les fait attendre, elle n’en refuse aucune.
    const answers = [];
    let asking = true;
    const comments = (async () => {
      while (asking) {
        answers.push((await request(servers[1].url, `/api/boards/${board}/comments`, { cookie: people[1].cookie, method: 'POST', body: { text: `Remarque ${answers.length}`, x: 0, y: 0 } })).status);
        await pause(60);
      }
    })();
    const signal = performance.now();
    servers[0].child.kill('SIGTERM');
    const [code] = await once(servers[0].child, 'exit');
    assert.equal(code, 0, servers[0].child.said);
    t.diagnostic(`arrêt en ${Math.round(performance.now() - signal)} ms`);
    assert.ok(performance.now() - signal < 8000, 'le pod a tout rendu et reste là');
    asking = false;
    await comments;
    assert.deepEqual([...new Set(answers)], [201], JSON.stringify(answers));
    assert.equal((await query(base.name, 'SELECT count(*)::int AS count FROM comments WHERE board_id = $1', [board]))[0].count, answers.length);
    await until(async () => await holder(base, board) === 'pod-b');
    const before = pages.map(({ confirmed }) => confirmed.size);
    await until(() => pages.every(({ confirmed }, index) => confirmed.size > before[index] + 10));
    for (const item of pages) await item.stop();
    t.diagnostic(`plus long silence : ${Math.max(...pages.map(({ longest }) => longest()))} ms ; fermetures : ${JSON.stringify(codes.flat())}`);
    assert.ok(codes.flat().every(value => value !== 1006), 'une page a été coupée sans explication');
    await verify(base, board, pages);
  });

  test('cent vingt éditeurs répartis sur deux pods, celui du tableau s’arrête : chaque accusé reste vrai, une seule fois', options, async t => {
    const { base, servers, people, board } = await workshop(t, { accounts: 6 });
    const first = await open(servers[0], board, people[0].cookie);
    assert.equal(await holder(base, board), 'pod-a');
    const pages = [];
    for (let index = 0; index < 120; index++) {
      pages.push(page([servers[index % 2], servers[1]], board, people[index % 6].cookie, { pace: 1500 }));
      await pause(15);
    }
    await until(() => pages.every(({ confirmed }) => confirmed.size > 2), 30_000);
    first.socket.close();
    servers[0].child.kill('SIGTERM');
    const [code] = await once(servers[0].child, 'exit');
    assert.equal(code, 0, servers[0].child.said);
    const before = pages.map(({ confirmed }) => confirmed.size);
    await until(() => pages.every(({ confirmed }, index) => confirmed.size > before[index] + 2), 30_000);
    await Promise.all(pages.map(item => item.stop()));
    const silences = pages.map(({ longest }) => longest() - 1500).toSorted((a, b) => a - b);
    const total = await verify(base, board, pages);
    t.diagnostic(`${total} accusés ; attente en plus du rythme : médiane ${silences[60]} ms, plus longue ${silences.at(-1)} ms`);
    assert.ok(pages.flatMap(({ codes }) => codes).every(value => value === 1012));
  });

  for (const [what, act] of [
    ['figé', async ({ servers: [a] }) => { a.child.kill('SIGSTOP'); return () => a.child.kill('SIGCONT'); }],
    ['isolé de la base', async ({ link }) => { await link.cut(); return () => link.restore(); }],
    ['tué', async ({ servers: [a] }) => { a.child.kill('SIGKILL'); return () => {}; }],
  ]) test(`pod du tableau ${what} : les pages servies par l’autre reprennent en quelques secondes`, options, async t => {
    const scene = await workshop(t, { through: what.startsWith('isolé') });
    const { base, servers, people, board } = scene;
    const first = await open(servers[0], board, people[0].cookie);
    const pages = people.map(({ cookie }) => page([servers[1]], board, cookie));
    await until(() => pages.every(({ confirmed }) => confirmed.size > 10));
    first.socket.terminate();
    assert.equal(await holder(base, board), 'pod-a');
    const before = pages.map(({ confirmed }) => confirmed.size);
    const undo = await act(scene);
    await until(() => pages.every(({ confirmed }, index) => confirmed.size > before[index] + 10), 25_000);
    t.diagnostic(`plus long silence : ${Math.max(...pages.map(({ longest }) => longest()))} ms`);
    assert.ok(pages.every(({ longest }) => longest() < 12_000), 'reprise trop lente');
    assert.equal(await holder(base, board), 'pod-b');
    await undo();
    await pause(2000);
    for (const item of pages) await item.stop();
    await verify(base, board, pages);
  });

  test('un seul pod : aucun port de plus, aucune trace du relais', options, async t => {
    const base = await serviceBase(t);
    const alone = await serve(t, base.address());
    const own = `/proc/${alone.child.pid}`;
    const sockets = new Set((await Promise.all((await readdir(`${own}/fd`)).map(name => readlink(`${own}/fd/${name}`).catch(() => '')))).map(link => /^socket:\[(\d+)\]$/u.exec(link)?.[1]));
    const listening = (await Promise.all(['tcp', 'tcp6'].map(name => readFile(`${own}/net/${name}`, 'utf8').catch(() => '')))).join('\n').split('\n').map(line => line.trim().split(/\s+/u)).filter(line => line[3] === '0A' && sockets.has(line[9]));
    assert.equal(listening.length, 1);
  });

  test('un pod ajouté reçoit des tableaux d’un pod chargé, pendant qu’on y écrit', options, async t => {
    const scene = await workshop(t, { limits: { gap: 4, balance: 1000 } });
    const { base, servers, people, board } = scene;
    const { data } = await request(servers[0].url, '/api/boards', { cookie: people[0].cookie, method: 'POST', body: { name: 'Autre' } });
    const other = data.board.id;
    const heavy = await Promise.all(Array.from({ length: 9 }, () => open(servers[0], board, people[0].cookie)));
    const moved = await open(servers[0], other, people[0].cookie);
    // Des pages arrivent par le pod ajouté : il transporte, donc il se fait connaître.
    const pages = [page([servers[1]], other, people[0].cookie), page([servers[1]], other, people[0].cookie)];
    moved.socket.close();
    await until(async () => await holder(base, other) === 'pod-b', 20_000);
    assert.equal(await holder(base, board), 'pod-a', 'le tableau trop gros ne bouge pas');
    const before = pages.map(({ confirmed }) => confirmed.size);
    await until(() => pages.every(({ confirmed }, index) => confirmed.size > before[index] + 10));
    for (const item of pages) await item.stop();
    await verify(base, other, pages);
    for (const live of heavy) live.socket.terminate();
  });
});
