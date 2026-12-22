import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer } from './support.mjs';

const current = [['followControls', '1']];

async function room(t) {
  const app = await startServer(':memory:', { secureCookies: false });
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
  });
  const [owner, editor, reader, commenter] = await Promise.all(['Jo', 'Anne', 'Nour', 'Sami'].map(name => account(app.url, name)));
  const send = (user, endpoint, method = 'GET', body) => request(app.url, endpoint, { cookie: user.cookie, method, body });
  const frames = ['Accueil', 'Clôture'].map((text, index) => ({ id: randomUUID(), type: 'frame', text, x: 500 * index, y: 0, w: 420, h: 260 }));
  const created = await send(owner, '/api/boards/import', 'POST', { name: 'Atelier guidé', objects: frames });
  const boardId = created.data.board.id;
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer'], [commenter, 'commenter']]) {
    assert.equal((await send(owner, `/api/boards/${boardId}/share`, 'POST', { email: member.email, role })).status, 200);
  }
  async function open(user, query = current) {
    const live = connectBoard(app.url, boardId, user.cookie, query);
    sockets.push(live);
    const seen = [];
    live.socket.on('message', raw => seen.push(JSON.parse(raw.toString())));
    await live.open;
    const snapshot = await live.next(({ type }) => type === 'snapshot');
    // Seuls les messages reçus après l’appel comptent : un ancien état ne peut pas en tenir lieu.
    const wait = predicate => new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(reject, new Error('Message attendu non reçu')), 4000);
      function finish(settle, value) {
        clearTimeout(timer);
        live.socket.off('message', receive);
        settle(value);
      }
      function receive(raw) {
        const message = JSON.parse(raw.toString());
        if (predicate(message)) finish(resolve, message);
      }
      live.socket.on('message', receive);
    });
    return { ...live, snapshot, seen, wait };
  }
  async function refuse(live, message, code) {
    const refusal = live.wait(of('error'));
    live.send(message);
    assert.equal((await refusal).code, code);
  }
  async function follow(live, userId, host) {
    const listed = host.wait(of('followers'));
    live.send({ type: 'follow', userId });
    return listed;
  }
  return { owner, editor, reader, commenter, boardId, frames, open, send, refuse, follow };
}

const of = (type, test = () => true) => message => message.type === type && test(message);
const received = (live, type) => live.seen.filter(message => message.type === type);

test('proposer sa vue laisse le choix, rassembler est réservé à la personne qui anime', { timeout: 15_000 }, async t => {
  const f = await room(t);
  const [host, guest, viewer, old] = [await f.open(f.owner), await f.open(f.editor), await f.open(f.reader), await f.open(f.commenter, [])];
  assert.equal(viewer.snapshot.followControls, true);
  assert.equal(Object.hasOwn(old.snapshot, 'followControls'), false, 'un ancien client garde son instantané');

  await f.refuse(viewer, { type: 'focus-request', mode: 'ask' }, 'forbidden');
  await f.refuse(guest, { type: 'focus-request', mode: 'gather' }, 'forbidden');
  await f.refuse(guest, { type: 'focus-request', mode: 'force' }, 'invalid_request');

  const asked = [host, viewer, old].map(live => live.wait(of('focus-request')));
  guest.send({ type: 'focus-request', mode: 'ask' });
  const proposal = { type: 'focus-request', userId: f.editor.id, name: f.editor.name };
  assert.deepEqual(await Promise.all(asked), [{ ...proposal, mode: 'ask' }, { ...proposal, mode: 'ask' }, proposal]);

  const gathered = [guest, viewer, old].map(live => live.wait(of('focus-request')));
  host.send({ type: 'focus-request', mode: 'gather' });
  const summons = { type: 'focus-request', userId: f.owner.id, name: f.owner.name };
  assert.deepEqual(await Promise.all(gathered), [{ ...summons, mode: 'gather' }, { ...summons, mode: 'gather' }, summons]);
  assert.equal(received(viewer, 'focus-request').length, 2, 'les demandes refusées ne sont parvenues à personne');
});

test('la demande d’un ancien client garde son effet pour qui anime et devient une proposition pour les autres', { timeout: 15_000 }, async t => {
  const f = await room(t);
  const [host, guest, viewer] = [await f.open(f.owner, []), await f.open(f.editor, []), await f.open(f.reader)];
  for (const [live, mode] of [[guest, 'ask'], [host, 'gather']]) {
    const request = viewer.wait(of('focus-request'));
    live.send({ type: 'focus-request' });
    assert.equal((await request).mode, mode);
  }
});

test('la personne suivie voit qui la suit et peut libérer tout le monde', { timeout: 15_000 }, async t => {
  const f = await room(t);
  const [guest, viewer, twin, old] = [await f.open(f.editor), await f.open(f.reader), await f.open(f.reader), await f.open(f.commenter, [])];
  await f.follow(viewer, f.editor.id, guest);
  await f.follow(twin, f.editor.id, guest);
  const list = await f.follow(old, f.editor.id, guest);
  assert.equal(list.count, 2, 'deux onglets d’une même personne ne comptent qu’une fois');
  assert.equal(list.hold, false);
  assert.deepEqual(new Set(list.people.map(({ name }) => name)), new Set([f.reader.name, f.commenter.name]));
  assert.ok(list.people.every(person => Object.keys(person).sort().join() === 'color,id,name'), 'ni adresse ni rôle');

  const second = await f.open(f.editor);
  assert.equal((await second.next(of('followers'))).count, 2, 'un nouvel onglet retrouve la liste');

  const ended = [viewer, twin, old].map(live => live.wait(of('follow-ended')));
  const emptied = guest.wait(of('followers'));
  guest.send({ type: 'follow-release' });
  const released = { type: 'follow-ended', userId: f.editor.id, reason: 'released' };
  assert.deepEqual(await Promise.all(ended), [released, released, { type: 'follow-ended', userId: f.editor.id }]);
  assert.deepEqual(await emptied, { type: 'followers', count: 0, people: [], hold: false });
  for (const live of [viewer, twin, old]) assert.equal(received(live, 'followers').length, 0, 'la liste ne va qu’à la personne suivie');
});

test('la vue retenue atteint aussi les personnes arrivées ensuite, puis se rend', { timeout: 15_000 }, async t => {
  const f = await room(t);
  const [host, guest, viewer, old] = [await f.open(f.owner), await f.open(f.editor), await f.open(f.reader), await f.open(f.commenter, [])];
  await f.refuse(guest, { type: 'follow-hold', active: true }, 'forbidden');
  await f.refuse(host, { type: 'follow-hold', active: true }, 'follow_hold_unavailable');
  await f.follow(viewer, f.owner.id, host);
  await f.follow(old, f.owner.id, host);
  await f.refuse(host, { type: 'follow-hold', active: 'oui' }, 'invalid_request');

  const [held, listed] = [viewer.wait(of('follow-hold')), host.wait(of('followers', ({ hold }) => hold))];
  host.send({ type: 'follow-hold', active: true });
  assert.deepEqual(await held, { type: 'follow-hold', userId: f.owner.id, active: true });
  await listed;
  assert.equal(received(guest, 'follow-hold').length, 0, 'seules les personnes qui suivent sont retenues');

  await f.refuse(guest, { type: 'focus-request', mode: 'ask' }, 'follow_held');
  const late = await f.open(f.reader);
  assert.deepEqual(await late.next(of('focus-request')), { type: 'focus-request', userId: f.owner.id, name: f.owner.name, mode: 'gather' });
  const lateHold = late.wait(of('follow-hold'));
  late.send({ type: 'follow', userId: f.owner.id });
  assert.equal((await lateHold).active, true);

  const freed = [viewer, late].map(live => live.wait(of('follow-hold')));
  host.send({ type: 'follow-hold', active: false });
  for (const message of await Promise.all(freed)) assert.deepEqual(message, { type: 'follow-hold', userId: f.owner.id, active: false });
  assert.equal(received(old, 'follow-hold').length, 0, 'un ancien client ne reçoit pas de message inconnu');
  assert.equal(received(viewer, 'follow-ended').length, 0, 'rendre la main n’arrête pas le suivi');
});

test('rien ne retient encore la vue après un départ, une libération ou une autre activité de groupe', { timeout: 30_000 }, async t => {
  for (const end of ['départ', 'libération', 'dernier départ', 'manche privée', 'présentation', 'groupes']) {
    await t.test(end, async t => {
      const f = await room(t);
      const [host, viewer] = [await f.open(f.owner), await f.open(f.reader)];
      await f.follow(viewer, f.owner.id, host);
      const held = viewer.wait(of('follow-hold'));
      host.send({ type: 'follow-hold', active: true });
      await held;
      if (end === 'départ') {
        const ended = viewer.wait(of('follow-ended'));
        host.socket.close();
        await ended;
      } else if (end === 'libération') {
        const ended = viewer.wait(of('follow-ended'));
        host.send({ type: 'follow-release' });
        assert.equal((await ended).reason, 'released');
      } else if (end === 'dernier départ') {
        const listed = host.wait(of('followers', ({ hold }) => !hold));
        viewer.send({ type: 'follow', userId: null });
        assert.equal((await listed).count, 0);
      } else {
        const released = viewer.wait(of('follow-hold'));
        const { draftScope } = host.snapshot;
        if (end === 'manche privée') {
          const started = await f.send(f.owner, `/api/boards/${f.boardId}/private-workshop`, 'POST',
            { action: 'start', anonymous: true, allowOthersToClose: false });
          assert.equal(started.status, 200);
        } else if (end === 'présentation') host.send({ type: 'shared-presentation-start', draftScope });
        else host.send({ type: 'breakout-start', draftScope, rooms: f.frames.map(({ id, text }) => ({ frameId: id, name: text })), assignments: [] });
        assert.equal((await released).active, false);
        await f.refuse(host, { type: 'follow-hold', active: true }, 'follow_hold_unavailable');
      }
      const newcomer = await f.open(f.commenter);
      const settled = newcomer.wait(of('presence'));
      newcomer.send({ type: 'presence', x: 1, y: 1 });
      await settled;
      assert.equal(received(newcomer, 'focus-request').length, 0, 'personne n’est rappelé vers une vue rendue');
    });
  }
});

test('le serveur n’envoie plus les curseurs masqués et les rend quand la personne qui anime part', { timeout: 15_000 }, async t => {
  const f = await room(t);
  const [host, guest, viewer] = [await f.open(f.owner), await f.open(f.editor), await f.open(f.reader)];
  const peer = (message, user) => message.peers.find(({ userId }) => userId === user.id);
  const at = (user, x) => of('presence', message => peer(message, user)?.x === x);
  const visible = viewer.wait(at(f.editor, 41));
  guest.send({ type: 'presence', x: 41, y: 12 });
  assert.equal(peer(await visible, f.editor).active, true);
  assert.ok((await guest.next(of('cursor-chat-policy'))).epoch);

  await f.refuse(guest, { type: 'cursor-policy', animatorsOnly: true }, 'forbidden');
  await f.refuse(host, { type: 'cursor-policy' }, 'invalid_request');
  const told = [host, guest, viewer].map(live => live.wait(of('cursor-policy')));
  const [hidden, paused] = [viewer.wait(at(f.editor, 0)), guest.wait(of('cursor-chat-policy'))];
  host.send({ type: 'cursor-policy', animatorsOnly: true });
  for (const message of await Promise.all(told)) assert.deepEqual(message, { type: 'cursor-policy', animatorsOnly: true });
  const masked = peer(await hidden, f.editor);
  assert.deepEqual([masked.x, masked.y, masked.active, masked.name], [0, 0, false, f.editor.name], 'la personne reste présente, sans place');
  assert.equal((await paused).epoch, null);

  const mark = viewer.seen.length;
  guest.send({ type: 'presence', x: 77, y: 78 });
  const shown = viewer.wait(at(f.owner, 5));
  host.send({ type: 'presence', x: 5, y: 6 });
  assert.equal(peer(await shown, f.owner).active, true, 'le curseur de la personne qui anime reste visible');
  assert.equal(viewer.seen.slice(mark).some(message => message.type === 'presence' && peer(message, f.editor)?.x === 77), false);
  assert.equal((await (await f.open(f.commenter)).next(of('cursor-policy'))).animatorsOnly, true, 'une personne arrivée ensuite le sait');

  const back = [viewer.wait(of('cursor-policy')), viewer.wait(at(f.editor, 77)), guest.wait(of('cursor-chat-policy'))];
  host.socket.close();
  const [policy, , chat] = await Promise.all(back);
  assert.equal(policy.animatorsOnly, false, 'sans personne pour animer, rien ne reste masqué');
  assert.ok(chat.epoch);
});
