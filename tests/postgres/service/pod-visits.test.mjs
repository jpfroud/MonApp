/** Visites et public d’une activité devant deux pods : mêmes droits et mêmes limites que devant un seul. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import { before, describe, test } from 'node:test';
import { holder, stored } from './pod-servers.mjs';
import { call, enter, issue, line, member, ok, open, person, sticky, visit, write } from './pod-visits.mjs';
import { serviceBase, until } from './support.mjs';

const options = { timeout: 120_000 };
const revoke = (server, owner, board, { id }) => ok(call(server, `/api/boards/${board}/visitor-link/${id}`, { ...owner.access, method: 'DELETE' }));
const read = (server, { cookie }, pins) => call(server, '/api/visitors/board', { cookie, headers: { ...pins, 'X-Canevif-Visitor-Edits': '1' } });

describe('visites entre pods', { concurrency: 3 }, () => {
  before(async t => { await serviceBase({ after: () => {} }, { migrated: false }); });

  test('une visite servie par l’autre pod voit les gestes, écrit, commente et vote comme sur le pod du tableau', options, async t => {
    const { base, servers: [a, b], owner, board, visits } = await open(t);
    const live = await member(a, board, owner.cookie);
    const guest = await enter(b, visits);
    const page = await visit(b, guest);
    assert.equal(page.code, 101);
    assert.equal(await holder(base, board), 'pod-a');
    // Le membre voit la visite : elles sont dans la même salle.
    page.send({ type: 'visitor-identity', name: 'Invitée', animal: 'cat' });
    await page.next(({ type }) => type === 'visitor-self');
    await live.next(message => JSON.stringify(message).includes('Invitée'));
    const mine = sticky('Du membre');
    live.send({ type: 'op', draftScope: live.scope, op: mine });
    await page.next(({ type, revision }) => type === 'board-changed' && revision >= 1);
    const { data } = await ok(read(b, guest, page.pins));
    assert.deepEqual(data.board.name, 'Atelier');
    assert.ok(JSON.stringify(data).includes(mine.object.id));
    const theirs = sticky('De la visite');
    const first = await ok(write(b, guest, page.pins, theirs));
    await live.next(({ op }) => op?.id === theirs.id);
    // Refait avec le même identifiant, d’un pod ou de l’autre : une seule fois.
    for (const server of [a, b]) assert.equal((await ok(write(server, guest, page.pins, theirs))).data.revision, first.data.revision);
    assert.equal((await stored(base, board)).size, 2);
    for (const server of [a, b]) assert.equal((await call(server, '/api/visitors/presentation', { cookie: guest.cookie, headers: page.pins })).status, 200);
    await ok(call(b, '/api/visitors/voting', { cookie: guest.cookie, headers: page.pins }));
    // Le tableau reste où il est : aucune de ces demandes ne l’a pris.
    assert.equal(await holder(base, board), 'pod-a');
  });

  test('chaque droit manquant est refusé de la même façon par les deux pods', options, async t => {
    const { servers: [a, b], owner, board, visits } = await open(t);
    await member(a, board, owner.cookie);
    const guest = await enter(a, visits);
    const { pins } = await visit(b, guest);
    const { data: other } = await ok(call(b, '/api/boards', { ...owner.access, method: 'POST', body: { name: 'Lecture' } }), 201);
    const reading = await issue(b, owner, other.board.id, 'read');
    const reader = await enter(b, reading);
    const readerPage = await visit(a, reader);
    assert.equal(readerPage.code, 101);
    const asks = {
      'sans témoin': [server => write(server, { cookie: '' }, pins, sticky()), 401],
      'témoin inventé': [server => write(server, { cookie: guest.cookie.replace(/.{8}$/u, 'AAAAAAAA') }, pins, sticky()), 401],
      'témoin d’une autre visite': [server => write(server, reader, pins, sticky()), 401],
      'sans continuité': [server => write(server, guest, { 'X-Canevif-Visit': guest.linkId }, sticky()), 401],
      'lien en lecture seule': [server => write(server, reader, readerPage.pins, sticky()), 403],
      'vote en lecture seule': [server => call(server, '/api/visitors/voting', { cookie: reader.cookie, headers: readerPage.pins }), 401],
      'commentaires fermés': [server => call(server, `/api/visitors/comments?objectId=x&createdRevision=1`, { cookie: guest.cookie, headers: pins }), 403],
      'autre origine': [server => call(server, '/api/visitors/notes', { method: 'POST', cookie: guest.cookie, headers: { ...pins, Origin: 'https://ailleurs.test' }, body: sticky() }), 403],
      'adresse d’un membre': [server => call(server, `/api/boards/${board}`, { cookie: guest.cookie }), 401],
    };
    for (const [what, [ask, status]] of Object.entries(asks)) {
      const [near, far] = [await ask(a), await ask(b)];
      assert.equal(near.status, status, `${what} : ${JSON.stringify(near.data)}`);
      assert.deepEqual({ status: far.status, data: far.data }, { status: near.status, data: near.data }, what);
    }
    for (const server of [a, b]) {
      assert.equal(await line(server, '/api/visitors/live', '').opened, 401);
      assert.equal(await line(server, '/api/visitors/live', guest.cookie.replace(/.{8}$/u, 'AAAAAAAA')).opened, 401);
    }
  });

  test('lien retiré, ou visite quittée : plus rien sur aucun pod, sans attendre d’annonce', options, async t => {
    const { base, servers: [a, b], owner, board, visits } = await open(t);
    const live = await member(a, board, owner.cookie);
    const guest = await enter(b, visits);
    const near = await visit(a, guest);
    const far = await visit(b, guest);
    // Une autre visite s’en va, par le pod qui ne tient pas le tableau : seules ses pages se ferment.
    const gone = await enter(a, visits);
    const page = await visit(a, gone);
    await ok(call(b, '/api/visitors/session', { method: 'DELETE', cookie: gone.cookie, headers: { 'X-Canevif-Visit': gone.linkId } }));
    assert.equal(await page.closed, 1008);
    assert.equal((await write(a, gone, page.pins, sticky())).status, 401);
    assert.equal(far.socket.readyState, 1);
    // Des écritures pendant le retrait : aucune ne s’enregistre après sa réponse.
    let stopped = false;
    const writing = Promise.all([a, b].map(async server => { while (!stopped) { await write(server, guest, near.pins, sticky()); } }));
    await until(async () => (await stored(base, board)).size > 5);
    await revoke(b, owner, board, visits);
    const kept = (await stored(base, board)).size;
    const answers = await Promise.all([a, b].flatMap(server => [write(server, guest, near.pins, sticky()), read(server, guest, near.pins)]));
    assert.deepEqual(answers.map(({ status }) => status), [401, 401, 401, 401]);
    // Le pod qui porte la page peut la couper lui-même (1012) avant l’adieu du pod du tableau (1008). Elle revient alors, et reçoit 401 plus bas.
    const [code, carried] = await Promise.all([near.closed, far.closed]);
    assert.equal(code, 1008);
    assert.ok([1008, 1012].includes(carried), `fermée avec ${carried}`);
    for (const peer of carried === 1008 ? [near, far] : [near]) assert.ok(peer.inbox.some(({ type }) => type === 'ended'));
    stopped = true;
    await writing;
    assert.equal((await stored(base, board)).size, kept);
    const after = [near, far].map(({ inbox }) => inbox.length);
    live.send({ type: 'op', draftScope: live.scope, op: sticky('Après') });
    await pause(400);
    assert.deepEqual([near, far].map(({ inbox }) => inbox.length), after);
    for (const server of [a, b]) {
      assert.equal(await line(server, '/api/visitors/live', guest.cookie).opened, 401);
      assert.equal((await call(server, '/api/visitors/redeem', { method: 'POST', body: { token: visits.token } })).status, 404);
    }
  });

  test('visite quittée par l’autre pod : la réponse attend que le pod du tableau ait coupé la page', options, async t => {
    const { servers: [a, b], owner, board, visits } = await open(t);
    await member(a, board, owner.cookie);
    const guest = await enter(b, visits);
    const page = await visit(a, guest);
    let answered = false;
    a.child.kill('SIGSTOP');
    const answer = call(b, '/api/visitors/session', { method: 'DELETE', cookie: guest.cookie, headers: { 'X-Canevif-Visit': guest.linkId } }).finally(() => { answered = true; });
    try {
      await pause(900);
      assert.equal(answered, false, 'répondu avant que la page soit coupée');
    } finally { a.child.kill('SIGCONT'); }
    await ok(answer);
    assert.ok([1006, 1008].includes(await page.closed));
  });

  test('deux liens dans un navigateur : chaque page garde sa visite, relayée ou non', options, async t => {
    const { servers: [a, b], owner, board, visits } = await open(t);
    await member(a, board, owner.cookie);
    const { data: { board: { id: elsewhere } } } = await call(b, '/api/boards', { ...owner.access, method: 'POST', body: { name: 'Ailleurs' } });
    await member(b, elsewhere, owner.cookie);
    const others = await issue(b, owner, elsewhere);
    const first = await enter(b, visits);
    const own = ({ cookie, linkId }) => cookie.replace('=', `_${linkId}=`);
    const page = await visit(b, first);
    const { cookie: last } = await ok(call(b, '/api/visitors/redeem', { method: 'POST', cookie: `${first.cookie}; ${own(first)}`, body: { token: others.token } }));
    const cookie = `${last}; ${own(first)}; ${own({ cookie: last, linkId: others.id })}`;
    for (const server of [a, b]) for (const [link, shown] of [[visits, board], [others, elsewhere]]) {
      const guest = { cookie, linkId: link.id };
      const { code, pins, socket, closed } = await visit(server, guest);
      assert.equal(code, 101);
      assert.equal((await ok(read(server, guest, pins))).data.board.id, shown);
      await ok(write(server, guest, pins, sticky()));
      socket.close();
      await closed;
    }
    assert.equal(page.socket.readyState, 1, 'la première page a été coupée');
  });

  test('lien passé en lecture seule : plus une écriture, d’où qu’elle vienne', options, async t => {
    const { base, servers: [a, b], owner, board, visits } = await open(t);
    await member(a, board, owner.cookie);
    const guest = await enter(b, visits);
    const { pins } = await visit(b, guest);
    await ok(write(b, guest, pins, sticky()));
    const changed = await call(b, `/api/boards/${board}/visitor-link/${visits.id}`, { ...owner.access, method: 'PATCH', body: { role: 'read' } });
    assert.equal(changed.status, 200, JSON.stringify(changed.data));
    for (const server of [a, b]) assert.ok([401, 403].includes((await write(server, guest, pins, sticky())).status));
    assert.equal((await stored(base, board)).size, 1);
  });

  for (const [what, act, code] of [
    ['s’arrête', ({ servers: [a] }) => a.child.kill('SIGTERM'), 1012],
    ['tué', ({ servers: [a] }) => a.child.kill('SIGKILL'), 1012],
    ['isolé de la base', ({ link }) => link.cut(), undefined],
  ]) test(`pod du tableau ${what} : les visites reprennent sur l’autre, et rien de confirmé ne se perd`, options, async t => {
    const scene = await open(t, { through: what.startsWith('isolé') });
    const { base, servers: [a, b], owner, board, visits } = scene;
    await member(a, board, owner.cookie);
    const guest = await enter(b, visits);
    let page = await visit(b, guest);
    const { pins } = page;
    const confirmed = [];
    let stopped = false;
    let longest = 0;
    const statuses = new Set();
    const writing = (async () => {
      for (let op = sticky(), since = performance.now(); !stopped;) {
        const { status } = await write(b, guest, pins, op).catch(() => ({ status: 0 }));
        statuses.add(status);
        if (status !== 200) { await pause(100); continue; }
        confirmed.push(op.object.id);
        longest = Math.max(longest, performance.now() - since);
        since = performance.now();
        op = sticky();
      }
    })();
    await until(() => confirmed.length > 5);
    assert.equal(await holder(base, board), 'pod-a');
    const { closed } = page;
    await act(scene);
    if (code) assert.equal(await closed, code); else await closed;
    // La page réessaie, comme dans le navigateur.
    await until(async () => { page = await visit(b, guest).catch(() => ({})); return page.code === 101 || pause(200); }, 20_000);
    assert.equal(page.ready.scope, pins['X-Canevif-Visit-Scope']);
    const before = confirmed.length;
    await until(() => confirmed.length > before + 5, 20_000);
    stopped = true;
    await writing;
    assert.equal(await holder(base, board), 'pod-b');
    const kept = await stored(base, board);
    for (const id of confirmed) assert.ok(kept.has(id), 'écriture confirmée perdue');
    assert.equal(kept.size, confirmed.length);
    // Ni 4xx ni 500 : un pod qui change n’a rien à reprocher à la visite.
    assert.deepEqual([...statuses].filter(status => ![0, 200, 503].includes(status)), []);
    t.diagnostic(`plus long silence : ${Math.round(longest)} ms, ${confirmed.length} écritures`);
  });

  test('toute une salle derrière une même adresse se relie à la cession, sans épuiser la limite de cette adresse', options, async t => {
    const { servers: [a, b], owner, board, visits } = await open(t);
    await member(a, board, owner.cookie);
    const guests = [];
    for (let index = 0; index < 45; index++) guests.push(await enter(b, visits));
    // Deux pages par visite : 90 entrées, puis 90 retours, pour une limite de 120 par minute et par adresse.
    const doubled = guests.flatMap(guest => [guest, guest]);
    const pages = await Promise.all(doubled.map(guest => visit(b, guest)));
    assert.ok(pages.every(({ code }) => code === 101));
    a.child.kill('SIGTERM');
    assert.ok((await Promise.all(pages.map(({ closed }) => closed))).every(code => code === 1012));
    const back = await Promise.all(doubled.map(async guest => {
      for (;;) { const page = await visit(b, guest).catch(() => ({})); if (page.code !== 503 && page.code !== undefined) return page.code; await pause(100); }
    }));
    assert.deepEqual(back.filter(code => code !== 101), []);
  });

  test('le public d’une activité entre par un pod et répond par l’autre ; invitation retirée, plus personne ne répond', options, async t => {
    const { servers: [a, b], owner, board } = await open(t);
    const live = await member(a, board, owner.cookie);
    const activity = randomUUID();
    const change = body => call(b, `/api/boards/${board}/activities`, { ...owner.access, headers: { ...owner.access.headers, 'X-Canevif-Draft-Scope': live.scope }, method: 'POST', body });
    await ok(change({ action: 'start', id: activity, kind: 'quiz', prompt: 'Question', settings: { options: ['Un', 'Deux'], correctOption: 1 } }));
    const invited = await ok(call(b, `/api/boards/${board}/activities/audience`, { ...owner.access, headers: { ...owner.access.headers, 'X-Canevif-Draft-Scope': live.scope }, method: 'POST', body: { activityId: activity, lifetimeMinutes: 15 } }), 201);
    const { cookie, data: { scope } } = await ok(call(b, '/api/audience/join', { method: 'POST', body: { code: invited.data.code } }));
    const pins = { 'X-Canevif-Activity-Session': scope };
    const answer = (server, headers = pins, who = cookie, value = 1) => call(server, '/api/audience/round', { method: 'POST', cookie: who, headers, body: { action: 'answer', id: activity, expectedResponseVersion: 0, value } });
    for (const server of [a, b]) {
      await ok(call(server, '/api/audience/round', { cookie, headers: pins }));
      const said = await answer(server);
      assert.equal(said.status, 200, JSON.stringify(said.data));
      assert.equal((await answer(server, { 'X-Canevif-Activity-Session': randomUUID() })).status, 401);
      assert.equal((await answer(server, pins, '')).status, 401);
    }
    // La réponse renvoyée à l’autre pod est la même : elle ne compte qu’une fois, et une autre valeur est refusée.
    assert.equal((await answer(b, pins, cookie, 2)).status, 409);
    const stranger = await person(b, 'Ana');
    assert.equal((await call(b, `/api/boards/${board}/activities/audience`, { ...stranger.access, method: 'DELETE', body: { id: invited.data.audience.id } })).status, 404);
    await ok(call(b, `/api/boards/${board}/activities/audience`, { ...owner.access, headers: { ...owner.access.headers, 'X-Canevif-Draft-Scope': live.scope }, method: 'DELETE', body: { id: invited.data.audience.id } }));
    for (const server of [a, b]) assert.equal((await answer(server)).status, 401);
  });

  test('pod du tableau figé : une visite qui insiste est refusée aussitôt et ne ralentit aucun membre', options, async t => {
    const { base, servers: [a, b], owner, board, visits } = await open(t);
    await member(a, board, owner.cookie);
    const guest = await enter(b, visits);
    const { pins } = await visit(a, guest);
    const { data: other } = await ok(call(b, '/api/boards', { ...owner.access, method: 'POST', body: { name: 'Autre' } }), 201);
    const live = await member(b, other.board.id, owner.cookie);
    assert.equal(await holder(base, board), 'pod-a');
    a.child.kill('SIGSTOP');
    const began = performance.now();
    const answers = Array.from({ length: 500 }, async () => { const { status } = await read(b, guest, pins); return { status, after: performance.now() - began }; });
    const slowest = [];
    for (let turn = 0; turn < 20; turn++) {
      const op = sticky();
      const sent = performance.now();
      live.send({ type: 'op', draftScope: live.scope, op });
      await live.next(message => message.op?.id === op.id);
      slowest.push(performance.now() - sent);
      await pause(50);
    }
    const got = await Promise.all(answers);
    a.child.kill('SIGCONT');
    // Seize attendent le pod ; les autres savent aussitôt qu’il faut réessayer.
    const waited = got.filter(({ after }) => after > 3000);
    assert.ok(waited.length <= 16, `${waited.length} en attente`);
    assert.ok(got.filter(({ status }) => status === 503).length >= 484, JSON.stringify(got.map(({ status }) => status).slice(0, 20)));
    assert.ok(Math.max(...slowest) < 1500, `accusé le plus long : ${Math.round(Math.max(...slowest))} ms`);
  });

  test('les visites d’un lien occupent leurs places, jamais celles d’un autre lien ; en lecture, leur envoi n’est même pas lu', options, async t => {
    const { servers: [a, b], owner, board, visits } = await open(t);
    const { data: other } = await ok(call(a, '/api/boards', { ...owner.access, method: 'POST', body: { name: 'Autre' } }), 201);
    for (const id of [board, other.board.id]) await member(a, id, owner.cookie);
    const crowd = await Promise.all(Array.from({ length: 5 }, () => enter(b, visits)));
    const pages = await Promise.all(crowd.map(guest => visit(b, guest)));
    const neighbour = await enter(b, await issue(a, owner, other.board.id));
    const theirs = await visit(b, neighbour);
    // Des envois commencés et jamais finis.
    const slow = (guest, pins, path = 'notes') => {
      const asked = http.request(`${b.url}/api/visitors/${path}`, { method: 'POST', agent: false, headers: { Host: 'canevif.test', Origin: 'https://canevif.test', Cookie: guest.cookie, ...pins, 'Content-Type': 'application/json', 'Content-Length': 3000 } });
      const status = new Promise(resolve => { asked.on('response', response => { response.resume(); resolve(response.statusCode); }); asked.on('error', () => resolve(0)); });
      asked.write('{');
      t.after(() => asked.destroy());
      return { asked, status };
    };
    const held = crowd.slice(0, 4).flatMap((guest, at) => Array.from({ length: 8 }, () => slow(guest, pages[at].pins)));
    await pause(500);
    assert.equal(await slow(crowd[0], pages[0].pins).status, 503, 'cette visite a déjà ses huit envois');
    assert.equal((await write(b, crowd[4], pages[4].pins, sticky())).status, 503, 'les envois de ce tableau attendent');
    await ok(read(b, crowd[4], pages[4].pins));
    await ok(read(b, neighbour, theirs.pins));
    await ok(write(b, neighbour, theirs.pins, sticky()));
    for (const { asked } of held) asked.destroy();
    await until(async () => (await write(b, crowd[4], pages[4].pins, sticky())).status === 200, 5000);
    const { data: shown } = await ok(call(a, '/api/boards', { ...owner.access, method: 'POST', body: { name: 'Lecture' } }), 201);
    await member(a, shown.board.id, owner.cookie);
    const reader = await enter(b, await issue(a, owner, shown.board.id, 'read'));
    const { pins } = await visit(b, reader);
    for (const path of ['notes', 'voting', 'comments']) assert.ok([401, 403].includes(await slow(reader, pins, path).status), path);
    assert.equal(await slow(crowd[4], pages[4].pins, 'comments').status, 403);
  });

  test('une salle entière relit ensemble un tableau tenu ailleurs : chacune l’obtient', options, async t => {
    const { servers: [a, b], owner, board, visits } = await open(t);
    await member(a, board, owner.cookie);
    const guests = await Promise.all(Array.from({ length: 48 }, () => enter(b, visits)));
    // Sur une machine lente, l’attente d’une place finit en 503 : comme la page, on redemande.
    const again = async guest => {
      for (let turn = 0; ; turn++) {
        const answer = await read(b, guest, { 'X-Canevif-Visit': guest.linkId });
        if (answer.status !== 503 || turn === 4) return answer;
        await pause(500);
      }
    };
    const answers = await Promise.all(guests.flatMap(guest => [1, 2, 3].map(() => again(guest))));
    assert.deepEqual(answers.filter(({ status }) => status !== 200).map(({ status }) => status), []);
  });

  test('rouvrir sans cesse un tableau inoccupé finit par rencontrer la limite de l’adresse', options, async t => {
    const { servers: [a], visits } = await open(t);
    const guests = await Promise.all(Array.from({ length: 35 }, () => enter(a, visits)));
    const codes = [];
    for (let turn = 0; turn < 6; turn++) {
      const lines = guests.flatMap(({ cookie }) => [cookie, cookie]).map(cookie => line(a, '/api/visitors/live', cookie));
      codes.push(...await Promise.all(lines.map(({ opened }) => opened)));
      for (const { socket } of lines) if (socket.readyState === 1) socket.terminate();
      await pause(3600);
    }
    assert.ok(codes.includes(429));
    assert.ok(codes.filter(code => code === 101).length <= 330);
  });
});
