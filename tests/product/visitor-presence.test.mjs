import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { cleanVisitorName, markedName, visitorNameLimit, withoutAddress } from '../../server/visitor-identity.mjs';
import { createVisitorPresence, visitorPresenceLimits } from '../../server/visitor-presence.mjs';
import { sticky, visitorServer } from '../support/visitor-guests.mjs';

const identity = (name, animal = 'cat') => ({ type: 'visitor-identity', name, animal });
const named = name => peer => peer.name === name;

/** Un tableau, son propriétaire en ligne et des invités présentés : chacun lit ce que l’autre salle lui montre. */
async function room(t, { ownerName = 'Lou Atelier' } = {}) {
  const server = await visitorServer(t);
  const owner = await server.account(ownerName);
  const boardId = await server.board(owner, 'Présences', [sticky(0, 0)]);
  const link = await server.link(owner, boardId);
  const enter = async (name, animal) => {
    const guest = await server.guest(link);
    const live = await guest.live();
    assert.equal(live.ready.presence, 1);
    live.send(identity(name, animal));
    const { id } = await live.next(({ type }) => type === 'visitor-self');
    return { ...live, guest, id };
  };
  const command = async (path, body) => {
    const response = await server.call(`/api/boards/${boardId}${path}`, { ...owner, method: 'POST', body });
    assert.ok([200, 201].includes(response.status), JSON.stringify(response.data));
    return response.data;
  };
  return { server, owner, boardId, link, enter, command };
}

/** La passerelle seule, à une horloge d’essai : `pass` avance d’un envoi groupé, ou d’autant que demandé. */
function bridge(t, { reads = {}, members = {} } = {}) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const clock = { time: 1_000_000, reads: 0 };
  const module = createVisitorPresence({ suspended: () => false, paused: () => false, colorOf: () => '#7b4dd8', ...reads, now: () => { clock.reads++; return clock.time; } });
  t.after(module.close);
  module.connect(members);
  const pass = (duration = 100) => {
    for (let spent = 0; spent < duration; spent += 100) {
      clock.time += 100;
      t.mock.timers.tick(100);
    }
  };
  /** `visit` : deux onglets d’une même visite portent la même. */
  const enter = (name, { visit = name, animal, open = () => true } = {}) => {
    const received = [];
    const client = { received, tell: message => received.push(message), last: type => received.findLast(message => message.type === type) };
    module.attach(client, { boardId: 'tableau', sessionHash: visit, offer: message => open() && Boolean(received.push(JSON.parse(message))), tell: message => client.tell(message) });
    module.receive(client, identity(name, animal));
    return client;
  };
  return { module, enter, pass, clock, guests: () => module.guests('tableau') };
}

/** Attend que le dernier état reçu convienne : une liste ou des curseurs se remplacent, ils ne s’additionnent pas. */
async function latest(live, type, found) {
  const signal = AbortSignal.timeout(4000);
  for (;;) {
    const frame = live.frames.findLast(received => received.type === type);
    if (frame && found(frame)) return frame;
    await once(live.ws, 'message', { signal });
  }
}
const people = (live, found) => latest(live, 'visitor-people', frame => found(frame.people));
const cursors = (live, found) => latest(live, 'visitor-cursors', frame => found(frame.cursors));
const presence = (live, found) => latest(live, 'presence', frame => found(frame.peers));

test('the avatar theme renames unnamed guests at once, for guests and members', t => {
  let theme;
  const { module, enter, pass, guests } = bridge(t, { reads: { theme: () => theme } });
  const ana = enter('Ana', { animal: 'cat' });
  enter('', { visit: 'sans nom', animal: 'bird' });
  pass();
  const names = () => ana.last('visitor-people').people.map(({ name, animal }) => [name, animal]);
  assert.deepEqual(names(), [['Ana', 'cat'], ['Merle de passage', 'bird']]);
  theme = 'music';
  module.themeChanged('tableau');
  module.themeChanged('tableau sans visiteur');
  pass();
  assert.deepEqual(names(), [['Ana', 'cat'], ['Guitare de passage', 'bird']]);
  assert.deepEqual(guests().map(({ name }) => name), ['Ana', 'Guitare de passage']);
});

test('guests and members see each other, with a displayed name and nothing that names an account', async t => {
  const { server, owner, boardId, enter } = await room(t, { ownerName: 'lou.atelier@example.test' });
  const member = await server.member(owner, boardId);
  const [ana, unnamed] = [await enter('Ana'), await enter('  ', 'turtle')];

  const { peers } = await presence(member, list => list.length === 3);
  assert.deepEqual(peers.slice(1).map(({ name, animal, active }) => ({ name, animal, active })),
    [{ name: 'Ana', animal: 'cat', active: false }, { name: 'Tortue de passage', animal: 'turtle', active: false }]);
  const { people: seen, total } = await people(ana, list => list.length === 3);
  assert.equal(total, 3);
  assert.deepEqual(seen.map(({ name, animal }) => [name, animal]), [['lou.atelier', undefined], ['Ana', 'cat'], ['Tortue de passage', 'turtle']]);
  assert.deepEqual(Object.keys(seen[0]).sort(), ['color', 'id', 'name']);

  ana.send({ type: 'visitor-cursor', x: 120.26, y: -40 });
  await presence(member, list => list.some(({ name, x, y, active }) => name === 'Ana' && x === 120.26 && y === -40 && active));
  await cursors(unnamed, list => list.some(([id, x, y]) => id === ana.id && x === 120.3 && y === -40));
  member.send({ type: 'presence', x: 10, y: 20, active: true });
  await cursors(ana, list => list.some(([id, x, y]) => id === seen[0].id && x === 10 && y === 20));

  // Ni compte, ni adresse, ni session, ni jeton dans ce qu’un visiteur reçoit ; ni session ni jeton chez un membre.
  const session = ana.guest.cookie.split('=')[1];
  const wire = JSON.stringify([ana.frames, unnamed.frames]);
  for (const secret of [owner.account, 'example.test', session, unnamed.guest.cookie.split('=')[1]]) assert.ok(!wire.includes(secret), 'visiteur');
  const told = JSON.stringify(member.frames.filter(({ type }) => type === 'presence'));
  for (const secret of [session, unnamed.guest.cookie.split('=')[1], ana.ready.scope]) assert.ok(!told.includes(secret), 'membre');

  // Partir retire la personne des deux salles.
  ana.ws.close();
  await presence(member, list => list.length === 2 && !list.some(named('Ana')));
  await people(unnamed, list => list.length === 2 && !list.some(named('Ana')));
  member.ws.close();
  await people(unnamed, list => list.length === 1 && list[0].id === unnamed.id);
});

test('a name is cleaned, and renaming waits its turn before it reaches the board', t => {
  assert.equal(cleanVisitorName(' \u202eAna\u0000\n\tB\u200b '), 'Ana B');
  assert.equal([...cleanVisitorName('🐢'.repeat(90))].length, visitorNameLimit);
  assert.equal(withoutAddress('ana@example.test, bob@example.test'), 'ana bob');
  assert.equal(withoutAddress('lou@x@example.test'), 'lou');
  // Un signe sans dessin ne fait pas un nom, et les accents ne s’empilent pas sur les lignes voisines.
  for (const blank of ['\u3164', '\u2800\u2800', '\u115f\u1160', '\ufe0f']) assert.equal(cleanVisitorName(blank), '');
  assert.equal(cleanVisitorName(`e${'\u0301'.repeat(40)}t`), 'e\u0301\u0301t');
  assert.equal(cleanVisitorName('Élodie Nguyễn'), 'Élodie Nguyễn');
  // Un curseur montre 28 signes : la qualité de visiteur y tient, quel que soit le nom.
  assert.equal(markedName({ name: 'Lou Atelier', animal: 'cat' }, 17), 'Lou Atelier (visiteur)');
  assert.equal(markedName({ name: 'Lou Atelier' }, 17), 'Lou Atelier');
  for (const name of ['Marie-Antoinette de la Tour', '🐢'.repeat(60), 'é'.repeat(60)]) {
    const shown = markedName({ name, animal: 'cat' }, 17);
    assert.ok(shown.length <= 28 && shown.endsWith('… (visiteur)'), shown);
  }
  const { module, enter, pass } = bridge(t);
  const [ana, bob] = ['Ana', 'Bob'].map(name => enter(name));
  const { id } = ana.last('visitor-self');
  module.receive(ana, { type: 'visitor-follow', id: bob.last('visitor-self').id });
  pass();
  for (const name of ['Une', 'Deux', 'Ana Trois']) module.receive(ana, identity(name, 'dog'));
  pass(1800);
  assert.equal(bob.last('visitor-people').people[0].name, 'Ana');
  pass(200);
  const renamed = { id, name: 'Ana Trois', color: '#7b4dd8', animal: 'dog' };
  assert.deepEqual([bob.last('visitor-people').people[0], bob.last('visitor-followers').people], [renamed, [renamed]]);
  assert.ok(!JSON.stringify(bob.received).includes('Deux'));
});

test('a member and a guest follow each other in both directions, never in a circle', async t => {
  const { server, owner, boardId, enter } = await room(t);
  const member = await server.member(owner, boardId, '&followControls=1');
  const [ana, bob] = [await enter('Ana'), await enter('Bob')];
  const { people: [lou] } = await people(ana, list => list.length === 3);
  await presence(member, list => list.length === 3);

  member.send({ type: 'view', view: { x: 5, y: 6, zoom: 2 } });
  ana.send({ type: 'visitor-follow', id: lou.id });
  assert.deepEqual((await ana.next(({ type }) => type === 'visitor-follow-view')).view, { x: 5, y: 6, zoom: 2 });
  let mark = ana.frames.length;
  member.send({ type: 'view', view: { x: 50, y: 60, zoom: 1 } });
  assert.deepEqual(await ana.next(({ type }) => type === 'visitor-follow-view', mark), { type: 'visitor-follow-view', id: lou.id, view: { x: 50, y: 60, zoom: 1 } });

  // Ana suit Lou : Lou ne suit pas Ana, ni Bob s’il suit Ana.
  member.send({ type: 'follow', userId: ana.id });
  assert.equal((await member.next(({ type }) => type === 'follow-ended')).reason, 'cycle');
  bob.send({ type: 'visitor-follow', id: ana.id });
  ana.send({ type: 'visitor-view', x: 1, y: 2, zoom: 0.5 });
  assert.deepEqual((await bob.next(({ type }) => type === 'visitor-follow-view')).view, { x: 1, y: 2, zoom: 0.5 });
  mark = member.frames.length;
  member.send({ type: 'follow', userId: bob.id });
  assert.equal((await member.next(({ type }) => type === 'follow-ended', mark)).reason, 'cycle');

  // Le visiteur annonce aussi son écran, dès que le serveur dit l’accepter.
  assert.equal((await ana.next(({ type }) => type === 'visitor-self')).viewSize, true);
  ana.send({ type: 'visitor-view', x: 3, y: 2, zoom: 0.5, width: 820, height: 1180 });
  assert.deepEqual((await bob.next(frame => frame.type === 'visitor-follow-view' && frame.view.x === 3)).view, { x: 3, y: 2, zoom: 0.5, width: 820, height: 1180 });

  // Ana reprend sa navigation : Lou peut la suivre, et le départ d’Ana rend sa vue à chacun.
  ana.send({ type: 'visitor-follow', id: null });
  ana.send({ type: 'visitor-view', x: 7, y: 8, zoom: 1 });
  await bob.next(frame => frame.type === 'visitor-follow-view' && frame.view.x === 7);
  mark = member.frames.length;
  member.send({ type: 'follow', userId: ana.id });
  assert.deepEqual((await member.next(({ type }) => type === 'follow-view', mark)).view, { x: 7, y: 8, zoom: 1 });
  ana.send({ type: 'visitor-follow', id: lou.id });
  assert.equal((await ana.next(({ type }) => type === 'visitor-follow-ended')).reason, 'cycle');

  // Ana voit qui la suit, rend sa vue à chacun, puis s’en va.
  const followers = names => latest(ana, 'visitor-followers', frame => frame.people.map(({ name }) => name).join() === names.join());
  assert.deepEqual((await followers(['Lou Atelier', 'Bob'])).people.map(({ id }) => id), [lou.id, bob.id]);
  mark = member.frames.length;
  ana.send({ type: 'visitor-release' });
  assert.equal((await member.next(({ type }) => type === 'follow-ended', mark)).reason, 'released');
  assert.equal((await bob.next(({ type }) => type === 'visitor-follow-ended')).reason, 'released');
  await followers([]);
  member.send({ type: 'follow', userId: ana.id });
  bob.send({ type: 'visitor-follow', id: ana.id });
  await followers(['Lou Atelier', 'Bob']);
  const marks = [member.frames.length, bob.frames.length];
  ana.ws.close();
  assert.equal((await member.next(({ type }) => type === 'follow-ended', marks[0])).reason, 'left');
  assert.equal((await bob.next(({ type }) => type === 'visitor-follow-ended', marks[1])).reason, 'left');
  bob.send({ type: 'visitor-follow', id: 'membre-inconnu' });
  await bob.next(({ type, id }) => type === 'visitor-follow-ended' && id === 'membre-inconnu');
});

test('the facilitator gathers, guides and releases guests like members', async t => {
  const { server, owner, boardId, enter } = await room(t);
  const member = await server.member(owner, boardId, '&followControls=1');
  const [ana, bob] = [await enter('Ana'), await enter('Bob')];
  const { people: [lou] } = await people(ana, list => list.length === 3);
  await presence(member, list => list.length === 3);
  const listed = names => latest(member, 'followers', frame => frame.people.map(({ name }) => name).join() === names.join());

  // Une seule personne, puis tout le monde : le nom affiché suit, jamais le compte.
  member.send({ type: 'focus-request', userId: bob.id, mode: 'gather' });
  assert.deepEqual(await bob.next(({ type }) => type === 'visitor-focus-request'), { type: 'visitor-focus-request', id: lou.id, name: 'Lou Atelier', mode: 'gather' });
  assert.ok(!ana.frames.some(({ type }) => type === 'visitor-focus-request'));
  for (const guest of [ana, bob]) guest.send({ type: 'visitor-follow', id: lou.id });
  assert.equal((await listed(['Ana', 'Bob'])).count, 2);

  member.send({ type: 'follow-hold', active: true });
  for (const guest of [ana, bob]) assert.equal((await latest(guest, 'visitor-follow-hold', ({ active }) => active)).id, lou.id);
  // Qui arrive pendant que quelqu’un guide est invité à suivre, et l’apprend.
  const late = await enter('Zoé');
  assert.deepEqual((await late.next(({ type }) => type === 'visitor-focus-request')).id, lou.id);
  late.send({ type: 'visitor-follow', id: lou.id });
  await late.next(({ type, active }) => type === 'visitor-follow-hold' && active);
  await listed(['Ana', 'Bob', 'Zoé']);
  member.send({ type: 'follow-hold', active: false });
  await latest(ana, 'visitor-follow-hold', ({ active }) => !active);

  // Partir retire la personne de la liste ; libérer rend sa vue à chacun.
  bob.ws.close();
  await listed(['Ana', 'Zoé']);
  member.send({ type: 'follow-release' });
  for (const guest of [ana, late]) assert.equal((await guest.next(({ type }) => type === 'visitor-follow-ended')).reason, 'released');
  await listed([]);
  member.send({ type: 'focus-request', userId: bob.id, mode: 'gather' });
  assert.equal((await member.next(({ type, code }) => type === 'error' && code === 'participant_not_found')).code, 'participant_not_found');
});

test('a private round hides every guest cursor and stops following, a vote only stops following', async t => {
  const { server, owner, boardId, enter, command } = await room(t);
  const member = await server.member(owner, boardId, '&followControls=1');
  const [ana, bob] = [await enter('Ana'), await enter('Bob')];
  const { people: [lou] } = await people(ana, list => list.length === 3);
  const share = async x => {
    ana.send({ type: 'visitor-cursor', x, y: 0 });
    await presence(member, list => list.some(({ userId, active, x: at }) => userId === ana.id && active && at === x));
    await cursors(bob, list => list.some(([id, at]) => id === ana.id && at === x));
  };
  // Un vote a pu commencer ou s’effacer pendant une coupure : chaque arrivée invite à le relire.
  for (const guest of [ana, bob]) assert.deepEqual(await guest.next(({ type }) => type === 'visitor-voting'), { type: 'visitor-voting' });
  await share(11);
  ana.send({ type: 'visitor-follow', id: lou.id });
  member.send({ type: 'follow', userId: bob.id });
  member.send({ type: 'view', view: { x: 5, y: 6, zoom: 2 } });
  await ana.next(({ type }) => type === 'visitor-follow-view');

  let marks = [member.frames.length, ana.frames.length, bob.frames.length];
  const vote = randomUUID();
  await command('/voting', { action: 'start', id: vote, name: 'Priorités', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null });
  assert.equal((await ana.next(({ type }) => type === 'visitor-follow-ended', marks[1])).reason, 'paused');
  assert.equal((await member.next(({ type }) => type === 'follow-ended', marks[0])).reason, 'paused');
  marks = [0, ana.frames.length];
  ana.send({ type: 'visitor-follow', id: lou.id });
  assert.equal((await ana.next(({ type }) => type === 'visitor-follow-ended', marks[1])).reason, 'paused');
  await share(22);
  await command('/voting', { action: 'close', id: vote });

  marks = [member.frames.length, ana.frames.length, bob.frames.length];
  await command('/private-workshop', { action: 'start', anonymous: false, allowOthersToClose: false });
  await presence(member, list => list.length === 3 && list.every(({ active, x }) => !active && x === 0));
  await cursors(bob, list => list.length === 0);
  marks = [member.frames.length, ana.frames.length, bob.frames.length];
  // Ni une place ni une vue envoyées pendant la manche ne ressortent, même après elle.
  // « 6666.5 » ne peut pas se lire dans un identifiant ni dans une date ; « 666 » s’y trouvait parfois par hasard.
  ana.send({ type: 'visitor-cursor', x: 6666.5, y: 6666.5 });
  ana.send({ type: 'visitor-view', x: 6666.5, y: 6666.5, zoom: 1 });
  member.send({ type: 'presence', x: 6666.5, y: 6666.5, active: true });
  ana.send({ type: 'visitor-follow', id: bob.id });
  assert.equal((await ana.next(({ type }) => type === 'visitor-follow-ended', marks[1])).reason, 'paused');
  const { round } = (await server.call(`/api/boards/${boardId}/private-workshop`, owner)).data;
  await command('/private-workshop', { action: 'close', roundId: round.id });
  // Avant qu’Ana ne bouge de nouveau, chacun reçoit l’état d’après la manche.
  bob.send({ type: 'visitor-follow', id: ana.id });
  await latest(ana, 'visitor-followers', ({ people }) => people.some(named('Bob')));
  bob.send({ type: 'visitor-cursor', x: 44, y: 0 });
  await cursors(ana, list => list.some(([id, x]) => id === bob.id && x === 44));
  await presence(member, list => list.some(({ x }) => x === 44));
  await share(33);
  ana.send({ type: 'visitor-view', x: 3, y: 3, zoom: 1 });
  assert.deepEqual((await bob.next(({ type }) => type === 'visitor-follow-view', marks[2])).view, { x: 3, y: 3, zoom: 1 });
  assert.ok(!JSON.stringify([member.frames.slice(marks[0]).filter(({ type }) => type === 'presence' || type === 'follow-view'), bob.frames.slice(marks[2]), ana.frames.slice(marks[1])]).includes('6666.5'));
});

test('a vote started by someone who is not in the room names nobody, not even by an identifier', async t => {
  const { server, owner, boardId, enter, command } = await room(t);
  const editor = await server.account('Nour Édition');
  const { token } = (await server.call(`/api/boards/${boardId}/invite`, { ...owner, method: 'POST', body: { role: 'editor' } })).data;
  await server.call('/api/invites/redeem', { ...editor, method: 'POST', body: { token } });
  const member = await server.member(editor, boardId);
  const ana = await enter('Ana');
  const marks = [member.frames.length, ana.frames.length];
  await command('/voting', { action: 'start', id: randomUUID(), name: 'Priorités', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null });
  assert.deepEqual(await member.next(({ type }) => type === 'voting-changed', marks[0]), { type: 'voting-changed' });
  assert.deepEqual(await ana.next(({ type }) => type === 'visitor-voting', marks[1]), { type: 'visitor-voting' });
});

test('a vote that starts, ends or is erased is told at once: only its start names the launcher, as the room already shows them', async t => {
  const { server, owner, boardId, enter, command } = await room(t);
  const member = await server.member(owner, boardId);
  const ana = await enter('Ana');
  const id = randomUUID();
  for (const body of [{ action: 'start', id, name: 'Priorités', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null }, { action: 'close', id }, { action: 'delete', id }]) {
    const marks = [member.frames.length, ana.frames.length];
    await command('/voting', body);
    const [told, guest] = [await member.next(({ type }) => type === 'voting-changed', marks[0]), await ana.next(({ type }) => type === 'visitor-voting', marks[1])];
    if (body.action === 'start') {
      const account = (await server.call('/api/auth/me', owner)).data.user.id;
      assert.deepEqual(told, { type: 'voting-changed', startedBy: account });
      // Un visiteur reçoit le repère de sa liste de présents, jamais le compte.
      const { people } = await ana.next(({ type, people }) => type === 'visitor-people' && people.some(({ animal }) => !animal), 0);
      assert.deepEqual(guest, { type: 'visitor-voting', startedBy: people.find(({ animal }) => !animal)?.id });
      assert.ok(guest.startedBy && guest.startedBy !== told.startedBy);
    } else assert.deepEqual([told, guest], [{ type: 'voting-changed' }, { type: 'visitor-voting' }]);
    // La même demande rejouée ne change rien : personne n’est prévenu.
    const replayed = [member.frames.length, ana.frames.length];
    await command('/voting', body);
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.ok(!member.frames.slice(replayed[0]).some(({ type }) => type === 'voting-changed'));
    assert.ok(!ana.frames.slice(replayed[1]).some(({ type }) => type === 'visitor-voting'));
  }
});

test('hiding participant cursors hides those of guests too, and only animators stay visible to them', async t => {
  const { server, owner, boardId, enter } = await room(t);
  const member = await server.member(owner, boardId, '&followControls=1');
  const [ana, bob] = [await enter('Ana'), await enter('Bob')];
  ana.send({ type: 'visitor-cursor', x: 11, y: 0 });
  await cursors(bob, list => list.some(([id]) => id === ana.id));
  member.send({ type: 'cursor-policy', animatorsOnly: true });
  await presence(member, list => list.some(({ userId, active }) => userId === ana.id && !active));
  await cursors(bob, list => !list.some(([id]) => id === ana.id));
  ana.send({ type: 'visitor-cursor', x: 12, y: 0 });
  member.send({ type: 'presence', x: 44, y: 0, active: true });
  const shown = await cursors(bob, list => list.some(([, x]) => x === 44));
  assert.equal(shown.cursors.length, 1);
});

test('turning off participants’ reactions covers guests too, those who arrive later included', async t => {
  const { server, owner, boardId, enter } = await room(t);
  const member = await server.member(owner, boardId, '&followControls=1');
  const ana = await enter('Ana');
  member.send({ type: 'reaction-policy', animatorsOnly: true });
  await ana.next(({ type, muted }) => type === 'visitor-reaction-policy' && muted);
  const bob = await enter('Bob');
  await bob.next(({ type, muted }) => type === 'visitor-reaction-policy' && muted);
  const mark = member.frames.length;
  ana.send({ type: 'visitor-reaction', kind: 'love' });
  await new Promise(resolve => setTimeout(resolve, 400));
  assert.ok(!member.frames.slice(mark).some(({ type }) => type === 'reactions'));
  member.send({ type: 'reaction-policy', animatorsOnly: false });
  await ana.next(({ type, muted }) => type === 'visitor-reaction-policy' && !muted);
  ana.send({ type: 'visitor-reaction', kind: 'love' });
  await member.next(({ type }) => type === 'reactions', mark);

  // La dernière personne qui anime s’en va : le réglage part avec la salle, et les visiteurs l’apprennent.
  member.send({ type: 'reaction-policy', animatorsOnly: true });
  const later = ana.frames.length;
  await ana.next(({ type, muted }) => type === 'visitor-reaction-policy' && muted, later);
  const left = ana.frames.length;
  member.ws.close();
  await ana.next(({ type, muted }) => type === 'visitor-reaction-policy' && !muted, left);
});

test('a revoked link takes the guest out at once', async t => {
  const { server, owner, boardId, enter, link } = await room(t);
  const member = await server.member(owner, boardId);
  const ana = await enter('Ana');
  await presence(member, list => list.some(named('Ana')));
  assert.equal((await server.call(`/api/boards/${boardId}/visitor-link/${link.id}`, { ...owner, method: 'DELETE' })).status, 200);
  await once(ana.ws, 'close', { signal: AbortSignal.timeout(4000) });
  await presence(member, list => !list.some(named('Ana')));
});

test('a reading link neither shows its reader nor tells who is on the board', async t => {
  const server = await visitorServer(t);
  const owner = await server.account('Lou Atelier');
  const boardId = await server.board(owner, 'Lecture', [sticky(0, 0)]);
  const link = await server.link(owner, boardId, 'read');
  const member = await server.member(owner, boardId);
  for (const message of [identity('Lectrice', 'bird'), { type: 'visitor-cursor', x: 9, y: 9 }, { type: 'visitor-follow', id: null }]) {
    const reader = await (await server.guest(link, { contributes: false })).live();
    assert.equal(reader.ready.presence, undefined);
    const closed = once(reader.ws, 'close', { signal: AbortSignal.timeout(4000) });
    member.send({ type: 'presence', x: 5, y: 5, active: true });
    reader.send(message);
    await closed.catch(() => assert.fail(`accepté : ${JSON.stringify(message)}`));
    // Seul l’état de la séance lui parvient, et il ne nomme personne.
    for (const frame of reader.frames.filter(({ type }) => type.startsWith('visitor-'))) {
      assert.ok(frame.type === 'visitor-timer' || frame.type === 'visitor-presentation' && frame.presentation === null, JSON.stringify(frame));
    }
    assert.ok(!JSON.stringify(reader.frames).includes('Lou'));
  }
  assert.ok(!member.frames.some(({ type, peers }) => type === 'presence' && peers.some(({ animal }) => animal)));
});

test('a guest lost while the others are told breaks nothing', t => {
  const { module, enter, guests } = bridge(t);
  const [one, two, three] = ['Une', 'Deux', 'Trois'].map(name => enter(name));
  const [{ userId: first }] = guests();
  for (const client of [two, three]) module.receive(client, { type: 'visitor-follow', id: first });
  // Prévenir la première coupe aussi la seconde, comme deux liaisons rompues le même instant.
  two.tell = three.tell = () => { module.detach(two); module.detach(three); };
  module.receive(one, { type: 'visitor-release' });
  assert.deepEqual(guests().map(({ name }) => name), ['Une']);
  assert.deepEqual(module.followersOf('tableau', first), []);
});

test('a failed read hides the cursors and stops nothing else', t => {
  let broken = false;
  const read = () => { if (broken) throw new Error('lecture impossible'); return false; };
  const failures = [];
  const { module, enter, pass, guests } = bridge(t, { reads: { suspended: read, paused: read, report: error => failures.push(error.message) } });
  const one = enter('Une');
  module.receive(one, { type: 'visitor-cursor', x: 4, y: 4 });
  assert.equal(guests()[0].active, true);
  broken = true;
  assert.equal(guests()[0].active, false);
  // L’envoi groupé passe malgré l’erreur, et rien de ce qui a bougé pendant ce temps ne ressort après elle.
  pass();
  pass();
  module.receive(one, { type: 'visitor-cursor', x: 5, y: 5 });
  assert.deepEqual(failures, ['lecture impossible']);
  broken = false;
  assert.equal(guests()[0].active, false);
  module.receive(one, { type: 'visitor-cursor', x: 6, y: 6 });
  assert.equal(guests()[0].x, 6);
});

test('a second tab learns who follows its owner, and takes over when the first one closes', t => {
  const { module, enter, pass, guests } = bridge(t);
  const [ana, bob] = ['Ana', 'Bob'].map(name => enter(name));
  const { id } = ana.last('visitor-self');
  module.receive(bob, { type: 'visitor-follow', id });
  module.receive(ana, { type: 'visitor-cursor', x: 4, y: 4 });
  pass();
  const second = enter('Ana', { visit: 'Ana' });
  pass();
  assert.deepEqual([second.last('visitor-self').id, second.last('visitor-followers').count], [id, 1]);
  assert.equal(guests()[0].active, true);
  // Un onglet ouvert sans nom ne rebaptise personne ; en changer dans cet onglet reste possible.
  const third = enter('', { visit: 'Ana', animal: 'dog' });
  pass(2000);
  assert.equal(guests()[0].name, 'Ana');
  module.receive(third, identity('Ana B.', 'dog'));
  pass(2000);
  assert.deepEqual([guests()[0].name, guests()[0].animal], ['Ana B.', 'dog']);
  module.detach(third);
  module.receive(ana, identity('Ana'));
  module.receive(ana, { type: 'visitor-cursor', x: 4, y: 4 });
  pass(2000);

  // Le curseur de l’onglet fermé part avec lui ; le suivi, lui, tient tant qu’un onglet reste.
  module.detach(ana);
  assert.deepEqual(guests().map(({ name, active }) => [name, active]), [['Ana', false], ['Bob', false]]);
  assert.equal(bob.last('visitor-follow-ended'), undefined);
  module.receive(second, { type: 'visitor-cursor', x: 8, y: 8 });
  assert.equal(guests()[0].x, 8);
  module.detach(second);
  assert.equal(bob.last('visitor-follow-ended').reason, 'left');
});

test('each malformed presence message ends the connection, and none is accepted before an introduction', async t => {
  const { enter, server, link } = await room(t);
  const witness = await enter('Témoin');
  const forged = [identity('Ana', 'dragon'), identity(7), { type: 'visitor-identity', name: 'Ana' }, { ...identity('Ana'), userId: 'x' }, identity('Ana', '__proto__'),
    { type: 'visitor-cursor', x: 1 }, { type: 'visitor-cursor', x: 1e9, y: 0 }, { type: 'visitor-cursor', x: '1', y: 0 },
    { type: 'visitor-view', x: 0, y: 0 }, { type: 'visitor-view', x: 0, y: 0, zoom: 0 }, { type: 'visitor-view', x: 0, y: 0, zoom: 9 },
    { type: 'visitor-follow', id: 3 }, { type: 'visitor-follow', id: null, userId: 'x' }, { type: 'visitor-release', id: 'x' },
    // Réservés aux membres : la salle des visiteurs ne les connaît pas.
    { type: 'presence', x: 0, y: 0, active: true }, { type: 'reaction', kind: 'love' }, { type: 'laser', points: [{ x: 0, y: 0 }] },
    { type: 'focus-request', mode: 'gather' }, { type: 'follow-hold', active: true }, { type: 'cursor-policy', animatorsOnly: true }];
  for (const message of forged) {
    const live = await enter('Ana');
    const closed = once(live.ws, 'close', { signal: AbortSignal.timeout(4000) });
    live.send(message);
    await closed.catch(() => assert.fail(`accepté : ${JSON.stringify(message)}`));
  }
  const early = await (await server.guest(link)).live();
  const closed = once(early.ws, 'close', { signal: AbortSignal.timeout(4000) });
  early.send({ type: 'visitor-cursor', x: 1, y: 1 });
  await closed;
  await people(witness, list => list.length === 1);
});

test('a crowd stays within the limits, and a slow connection receives the latest state only', t => {
  const moved = [];
  const { module, enter, pass, clock, guests } = bridge(t, { members: { changed: boardId => moved.push(boardId) } });
  let open = true;
  const [slow, ...crowd] = Array.from({ length: 400 }, (_, index) => enter('é'.repeat(60), { visit: `visite ${index}`, ...(!index && { open: () => open }) }));
  for (const [index, client] of crowd.entries()) module.receive(client, { type: 'visitor-cursor', x: index, y: 0 });
  pass();
  assert.equal(guests().length, visitorPresenceLimits.guests);
  const roster = slow.last('visitor-people');
  assert.equal(roster.total, 400);
  assert.ok(Buffer.byteLength(JSON.stringify(roster)) < 13 * 1024 && roster.people.length > 40);
  assert.equal(slow.last('visitor-cursors').cursors.length, visitorPresenceLimits.cursors);

  open = false;
  const before = slow.received.length;
  for (let turn = 1; turn <= 5; turn++) {
    module.receive(crowd[0], { type: 'visitor-cursor', x: 1000 + turn, y: 0 });
    pass();
  }
  assert.equal(slow.received.length, before);
  open = true;
  pass();
  pass();
  assert.deepEqual(slow.received.slice(before).map(({ type }) => type), ['visitor-cursors']);
  assert.equal(slow.last('visitor-cursors').cursors[0][1], 1005);

  // Un curseur muet depuis trente secondes s’efface ; après le dernier départ, plus rien ne tourne.
  pass(30_000);
  assert.deepEqual(slow.last('visitor-cursors').cursors, []);
  for (const client of [slow, ...crowd]) module.detach(client);
  assert.deepEqual(guests(), []);
  const { reads } = clock;
  pass(1000);
  assert.equal(clock.reads, reads);
  assert.ok(moved.length > 0);
});
