import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createFollowControl, createFollowRoom } from '../../server/follow-control.mjs';
import { account, connectBoard, request, startServer } from './support.mjs';

async function room(t) {
  const app = await startServer(':memory:', { secureCookies: false });
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
  });
  const [owner, editor, reader, commenter] = await Promise.all(['Jo', 'Anne', 'Nour', 'Sami'].map(name => account(app.url, name)));
  const send = (user, endpoint, method = 'GET', body) => request(app.url, endpoint, {
    cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id },
  });
  const frames = ['Accueil', 'Clôture'].map((text, index) => ({ id: randomUUID(), type: 'frame', text, x: 500 * index, y: 0, w: 420, h: 260 }));
  const note = { id: randomUUID(), type: 'sticky', text: 'À départager', x: 20, y: 20, w: 200, h: 200 };
  const created = await send(owner, '/api/boards/import', 'POST', { name: 'Atelier guidé', objects: [...frames, note] });
  const boardId = created.data.board.id;
  for (const [member, role] of [[editor, 'editor'], [reader, 'viewer'], [commenter, 'commenter']]) {
    assert.equal((await send(owner, `/api/boards/${boardId}/share`, 'POST', { email: member.email, role })).status, 200);
  }
  async function open(user, query = [['followControls', '1'], ['account', user.id]]) {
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
  await f.refuse(guest, { type: 'focus-request', mode: 'gather', userId: f.reader.id }, 'forbidden');
  await f.refuse(guest, { type: 'focus-request', mode: 'force' }, 'invalid_request');
  for (const type of ['follow-release', 'follow-hold', 'cursor-policy']) {
    await f.refuse(old, { type, active: true, animatorsOnly: true }, 'invalid_request');
  }

  const asked = [host, viewer].map(live => live.wait(of('focus-request')));
  guest.send({ type: 'focus-request', mode: 'ask' });
  const proposal = { type: 'focus-request', userId: f.editor.id, name: f.editor.name, mode: 'ask' };
  assert.deepEqual(await Promise.all(asked), [proposal, proposal]);

  const gathered = [guest, viewer, old].map(live => live.wait(of('focus-request')));
  host.send({ type: 'focus-request', mode: 'gather' });
  const summons = { type: 'focus-request', userId: f.owner.id, name: f.owner.name };
  assert.deepEqual(await Promise.all(gathered), [{ ...summons, mode: 'gather' }, { ...summons, mode: 'gather' }, summons]);
  assert.equal(received(viewer, 'focus-request').length, 2, 'les demandes refusées ne sont parvenues à personne');
  assert.deepEqual(received(old, 'focus-request'), [summons], 'un ancien client suivrait d’office : une simple proposition ne lui parvient pas');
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
  const absent = viewer.wait(of('follow-ended'));
  viewer.send({ type: 'follow', userId: f.owner.id });
  assert.deepEqual(await absent, { type: 'follow-ended', userId: f.owner.id, reason: 'left' });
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

test('pendant une retenue, seule l’animation lance une présentation commune', { timeout: 15_000 }, async t => {
  const f = await room(t);
  const [host, guest, viewer] = [await f.open(f.owner), await f.open(f.editor), await f.open(f.reader)];
  await f.follow(viewer, f.owner.id, host);
  const held = viewer.wait(of('follow-hold'));
  host.send({ type: 'follow-hold', active: true });
  await held;
  const { draftScope } = guest.snapshot;
  await f.refuse(guest, { type: 'shared-presentation-start', draftScope }, 'follow_held');
  assert.equal(received(viewer, 'follow-hold').length, 1, 'la vue reste retenue');

  assert.equal((await f.send(f.owner, `/api/boards/${f.boardId}/facilitators/${f.editor.id}`, 'PUT', { facilitator: true })).status, 200);
  const freed = viewer.wait(of('follow-hold'));
  guest.send({ type: 'shared-presentation-start', draftScope });
  assert.equal((await freed).active, false);
});

async function refusedQuietly(f, host, viewer) {
  const refused = viewer.wait(of('follow-ended'));
  const mark = host.seen.length;
  viewer.send({ type: 'follow', userId: f.owner.id });
  assert.equal((await refused).reason, 'paused');
  const beat = host.wait(of('presence'));
  viewer.send({ type: 'presence', x: 3, y: 3 });
  await beat;
  assert.equal(host.seen.slice(mark).some(({ type, count }) => type === 'followers' && count), false,
    'la liste des abonnés ne dit rien de cette activité');
}

test('rien ne retient encore la vue après un départ, une libération ou une autre activité de groupe', { timeout: 40_000 }, async t => {
  for (const end of ['départ', 'onglet fermé', 'libération', 'dernier départ', 'manche privée', 'vote', 'présentation', 'groupes']) {
    await t.test(end, async t => {
      const f = await room(t);
      const [host, viewer] = [await f.open(f.owner), await f.open(f.reader)];
      if (end === 'onglet fermé') await f.open(f.owner);
      await f.follow(viewer, f.owner.id, host);
      const held = viewer.wait(of('follow-hold'));
      host.send({ type: 'follow-hold', active: true });
      await held;
      const ended = viewer.wait(of('follow-ended'));
      const released = viewer.wait(of('follow-hold'));
      ended.catch(() => {});
      released.catch(() => {});
      const { draftScope } = host.snapshot;
      if (end === 'départ' || end === 'onglet fermé') host.socket.close();
      if (end === 'départ') assert.equal((await ended).reason, 'left');
      else if (end === 'libération') {
        host.send({ type: 'follow-release' });
        assert.equal((await ended).reason, 'released');
      } else if (end === 'dernier départ') {
        const listed = host.wait(of('followers', ({ hold }) => !hold));
        viewer.send({ type: 'follow', userId: null });
        assert.equal((await listed).count, 0);
      } else if (end === 'manche privée') {
        const started = await f.send(f.owner, `/api/boards/${f.boardId}/private-workshop`, 'POST',
          { action: 'start', anonymous: true, allowOthersToClose: false });
        assert.equal(started.status, 200);
        assert.equal((await ended).reason, 'paused');
        await f.refuse(host, { type: 'follow-hold', active: true }, 'focus_paused');
        await f.refuse(host, { type: 'focus-request', mode: 'gather' }, 'focus_paused');
        await refusedQuietly(f, host, viewer);
      } else if (end === 'vote') {
        const started = await f.send(f.owner, `/api/boards/${f.boardId}/voting`, 'POST',
          { action: 'start', id: randomUUID(), name: 'Priorités', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null });
        assert.equal(started.status, 200);
        assert.equal((await ended).reason, 'paused', 'chacun retrouve sa navigation pour voter');
        await f.refuse(host, { type: 'focus-request', mode: 'gather' }, 'focus_paused');
        await f.refuse(host, { type: 'follow-hold', active: true }, 'focus_paused');
        await refusedQuietly(f, host, viewer);
      } else {
        if (end === 'présentation') host.send({ type: 'shared-presentation-start', draftScope });
        else if (end === 'groupes') {
          host.send({ type: 'breakout-start', draftScope, rooms: f.frames.map(({ id, text }) => ({ frameId: id, name: text })), assignments: [] });
        }
        assert.equal((await released).active, false);
        if (end !== 'onglet fermé') await f.refuse(host, { type: 'follow-hold', active: true }, 'follow_hold_unavailable');
      }
      const newcomer = await f.open(f.commenter);
      const settled = newcomer.wait(of('presence'));
      newcomer.send({ type: 'presence', x: 1, y: 1 });
      await settled;
      assert.equal(received(newcomer, 'focus-request').length, 0, 'personne n’est rappelé vers une vue rendue');
    });
  }
});

test('qui revient juste après une libération n’est pas retenu', { timeout: 15_000 }, async t => {
  const f = await room(t);
  const [host, viewer] = [await f.open(f.owner), await f.open(f.reader)];
  await f.follow(viewer, f.owner.id, host);
  const held = viewer.wait(of('follow-hold'));
  host.send({ type: 'follow-hold', active: true });
  await held;
  const [released, listed] = [viewer.wait(of('follow-ended')), host.wait(of('followers', ({ count, hold }) => count === 1 && !hold))];
  host.send({ type: 'follow-release' });
  await released;
  viewer.send({ type: 'follow', userId: f.owner.id });
  await listed;
  const beat = viewer.wait(of('presence'));
  host.send({ type: 'presence', x: 2, y: 2 });
  await beat;
  const since = viewer.seen.slice(viewer.seen.findIndex(of('follow-ended'))).filter(of('follow-hold'));
  assert.equal(since.at(-1)?.active ?? false, false, 'la dernière nouvelle reçue rend la navigation');
  assert.equal(host.seen.filter(({ type }) => type === 'followers').at(-1).hold, false);
});

test('après un transfert, seul le nouveau propriétaire retient la vue et garde son curseur', { timeout: 15_000 }, async t => {
  const f = await room(t);
  const [host, guest, viewer] = [await f.open(f.owner), await f.open(f.editor), await f.open(f.reader)];
  await f.follow(viewer, f.owner.id, host);
  const held = viewer.wait(of('follow-hold'));
  host.send({ type: 'follow-hold', active: true });
  await held;
  const masked = guest.wait(of('cursor-chat-policy', ({ epoch }) => epoch === null));
  host.send({ type: 'cursor-policy', animatorsOnly: true });
  await masked;
  const freed = viewer.wait(of('follow-hold', ({ active }) => !active));
  const [lost, given] = [host.wait(of('cursor-chat-policy')), guest.wait(of('cursor-chat-policy'))];
  const moved = await f.send(f.owner, `/api/boards/${f.boardId}/ownership`, 'POST', { userId: f.editor.id });
  assert.equal(moved.status, 200);
  await freed;
  assert.equal((await lost).epoch, null, 'l’ancien propriétaire perd le chat du curseur');
  assert.ok((await given).epoch, 'le nouveau le reçoit');
  await f.refuse(host, { type: 'follow-hold', active: true }, 'forbidden');
  await f.refuse(host, { type: 'cursor-policy', animatorsOnly: false }, 'forbidden');
  const back = host.wait(of('cursor-policy'));
  guest.send({ type: 'cursor-policy', animatorsOnly: false });
  assert.equal((await back).animatorsOnly, false);
});

test('pendant une retenue, seule la vue de l’onglet qui guide compte, et guider arrête de suivre', { timeout: 15_000 }, async t => {
  const f = await room(t);
  const [host, twin, guest, viewer] = [await f.open(f.owner), await f.open(f.owner), await f.open(f.editor), await f.open(f.reader)];
  await f.follow(twin, f.editor.id, guest);
  const [left, called] = [twin.wait(of('follow-ended')), guest.wait(of('focus-request'))];
  host.send({ type: 'focus-request', mode: 'gather' });
  assert.deepEqual(await left, { type: 'follow-ended', userId: f.editor.id, reason: 'replaced' });
  await called;
  await f.follow(guest, f.owner.id, host);
  const refused = twin.wait(of('follow-ended'));
  twin.send({ type: 'follow', userId: f.editor.id });
  assert.deepEqual(await refused, { type: 'follow-ended', userId: f.editor.id, reason: 'cycle' }, 'on ne suit pas quelqu’un qui nous suit');
  await f.follow(viewer, f.owner.id, host);
  host.send({ type: 'view', view: { x: 1, y: 1, zoom: 1 } });
  await viewer.wait(of('follow-view'));
  const held = viewer.wait(of('follow-hold'));
  host.send({ type: 'follow-hold', active: true });
  await held;
  const next = viewer.wait(of('follow-view'));
  twin.send({ type: 'view', view: { x: 900, y: 900, zoom: 2 } });
  assert.deepEqual((await next).view, { x: 1, y: 1, zoom: 1 }, 'la vue plus récente de l’autre onglet ne passe pas');
});

test('le serveur n’envoie plus les curseurs masqués et oublie leur dernière place', { timeout: 15_000 }, async t => {
  const f = await room(t);
  const [host, guest, viewer] = [await f.open(f.owner), await f.open(f.editor), await f.open(f.reader)];
  const peer = (message, user) => message.peers.find(({ userId }) => userId === user.id);
  const at = (user, x) => of('presence', message => peer(message, user)?.x === x);
  const visible = viewer.wait(at(f.editor, 41));
  guest.send({ type: 'presence', x: 41, y: 12 });
  assert.equal(peer(await visible, f.editor).active, true);
  const { epoch } = await guest.next(of('cursor-chat-policy'));
  assert.ok(epoch);

  await f.refuse(guest, { type: 'cursor-policy', animatorsOnly: true }, 'forbidden');
  await f.refuse(host, { type: 'cursor-policy' }, 'invalid_request');
  const told = [host, guest, viewer].map(live => live.wait(of('cursor-policy')));
  const [hidden, paused] = [viewer.wait(at(f.editor, 0)), guest.wait(of('cursor-chat-policy'))];
  host.send({ type: 'cursor-policy', animatorsOnly: true });
  for (const message of await Promise.all(told)) assert.deepEqual(message, { type: 'cursor-policy', animatorsOnly: true });
  const masked = peer(await hidden, f.editor);
  assert.deepEqual([masked.x, masked.y, masked.active, masked.name], [0, 0, false, f.editor.name], 'la personne reste présente, sans place');
  assert.equal((await paused).epoch, null);
  await f.refuse(guest, { type: 'cursor-chat', epoch, text: 'Bonjour', x: 77, y: 78 }, 'cursor_chat_paused');

  const mark = viewer.seen.length;
  guest.send({ type: 'presence', x: 77, y: 78 });
  const shown = viewer.wait(at(f.owner, 5));
  host.send({ type: 'presence', x: 5, y: 6 });
  assert.equal(peer(await shown, f.owner).active, true, 'le curseur de la personne qui anime reste visible');
  assert.equal((await (await f.open(f.commenter)).next(of('cursor-policy'))).animatorsOnly, true, 'une personne arrivée ensuite le sait');

  const back = [viewer.wait(of('cursor-policy')), guest.wait(of('cursor-chat-policy'))];
  host.send({ type: 'cursor-policy', animatorsOnly: false });
  const [policy, chat] = await Promise.all(back);
  assert.equal(policy.animatorsOnly, false);
  assert.ok(chat.epoch && chat.epoch !== epoch);
  const again = viewer.wait(at(f.editor, 9));
  guest.send({ type: 'presence', x: 9, y: 9 });
  await again;
  const places = viewer.seen.slice(mark).filter(({ type }) => type === 'presence').map(message => peer(message, f.editor)?.x);
  assert.deepEqual([...new Set(places)], [0, 9], 'la place cachée ne paraît ni pendant, ni au retour des curseurs');
});

test('qui anime coupe les réactions des autres, qui l’apprennent ; les siennes passent encore', { timeout: 15_000 }, async t => {
  const f = await room(t);
  const [host, guest, viewer] = [await f.open(f.owner), await f.open(f.editor), await f.open(f.reader)];
  await f.refuse(guest, { type: 'reaction-policy', animatorsOnly: true }, 'forbidden');
  await f.refuse(host, { type: 'reaction-policy' }, 'invalid_request');
  const told = [host, guest, viewer].map(live => live.wait(of('reaction-policy')));
  host.send({ type: 'reaction-policy', animatorsOnly: true });
  for (const message of await Promise.all(told)) assert.deepEqual(message, { type: 'reaction-policy', animatorsOnly: true });
  await f.refuse(guest, { type: 'reaction', kind: 'love' }, 'reactions_closed');
  const shown = viewer.wait(of('reactions'));
  host.send({ type: 'reaction', kind: 'confetti' });
  assert.deepEqual((await shown).reactions.map(({ userId }) => userId), [f.owner.id]);
  assert.equal((await (await f.open(f.commenter)).next(of('reaction-policy'))).animatorsOnly, true, 'une personne arrivée ensuite le sait');

  const back = guest.wait(of('reaction-policy'));
  host.send({ type: 'reaction-policy', animatorsOnly: false });
  assert.equal((await back).animatorsOnly, false);
  const again = viewer.wait(of('reactions'));
  guest.send({ type: 'reaction', kind: 'love' });
  assert.deepEqual((await again).reactions.map(({ userId }) => userId), [f.editor.id]);
});

test('une connexion muette rend la vue, et les curseurs reviennent quand plus personne n’anime', () => {
  const sent = [];
  let pings = 0;
  const client = (id, role) => ({ role, animator: role === 'owner', followControls: true, closed: false, following: null, lastSeen: 0, lastMessageAt: 0, socket: { ping: () => { pings++; } },
    session: { user: { id, name: id } }, presence: { color: '#000000', x: 4, y: 4, active: true } });
  const [host, guest] = [client('hote', 'owner'), client('invitee', 'editor')];
  const room = { clients: new Set([host, guest]), clientsByUser: new Map([['hote', new Set([host])], ['invitee', new Set([guest])]]),
    followers: new Map([['hote', new Set([guest])]]), focusRequests: new Map(), follow: createFollowRoom() };
  for (const tab of [host, guest]) tab.room = room;
  guest.following = 'hote';
  const control = createFollowControl({ send: (to, message) => sent.push([to.session.user.id, JSON.parse(message)]), unfollow: () => {},
    votingOpen: () => false, refreshCursorChat: () => {}, facilitates: ({ role }) => role === 'owner' });
  const flush = time => { sent.length = 0; control.flush(room, time); return sent.map(([to, message]) => [to, message.type, message.active ?? message.animatorsOnly]); };
  const heldBy = time => flush(time).filter(([, type]) => type === 'follow-hold');

  control.setHold(host, true, 0);
  assert.deepEqual(heldBy(0), [['invitee', 'follow-hold', true]]);
  assert.deepEqual(heldBy(4_999), []);
  assert.equal(pings, 0);
  assert.deepEqual(heldBy(5_000), []);
  assert.equal(pings, 1, 'la connexion qui guide est sondée plus souvent que les autres');
  host.lastSeen = 5_010;
  assert.deepEqual(heldBy(25_000), []);
  assert.deepEqual(heldBy(25_011), [['invitee', 'follow-hold', false]], 'vingt secondes de silence libèrent le groupe');

  host.lastMessageAt = 26_000;
  control.setHold(host, true, 26_000);
  host.lastSeen = 626_000;
  assert.deepEqual(heldBy(626_000), [['invitee', 'follow-hold', true]]);
  assert.deepEqual(heldBy(626_001), [['invitee', 'follow-hold', false]], 'dix minutes sans un geste rendent la vue, page ouverte ou non');

  control.setCursorPolicy(host, true, 30_000);
  const policies = time => flush(time).filter(([, type]) => type === 'cursor-policy').map(([to, , only]) => [to, only]);
  assert.deepEqual(policies(30_000), [['hote', true], ['invitee', true]]);
  assert.deepEqual([guest.presence.x, guest.presence.active, host.presence.x], [0, false, 4]);
  host.closed = true;
  room.clients.delete(host);
  // Une page plus ancienne n’a pas la commande qui rend les curseurs : elle ne compte pas.
  room.clients.add(Object.assign(client('ancienne', 'owner'), { followControls: false, room }));
  assert.deepEqual(policies(60_000), [], 'une page rechargée garde le réglage');
  assert.deepEqual(policies(60_001), [['invitee', false]]);

  // Les réactions coupées suivent la même règle.
  room.clients.add(host);
  control.setReactionPolicy(host, true, 70_000);
  assert.deepEqual(flush(70_000).filter(([, type]) => type === 'reaction-policy').map(([to, , only]) => [to, only]), [['invitee', true], ['hote', true]]);
  assert.deepEqual([control.reactionsClosed(guest), control.reactionsClosed(host)], [true, false]);
  room.clients.delete(host);
  assert.deepEqual(flush(100_000), []);
  assert.deepEqual(flush(100_001), [['invitee', 'reaction-policy', false]]);
  assert.equal(control.reactionsClosed(guest), false);
});

test('une salle reprise avec les réactions coupées le dit aux visiteurs déjà là', () => {
  const told = [];
  const control = createFollowControl({ send: () => {}, unfollow: () => {}, votingOpen: () => false, refreshCursorChat: () => {}, facilitates: () => true,
    guests: { muteReactions: (boardId, muted) => told.push([boardId, muted]) } });
  control.resume({ boardId: 'tableau', follow: createFollowRoom() }, { hostId: null, held: false, hideCursors: false, muteReactions: true }, 0);
  assert.deepEqual(told, [['tableau', true]]);
});

test('la vue retenue suit l’onglet revenu par un autre réseau avant la fin de l’ancienne liaison', { timeout: 15_000 }, async t => {
  const f = await room(t);
  const query = [['followControls', '1'], ['account', f.owner.id], ['tab', randomUUID()], ['page', 'canevif']];
  const [host, viewer] = [await f.open(f.owner, query), await f.open(f.reader)];
  await f.follow(viewer, f.owner.id, host);
  const held = viewer.wait(of('follow-hold'));
  host.send({ type: 'follow-hold', active: true });
  await held;
  const back = await f.open(f.owner, query);
  host.socket.close();
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.equal(received(viewer, 'follow-hold').some(({ active }) => active === false), false);
  const released = viewer.wait(of('follow-hold', ({ active }) => active === false));
  back.send({ type: 'follow-hold', active: false });
  await released;
});

test('une activité rejouée n’envoie qu’un signal', { timeout: 15_000 }, async t => {
  const f = await room(t);
  const viewer = await f.open(f.reader);
  const start = { action: 'start', id: randomUUID(), kind: 'text', prompt: 'Un mot ?', settings: {} };
  const signal = viewer.wait(of('activities-changed'));
  assert.equal((await f.send(f.owner, `/api/boards/${f.boardId}/activities`, 'POST', start)).status, 200);
  await signal;
  assert.equal((await f.send(f.owner, `/api/boards/${f.boardId}/activities`, 'POST', start)).status, 200);
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal(received(viewer, 'activities-changed').length, 1);
});
