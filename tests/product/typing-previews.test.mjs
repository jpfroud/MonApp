import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { createTypingPreviews, paceVisitorTyping, typingInput, typingLifetime, typingRoomTextLimit, typingStreamLimit, typingTextLimit, visitorTypingStreamLimit } from '../../server/typing-previews.mjs';
import { typingStyle } from '../../server/typing-format.mjs';
import { createTypingTargets } from '../../server/typing-targets.mjs';
import { covers, sticky, visitorServer } from '../support/visitor-guests.mjs';
import { account, connectBoard, designate, request, startServer, temporaryDatabase } from './support.mjs';

const negotiated = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Nesting': '1', 'X-Canevif-Outline-Objects': '1' };
const object = (type, text, fields = {}) => ({ id: randomUUID(), type, text, x: 20, y: 30, w: 200, h: 140, ...fields });

async function ok(promise) {
  const { status, data } = await promise;
  assert.ok(status < 300, JSON.stringify(data));
  return data;
}

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
    await database.close();
  });
  const [owner, editor, second, reader] = await Promise.all(['Lou', 'Jo', 'Sam', 'Ari'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path,
    { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id, ...negotiated } });
  const { board: { id } } = await ok(call(owner, '/api/boards/import', 'POST', { name: 'Frappe', objects }));
  const path = `/api/boards/${id}`;
  const grant = (actor, role) => ok(call(owner, `${path}/share`, 'POST', { email: actor.email, role }));
  for (const [actor, role] of [[editor, 'editor'], [second, 'editor'], [reader, 'viewer']]) await grant(actor, role);
  async function open(actor, supported = true) {
    const live = connectBoard(app.url, id, actor.cookie, [['account', actor.id], ...(supported ? [['typingPreviews', '1']] : [])]);
    sockets.push(live);
    live.wire = '';
    live.socket.on('message', raw => {
      const text = raw.toString();
      live.wire += `${text}\n`;
      const message = JSON.parse(text);
      if (message.type === 'cursor-chat-policy') live.epoch = message.epoch;
    });
    await live.open;
    live.snapshot = await live.next(({ type }) => type === 'snapshot');
    await live.next(({ type }) => type === 'cursor-chat-policy');
    live.type = (target, text, fields) => live.send({ type: 'typing', epoch: live.epoch, objectId: target.id, text, ...fields });
    live.sees = (text, timeout) => live.next(({ type, updates }) => type === 'typing' && updates.some(update => update.text === text), timeout)
      .then(({ updates }) => updates.find(update => update.text === text));
    live.loses = stream => live.next(({ type, removed, reset, updates }) => type === 'typing'
      && (removed.includes(stream.id) || reset && !updates.some(({ id }) => id === stream.id)));
    return live;
  }
  async function cover(action, source) {
    const outline = `${path}/presentation-outline`;
    const scene = await ok(call(owner, path));
    const plan = async () => (await ok(call(owner, outline))).outline;
    let step = (await plan()).steps.find(({ id }) => id === source.id);
    if (!step) {
      await ok(call(owner, outline, 'PATCH', { action: 'add', objectId: source.id, kind: source.type, observedRevision: scene.revision,
        expectedVersion: (await plan()).version, draftScope: scene.draftScope }));
      step = (await plan()).steps.find(({ id }) => id === source.id);
    }
    await ok(call(owner, `${outline}/covers`, 'PATCH', { action, objectId: source.id, generation: step.generation, draftScope: scene.draftScope }));
  }
  return { app, id, path, owner, editor, second, reader, call, grant, open, cover, workshop: body => ok(call(owner, `${path}/private-workshop`, 'POST', body)) };
}
/** Un aller-retour après ce que la page vient d’envoyer, puis deux envois groupés. */
const quiet = () => new Promise(resolve => { setTimeout(resolve, 450); });
const nowhere = (lives, text) => { for (const live of lives) assert.ok(!live.wire.includes(text), `« ${text} » est parti sur le réseau`); };

test('the style of a typed text travels without any address, and a bad one never stops the text', () => {
  const objectId = 'note', read = (text, format, fields) => typingInput({ objectId, text, format, ...fields }, 100);
  const bold = { runs: [{ start: 0, end: 4, bold: true }] };
  assert.deepEqual(read('Idée', bold), { objectId, text: 'Idée', format: bold });
  assert.deepEqual(read('Idée', null), { objectId, text: 'Idée', format: null });
  for (const bad of [undefined, 12, 'gras', [], {}, { runs: [{ start: 0, end: 9, bold: true }] }, { runs: [{ start: 0, end: 4, link: 'https://exemple.invalid/' }] },
    { ...bold, basis: 'Autre' }, { ...bold, extra: 'x'.repeat(5000) }, { runs: [{ start: 0, end: 4, highlight: 'url(x)' }] }]) {
    assert.deepEqual(read('Idée', bad), { objectId, text: 'Idée' }, JSON.stringify(bad)?.slice(0, 80));
  }
  assert.deepEqual(read('Id\u0000ée', bold), { objectId, text: 'Idée' }, 'un texte nettoyé décalerait les plages');
  assert.deepEqual(read('Idée', bold, { cell: { row: 0, column: 0 } }), { objectId, text: 'Idée', cell: { row: 0, column: 0 } });
  const linked = { version: 1, label: { basis: 'Idée', runs: [{ start: 0, end: 4, link: 'https://exemple.invalid/' }] } };
  assert.deepEqual(typingStyle(linked, 'Idée'), { runs: [{ start: 0, end: 4, underline: true }] });
  assert.equal(typingStyle(linked, 'Idées'), undefined);
});

test('a style change alone is published, and weighs in what a room shows', () => {
  const previews = createTypingPreviews(), client = { session: { user: { id: 'a', name: 'A' } }, presence: { color: '#123456' } };
  const say = (format, at) => { previews.update(client, { objectId: 'note', text: 'Idée', ...(format !== undefined && { format }) }, at); return previews.flush(at, () => true)?.updates; };
  const [plain] = say(null, 0);
  assert.equal(plain.format, null);
  assert.equal(say(null, 300), undefined);
  const [styled] = say({ runs: [{ start: 0, end: 4, bold: true }] }, 600);
  assert.deepEqual([styled.id, styled.format], [plain.id, { runs: [{ start: 0, end: 4, bold: true }] }]);
  assert.equal('format' in say(undefined, 900)[0], false);
  previews.clearAll();
  assert.equal(previews.flush(1200, () => true).removed.length, 1);
});

test('switching cells does not publish faster than typing in one', () => {
  const previews = createTypingPreviews();
  const client = { session: { user: { id: 'jo', name: 'Jo' } }, presence: { color: '#123456' } };
  const at = (row, time) => {
    previews.update(client, { objectId: 'table', cell: { row, column: 0 }, text: `ligne ${row}` }, time);
    return previews.flush(time, () => true)?.updates.length ?? 0;
  };
  assert.deepEqual([at(0, 1000), at(1, 1100), at(2, 1200)], [1, 0, 1]);
  // Fermer le champ entre deux longs textes ne l’avance pas non plus.
  const long = (text, time) => {
    previews.update(client, {}, time);
    previews.update(client, { objectId: 'note', text: text.repeat(typingTextLimit) }, time);
    return previews.flush(time, () => true)?.updates.length ?? 0;
  };
  assert.deepEqual([long('a', 3000), long('b', 3300), long('c', 3600), long('d', 3900)], [1, 0, 0, 1]);
});

test('typing reaches live readers without ever becoming a change, and stops with the field, the right or the connection', { timeout: 30_000 }, async t => {
  const note = object('sticky', 'Avant');
  const f = await fixture(t, [note]);
  const [writer, host, reader, former] = await Promise.all([f.open(f.editor), f.open(f.owner), f.open(f.reader), f.open(f.second, false)]);
  assert.equal(writer.snapshot.typingPreviews, true);
  assert.equal(former.snapshot.typingPreviews, undefined);
  writer.type(note, 'Boussole\u0007 en\n\tcours', { userId: f.owner.id, name: 'Faux' });
  const stream = await reader.sees('Boussole en\n\tcours');
  assert.deepEqual([stream.userId, stream.name, stream.objectId], [f.editor.id, f.editor.name, note.id]);
  await host.sees(stream.text);

  reader.send({ type: 'typing', epoch: writer.epoch, objectId: note.id, text: 'Lecteur sans droit' });
  writer.send({ type: 'typing', epoch: randomUUID(), objectId: note.id, text: 'Ancienne règle' });
  await quiet();
  nowhere([writer, host, reader, former], 'Lecteur sans droit');
  nowhere([writer, host, reader, former], 'Ancienne règle');
  nowhere([former], 'Boussole');
  assert.ok(![writer, reader].some(({ wire }) => wire.includes('"type":"error"')), 'un aperçu refusé reste sans réponse');

  const late = await f.open(f.reader);
  assert.ok(!JSON.stringify(late.snapshot).includes('Boussole'));
  assert.equal((await late.sees(stream.text)).id, stream.id, 'qui arrive reçoit ce qui s’écrit déjà');
  const saved = await ok(f.call(f.owner, f.path));
  assert.equal(saved.objects[0].text, 'Avant');
  assert.equal(saved.revision, writer.snapshot.revision);
  assert.deepEqual((await ok(f.call(f.owner, '/api/search', 'POST', { query: 'Boussole' }))).results, []);

  // Le texte enregistré arrive toujours avant l’effacement de son aperçu.
  const operation = { id: randomUUID(), kind: 'update', objectId: note.id, patch: { text: stream.text }, expectedText: 'Avant' };
  writer.send({ type: 'op', op: operation });
  writer.send({ type: 'typing', epoch: writer.epoch });
  await reader.loses(stream);
  assert.ok(reader.wire.indexOf(operation.id) > 0 && reader.wire.indexOf(operation.id) < reader.wire.indexOf(`"removed":["${stream.id}"]`));

  writer.type(note, 'Droit bientôt retiré');
  const second = await host.sees('Droit bientôt retiré');
  await f.grant(f.editor, 'viewer');
  await host.loses(second);
  await f.grant(f.editor, 'editor');
  const returning = await f.open(f.editor);
  returning.type(note, 'Onglet bientôt fermé');
  const third = await host.sees('Onglet bientôt fermé');
  returning.socket.terminate();
  await host.loses(third);
});

test('a private round clears every preview and lets none through, for facilitators, readers and reconnections', { timeout: 30_000 }, async t => {
  const note = object('sticky', 'Commun');
  const f = await fixture(t, [note]);
  await designate(f.app.url, f.id, f.owner, f.second);
  const [writer, host, facilitator, reader] = await Promise.all([f.open(f.editor), f.open(f.owner), f.open(f.second), f.open(f.reader)]);
  writer.type(note, 'Avant la manche');
  const stream = await reader.sees('Avant la manche');
  const { epoch } = writer;
  // La frappe continue pendant tout le lancement, avec l’ancienne règle puis la nouvelle.
  let count = 0;
  const typing = setInterval(() => {
    writer.send({ type: 'typing', epoch, objectId: note.id, text: `frappe-${++count}-fin` });
    writer.send({ type: 'typing', epoch: writer.epoch, objectId: note.id, text: `frappe-${count}-fin` });
  }, 15);
  const others = [host, facilitator, reader];
  await new Promise(resolve => { setTimeout(resolve, 300); });
  const { round } = await f.workshop({ action: 'start', anonymous: false, allowOthersToClose: false });
  const returning = await f.open(f.reader);
  await quiet();
  clearInterval(typing);
  assert.ok(count > 20);
  for (const live of others) {
    await live.loses(stream);
    const started = live.wire.indexOf('"type":"private-workshop-changed","active":true');
    assert.ok(started > 0);
    assert.ok(!/frappe-\d+-fin/u.test(live.wire.slice(started)), 'aucun texte après le lancement');
  }
  assert.ok(!/frappe-\d+-fin/u.test(returning.wire));
  await f.workshop({ action: 'close', roundId: round.id });
  await writer.next(message => message.type === 'private-workshop-changed' && !message.active);
  await quiet();
  const seen = others.map(({ wire }) => wire.length);
  writer.send({ type: 'typing', epoch, objectId: note.id, text: 'Règle d’avant la manche' });
  await quiet();
  others.forEach((live, index) => assert.ok(!live.wire.slice(seen[index]).includes('Règle d’avant')));
  writer.type(note, 'Après la manche');
  await reader.sees('Après la manche');
});

test('nothing typed under a hidden step, on a locked or on a missing object leaves the server', { timeout: 30_000 }, async t => {
  const area = object('frame', 'Étape', { x: 0, y: 0, w: 900, h: 700 });
  const inside = object('sticky', 'Dedans', { x: 100, y: 100 });
  const outside = object('sticky', 'Dehors', { x: 2000, y: 100 });
  const table = object('table', `canevif/table\n${JSON.stringify([['a', 'b'], ['c', 'd']])}`, { x: 3000 });
  const drawing = object('sticky', 'Verrouillé', { x: 4000, locked: true });
  const f = await fixture(t, [area, inside, outside, table, drawing]);
  const [writer, host, reader] = await Promise.all([f.open(f.editor), f.open(f.owner), f.open(f.reader)]);
  const everyone = [writer, host, reader];
  writer.type(inside, 'Visible encore');
  const stream = await reader.sees('Visible encore');
  await f.cover('hide', area);
  await Promise.all([host.loses(stream), reader.loses(stream)]);
  writer.type(inside, 'Sous le rideau');
  await quiet();
  const returning = await f.open(f.reader);
  await quiet();
  nowhere([...everyone, returning], 'Sous le rideau');
  // Le champ reste ouvert : le même texte apparaît quand l’étape se révèle.
  writer.type(inside, 'Écrit puis révélé');
  await quiet();
  nowhere([...everyone, returning], 'Écrit puis révélé');
  await f.cover('reveal', area);
  await reader.sees('Écrit puis révélé');

  for (const [target, text] of [[drawing, 'Texte verrouillé'], [{ id: randomUUID() }, 'Texte sans objet'], [table, 'Table sans cellule']]) {
    writer.type(target, text);
    await quiet();
    nowhere(everyone, text);
  }
  writer.type(outside, 'Fausse cellule', { cell: { row: 0, column: 0 } });
  await quiet();
  nowhere(everyone, 'Fausse cellule');
  writer.type(table, 'Dans la cellule', { cell: { row: 1, column: 0 } });
  assert.deepEqual((await reader.sees('Dans la cellule')).cell, { row: 1, column: 0 });

  // Une étape déjà masquée que l’on déplace cache aussitôt ce qu’elle recouvre.
  await f.cover('hide', area);
  writer.type(outside, 'Pas encore couvert');
  const uncovered = await reader.sees('Pas encore couvert');
  host.send({ type: 'op', op: { id: randomUUID(), kind: 'update', objectId: area.id, patch: { x: 1900 } } });
  await reader.loses(uncovered);
  writer.type(outside, 'Désormais couvert');
  await quiet();
  nowhere(everyone, 'Désormais couvert');
  await f.cover('reveal', area);

  writer.type(outside, 'Bientôt supprimé');
  const last = await reader.sees('Bientôt supprimé');
  host.send({ type: 'op', op: { id: randomUUID(), kind: 'delete', objectId: outside.id } });
  await reader.loses(last);
});

test('a guest sees what is typed like a member, and nothing during a private round or under a hidden step', { timeout: 30_000 }, async t => {
  const server = await visitorServer(t);
  const owner = await server.account('lou.atelier@example.test');
  const note = sticky(0, 0);
  const boardId = await server.board(owner, 'Frappe', [note]);
  const guest = await server.guest(await server.link(owner, boardId));
  const [live, old] = [await guest.live(), await guest.live()];
  for (const page of [live, old]) {
    page.send({ type: 'visitor-identity', name: 'Ana', animal: 'cat' });
    assert.equal((await page.next(({ type }) => type === 'visitor-self')).typing, 1);
  }
  live.send({ type: 'visitor-typing-watch' });
  const board = `/api/boards/${boardId}`;
  const call = (path, method, body) => ok(server.call(path, { ...owner, method, body, headers: negotiated }));
  const scene = await call(board);
  const plan = async () => (await call(`${board}/presentation-outline`)).outline;
  await call(`${board}/presentation-outline`, 'PATCH', { action: 'add', objectId: note.id, kind: 'sticky', observedRevision: scene.revision,
    expectedVersion: (await plan()).version, draftScope: scene.draftScope });
  const [step] = (await plan()).steps;
  const cover = action => call(`${board}/presentation-outline/covers`, 'PATCH', { action, objectId: note.id, generation: step.generation, draftScope: scene.draftScope });
  const member = await server.member(owner, boardId);
  const policy = await member.next(({ type }) => type === 'cursor-chat-policy');
  const type = text => member.send({ type: 'typing', epoch: policy.epoch, objectId: note.id, text });
  type('Vu du visiteur');
  const shown = await live.next(message => message.type === 'visitor-typing');
  assert.equal(shown.text, 'Vu du visiteur');
  assert.ok(!JSON.stringify(shown).includes('example.test') && !JSON.stringify(shown).includes(owner.id));
  const long = '€'.repeat(3_000), runs = Array.from({ length: 100 }, (_, index) => ({ start: 2 * index, end: 2 * index + 1, bold: true }));
  member.send({ type: 'typing', epoch: policy.epoch, objectId: note.id, text: long, format: { runs } });
  const plain = await live.next(message => message.type === 'visitor-typing' && message.text === long);
  assert.equal('format' in plain, false, 'trop long avec sa mise en forme, le texte se montre sans elle');
  await cover('hide');
  await live.next(message => message.type === 'visitor-typing-end' && message.ids.includes(shown.id));
  type('Sous le rideau');
  await quiet();
  type('Révélé');
  await cover('reveal');
  const revealed = await live.next(message => message.type === 'visitor-typing' && message.text === 'Révélé');
  assert.ok(!JSON.stringify(live.frames).includes('Sous le rideau'));
  await call(`${board}/private-workshop`, 'POST', { action: 'start', anonymous: false, allowOthersToClose: false });
  type('Pendant la manche');
  await live.next(message => message.type === 'visitor-typing-end' && message.ids.includes(revealed.id), live.frames.indexOf(revealed));
  const closed = once(old.ws, 'close');
  old.ws.close();
  await closed;
  await quiet();
  const returning = await guest.live();
  returning.send({ type: 'visitor-identity', name: 'Ana', animal: 'cat' });
  returning.send({ type: 'visitor-typing-watch' });
  await quiet();
  assert.ok(!returning.frames.some(({ type }) => type.startsWith('visitor-typing')));
  assert.ok(!JSON.stringify(live.frames).includes('Pendant la manche'));
  assert.ok(!old.frames.some(({ type }) => type.startsWith('visitor-typing')));
  assert.equal(live.ws.readyState, WebSocket.OPEN);
});

test('a guest who writes is seen by members and other guests under the guards of their own changes', { timeout: 40_000 }, async t => {
  const server = await visitorServer(t);
  const owner = await server.account('lou.atelier@example.test');
  const [note, fixed, card] = [sticky(0, 0), sticky(300, 0, { locked: true }), sticky(600, 0)];
  const boardId = await server.board(owner, 'Frappe', [note, fixed, card]);
  const link = await server.link(owner, boardId);
  const board = `/api/boards/${boardId}`;
  const call = (path, method, body) => ok(server.call(path, { ...owner, method, body, headers: negotiated }));
  const open = async (guest, name, watch = { writes: true }) => {
    const live = await guest.live();
    live.send({ type: 'visitor-identity', name, animal: 'cat' });
    live.id = (await live.next(({ type }) => type === 'visitor-self')).id;
    live.send({ type: 'visitor-typing-watch', ...watch });
    live.rule = found => live.next(message => message.type === 'visitor-typing-rule' && found(message));
    live.type = (target, text, fields) => live.send({ type: 'visitor-typing', epoch: live.epoch, objectId: target.id, text, ...fields });
    return live;
  };
  const visit = await server.guest(link);
  const ana = await open(visit, 'Ana ana@example.test');
  const [twin, zoe] = [await open(visit, 'Ana', {}), await open(await server.guest(link), 'Zoé', {})];
  ({ epoch: ana.epoch } = await ana.rule(({ epoch }) => epoch));
  const member = await server.member(owner, boardId, '&typingPreviews=1');
  const sees = text => member.next(({ type, updates }) => type === 'typing' && updates.some(update => update.text === text))
    .then(({ updates }) => updates.find(update => update.text === text));
  const loses = stream => member.next(({ type, removed }) => type === 'typing' && removed.includes(stream.id));
  const wire = () => JSON.stringify([member, twin, zoe].map(({ frames }) => frames));

  ana.type(note, 'Idée d’Ana');
  const shown = await sees('Idée d’Ana');
  assert.deepEqual([shown.userId, shown.name, shown.animal, shown.objectId], [ana.id, 'Ana ana', 'cat', note.id]);
  const other = await zoe.next(({ type }) => type === 'visitor-typing');
  assert.deepEqual([other.text, other.person, other.animal], ['Idée d’Ana', ana.id, 'cat']);
  await quiet();
  for (const live of [ana, twin]) assert.ok(!live.frames.some(({ type }) => type === 'visitor-typing'), 'sa propre frappe ne lui revient pas');
  assert.ok(!wire().includes('ana@example.test'));
  assert.equal((await call(board)).objects.find(({ id }) => id === note.id).text, note.text);

  // Objet verrouillé ou absent, règle inventée, onglet qui n’a rien demandé : rien ne sort.
  ana.type(fixed, 'Texte verrouillé');
  ana.type({ id: randomUUID() }, 'Texte sans objet');
  ana.type(note, 'Règle inventée', { epoch: randomUUID() });
  twin.epoch = ana.epoch;
  twin.type(note, 'Règle d’un autre onglet');
  await quiet();
  for (const text of ['Texte verrouillé', 'Texte sans objet', 'Règle inventée', 'Règle d’un autre onglet']) assert.ok(!wire().includes(text), text);

  // Un verrou posé pendant la frappe l’efface.
  ana.type(note, 'Bientôt verrouillée');
  const locked = await sees('Bientôt verrouillée');
  await member.write(note.id, { locked: true });
  await loses(locked);
  await member.write(note.id, { locked: false });

  // Une étape masquée, puis une manche privée.
  const stage = covers({ server, owner, boardId });
  await stage.pin(card);
  ana.type(card, 'Avant le rideau');
  const veiled = await sees('Avant le rideau');
  await stage.turn('hide', card);
  await loses(veiled);
  ana.type(card, 'Sous le rideau');
  await quiet();
  ana.send({ type: 'visitor-typing', epoch: ana.epoch });
  await stage.turn('reveal', card);
  ana.type(note, 'Avant la manche');
  const before = await sees('Avant la manche');
  let count = 0;
  const typing = setInterval(() => ana.type(note, `frappe-${++count}-fin`), 170);
  const workshop = body => call(`${board}/private-workshop`, 'POST', body);
  const started = member.frames.length;
  const { round } = await workshop({ action: 'start', anonymous: false, allowOthersToClose: false });
  await member.next(({ type, active }) => type === 'private-workshop-changed' && active, started);
  const [quietMember, quietZoe] = [member.frames.length, zoe.frames.length];
  await loses(before);
  await ana.rule(rule => rule.private && rule.epoch === null);
  await quiet();
  assert.ok(!/frappe-\d+-fin/u.test(JSON.stringify([member.frames.slice(quietMember), zoe.frames.slice(quietZoe)])), 'aucun texte après le lancement');
  await workshop({ action: 'close', roundId: round.id });
  const { epoch } = await ana.next(({ type, epoch }) => type === 'visitor-typing-rule' && epoch, ana.frames.findLastIndex(({ private: active }) => active));
  assert.notEqual(epoch, ana.epoch);
  await quiet();
  clearInterval(typing);
  assert.ok(!/frappe-\d+-fin/u.test(JSON.stringify([member.frames.slice(quietMember), zoe.frames.slice(quietZoe)])), 'l’ancienne règle ne ressert pas');
  assert.ok(!wire().includes('Sous le rideau'));

  // Droit retiré pendant la saisie.
  ana.epoch = epoch;
  ana.type(note, 'Droit bientôt retiré');
  const last = await sees('Droit bientôt retiré');
  await call(`${board}/visitor-link/${link.id}`, 'DELETE');
  await loses(last);
});

test('a read-only guest shows nothing, and guests never take the place of members', { timeout: 30_000 }, async t => {
  const server = await visitorServer(t);
  const owner = await server.account('Lou');
  const note = sticky(0, 0);
  const boardId = await server.board(owner, 'Lecture', [note]);
  const member = await server.member(owner, boardId, '&typingPreviews=1');
  const reader = await (await server.guest(await server.link(owner, boardId, ''), { contributes: false })).live();
  reader.send({ type: 'visitor-typing', epoch: randomUUID(), objectId: note.id, text: 'Lecture seule' });
  await quiet();
  assert.ok(!JSON.stringify([member.frames, reader.frames]).includes('Lecture seule'));

  const actor = (id, visitor) => ({ ...(visitor && { visitor: true }), session: { user: { id, name: id } }, presence: { color: '#006e6c' } });
  const previews = createTypingPreviews();
  for (let index = 0; index < 200; index++) previews.update(actor(`v${index}`, true), { objectId: 'a', text: 'x' }, 0);
  for (let index = 0; index < typingStreamLimit; index++) previews.update(actor(`m${index}`), { objectId: 'a', text: 'x' }, 0);
  const { updates } = previews.flush(0, () => true);
  assert.deepEqual([updates.filter(({ userId }) => userId[0] === 'v').length, updates.filter(({ userId }) => userId[0] === 'm').length], [visitorTypingStreamLimit, typingStreamLimit]);
  let pace;
  let accepted = 0;
  for (let time = 0; time < 10_000; time += 10) {
    const next = paceVisitorTyping(pace, time);
    if (next) { pace = next; accepted++; }
  }
  assert.ok(accepted <= 70, `${accepted} aperçus en dix secondes`);
});

test('sixty guests writing in one large table reread it once, and a lock still applies at once', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE boards (id TEXT, revision INTEGER);
    CREATE TABLE board_objects (board_id TEXT, id TEXT, created_revision INTEGER, payload TEXT, deleted INTEGER);
    CREATE TABLE board_facilitator_locks (board_id TEXT, object_id TEXT);
    INSERT INTO boards VALUES ('b', 1);
    INSERT INTO board_objects VALUES ('b', 'grille', 1, '{"type":"table"}', 0);`);
  let reads = 0;
  let writes = true;
  const targets = createTypingTargets(db, { privateRoundActive: () => false, linkedCopies: () => false, linkedCopy: () => false, curtain: () => undefined, visitorWrites: () => { reads++; return writes; } });
  const guests = Array.from({ length: 60 }, (_, row) => ({ objectId: 'grille', cell: { row, column: 0 }, client: { visitor: true } }));
  const shown = () => { const shows = targets('b', guests.map(({ objectId }) => objectId)); return guests.filter(guest => shows(guest)).length; };
  for (let round = 0; round < 5; round++) assert.equal(shown(), 60);
  assert.equal(reads, 1);
  // Un tableau qui change sans arrêt ne le fait pas relire à chaque envoi.
  for (let revision = 2; revision < 40; revision++) {
    db.prepare('UPDATE boards SET revision = ?').run(revision);
    assert.equal(shown(), 60);
  }
  assert.ok(reads <= 3, `${reads} lectures`);
  // Le verrou d’animation et la suppression, eux, valent tout de suite ; un refus de fond, au plus tard un quart de seconde après.
  db.exec("INSERT INTO board_facilitator_locks VALUES ('b', 'grille')");
  assert.equal(shown(), 0);
  db.exec('DELETE FROM board_facilitator_locks');
  writes = false;
  db.exec('UPDATE boards SET revision = 40');
  await new Promise(resolve => { setTimeout(resolve, 260); });
  assert.equal(shown(), 0);
  writes = true;
  db.exec('UPDATE boards SET revision = 41');
  await new Promise(resolve => { setTimeout(resolve, 260); });
  assert.equal(shown(), 60);
  db.exec('UPDATE board_objects SET deleted = 1; UPDATE boards SET revision = 42');
  assert.equal(shown(), 0);
  db.close();
});

test('previews are bounded in size, number and rate, keep the last text and expire without news', () => {
  const read = (fields, bytes = 100) => typingInput({ type: 'typing', objectId: 'a', ...fields }, bytes);
  assert.equal(read({ text: 'x'.repeat(typingTextLimit) }).text.length, typingTextLimit);
  assert.equal(read({ text: 'x'.repeat(typingTextLimit + 1) }), undefined);
  assert.equal(read({ text: 'x' }, 60_000), undefined);
  assert.equal(read({ text: '\ud800' }).text, '\ufffd');
  for (const fields of [{ text: 4 }, { objectId: {} }, { objectId: '../x' }, { text: 'x', cell: { row: -1, column: 0 } }, { text: 'x', cell: 'a' }]) assert.equal(read(fields), undefined);

  const actor = id => ({ session: { user: { id, name: id } }, presence: { color: '#006e6c' } });
  const previews = createTypingPreviews();
  const clients = Array.from({ length: typingStreamLimit + 1 }, (_, index) => actor(`p${index}`));
  for (const client of clients) previews.update(client, read({ text: 'début' }), 0);
  assert.equal(previews.flush(0, () => true).updates.length, typingStreamLimit);
  const [first] = clients;
  for (let time = 1; time < 200; time++) previews.update(first, read({ text: `frappe ${time}` }), time);
  assert.equal(previews.flush(199, () => true), null);
  assert.deepEqual(previews.flush(200, () => true).updates.map(({ text }) => text), ['frappe 199']);
  previews.update(first, read({ text: 'l'.repeat(3000) }), 400);
  assert.equal(previews.flush(400, () => true), null, 'un long texte part au plus une fois par seconde');
  assert.equal(previews.flush(1100, () => true).updates.length, 1);
  // Un signal sans texte garde l’aperçu ; celui d’un autre objet n’y change rien.
  previews.update(first, read({}), typingLifetime - 100);
  previews.update(clients[1], typingInput({ objectId: 'b' }, 20), typingLifetime - 100);
  assert.equal(previews.flush(typingLifetime, () => true).removed.length, typingStreamLimit - 1);
  assert.equal(previews.flush(typingLifetime * 2, () => true).removed.length, 1);
  assert.equal(previews.idle, true);

  for (const client of clients) previews.update(client, read({ text: 'x'.repeat(typingTextLimit) }), 0);
  assert.equal(previews.flush(0, () => true).updates.length, typingRoomTextLimit / typingTextLimit);
});
