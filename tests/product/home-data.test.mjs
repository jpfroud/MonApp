import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addOpening, filterRooms, homeSections, matchesBoard, openedBoards, parseOpenings, relativeDate } from '../../src/home/home-data.ts';
import { personInitials } from '../../src/person-initials.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const board = (id, name = id) => ({ id, name, description: null });

test('relative dates follow the calendar day and refuse unreadable values', () => {
  const now = new Date(2026, 11, 22, 10, 0).valueOf();
  const at = (...parts) => relativeDate(new Date(...parts).valueOf(), now);
  assert.equal(at(2026, 11, 22, 9, 59, 30), 'à l’instant');
  assert.equal(at(2026, 11, 22, 10, 5), 'à l’instant');
  assert.equal(at(2026, 11, 22, 9, 15), 'il y a 45 min');
  assert.equal(at(2026, 11, 22, 7, 0), 'il y a 3 h');
  assert.equal(at(2026, 11, 21, 23, 0), 'hier');
  assert.equal(at(2026, 11, 19, 9, 0), 'il y a 3 jours');
  assert.match(at(2026, 10, 2, 9, 0), /^le 2 nov\. 2026$/u);
  assert.equal(relativeDate('illisible', now), '');
});

test('home shows opened boards first and never repeats one', () => {
  const boards = ['a', 'b', 'c', 'd'].map(id => board(id));
  const openings = { c: 20, a: 10, disparu: 30 };
  assert.deepEqual(openedBoards(boards, openings).map(({ id }) => id), ['c', 'a']);
  const { opened, changed } = homeSections(boards, openings, 1);
  assert.deepEqual([opened.map(({ id }) => id), changed.map(({ id }) => id)], [['c'], ['a']]);
  assert.deepEqual(parseOpenings('{"a":1,"b":"x"}'), { a: 1 });
  for (const raw of [null, 'x', '[]', 'null']) assert.deepEqual(parseOpenings(raw), {});
  let many = {};
  for (let index = 0; index < 80; index++) many = addOpening(many, `t${index}`, index);
  assert.equal(Object.keys(many).length, 60);
  assert.equal(many.t19, undefined);
});

test('search ignores accents, reads descriptions and room filters use creation rights', () => {
  assert.ok(matchesBoard(board('a', 'Équipe d’été'), ' ETE '));
  assert.ok(matchesBoard({ ...board('a'), description: 'Hydrologique' }, 'hydro'));
  const rooms = [{ name: 'Été', canCreate: true }, { name: 'Direction', canCreate: false }];
  assert.deepEqual(filterRooms(rooms, 'create').map(({ name }) => name), ['Été']);
  assert.deepEqual(filterRooms(rooms, 'read').map(({ name }) => name), ['Direction']);
  assert.deepEqual(filterRooms(rooms, 'all', 'ete').map(({ name }) => name), ['Été']);
});

test('the board list names the last content author, not who renamed the board', { timeout: 15000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor] = await Promise.all(['Camille', 'Amin'].map(name => account(app.url, name)));
  const call = (user, path, method, body) => request(app.url, path, { cookie: user.cookie, method, body });
  const { id } = (await call(owner, '/api/boards', 'POST', { name: 'Atelier' })).data.board;
  const { data: { user } } = await call(editor, '/api/auth/me');
  assert.equal((await call(owner, `/api/boards/${id}/share`, 'POST', { email: user.email, role: 'editor' })).status, 200);
  const listed = async () => (await call(owner, '/api/boards')).data.boards.find(item => item.id === id);
  assert.equal((await listed()).lastEditor, undefined);

  const live = connectBoard(app.url, id, editor.cookie);
  t.after(() => live.close());
  const snapshot = await live.next(message => message.type === 'snapshot');
  live.send({ type: 'op', draftScope: snapshot.draftScope, op: { id: crypto.randomUUID(), kind: 'create',
    object: { id: crypto.randomUUID(), type: 'sticky', x: 0, y: 0, w: 160, h: 160, text: 'Idée', fill: '#ffe682' } } });
  await live.next(message => message.type === 'op' || message.type === 'ops');
  assert.deepEqual((await listed()).lastEditor, { id: editor.id, name: user.name });

  for (const [method, body] of [['PATCH', { name: 'Détourné' }], ['DELETE']]) {
    const refused = await request(app.url, `/api/boards/${id}`, { cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': editor.id } });
    assert.deepEqual([refused.status, refused.data.code], [403, 'board_account_changed']);
  }

  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal((await call(owner, `/api/boards/${id}`, 'PATCH', { name: 'Atelier de rentrée' })).status, 200);
  assert.equal((await listed()).lastEditor, undefined);
});

test('initials never cut an emoji and skip what is not a word', () => {
  assert.equal(personInitials('Camille Martin'), 'CM');
  assert.equal(personInitials('élodie'), 'É');
  assert.equal(personInitials('Zoé 🎉 Müller-Øster'), 'ZM');
  assert.equal(personInitials('Camille (Externe)'), 'CE');
  assert.equal(personInitials('🦊 👩🏽‍💻'), '🦊');
  assert.equal(personInitials(' '), '?');
});

test('home finds « cœur » when « coeur » is typed, and the other way round', () => {
  assert.equal(matchesBoard(board('a', 'Œuvre du cœur'), 'coeur oeuvre'), true);
  assert.equal(matchesBoard(board('a', 'Une soeur'), 'sœur'), true);
  assert.equal(matchesBoard(board('a', 'Un chant'), 'choeur'), false);
});
