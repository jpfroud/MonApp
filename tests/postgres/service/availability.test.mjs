/** Attente du serveur et visiteurs nombreux (lot 106) : le fil principal ne s’absente jamais plus de 200 ms. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { account, connectBoard, request } from '../../product/support.mjs';
import { serviceBase } from './support.mjs';
import { create, sticky, visitorServer } from '../../support/visitor-guests.mjs';
import { holdBoard, longestStop, waiting, workshop } from './workshop.mjs';

const undo = [];
before(async () => {
  const model = await serviceBase({ after: work => undo.unshift(work) }, { contracts: ['workspace-administration'] });
  process.env.CANEVIF_TEST_SERVED = model.name;
});
after(async () => { for (const work of undo) await work(); });

const note = (text = 'Idée') => ({ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 80, h: 60, text });
const health = async f => assert.equal((await fetch(`${f.app.url}/api/health`)).status, 200);

test('attente du serveur : une commande d’atelier prend sa place derrière les gestes reçus', { timeout: 60_000 }, async t => {
  const f = await workshop(t);
  const id = await f.board();
  const reader = await account(f.app.url, 'Lou');
  await f.call(f.owner, `/api/boards/${id}/share`, 'POST', { email: reader.email, role: 'viewer' });
  const [writer, watcher, host] = [await f.join(f.editor, id), await f.join(reader, id), await f.join(f.owner, id)];
  const { released } = await f.hold(id, 2000);
  let over = false;
  void released.then(() => { over = true; });
  const zones = [0, 700].map(x => ({ id: randomUUID(), type: 'frame', x, y: 0, w: 600, h: 400, text: `Groupe ${x}` }));
  const sent = zones.map(object => writer.write({ kind: 'create', object }));
  await f.waits();
  const stopped = await longestStop(async () => {
    watcher.send({ type: 'tout-autre-chose' });
    assert.equal((await watcher.next(({ type }) => type === 'error')).code, 'invalid_request');
    watcher.send({ type: 'breakout-stop', draftScope: randomUUID(), id: randomUUID() });
    assert.equal((await watcher.next(({ code }) => code === 'breakout_forbidden')).type, 'error');
    host.send({ type: 'breakout-start', draftScope: host.scope, rooms: zones.map(({ id: frameId, text: name }) => ({ frameId, name })), assignments: [] });
    host.write({ kind: 'update', objectId: zones[0].id, patch: { text: 'Après' } });
    await health(f);
    assert.equal(over, false, 'personne n’a attendu le tableau occupé');
  });
  assert.ok(stopped < 200, `arrêt de ${stopped} ms`);
  await writer.answered(sent[1]);
  // La zone venait d’être créée devant : la commande la trouve, et la modification suivante passe derrière elle.
  const started = await host.next(({ type, session }) => type === 'breakout-state' && session || type === 'error', 10_000);
  assert.equal(started.type, 'breakout-state', JSON.stringify(started));
});

test('gestes reçus, puis rôle abaissé : rien de reçu ne manque, rien de plus n’entre', { timeout: 60_000 }, async t => {
  const f = await workshop(t);
  const id = await f.board();
  const writer = await f.join(f.editor, id);
  const { released } = await f.hold(id, 900);
  const sent = Array.from({ length: 40 }, () => writer.write({ kind: 'create', object: note() }));
  await f.waits();
  // Un refus immédiat, envoyé derrière eux : quand il revient, les quarante gestes sont au serveur.
  writer.send({ type: 'presence', x: 'ici' });
  await writer.next(({ type }) => type === 'error');
  await f.call(f.owner, `/api/boards/${id}/share`, 'POST', { email: f.editor.email, role: 'viewer' });
  await released;
  assert.deepEqual(await f.recorded(f.editor, id), sent);
  const late = connectBoard(f.app.url, id, f.editor.cookie);
  t.after(() => late.socket.terminate());
  await late.next(({ type }) => type === 'snapshot');
  late.send({ type: 'op', draftScope: writer.scope, op: { id: randomUUID(), kind: 'create', object: note() } });
  assert.equal((await late.next(({ type }) => type === 'error')).code, 'write_scope_changed');
  assert.deepEqual(await f.recorded(f.editor, id), sent);
});

test('attente du serveur : une visite qui part garde ce qu’elle a envoyé', { timeout: 60_000 }, async t => {
  const names = ['CANEVIF_BOARD_NOTE_API', 'CANEVIF_ACTIVITY_AUDIENCE'];
  for (const name of names) process.env[name] = '1';
  t.after(() => { for (const name of names) delete process.env[name]; });
  const server = await visitorServer(t);
  const owner = await server.account('Nour');
  const board = await server.board(owner, 'Atelier', [sticky(0, 0)]);
  const link = await server.link(owner, board);
  const guest = await server.guest(link);
  const { status, data: { token } } = await server.call(`/api/boards/${board}/note-grants`, { ...owner, method: 'POST', body: { label: 'Relevé', lifetime: '1h' } });
  assert.equal(status, 201);
  const { released } = await holdBoard(server.base, board, 1500);
  let over = false;
  void released.then(() => { over = true; });
  let answers;
  const object = sticky(300, 0);
  const stopped = await longestStop(async () => {
    const written = guest.edit([create(object)]);
    await waiting(server.base);
    const noteByToken = server.call(`/api/v1/boards/${board}/sticky-notes`, { method: 'POST', body: { text: 'Par jeton', x: 0, y: 500 },
      headers: { Authorization: `Bearer ${token}`, 'Idempotency-Key': randomUUID(), Origin: undefined } });
    const nobody = await server.call('/api/visitors/session', { method: 'DELETE' });
    assert.equal(nobody.status, 200);
    const unknown = await server.call('/api/visitors/session', { method: 'DELETE', cookie: `__Host-canevif_visitor=${'A'.repeat(43)}` });
    assert.equal(unknown.status, 200);
    assert.equal((await server.call('/api/audience/join', { method: 'POST', body: { code: 'ABCD1EFGH2' } })).status, 404);
    assert.equal(over, false, 'ce qui n’écrit rien n’attend personne');
    const left = server.call('/api/visitors/session', { method: 'DELETE', cookie: guest.cookie, headers: guest.headers });
    const entered = server.call('/api/visitors/redeem', { method: 'POST', body: { token: link.token } });
    assert.equal((await server.call('/api/health')).status, 200);
    assert.equal(over, false);
    answers = await Promise.all([written, noteByToken, left, entered]);
  });
  assert.deepEqual(answers.map(answer => answer.status), [200, 201, 200, 200], JSON.stringify(answers.map(({ data }) => data?.code)));
  assert.ok(stopped < 200, `arrêt de ${stopped} ms`);
  const { objects } = await server.scene(owner, board);
  assert.ok(objects.some(({ id }) => id === object.id), 'le post-it envoyé avant de partir est là');
  assert.ok(objects.some(({ text }) => text === 'Par jeton'));
  assert.equal((await server.call('/api/visitors/board', { cookie: guest.cookie, headers: guest.headers })).status, 401, 'la visite est bien finie');
});

test('visiteurs nombreux : le serveur répond au calme comme pendant qu’un membre écrit, et chacun reçoit tout', { timeout: 120_000 }, async t => {
  const server = await visitorServer(t);
  const owner = await server.account('Nour');
  const objects = Array.from({ length: 60 }, (_, index) => sticky(200 * (index % 10), 200 * Math.floor(index / 10)));
  const board = await server.board(owner, 'Salle', objects);
  const link = await server.link(owner, board);
  const guests = [];
  // Deux pages par visite ; une adresse ouvre cent vingt liaisons par minute.
  const open = async guest => {
    const live = await guest.live();
    const { projectionBasis } = await guest.read({ 'X-Canevif-Visit-Projection-Channel': live.ready.projectionChannel, 'x-canevif-visitor-wide-projection': '1' });
    live.ws.on('message', raw => {
      const { type, ack } = JSON.parse(raw.toString());
      if (type === 'projection-delta') live.send({ type: 'projection-applied', ack });
    });
    live.send({ type: 'projection-base', basis: projectionBasis });
    return live;
  };
  for (let from = 0; from < 39; from += 13) {
    guests.push(...(await Promise.all(Array.from({ length: 13 }, async () => {
      const guest = await server.guest(link);
      return [await open(guest), await open(guest)];
    }))).flat());
  }
  const member = await server.member(owner, board);
  await delay(1000);
  const calm = await longestStop(() => delay(2000));
  let last;
  const busy = await longestStop(async () => {
    for (let turn = 0; turn < 10; turn++) {
      last = await member.write(objects[turn].id, { x: 5000 + turn });
      await delay(200);
    }
    await Promise.all(guests.map(({ next }) => next(({ type, revision }) => type === 'projection-delta' && revision === last.revision)));
  });
  t.diagnostic(`au calme ${calm} ms, pendant les gestes ${busy} ms`);
  assert.ok(guests.every(({ frames }) => frames.every(({ type }) => type !== 'projection-refresh')), 'personne n’a dû tout relire');
  assert.ok(calm < 200, `au calme : arrêt de ${calm} ms`);
  assert.ok(busy < 200, `pendant les gestes : arrêt de ${busy} ms`);
  // Un réglage change sans nouvelle révision, au calme : chacun relit le tableau, sans attendre.
  const renamed = await server.call(`/api/boards/${board}`, { ...owner, method: 'PATCH', body: { name: 'Autre nom' } });
  assert.ok(renamed.status < 300, String(renamed.status));
  await Promise.all(guests.map(({ next }) => next(({ type }) => type === 'projection-refresh')));
  // Le lien se retire : chacun est coupé aussitôt, servi ou non dans le passage en cours.
  const removed = await server.call(`/api/boards/${board}/visitor-link/${link.id}`, { ...owner, method: 'DELETE' });
  assert.ok(removed.status < 300, String(removed.status));
  await member.write(objects[0].id, { x: 9000 });
  await Promise.all(guests.map(({ next }) => next(({ type }) => type === 'ended')));
  assert.ok(guests.every(({ frames }) => frames.every(({ revision }) => revision === undefined || revision <= last.revision)), 'rien de plus après le retrait');
});
