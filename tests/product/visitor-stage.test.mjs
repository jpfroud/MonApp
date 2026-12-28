import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { createVisitorAudience } from '../../server/visitor-audience.mjs';
import { covers, visitorServer } from '../support/visitor-guests.mjs';

const frame = (text, x) => ({ id: randomUUID(), type: 'frame', text, x, y: 0, w: 440, h: 280 });
const slides = [frame('Contexte', 0), frame('Décision', 600)];

/** Une séance : la personne qui anime, en direct, et des invités présentés. */
async function stage(t, { role } = {}) {
  const server = await visitorServer(t);
  const owner = await server.account('Lou Atelier');
  const boardId = await server.board(owner, 'Séance', slides);
  const link = await server.link(owner, boardId, role);
  const enter = async name => {
    const guest = await server.guest(link);
    const live = await guest.live();
    live.send({ type: 'visitor-identity', name, animal: 'cat' });
    const { id } = await live.next(({ type }) => type === 'visitor-self');
    return { ...live, guest, id };
  };
  const timer = async body => {
    const response = await server.call(`/api/boards/${boardId}/workshop?timerPause=1`, { ...owner, method: 'POST', body });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    return response.data.timer;
  };
  return { server, owner, boardId, link, enter, timer, host: () => server.member(owner, boardId, '&presentationVeil=1') };
}

/** Attend, parmi ce qui est déjà arrivé ou ce qui suit, un message qui convienne. */
async function heard(live, type, found = () => true) {
  const signal = AbortSignal.timeout(4000);
  for (;;) {
    const message = live.frames.findLast(received => received.type === type && found(received));
    if (message) return message;
    await once(live.ws, 'message', { signal });
  }
}

test('a guest reads the workshop timer, on arrival too, without the keys that drive it', async t => {
  const { enter, timer, owner } = await stage(t);
  const ana = await enter('Ana');
  await heard(ana, 'visitor-timer', ({ timer: shown }) => shown.endsAt === null);
  const started = await timer({ action: 'timer-start', durationSeconds: 300 });
  const { timer: running } = await heard(ana, 'visitor-timer', ({ timer: shown }) => shown.endsAt !== null);
  assert.equal(running.endsAt, started.endsAt);
  assert.equal(running.durationSeconds, 300);

  const late = await enter('Nour');
  assert.equal((await heard(late, 'visitor-timer')).timer.endsAt, started.endsAt);
  await timer({ action: 'timer-pause', expectedEndsAt: started.endsAt, expectedTimerToken: started.timerToken });
  const { timer: paused } = await heard(ana, 'visitor-timer', ({ timer: shown }) => shown.pausedRemainingMs > 0);
  assert.equal(paused.endsAt, null);
  for (const live of [ana, late]) for (const { timer: shown } of live.frames.filter(({ type }) => type === 'visitor-timer')) {
    assert.deepEqual(Object.keys(shown).filter(key => !['endsAt', 'durationSeconds', 'serverNow', 'pausedRemainingMs', 'sound'].includes(key)), []);
  }
  assert.ok(!JSON.stringify(ana.frames).includes(owner.account));
});

test('a guest sees the laser of whoever facilitates, and cannot hold one', async t => {
  const { enter, host, owner } = await stage(t);
  const ana = await enter('Ana');
  const lou = await host();
  const { people } = await heard(ana, 'visitor-people', ({ total }) => total === 2);
  lou.send({ type: 'laser', points: [{ x: 10, y: 20 }, { x: 14, y: 26 }] });
  const { trails: [trail] } = await heard(ana, 'visitor-laser');
  assert.deepEqual(Object.keys(trail).sort(), ['color', 'id', 'person', 'points']);
  assert.equal(trail.person, people.find(({ name }) => name === 'Lou Atelier').id);
  assert.deepEqual(trail.points, [{ x: 10, y: 20 }, { x: 14, y: 26 }]);
  lou.send({ type: 'laser', points: null });
  assert.ok(!JSON.stringify(ana.frames).includes(owner.account));

  const closed = once(ana.ws, 'close');
  ana.send({ type: 'laser', points: [{ x: 0, y: 0 }, { x: 5, y: 5 }] });
  await closed;
  assert.ok(!lou.frames.some(({ type, trails }) => type === 'laser' && trails.some(({ userId }) => userId !== owner.account)));
});

test('live reactions cross between members and guests, once each, at the pace of one person', async t => {
  const { enter, host, owner } = await stage(t);
  const [ana, nour] = [await enter('Ana'), await enter('Nour')];
  // Sans membre en ligne, les visiteurs se voient déjà réagir.
  ana.send({ type: 'visitor-reaction', kind: 'love' });
  for (const live of [ana, nour]) {
    const { reactions } = await heard(live, 'visitor-reactions');
    assert.deepEqual(reactions.map(({ person, name, kind }) => ({ person, name, kind })), [{ person: ana.id, name: 'Ana', kind: 'love' }]);
  }

  const lou = await host();
  nour.send({ type: 'visitor-reaction', kind: 'celebrate' });
  nour.send({ type: 'visitor-reaction', kind: 'approve' });
  const { reactions } = await heard(lou, 'reactions');
  assert.deepEqual(reactions.map(({ userId, name, kind }) => ({ userId, name, kind })), [{ userId: nour.id, name: 'Nour', kind: 'celebrate' }]);
  lou.send({ type: 'reaction', kind: 'think' });
  const { reactions: [answer] } = await heard(ana, 'visitor-reactions', ({ reactions: list }) => list.some(({ kind }) => kind === 'think'));
  assert.deepEqual([answer.name, answer.kind, Object.keys(answer).sort()], ['Lou Atelier', 'think', ['id', 'kind', 'name', 'person']]);
  const shown = ana.frames.filter(({ type }) => type === 'visitor-reactions').flatMap(({ reactions: list }) => list);
  assert.deepEqual(shown.map(({ kind }) => kind), ['love', 'celebrate', 'think']);
  assert.ok(!JSON.stringify([ana.frames, nour.frames]).includes(owner.account));

  const closed = once(nour.ws, 'close');
  nour.send({ type: 'visitor-reaction', kind: 'inconnue' });
  await closed;
});

test('a guest follows the shared presentation step by step, joins it late and never drives it', async t => {
  const { enter, host, owner } = await stage(t);
  const ana = await enter('Ana');
  assert.equal((await heard(ana, 'visitor-presentation')).presentation, null);
  const lou = await host();
  await heard(ana, 'visitor-people', ({ total }) => total === 2);
  lou.send({ type: 'shared-presentation-start', draftScope: lou.draftScope });
  const { presentation: first } = await heard(ana, 'visitor-presentation', ({ presentation }) => presentation);
  const { people } = await heard(ana, 'visitor-people');
  assert.deepEqual(first, { id: first.id, step: 0, index: 0, count: 2, lifts: 0, lifts: 0, frameId: slides[0].id,
    host: { id: people.find(({ name }) => name === 'Lou Atelier').id, name: 'Lou Atelier' } });

  lou.send({ type: 'shared-presentation-frame', id: first.id, step: 0, draftScope: lou.draftScope, frameId: slides[1].id });
  const { presentation: second } = await heard(ana, 'visitor-presentation', ({ presentation }) => presentation?.index === 1);
  assert.equal(second.frameId, slides[1].id);
  const late = await enter('Nour');
  assert.equal((await heard(late, 'visitor-presentation')).presentation.index, 1);
  lou.send({ type: 'shared-presentation-veil', id: first.id, step: second.step, draftScope: lou.draftScope, veiled: true });
  const { presentation: veiled } = await heard(late, 'visitor-presentation', ({ presentation }) => presentation?.veiled);
  assert.equal(veiled.frameId, slides[1].id);
  assert.ok(!JSON.stringify([ana.frames, late.frames]).includes(owner.account));

  // Une liaison coupée chez l’hôte arrête la présentation de chacun.
  const before = late.frames.length;
  lou.ws.close();
  await heard({ ...late, frames: late.frames }, 'visitor-presentation', message => late.frames.indexOf(message) >= before && message.presentation === null);
  const closed = once(ana.ws, 'close');
  ana.send({ type: 'shared-presentation-stop', id: first.id, draftScope: lou.draftScope });
  await closed;
});

test('a reading link watches the timer and the step presented, without a name, a list or a word of its own', async t => {
  const { server, owner, boardId, link, timer, host } = await stage(t, { role: 'read' });
  const read = async () => (await server.guest(link, { contributes: false })).live();
  const reader = await read();
  assert.equal((await heard(reader, 'visitor-timer')).timer.endsAt, null);
  assert.equal((await heard(reader, 'visitor-presentation')).presentation, null);
  const started = await timer({ action: 'timer-start', durationSeconds: 300 });
  assert.equal((await heard(reader, 'visitor-timer', ({ timer: shown }) => shown.endsAt)).timer.endsAt, started.endsAt);

  const lou = await host();
  lou.send({ type: 'shared-presentation-start', draftScope: lou.draftScope });
  const { presentation: first } = await heard(reader, 'visitor-presentation', ({ presentation }) => presentation);
  assert.deepEqual(first, { id: first.id, step: 0, index: 0, count: 2, lifts: 0, lifts: 0, frameId: slides[0].id });
  lou.send({ type: 'shared-presentation-frame', id: first.id, step: 0, draftScope: lou.draftScope, frameId: slides[1].id });
  await heard(reader, 'visitor-presentation', ({ presentation }) => presentation?.frameId === slides[1].id);
  const late = await read();
  assert.equal((await heard(late, 'visitor-presentation')).presentation.index, 1);

  // Ni laser, ni réaction, ni personne : la lecture ne dit pas qui anime.
  lou.send({ type: 'reaction', kind: 'think' });
  lou.send({ type: 'laser', points: [{ x: 1, y: 1 }, { x: 9, y: 9 }] });
  await lou.next(({ type }) => type === 'reactions');
  await timer({ action: 'timer-pause', expectedEndsAt: started.endsAt, expectedTimerToken: started.timerToken });
  await heard(reader, 'visitor-timer', ({ timer: shown }) => shown.pausedRemainingMs > 0);
  assert.deepEqual([...new Set(reader.frames.map(({ type }) => type))].filter(type => type.startsWith('visitor-')).sort(), ['visitor-presentation', 'visitor-timer']);
  assert.ok(!/Lou/u.test(JSON.stringify([reader.frames, late.frames])));
  assert.ok(!JSON.stringify([reader.frames, late.frames]).includes(owner.account));

  const closed = once(late.ws, 'close');
  late.send({ type: 'visitor-reaction', kind: 'love' });
  await closed;
  lou.ws.close();
  await heard(reader, 'visitor-presentation', message => message === reader.frames.findLast(({ type }) => type === 'visitor-presentation') && !message.presentation);
  assert.equal((await server.scene(owner, boardId)).objects.length, 2);
});

test('a reading link learns that the step presented is hidden, not which object it is', async t => {
  const { server, owner, boardId, link, host } = await stage(t, { role: 'read' });
  const cover = covers({ server, owner, boardId });
  await cover.pin(slides[0]);
  const reader = await (await server.guest(link, { contributes: false })).live();
  const lou = await host();
  lou.send({ type: 'shared-presentation-start', draftScope: lou.draftScope });
  await heard(reader, 'visitor-presentation', ({ presentation }) => presentation?.frameId === slides[0].id);
  // Masquée pendant qu’on la présente, puis montrée : le lecteur l’apprend aussitôt.
  await cover.turn('hide', slides[0]);
  const { presentation } = await heard(reader, 'visitor-presentation', ({ presentation: shown }) => shown?.covered);
  assert.deepEqual(presentation, { id: presentation.id, step: 0, index: 0, count: 2, lifts: 0, lifts: 0, covered: true });
  const before = reader.frames.length;
  await cover.turn('reveal', slides[0]);
  await heard(reader, 'visitor-presentation', message => reader.frames.indexOf(message) >= before && message.presentation.frameId === slides[0].id);
});

test('a failed read of the timer is tried again, and stops neither the step presented nor the server', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let broken = true;
  const failures = [];
  const audience = createVisitorAudience({ report: error => failures.push(error.message), hides: () => false, timer: () => { if (broken) throw new Error('lecture impossible'); return { endsAt: null }; } });
  const sent = [];
  let room = false;
  const client = {};
  audience.attach(client, { boardId: 'tableau', offer: message => { if (room) sent.push(JSON.parse(message).type); return room; } });
  t.mock.timers.tick(100);
  assert.deepEqual(sent, []);
  room = true;
  t.mock.timers.tick(100);
  assert.deepEqual(sent, ['visitor-presentation']);
  t.mock.timers.tick(300);
  assert.deepEqual(failures, ['lecture impossible']);
  broken = false;
  t.mock.timers.tick(200);
  assert.deepEqual(sent, ['visitor-presentation', 'visitor-timer']);
  audience.detach(client);
  audience.timerChanged('tableau');
  t.mock.timers.tick(200);
  assert.equal(sent.length, 2);
});

test('a private round keeps a guest from reacting and stops what was presented', async t => {
  const { enter, host, server, owner, boardId } = await stage(t);
  const ana = await enter('Ana');
  const lou = await host();
  await heard(ana, 'visitor-people', ({ total }) => total === 2);
  lou.send({ type: 'shared-presentation-start', draftScope: lou.draftScope });
  await heard(ana, 'visitor-presentation', ({ presentation }) => presentation);
  const before = ana.frames.length;
  const opened = await server.call(`/api/boards/${boardId}/private-workshop`, { ...owner, method: 'POST',
    body: { action: 'start', anonymous: false, allowOthersToClose: false } });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  // Dès la réponse, avant même que sa liaison n’apprenne la manche.
  ana.send({ type: 'visitor-reaction', kind: 'love' });
  await heard(ana, 'visitor-presentation', message => ana.frames.indexOf(message) >= before && message.presentation === null);
  await heard(ana, 'board-changed', ({ writable }) => writable === false);
  lou.send({ type: 'laser', points: [{ x: 1, y: 1 }, { x: 9, y: 9 }] });
  lou.send({ type: 'reaction', kind: 'think' });
  // Celle d’un membre non plus : elle désignerait qui vient d’écrire.
  await heard(lou, 'error', ({ code }) => code === 'reactions_paused');
  assert.ok(!ana.frames.some(({ type }) => type === 'visitor-reactions'));
  assert.ok(!lou.frames.some(({ type, reactions }) => type === 'reactions' && reactions.some(({ name }) => name === 'Ana')));
  assert.ok(!ana.frames.some(({ type }) => type === 'visitor-laser'));
});
