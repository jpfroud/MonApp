/**
 * Un atelier de cent vingt personnes survit à son pod (server/live-workshops.mjs) : cession, pod tué, service seul redémarré.
 * Quatre tableaux à la fois, un par état : présentation sous voile, sous-groupes, vue retenue et curseurs masqués, manche privée.
 * Les pages se comportent comme la vraie : elles se reconnectent d’elles-mêmes, avec le même nom d’onglet, et resuivent la personne suivie.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';
import { describe, test } from 'node:test';
import { WebSocket } from 'ws';
import { account, request } from '../../product/support.mjs';
import { serve, workshop } from './pod-servers.mjs';
import { query, serviceBase, until } from './support.mjs';

const options = { timeout: 170_000 };
const crowd = 120;
const abilities = 'presentationVeil=1&presentationComments=1&presentationCommentPosting=1&followControls=1&cursorPaths=1';

/** Une page : ce qu’elle montre, et tout ce qu’elle a reçu depuis la coupure. */
function seat(servers, board, person, index) {
  const page = { person, tab: randomUUID(), snapshot: undefined, shown: null, group: null, following: undefined, held: false, hidden: false, followers: undefined,
    codes: [], arrivals: 0, since: [], stopped: false, socket: undefined };
  const receive = message => {
    page.since.push(message);
    if (message.type === 'snapshot') {
      Object.assign(page, { snapshot: message, held: false, hidden: false });
      page.arrivals++;
      if (message.presentationIdle !== false) page.shown = null;
      if (message.breakoutIdle !== false) page.group = null;
      if (page.following) page.send({ type: 'follow', userId: page.following, resume: true });
    } else if (message.type === 'shared-presentation') page.shown = message.presentation;
    else if (message.type === 'breakout-state') page.group = message.session;
    else if (message.type === 'follow-ended') page.following = undefined;
    else if (message.type === 'follow-hold') page.held = message.active;
    else if (message.type === 'cursor-policy') page.hidden = message.animatorsOnly;
    else if (message.type === 'followers') page.followers = message;
  };
  page.send = message => page.socket.send(JSON.stringify(message));
  page.command = (type, fields) => page.send({ type, draftScope: page.snapshot.draftScope, ...fields });
  page.working = (async () => {
    for (let turn = index; !page.stopped; turn++) {
      const { url } = servers[turn % servers.length];
      const socket = new WebSocket(`${url.replace('http', 'ws')}/api/boards/${board}/live?${abilities}&account=${person.id}&page=canevif&tab=${page.tab}`, { headers: { Cookie: person.cookie, Origin: url } });
      page.socket = socket;
      socket.on('error', () => {});
      socket.on('message', raw => receive(JSON.parse(raw)));
      const code = await new Promise(resolve => socket.once('close', resolve));
      if (page.arrivals) page.codes.push(code);
      await pause(100 + Math.random() * 200);
    }
  })();
  page.stop = async () => { page.stopped = true; page.socket.close(); await page.working; };
  return page;
}

/** Quatre ateliers en cours sur `servers[0]`, chacun avec cent vingt pages réparties. */
async function meetings(t, base, servers, people) {
  const [host] = people;
  const call = (person, path, body, method = body ? 'POST' : 'GET') => request(servers[0].url, path, { cookie: person.cookie, method, body });
  const frames = ['Accueil', 'Budget confidentiel', 'Suite'].map((text, index) => ({ id: randomUUID(), type: 'frame', text, x: index * 500, y: 0, w: 420, h: 270 }));
  const boards = {};
  for (const name of ['voile', 'groupes', 'suivi', 'manche']) {
    const made = await call(host, '/api/boards/import', { name, objects: frames.map(frame => ({ ...frame })) });
    assert.equal(made.status, 201, JSON.stringify(made.data));
    boards[name] = made.data.board.id;
  }
  for (const { email } of people.slice(1)) assert.equal((await call(host, `/api/boards/${boards.voile}/share`, { email, role: 'editor' })).status, 200);
  // Les partages sont limités par minute : les trois autres tableaux reprennent ceux du premier.
  for (const board of [boards.groupes, boards.suivi, boards.manche]) {
    await query(base.name, 'INSERT INTO board_members (board_id, user_id, role) SELECT $1, user_id, role FROM board_members WHERE board_id = $2 AND user_id <> $3', [board, boards.voile, host.id]);
    await query(base.name, 'INSERT INTO board_draft_scopes (board_id, user_id, draft_scope) SELECT $1, user_id, gen_random_uuid()::text FROM board_draft_scopes WHERE board_id = $2 AND user_id <> $3', [board, boards.voile, host.id]);
  }
  const rooms = {};
  t.after(() => { for (const page of Object.values(rooms).flat()) { page.stopped = true; page.socket.terminate(); } });
  for (const [name, board] of Object.entries(boards)) {
    // La première page ouvre le tableau sur le pod qui va s’arrêter : il le tient.
    const first = seat(servers, board, host, 0);
    rooms[name] = [first];
    await until(() => first.snapshot);
    rooms[name].push(...Array.from({ length: crowd - 1 }, (_, index) => seat(servers, board, people[(index + 1) % people.length], index + 1)));
  }
  await until(() => Object.values(rooms).flat().every(({ snapshot }) => snapshot), 30_000);
  const { voile, groupes, suivi, manche } = rooms;
  const deck = groupes[0].snapshot.objects.filter(({ type }) => type === 'frame');
  const shownFrames = voile[0].snapshot.objects.filter(({ type }) => type === 'frame');

  voile[0].command('shared-presentation-start');
  await until(() => voile.every(({ shown }) => shown));
  const { id } = voile[0].shown;
  const secret = shownFrames.find(({ text }) => text === 'Budget confidentiel').id;
  voile[0].command('shared-presentation-veil', { id, step: 0, veiled: true });
  await until(() => voile.every(({ shown }) => shown.veiled));
  voile[0].command('shared-presentation-frame', { id, step: 1, frameId: secret });
  await until(() => voile.every(({ shown }) => shown.step === 2 && shown.frameId === secret));

  groupes[0].command('breakout-start', { rooms: deck.slice(0, 2).map((frame, index) => ({ frameId: frame.id, name: `Groupe ${index + 1}` })),
    assignments: people.map((person, index) => ({ userId: person.id, frameId: deck[index % 2].id })), lockNavigation: true });
  await until(() => groupes.every(({ group }) => group));

  for (const page of suivi) if (page.person !== host) { page.following = host.id; page.send({ type: 'follow', userId: host.id }); }
  await until(() => suivi[0].followers?.count === people.length - 1);
  suivi[0].send({ type: 'follow-hold', active: true });
  suivi[0].send({ type: 'cursor-policy', animatorsOnly: true });
  await until(() => suivi.every(({ hidden, held, person }) => hidden && (held || person === host)));

  const round = (await call(host, `/api/boards/${boards.manche}/private-workshop`, { action: 'start', anonymous: true, allowOthersToClose: false })).data.round.id;
  for (const [index, person] of people.entries()) {
    const kept = await call(person, `/api/boards/${boards.manche}/private-workshop`, { action: 'save-note', roundId: round, noteId: `note-${index}`, text: `Confidence ${index}`, x: 0, y: 0 });
    assert.equal(kept.status, 200, JSON.stringify(kept.data));
  }
  await until(() => manche.every(({ since }) => since.some(({ type, active }) => type === 'private-workshop-changed' && active)));
  return { rooms, boards, frames: deck, id, secret, round, people, host, servers };
}

/** Une place montrée à d’autres. Lue dans son champ : un identifiant tiré au sort ou une heure contient parfois les mêmes chiffres. */
const pointed = ({ type, peers = [], moves = [] }) => type === 'presence' && peers.some(({ x, y, active }) => active || x === 4321 || y === 1234)
  || type === 'cursors' && moves.some(([, ...path]) => path.length);

/** Coupe, puis vérifie que chacun retrouve sa place sans geste et que rien de caché ne s’est montré. */
async function survives(t, scene, cut, back = servers => servers) {
  const { rooms, boards, frames, id, secret, round, people, host } = scene;
  const { voile, groupes, suivi, manche } = rooms;
  const all = Object.values(rooms).flat();
  const before = groupes.map(({ group }) => group.frameId);
  for (const page of all) page.since.length = 0;
  const arrivals = all.map(page => page.arrivals);
  const started = performance.now();
  await cut();
  await until(() => all.every((page, index) => page.arrivals > arrivals[index] && page.socket.readyState === WebSocket.OPEN), 25_000);
  t.diagnostic(`quatre cent quatre-vingts pages revenues en ${Math.round(performance.now() - started)} ms`);

  await until(() => voile.every(({ shown }) => shown?.id === id && shown.veiled) && voile[0].shown.canControl, 15_000);
  for (const page of voile) for (const message of page.since) {
    if (message.type === 'snapshot') assert.equal(message.presentationIdle, false, 'le tableau s’est montré sans la présentation');
    if (message.type === 'shared-presentation') assert.ok(message.presentation?.veiled, 'le voile s’est levé tout seul');
  }
  assert.equal(voile.filter(({ shown }) => shown.canControl).length, 1, 'un seul onglet anime');
  const { step } = voile[0].shown;
  voile[0].command('shared-presentation-veil', { id, step, veiled: false });
  await until(() => voile.every(({ shown }) => shown.frameId === secret && !shown.veiled));

  await until(() => groupes.every(({ group }, index) => group?.frameId === before[index]), 15_000);
  assert.ok(groupes.filter(({ person }) => person === host).every(({ group }) => group.canControl && group.assignments.length === people.length));
  assert.ok(groupes.every(({ group, since }) => group.lockNavigation && !since.some(({ type, session }) => type === 'breakout-state' && !session)));
  groupes[0].command('breakout-assign', { id: groupes[0].group.id, userId: people[1].id, frameId: frames[0].id });
  await until(() => groupes.filter(({ person }) => person === people[1]).every(({ group }) => group.frameId === frames[0].id));

  await until(() => suivi[0].followers?.count === people.length - 1 && suivi[0].followers.hold && suivi.every(({ held, hidden, person }) => hidden && (held || person === host)), 20_000);
  assert.ok(suivi.every(({ following, person }) => person === host || following === host.id), 'quelqu’un ne suit plus');
  suivi[1].send({ type: 'presence', x: 4321, y: 1234, active: true });
  suivi[0].send({ type: 'view', view: { x: 77, y: 88, zoom: 1 } });
  await until(() => suivi.every(({ since, person }) => person === host || since.some(({ type, view }) => type === 'follow-view' && view.x === 77)));
  await pause(300);
  for (const { since } of suivi) {
    assert.ok(!since.some(({ type, animatorsOnly }) => type === 'cursor-policy' && !animatorsOnly), 'les curseurs sont revenus');
    assert.deepEqual(since.filter(pointed), [], 'un curseur masqué s’est montré');
  }

  assert.ok(manche.every(({ snapshot }) => snapshot.privateRoundActive));
  for (const page of manche) {
    const own = people.indexOf(page.person);
    const written = JSON.stringify(page.since).match(/Confidence \d+/gu) ?? [];
    assert.ok(written.every(text => text === `Confidence ${own}`), 'une note privée est partie à une autre personne');
  }
  const url = scene.servers.at(-1).url;
  for (const [index, person] of people.entries()) {
    const mine = await request(url, `/api/boards/${boards.manche}/private-workshop`, { cookie: person.cookie });
    assert.equal(mine.data.round.id, round);
    assert.deepEqual(mine.data.notes.map(({ text }) => text), [`Confidence ${index}`]);
  }
  back(scene.servers);
}
/** Rien d’écrit dans les tables d’atelier ni dans les journaux ne vient d’un contenu. */
async function silent(base, servers, { secret }) {
  const rows = await query(base.name, 'SELECT board_id, kind, state FROM live_workshops');
  assert.deepEqual(rows.map(({ kind }) => kind).sort(), ['breakout', 'follow', 'presentation']);
  for (const text of [JSON.stringify(rows), ...servers.map(({ child }) => child.said)]) for (const word of ['Confidence', 'Budget confidentiel', '@example.test']) assert.ok(!text.includes(word), word);
  for (const { child } of servers) assert.ok(!child.said.includes(secret));
}
async function finish(base, { rooms, servers }) {
  // Des curseurs masqués attendraient encore qui les a masqués.
  rooms.suivi[0].send({ type: 'cursor-policy', animatorsOnly: false });
  await until(() => rooms.suivi.every(({ hidden }) => !hidden));
  await Promise.all(Object.values(rooms).flat().map(page => page.stop()));
  // La dernière personne partie, il ne reste rien.
  await until(async () => (await query(base.name, 'SELECT count(*)::int AS count FROM live_workshops'))[0].count === 0, 10_000);
  for (const { child } of servers) assert.doesNotMatch(child.said, /Canevif live workshop/u);
}

describe('ateliers repris', () => {
  for (const [what, signal] of [['le pod de l’atelier s’arrête et le cède', 'SIGTERM'], ['le pod de l’atelier est tué', 'SIGKILL']]) test(`${what} : cent vingt personnes retrouvent chacune leur place`, options, async t => {
    const { base, servers, people } = await workshop(t, { accounts: 16 });
    const scene = await meetings(t, base, servers, people);
    await silent(base, servers, scene);
    await survives(t, scene, async () => { servers[0].child.kill(signal); });
    await silent(base, servers, scene);
    await finish(base, { ...scene, servers: [servers[1]] });
  });
  for (const [what, signal] of [['redémarre', 'SIGTERM'], ['tombe et repart', 'SIGKILL']]) test(`un seul pod ${what} : l’atelier continue`, options, async t => {
    const base = await serviceBase(t);
    const servers = [await serve(t, base.address())];
    const people = await Promise.all(Array.from({ length: 16 }, (_, index) => account(servers[0].url, `Personne ${index}`)));
    const scene = await meetings(t, base, servers, people);
    await survives(t, scene, async () => {
      const [former] = servers;
      const { port } = new URL(former.url);
      former.child.kill(signal);
      await once(former.child, 'exit');
      servers[0] = await serve(t, base.address(), undefined, { PORT: port });
    });
    await silent(base, servers, scene);
    await finish(base, scene);
  });
});
