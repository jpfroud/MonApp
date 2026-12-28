import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { packPrivateNote, privateNoteStyleInput, privateNoteText, unpackPrivateNote } from '../../server/private-note-style.mjs';
import { account, connectBoard, designate, request, startServer, temporaryDatabase } from './support.mjs';

const plain = { w: 160, h: 160, color: '#fff1a5', round: false };
const secret = 'Réorganiser l’accueil des visiteurs';
const style = { w: 267, h: 163, color: '#a1b2c3', round: true };

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const sockets = [];
  t.after(async () => { await Promise.all(sockets.map(({ live }) => live.close())); await app.close(); await database.close(); });
  const [owner, author, editor, viewer] = await Promise.all(['Nour Animation', 'Zélie Autrice', 'Luc Édition', 'Camille Lecture'].map(name => account(app.url, name)));
  const send = (user, path, method = 'GET', body, headers) => request(app.url, path, { cookie: user.cookie, method, body, headers });
  const { board } = (await send(owner, '/api/boards', 'POST', { name: 'Rétrospective' })).data;
  const path = `/api/boards/${board.id}`;
  for (const [user, role] of [[author, 'editor'], [editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await send(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  }
  return {
    database, owner, author, editor, viewer, path, boardId: board.id, send,
    animate: person => designate(app.url, board.id, owner, person),
    round: (user, body) => send(user, `${path}/private-workshop`, body ? 'POST' : 'GET', body),
    async listen(user) {
      const live = connectBoard(app.url, board.id, user.cookie);
      const frames = [];
      live.socket.on('message', raw => frames.push(raw.toString()));
      sockets.push({ live });
      await live.open;
      const { draftScope } = await live.next(({ type }) => type === 'snapshot');
      const write = op => live.send({ type: 'op', draftScope, op: { id: randomUUID(), ...op } });
      return { live, frames, draftScope, write, create: object => write({ kind: 'create', object }) };
    },
  };
}

const start = (options = {}) => ({ action: 'start', anonymous: true, allowOthersToClose: false, ...options });
const save = (roundId, noteId, text, extra = {}) => ({ action: 'save-note', roundId, noteId, text, x: 912, y: -347, ...extra });

test('the style envelope is invisible, compact, impossible to type and safe to misread', () => {
  assert.equal(packPrivateNote('Simple', plain), 'Simple');
  assert.deepEqual(unpackPrivateNote('Simple'), { text: 'Simple', style: plain });
  for (const candidate of [style, { ...plain, w: 16, h: 2000 }, { ...plain, color: '#000000' }, { ...plain, color: '#ffffff', round: true }]) {
    const stored = packPrivateNote('Texte 🏴󠁧󠁢󠁳󠁣󠁴󠁿', candidate);
    assert.deepEqual(unpackPrivateNote(stored), { text: 'Texte 🏴󠁧󠁢󠁳󠁣󠁴󠁿', style: candidate });
    // Vue par l’image précédente : aucun caractère de l’enveloppe n’a de dessin.
    assert.match(stored.slice(0, stored.indexOf('Texte')), /^\p{Default_Ignorable_Code_Point}+$/u);
    assert.ok(stored.indexOf('Texte') <= 20);
  }
  // Une note encore vide passe l’ancienne contrainte « texte non vide ».
  assert.ok(packPrivateNote('', plain).trim().length > 0);
  assert.deepEqual(unpackPrivateNote(packPrivateNote('', plain)), { text: '', style: plain });
  assert.equal(privateNoteText(packPrivateNote('Collé', style)).includes('\u{e0001}'), false);
  assert.equal(unpackPrivateNote('\u{e0001}tronqué').text, '\u{e0001}tronqué');
  // Des milliers de marqueurs emboîtés se défont en un passage : cent notes ainsi piégées ne retiennent pas le serveur.
  const nested = '\udb40'.repeat(4000) + '\udc01'.repeat(4000), since = performance.now();
  for (let turn = 0; turn < 100; turn += 1) assert.equal(privateNoteText(nested), '');
  assert.ok(performance.now() - since < 3000);
  // Un marqueur caché entre deux moitiés de caractère se reforme après un premier filtre : il part aussi.
  const forged = privateNoteText(`\udb40\u{e0001}\udc01${'\u{e0021}'.repeat(9)}Faux`);
  assert.equal(forged, 'Faux');
  assert.deepEqual(unpackPrivateNote(packPrivateNote(forged, plain)), { text: 'Faux', style: plain });
  for (const wrong of [null, {}, { ...plain, color: 'red' }, { ...plain, w: 5 }, { ...plain, h: 9000 }, { ...plain, round: 1 }]) {
    assert.throws(() => privateNoteStyleInput(wrong));
  }
});

test('nobody else receives the text, the style or the author of a private note before the reveal', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const others = [f.owner, f.editor, f.viewer];
  await f.animate(f.author);
  const watched = await Promise.all(others.map(f.listen));
  const mine = await f.listen(f.author);
  // Avant la manche : un curseur, une vue et un laser ordinaires circulent.
  mine.live.send({ type: 'presence', x: 5, y: 6 });
  await watched[0].live.next(({ type, peers }) => type === 'presence' && peers.some(peer => peer.userId === f.author.id && peer.x === 5));
  watched[0].live.send({ type: 'follow', userId: f.author.id });

  const { round } = (await f.round(f.owner, start())).data;
  await mine.live.next(({ type, active }) => type === 'private-workshop-changed' && active);
  const marks = watched.map(({ frames }) => frames.length);
  const saved = await f.round(f.author, save(round.id, 'secrete-1', secret, { style }));
  assert.deepEqual(saved.data.notes, [{ id: 'secrete-1', text: secret, x: 912, y: -347, style }]);
  assert.deepEqual(saved.data.outlines, []);
  mine.live.send({ type: 'presence', x: 912.5, y: -347.5 });
  mine.live.send({ type: 'view', view: { x: 912.5, y: -347.5, zoom: 1 } });
  mine.live.send({ type: 'laser', points: [{ x: 912.5, y: -347.5 }, { x: 914.5, y: -340 }] });
  mine.live.send({ type: 'focus-request' });
  assert.equal((await mine.live.next(({ type }) => type === 'error')).code, 'focus_paused');

  const leaks = [secret, 'Réorganiser', 'secrete-1', '\u{e0001}', style.color, 'ellipse', '912.5'];
  const query = { query: 'Réorganiser' };
  for (const user of others) {
    const state = await f.round(user);
    assert.deepEqual(state.data.notes, []);
    assert.deepEqual(state.data.outlines, [{ x: 910, y: -350, w: 270, h: 170 }], 'une place et une taille à dix unités près, sans rien qui désigne l’auteur');
    const answers = await Promise.all([
      state, f.send(user, f.path), f.send(user, `${f.path}?metadata=1`), f.send(user, `${f.path}/history`), f.send(user, '/api/boards'), f.send(user, '/api/search', 'POST', query),
      f.send(user, `${f.path}/note-last-editors`), f.send(user, `${f.path}/versions`), f.send(user, `${f.path}/activities`), f.send(user, `${f.path}/voting`),
      f.send(user, `${f.path}/duplicate`, 'POST', { name: 'Copie' }), f.send(user, `${f.path}/native-archive`), f.send(user, `${f.path}/room-chat`),
    ]);
    for (const [index, { data }] of answers.entries()) {
      const body = JSON.stringify(data ?? null);
      for (const leak of leaks) assert.ok(!body.includes(leak), `réponse ${index} : ${leak}`);
    }
    // La liste des tableaux, qui sert l’accueil, ne donne pas non plus la dernière personne active.
    assert.equal(answers[4].data.boards.find(({ id }) => id === f.boardId).lastEditor, undefined);
    assert.deepEqual(answers[1].data.objects, [], 'l’aperçu de l’accueil se dessine à partir de ces objets');
  }

  assert.equal((await f.round(f.owner, { action: 'close', roundId: round.id })).status, 200);
  const published = await Promise.all(watched.map(({ live }) => live.next(({ type, op }) => type === 'op' && op.object?.text === secret)));
  for (const { op, userId } of published) {
    assert.equal(userId, 'private-workshop');
    const { id, ...object } = op.object;
    assert.notEqual(id, 'secrete-1');
    assert.deepEqual(object, { type: 'sticky', text: secret, x: 910, y: -350, w: 270, h: 170, color: '#a1b2c3', shape: 'ellipse' });
  }
  // Une arrivée force l’envoi des présences : la place du curseur pendant la manche n’y reparaît pas.
  await f.listen(f.editor);
  await watched[0].live.next(({ type, active }) => type === 'private-workshop-changed' && !active);
  mine.live.send({ type: 'presence', x: 31, y: 32 });
  await Promise.all(watched.map(({ live }) => live.next(({ type, peers }) => type === 'presence' && peers.some(({ x }) => x === 31))));
  watched.forEach(({ frames }, index) => {
    const received = frames.slice(marks[index]);
    const reveal = received.findIndex(frame => frame.includes(secret));
    assert.ok(reveal >= 0);
    for (const frame of received.slice(0, reveal)) for (const leak of leaks) assert.ok(!frame.includes(leak), `${leak} dans ${frame.slice(0, 200)}`);
    for (const frame of received) assert.ok(!frame.includes('912.5'), 'ni curseur, ni laser, ni vue de l’autrice');
  });
  for (const user of others) {
    assert.ok(!JSON.stringify((await f.send(user, `${f.path}/history`)).data).includes(f.author.id));
    assert.equal((await f.send(user, '/api/boards')).data.boards.find(({ id }) => id === f.boardId).lastEditor, undefined);
  }
});

test('outlines hide who wrote several notes, and an older page keeps the style it does not know', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { round } = (await f.round(f.owner, start({ anonymous: false }))).data;
  const at = (user, id, x) => f.round(user, { ...save(round.id, id, 'Idée', { style }), x, y: 0 });
  for (const [user, id, x] of [[f.author, 'a', 900], [f.author, 'b', 100], [f.editor, 'c', 500]]) assert.equal((await at(user, id, x)).status, 200);
  assert.deepEqual((await f.round(f.viewer)).data.outlines.map(({ x }) => x), [100, 500, 900], 'triés par position, jamais par auteur ni par heure');
  assert.deepEqual((await f.round(f.editor)).data.outlines.map(({ x }) => x), [100, 900]);

  const older = await f.round(f.author, save(round.id, 'a', 'Idée reprise'));
  assert.deepEqual(older.data.notes[0], { id: 'a', text: 'Idée reprise', x: 912, y: -347, style });
  assert.equal((await f.round(f.author, save(round.id, 'vide', '', { style: plain }))).status, 200);
  assert.equal((await f.round(f.author, save(round.id, 'vide-2', ''))).status, 400);
  assert.equal((await f.round(f.author, save(round.id, 'faux', 'x', { style: { ...plain, color: 'url(x)' } }))).status, 400);
  assert.equal((await f.round(f.author, save(round.id, 'long', 'x'.repeat(1001), { style }))).status, 400);
  assert.equal((await f.round(f.author, save(round.id, 'plein', 'x'.repeat(1000), { style }))).status, 200);

  const db = new DatabaseSync(f.database.path, { readOnly: true });
  t.after(() => db.close());
  // Seules les colonnes d’origine servent, lisibles par l’image précédente.
  assert.deepEqual(db.prepare("SELECT name FROM pragma_table_info('private_workshop_notes')").all().map(({ name }) => name), ['ordinal', 'round_id', 'user_id', 'id', 'status', 'text', 'x', 'y']);
});

test('a revealed note joins the free area around it and never blocks the reveal', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { live, create } = await f.listen(f.owner);
  const area = { type: 'frame', x: 0, y: 0, w: 900, h: 700, text: 'Idées' };
  for (const object of [{ ...area, id: 'grande' }, { ...area, id: 'verrou', x: 2000, locked: true }]) {
    create(object);
    await live.next(({ type, op }) => type === 'op' && op.object?.id === object.id);
  }
  const { round } = (await f.round(f.owner, start())).data;
  const spots = { dedans: 100, bord: 880, verrou: 2100 };
  for (const [id, x] of Object.entries(spots)) assert.equal((await f.round(f.author, { ...save(round.id, id, id, { style: plain }), x, y: 100 })).status, 200);
  assert.equal((await f.round(f.owner, { action: 'close', roundId: round.id })).status, 200);
  const { objects } = (await f.send(f.viewer, f.path)).data;
  const parent = text => objects.find(object => object.text === text).frameParentId;
  assert.deepEqual([parent('dedans'), parent('bord'), parent('verrou')], ['grande', undefined, undefined]);
});

test('the server refuses a shared sticky during the round, from a page that does not know about it', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const sticky = (id, text) => ({ id, type: 'sticky', text, x: 0, y: 0, w: 160, h: 160, color: '#fff1a5' });
  const other = await f.listen(f.editor);
  const { live, draftScope, create, write } = await f.listen(f.author);
  const applied = (kind, id) => live.next(({ type, op }) => type === 'op' && op.kind === kind && (op.object?.id ?? op.objectId) === id);
  create(sticky('avant', 'Déjà commun'));
  await applied('create', 'avant');
  write({ kind: 'delete', objectId: 'avant' });
  await applied('delete', 'avant');
  const { round } = (await f.round(f.owner, start())).data;
  const { revision } = (await f.send(f.editor, f.path)).data;

  create(sticky('public', secret));
  assert.equal((await live.next(({ type }) => type === 'error')).code, 'sticky_private_workshop');
  live.send({ type: 'op-batch-create', id: randomUUID(), draftScope, operations: ['lot-1', 'lot-2'].map(id => ({ id: randomUUID(), kind: 'create', object: sticky(id, secret) })) });
  assert.equal((await live.next(({ type }) => type === 'batch-error')).code, 'sticky_private_workshop');
  assert.equal((await f.send(f.editor, f.path)).data.revision, revision);
  assert.ok(!JSON.stringify((await f.send(f.editor, `${f.path}/history`)).data).includes(secret));

  // Annuler une suppression rétablit un objet que tous connaissaient.
  create(sticky('avant', 'Déjà commun'));
  await applied('create', 'avant');
  await other.live.next(({ type, op, revision: at }) => type === 'op' && op.object?.id === 'avant' && at > revision);
  assert.ok(other.frames.every(frame => !frame.includes(secret)));
  assert.equal((await f.round(f.owner, { action: 'close', roundId: round.id })).status, 200);
  create(sticky('ensuite', 'De nouveau commun'));
  await applied('create', 'ensuite');
});

test('an anonymous reveal follows the place of the notes, never the order in which they were written', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { round } = (await f.round(f.owner, start())).data;
  for (const [user, text, x] of [[f.author, 'A1', 900], [f.editor, 'B1', 100], [f.author, 'A2', 500]]) {
    assert.equal((await f.round(user, { ...save(round.id, text, text, { style: plain }), x, y: 0 })).status, 200);
  }
  assert.equal((await f.round(f.owner, { action: 'close', roundId: round.id })).status, 200);
  assert.deepEqual((await f.send(f.viewer, f.path)).data.objects.map(({ text }) => text), ['B1', 'A2', 'A1']);
});

test('without authors, a place never tells whose screen it came from, and notes sharing one stay readable', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  // Les décimales d’un écran zoomé sont les mêmes que celles du curseur montré, avec un nom, juste avant la manche.
  const places = { a: [912.4375, 347.8125], b: [908.9, 351.2], c: [-4.9, -1004.999], d: [1e8, -1e8] };
  const put = (user, round, id) => f.round(user, { ...save(round.id, id, id, { style: plain }), x: places[id][0], y: places[id][1] });
  const aligned = objects => objects.forEach(({ x, y }) => assert.deepEqual([x % 10, y % 10].map(Math.abs), [0, 0], `${x}, ${y}`));

  const { round } = (await f.round(f.owner, start({ allowSelfReveal: true }))).data;
  assert.equal((await put(f.author, round, 'a')).data.notes[0].x, 912.4375, 'son autrice la voit exactement où elle l’a posée');
  await put(f.author, round, 'c');
  aligned((await f.round(f.viewer)).data.outlines);
  // Révélées en deux fois, deux notes tombées sur la même place arrondie restent côte à côte.
  assert.equal((await f.round(f.author, { action: 'reveal-own', roundId: round.id })).status, 200);
  await put(f.editor, round, 'b');
  await put(f.editor, round, 'd');
  assert.equal((await f.round(f.owner, { action: 'close', roundId: round.id })).status, 200);
  const { objects } = (await f.send(f.viewer, f.path)).data;
  assert.deepEqual(Object.fromEntries(objects.map(({ text, x, y }) => [text, [x, y]])),
    { a: [910, 350], b: [910 + 160 + 24, 350], c: [0, -1000], d: [1e8, -1e8] });

  // Avec les auteurs, la place exacte ne dit rien de plus que le nom ; seuls les contours restent anonymes.
  const named = (await f.round(f.owner, start({ anonymous: false }))).data.round;
  await put(f.author, named, 'a');
  aligned((await f.round(f.viewer)).data.outlines);
  assert.equal((await f.round(f.owner, { action: 'close', roundId: named.id })).status, 200);
  assert.ok((await f.send(f.viewer, f.path)).data.objects.some(({ x, y }) => x === 912.4375 && y === 347.8125));
});

test('a page left open under another account neither reads nor writes private notes', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { round } = (await f.round(f.owner, start())).data;
  const path = `${f.path}/private-workshop`;
  const as = (user, page, body) => f.send(user, path, body ? 'POST' : 'GET', body, { 'X-Canevif-Account': page });
  assert.equal((await as(f.author, f.author.id, save(round.id, 'sienne', secret))).status, 200);
  // La page de l’autrice, restée ouverte, alors que quelqu’un d’autre s’est connecté dans le même navigateur.
  for (const body of [undefined, save(round.id, 'dormante', 'Texte de l’autrice'), { action: 'close', roundId: round.id }]) {
    for (const page of [f.author.id, `${f.editor.id}, ${f.author.id}`, 'inconnu']) {
      const refused = await as(f.editor, page, body);
      assert.deepEqual([refused.status, refused.data.code], [403, 'private_account_changed']);
      assert.ok(!JSON.stringify(refused.data).includes(secret));
    }
  }
  const own = await as(f.editor, f.editor.id);
  assert.deepEqual([own.status, own.data.round.id, own.data.notes], [200, round.id, []], 'rien n’est écrit au nom de l’autre compte');
});

test('the private mode waits for the end of a vote, as a vote waits for the end of the private mode', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const { live, create } = await f.listen(f.owner);
  create({ id: 'choix', type: 'sticky', text: 'Choix', x: 0, y: 0, w: 160, h: 160, color: '#fff1a5' });
  await live.next(({ type, op }) => type === 'op' && op.object?.id === 'choix');
  const vote = body => f.send(f.owner, `${f.path}/voting`, 'POST', body, { 'X-Canevif-Account': f.owner.id });
  const session = { action: 'start', id: randomUUID(), name: 'Priorités', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null };
  assert.equal((await vote(session)).status, 200);
  await f.animate(f.editor);
  const refused = await f.round(f.editor, start());
  assert.deepEqual([refused.status, refused.data.code], [409, 'private_voting_open']);
  assert.equal((await f.round(f.owner)).data.round, null);
  assert.equal((await vote({ action: 'close', id: session.id })).status, 200);
  assert.equal((await f.round(f.editor, start())).status, 200);
  assert.equal((await vote({ ...session, id: randomUUID() })).data.code, 'voting_private_round');
});

test('a pause keeps the spaces being typed, and only the notes present count towards the limit', { timeout: 30_000 }, async t => {
  const f = await fixture(t);
  const { round } = (await f.round(f.owner, start({ allowSelfReveal: true }))).data;
  const typed = await f.round(f.author, save(round.id, 'n0', 'Bonjour \n', { style: plain }));
  assert.equal(typed.data.notes[0].text, 'Bonjour \n');
  const add = id => f.round(f.author, save(round.id, id, id, { style: plain }));
  for (const id of ['n1', 'n2', 'n3']) assert.equal((await add(id)).status, 200);
  // Les suivants directement en base : trente écritures toutes les dix secondes au plus.
  const db = new DatabaseSync(f.database.path);
  const insert = db.prepare("INSERT INTO private_workshop_notes (round_id, user_id, id, status, text, x, y) VALUES (?, ?, ?, 'pending', ?, 0, 0)");
  for (let index = 4; index < 200; index++) insert.run(round.id, f.author.id, `n${index}`, `n${index}`);
  db.close();
  const refused = await add('n200');
  assert.deepEqual([refused.status, refused.data.code], [409, 'private_workshop_limit']);
  assert.equal((await f.round(f.author, { action: 'delete-note', roundId: round.id, noteId: 'n3' })).status, 200);
  assert.equal((await add('n200')).status, 200);
  const again = await add('n3');
  assert.deepEqual([again.status, again.data.code], [409, 'private_note_closed'], 'un identifiant retiré ne ressert pas');
  assert.equal((await f.round(f.author, { action: 'reveal-own', roundId: round.id })).status, 200);
  assert.ok((await f.send(f.viewer, f.path)).data.objects.some(({ text }) => text === 'Bonjour'));
  assert.equal((await add('n201')).status, 200, 'une note révélée libère une place');
});

test('nothing written during the round reaches the others through an object they already see', { timeout: 15_000 }, async t => {
  const f = await fixture(t);
  const box = { x: 0, y: 0, w: 160, h: 160 };
  const table = cell => `canevif/table\n${JSON.stringify([['Idée', 'Coût'], ['Accueil', cell]])}`;
  const shared = [
    { ...box, id: 'note', type: 'sticky', text: 'Commun', color: '#fff1a5' }, { ...box, id: 'texte', type: 'text', text: 'Titre' },
    { ...box, id: 'forme', type: 'rect', text: 'Forme' }, { ...box, id: 'zone', type: 'frame', text: 'Zone' },
    { ...box, id: 'carte', type: 'card', text: 'Carte' }, { ...box, id: 'tableau', type: 'table', text: table('') },
  ];
  const other = await f.listen(f.editor);
  const { live, draftScope, create, write } = await f.listen(f.author);
  const applied = (kind, id) => live.next(({ type, op }) => type === 'op' && op.kind === kind && (op.object?.id ?? op.objectId) === id);
  for (const object of [...shared, { ...shared[0], id: 'retire' }]) { create(object); await applied('create', object.id); }
  for (const objectId of ['texte', 'retire']) { write({ kind: 'delete', objectId }); await applied('delete', objectId); }
  const { round } = (await f.round(f.owner, start())).data;
  const { revision } = (await f.send(f.editor, f.path)).data;

  const refused = async type => assert.equal((await live.next(message => message.type === type || message.type === 'op' && message.revision > revision)).code, 'text_private_workshop');
  for (const id of ['note', 'forme', 'zone', 'carte']) { write({ kind: 'update', objectId: id, patch: { text: secret } }); await refused('error'); }
  write({ kind: 'update', objectId: 'tableau', expectedText: table(''), patch: { text: table(secret) } });
  await refused('error');
  for (const [objectId, patch] of [['note', { linkUrl: `https://exemple.test/${encodeURIComponent(secret)}` }], ['carte', { cardDescription: secret }]]) {
    write({ kind: 'update', objectId, patch });
    await refused('error');
  }
  // Un texte écrit avec un déplacement, dans un lot, dans un objet neuf, ou sous l’identifiant d’un objet retiré.
  write({ kind: 'update', objectId: 'note', patch: { x: 40, text: secret } });
  await refused('error');
  for (const type of ['text', 'rect', 'frame', 'card']) { create({ ...box, id: `neuf-${type}`, type, text: secret }); await refused('error'); }
  create({ ...box, id: 'texte', type: 'text', text: secret });
  await refused('error');
  // Un croquis se lit aussi : l’objet rétabli n’en gagne pas.
  create({ ...shared[0], id: 'retire', stickySketch: [[[100, 100], [900, 900]]] });
  await refused('error');
  live.send({ type: 'op-batch-create', id: randomUUID(), draftScope, operations: ['lot-1', 'lot-2'].map(id => ({ id: randomUUID(), kind: 'create', object: { ...box, id, type: 'rect', text: secret } })) });
  await refused('batch-error');
  assert.equal((await f.send(f.editor, f.path)).data.revision, revision);
  assert.ok(!JSON.stringify((await f.send(f.editor, `${f.path}/history`)).data).includes(secret));

  // Tout objet neuf de ces types naît privé, même sans texte ou avec un texte déjà lisible.
  const born = [['sticky', { text: 'Commun' }], ['text', { text: 'Forme' }], ['rect', { text: 'Forme' }], ['ellipse'], ['line'], ['arrow'], ['connector'],
    ['pen', { points: [{ x: 0, y: 0 }, { x: 9, y: 9 }] }]];
  for (const [type, fields] of born) {
    create({ ...box, id: `ne-${type}`, type, ...fields });
    assert.match((await live.next(({ type, op }) => type === 'error' || type === 'op' && op.object?.id.startsWith('ne-'))).code ?? '', /^(sticky|text)_private_workshop$/u, type);
  }
  // Ranger, colorer et rétablir ne disent rien de neuf : ils passent.
  write({ kind: 'update', objectId: 'note', patch: { x: 40, color: '#ffb3c1' } });
  await applied('update', 'note');
  create(shared[1]);
  await applied('create', 'texte');
  await other.live.next(({ type, op, revision: at }) => type === 'op' && op.object?.id === 'texte' && at > revision);
  assert.ok(other.frames.every(frame => !frame.includes(secret) && !frame.includes(encodeURIComponent(secret))));
  assert.equal((await f.round(f.owner, { action: 'close', roundId: round.id })).status, 200);
  write({ kind: 'update', objectId: 'note', patch: { text: 'De nouveau commun' } });
  await applied('update', 'note');
});

test('a round that shows its authors also names them as last editors, an anonymous one never does', async t => {
  const f = await fixture(t);
  const editors = async () => {
    const answer = await f.send(f.editor, `${f.path}/note-last-editors`, 'GET', undefined, { 'X-Canevif-Account': f.editor.id });
    assert.equal(answer.status, 200, JSON.stringify(answer.data));
    return answer.data.editors;
  };
  const reveal = async anonymous => {
    const { round } = (await f.round(f.owner, start({ anonymous }))).data;
    assert.equal((await f.round(f.author, { action: 'save-note', roundId: round.id, noteId: randomUUID(), text: 'Une idée', x: 0, y: 0 })).status, 200);
    assert.equal((await f.round(f.owner, { action: 'close', roundId: round.id })).status, 200);
  };
  await reveal(false);
  const [named, ...others] = await editors();
  assert.deepEqual([named.kind, named.name, others], ['member', 'Zélie Autrice', []]);
  await reveal(true);
  const hidden = (await editors()).filter(({ objectId }) => objectId !== named.objectId);
  assert.ok(hidden.every(entry => entry.kind === 'anonymous' && entry.name === undefined && entry.key === undefined));
});

test('a series goes in one request under the rules of single notes, all or none', async t => {
  const f = await fixture(t);
  const { round, batch } = (await f.round(f.owner, start())).data;
  assert.equal(batch, 40);
  const note = (text, index, extra = {}) => ({ noteId: randomUUID(), text, x: index * 200, y: 0, style, ...extra });
  const series = notes => ({ action: 'save-notes', roundId: round.id, notes });
  const notes = Array.from({ length: 40 }, (_, index) => note(`Idée ${index} ${secret}`, index));
  const saved = await f.round(f.author, series(notes));
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.notes.map(({ id, text }) => [id, text]), notes.map(({ noteId, text }) => [noteId, text]));
  // Renvoyée après une réponse perdue, la même série ne double rien.
  assert.equal((await f.round(f.author, series(notes))).data.notes.length, 40);
  // Personne d’autre n’en reçoit le texte ni l’auteur ; un lecteur n’en envoie pas.
  for (const other of [f.owner, f.editor, f.viewer]) {
    const { data } = await f.round(other);
    assert.deepEqual([data.notes.length, data.outlines.length], [0, 40]);
    assert.deepEqual([JSON.stringify(data).includes(secret), JSON.stringify(data.outlines).includes(f.author.id)], [false, false]);
  }
  assert.equal((await f.round(f.viewer, series([note('Lecteur', 0)]))).status, 403);
  const wrong = [[], Array.from({ length: 41 }, (_, index) => note('Trop', index)), [notes[0], notes[0]], [note('x'.repeat(1001), 0)], [null],
    [note('', 0, { style: undefined, object: { type: 'table', w: 200, h: 100, text: 'canevif/table\n[["a"]]' } })]];
  for (const refused of wrong) assert.equal((await f.round(f.editor, series(refused))).status, 400);
  // La limite d’une personne vaut dans une série : aucune note ne reste d’un envoi refusé.
  for (let turn = 1; turn < 5; turn += 1) assert.equal((await f.round(f.author, series(notes.map(item => ({ ...item, noteId: randomUUID() }))))).status, 200);
  const over = await f.round(f.author, series([{ ...notes[0], text: 'Changée' }, note('De trop', 1)]));
  assert.equal(over.data.code, 'private_workshop_limit');
  const { data } = await f.round(f.author);
  assert.equal(data.notes.length, 200);
  assert.equal(data.notes[0].text, notes[0].text);
  // Une série compte pour une action : la cadence d’une personne reste bornée.
  const statuses = [];
  for (let index = 0; index < 31; index += 1) statuses.push((await f.round(f.editor, series([note('Cadence', index)]))).status);
  assert.ok(statuses.includes(429));
});
