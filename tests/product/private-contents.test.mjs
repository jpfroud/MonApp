import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import WebSocket from 'ws';
import { createHeldContent, heldLimits } from '../../server/private-held-content.mjs';
import { packPrivateObject, unpackPrivateObject } from '../../server/private-object-style.mjs';
import { missingRelease, startRelease } from './previous-release.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const secret = 'Budget-secret-quartz';
const bytes = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const image = { type: 'image', w: 321, h: 203, url: `data:image/png;base64,${bytes}`, imageAlt: secret, opacity: 0.5 };
const tableText = value => `monapp-table/1\n${JSON.stringify([['Poste', 'Montant'], ['Avis', value]])}`;
const table = { type: 'table', w: 300, h: 150, text: tableText(secret), fill: '#ffffff', stroke: '#d7d9e9', strokeWidth: 1.8 };

async function fixture(t) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  const sockets = [];
  const closeAll = async () => { await Promise.all(sockets.splice(0).map(live => live.close?.() ?? live.terminate())); await app?.close(); app = undefined; };
  t.after(async () => { await closeAll(); await database.close(); });
  const [owner, author, viewer] = await Promise.all(['Nour', 'Zélie', 'Camille'].map(name => account(app.url, name)));
  const send = (user, path, method = 'GET', body, headers) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-MonApp-Account': user.id, ...headers } });
  const { board } = (await send(owner, '/api/boards', 'POST', { name: 'Atelier' })).data;
  const path = `/api/boards/${board.id}`;
  for (const [user, role] of [[author, 'editor'], [viewer, 'viewer']]) assert.equal((await send(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  const f = {
    owner, author, viewer, path, send, database, boardId: board.id,
    get url() { return app.url; },
    async restart(run = startServer) { await closeAll(); app = await run(database.path); },
    round: (user, body) => send(user, `${path}/private-workshop`, body ? 'POST' : 'GET', body),
    content: (user, id) => send(user, `${path}/private-workshop/${id}`),
    async start(extra) {
      const answer = await f.round(owner, { action: 'start', anonymous: false, allowOthersToClose: false, ...extra });
      assert.equal(answer.status, 200, JSON.stringify(answer.data));
      return answer.data.round.id;
    },
    async listen(user) {
      const live = connectBoard(app.url, board.id, user.cookie);
      sockets.push(live);
      const frames = [];
      live.socket.on('message', raw => frames.push(raw.toString()));
      await live.open;
      return { live, frames, snapshot: await live.next(({ type }) => type === 'snapshot') };
    },
    sockets,
    hidden() {
      using db = new DatabaseSync(database.path, { readOnly: true });
      return db.prepare("SELECT id, payload FROM board_objects WHERE id >= ':private:' AND id < ':private;'").all();
    },
  };
  return f;
}
const save = (roundId, noteId, object, place = {}) => ({ action: 'save-note', roundId, noteId, text: '', x: 101, y: 203, object, ...place });
const reveals = value => [secret, bytes, 'Montant'].some(part => value.includes(part));

test('a private picture and a private table reach nobody else, by any path, until the reveal', { timeout: 40_000 }, async t => {
  const f = await fixture(t);
  const [, watching, reading] = [await f.listen(f.author), await f.listen(f.owner), await f.listen(f.viewer)];
  const roundId = await f.start();
  const before = (await f.send(f.owner, f.path)).data.revision;
  for (const [id, object] of [['photo', image], ['grille', table]]) {
    const { status, data } = await f.round(f.author, save(roundId, id, object));
    assert.equal(status, 200, JSON.stringify(data));
    const note = data.notes.find(note => note.id === id);
    assert.deepEqual(Object.keys(note.object).sort(), ['content', 'h', 'type', 'w']);
    assert.ok(!reveals(JSON.stringify(data)), 'la relecture périodique ne redonne pas le contenu, même à son auteur');
    const read = await f.content(f.author, id);
    assert.equal(read.status, 200);
    const { w, h, ...content } = object;
    assert.deepEqual(read.data, { content: note.object.content, object: content });
    for (const user of [f.owner, f.viewer]) assert.equal((await f.content(user, id)).status, 404);
  }
  for (const user of [f.owner, f.viewer]) {
    const { data } = await f.round(user);
    assert.deepEqual(data.notes, []);
    assert.deepEqual(data.outlines, [{ x: 100, y: 200, w: 300, h: 150 }, { x: 100, y: 200, w: 330, h: 210 }], 'une place et une taille arrondies, rien d’autre');
  }
  // Tout ce qu’un membre peut demander du tableau pendant la manche.
  const version = await f.send(f.owner, `${f.path}/versions`, 'POST', { name: 'Pendant' });
  const answers = [version];
  for (const path of ['', '/versions', '/history', '/history/1', '/object-history', '/attachments', '/native-archive', '/preview', '/cover', '/comments', '/workshop', '/voting', '/presentation-outline', '/image-crops/photo', '/object-lock/photo',
    ...(version.data?.version ? [`/versions/${version.data.version.id}`] : [])]) answers.push(await f.send(f.owner, f.path + path));
  answers.push(await f.send(f.owner, '/api/search', 'POST', { query: 'quartz' }), await f.send(f.author, '/api/search', 'POST', { query: 'quartz' }), await f.send(f.owner, '/api/boards'));
  const copy = await f.send(f.owner, `${f.path}/duplicate`, 'POST', { name: 'Copie' });
  answers.push(copy);
  for (const { status } of [version, copy]) assert.equal(status, 201);
  answers.push(await f.send(f.owner, `/api/boards/${copy.data.board.id}`));
  assert.equal(f.hidden().length, 2, 'la copie n’emporte aucun contenu privé');
  for (const { data } of answers) assert.ok(!reveals(JSON.stringify(data ?? '')));
  assert.equal((await f.send(f.owner, f.path)).data.revision, before, 'poser en privé ne change pas la révision du tableau');
  for (const { frames } of [watching, reading]) assert.ok(!frames.some(reveals));
  // Une place change sans renvoyer le contenu ; un contenu inconnu est redemandé.
  const { content } = (await f.round(f.author)).data.notes.find(({ id }) => id === 'photo').object;
  assert.equal((await f.round(f.author, save(roundId, 'photo', { type: 'image', w: 321, h: 203, content }, { x: 640 }))).status, 200);
  assert.equal((await f.round(f.author, save(roundId, 'autre', { type: 'image', w: 1, h: 1, content }))).data.code, 'private_content_missing');
  assert.equal((await f.round(f.owner, save(roundId, 'photo', { type: 'image', w: 1, h: 1, content }))).data.code, 'private_content_missing', 'l’empreinte d’une autre personne ne donne rien');
  // Le serveur redémarre pendant la manche.
  await f.restart();
  assert.equal((await f.content(f.author, 'photo')).data.object.url, image.url);
  assert.equal((await f.round(f.owner)).data.outlines.length, 2);
  const seen = await f.listen(f.owner);
  assert.ok(!reveals(JSON.stringify(seen.snapshot)));

  assert.equal((await f.round(f.owner, { action: 'close', roundId })).status, 200);
  const { objects } = (await f.send(f.viewer, f.path)).data;
  const [photo, grid] = ['image', 'table'].map(type => objects.find(object => object.type === type));
  assert.deepEqual([photo.x, photo.y, photo.w, photo.h, photo.url, photo.imageAlt, photo.opacity], [640, 203, 321, 203, image.url, secret, 0.5]);
  assert.deepEqual([grid.x, grid.y, grid.w, grid.h, grid.text], [101, 203, 300, 150, table.text]);
  assert.deepEqual(f.hidden(), [], 'rien ne reste une fois la manche close');
});

test('every way out of a round erases the kept contents of those who leave it', { timeout: 30_000 }, async t => {
  const f = await fixture(t);
  const roundId = await f.start({ allowSelfReveal: true });
  for (const id of ['a', 'b']) assert.equal((await f.round(f.author, save(roundId, id, table))).status, 200);
  assert.equal((await f.round(f.owner, save(roundId, 'a', image))).status, 200, 'chaque personne nomme ses notes à sa façon');
  assert.equal(f.hidden().length, 3);
  assert.equal((await f.round(f.author, { action: 'delete-note', roundId, noteId: 'a' })).status, 200);
  assert.equal((await f.content(f.author, 'a')).status, 404);
  assert.equal(f.hidden().length, 2);
  assert.equal((await f.round(f.owner, { action: 'reveal-own', roundId })).status, 200);
  assert.equal(f.hidden().length, 1);
  assert.equal((await f.send(f.owner, `${f.path}/share`, 'POST', { email: f.author.email, role: 'viewer' })).status, 200);
  assert.deepEqual(f.hidden(), [], 'redevenue lectrice, la personne perd ses notes et leur contenu');
  assert.equal((await f.send(f.owner, f.path)).data.objects.length, 1);
});

test('a kept content is checked like any object, and bounded for each person', { timeout: 30_000 }, async t => {
  const f = await fixture(t);
  const roundId = await f.start();
  for (const object of [{ ...image, linkUrl: 'https://example.test' }, { ...image, url: 'https://example.test/a.png' }, { type: 'image', w: 10, h: 10 }, { ...table, frameParentId: 'zone' },
    { ...table, text: undefined }, { ...image, content: 'x'.repeat(43) }, { ...image, content: 'x' }]) assert.equal((await f.round(f.author, save(roundId, 'refus', object))).status, 400, Object.keys(object).join());
  assert.equal((await f.round(f.author, save(roundId, 'grille', table))).status, 200);
  assert.equal((await f.round(f.author, save(roundId, 'grille', { type: 'rect', w: 10, h: 10 }))).status, 400, 'un tableau ne devient pas une forme');
  assert.equal((await f.round(f.author, save(roundId, 'grille', { ...table, text: tableText('Suite') }))).status, 200);
  assert.equal((await f.content(f.author, 'grille')).data.object.text, tableText('Suite'));
  const heavy = index => ({ ...image, url: `data:image/png;base64,${bytes.slice(0, -2)}${String(index).padStart(4, '0')}${'A'.repeat(700_000)}` });
  const kept = Math.floor((heldLimits.author - 200) / 700_300);
  for (let index = 0; index < kept; index++) assert.equal((await f.round(f.author, save(roundId, `lourde-${index}`, heavy(index)))).status, 200, String(index));
  const refused = await f.round(f.author, save(roundId, 'lourde-de-trop', heavy(99)));
  assert.deepEqual([refused.status, refused.data.code], [409, 'private_workshop_limit']);
  assert.equal(f.hidden().length, kept + 1, 'un refus ne laisse rien');
  // Une révélation lourde ne coupe personne.
  const { live, frames } = await f.listen(f.viewer);
  assert.equal((await f.round(f.owner, { action: 'close', roundId })).status, 200);
  await live.next(({ type, active }) => type === 'private-workshop-changed' && !active);
  assert.equal(live.socket.readyState, WebSocket.OPEN);
  assert.ok(frames.some(frame => frame.includes('"ops"')));
  assert.equal((await f.send(f.viewer, f.path)).data.objects.length, kept + 1);
});

test('no single note can hold back the reveal of everyone', { timeout: 30_000 }, async t => {
  const f = await fixture(t);
  const roundId = await f.start();
  const turned = { ...image, w: 10, h: 10, turned: true, rotation: 45 };
  const { data } = await f.round(f.author, save(roundId, 'tournee', turned));
  const { content } = data.notes[0].object;
  for (const size of [{ w: 0, h: 10 }, { w: 10, h: 0 }, { w: 0.5, h: 10 }]) {
    assert.equal((await f.round(f.author, save(roundId, 'tournee', { type: 'image', content, ...size }))).status, 400);
    assert.equal((await f.round(f.author, save(roundId, 'neuve', { ...image, ...size }))).status, 400);
  }
  assert.equal((await f.round(f.owner, save(roundId, 'grille', table))).status, 200);
  // Un contenu disparu de la base se répare par un envoi complet.
  {
    using db = new DatabaseSync(f.database.path);
    db.prepare("DELETE FROM board_objects WHERE id LIKE ':private:%:grille'").run();
  }
  const { content: gone } = (await f.round(f.owner)).data.notes[0].object;
  assert.equal((await f.round(f.owner, save(roundId, 'grille', { type: 'table', w: 300, h: 150, content: gone }))).data.code, 'private_content_missing');
  assert.equal((await f.round(f.owner, save(roundId, 'grille', table))).status, 200);
  assert.equal((await f.content(f.owner, 'grille')).status, 200);
  // Une page plus ancienne renvoie la note comme un post-it : le contenu du tableau reste.
  assert.equal((await f.round(f.owner, { action: 'save-note', roundId, noteId: 'grille', text: 'Autre texte', x: 101, y: 203, style: { w: 300, h: 150, color: '#fff1a5', round: false } })).status, 200);
  // Une base abîmée : l’objet impossible devient un post-it vide, comme toute description illisible, et les autres paraissent.
  {
    using db = new DatabaseSync(f.database.path);
    const { text } = db.prepare("SELECT text FROM private_workshop_notes WHERE id = 'tournee'").get();
    const saved = unpackPrivateObject(text).object;
    db.prepare("UPDATE private_workshop_notes SET text = ? WHERE id = 'tournee'").run(packPrivateObject('', { ...saved, w: 0 }));
  }
  assert.equal((await f.round(f.owner, { action: 'close', roundId })).status, 200);
  const { objects } = (await f.send(f.owner, f.path)).data;
  assert.equal(objects.find(({ type }) => type === 'table').text, table.text);
  assert.deepEqual(objects.map(({ type }) => type).sort(), ['sticky', 'table']);
  assert.deepEqual(f.hidden(), []);
});

test('the shared limit counts by steps, so a refusal does not measure the files of others', { timeout: 30_000 }, async t => {
  const f = await fixture(t);
  const roundId = await f.start();
  assert.equal((await f.round(f.author, save(roundId, 'photo', image))).status, 200);
  const db = new DatabaseSync(f.database.path);
  t.after(() => db.close());
  // D’autres personnes ont presque rempli la manche.
  const fill = (author, bytes) => db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ?, ?, 0, 1) ON CONFLICT (board_id, id) DO UPDATE SET payload = excluded.payload')
    .run(f.boardId, `:private:${roundId}:${author}:photo`, JSON.stringify('x'.repeat(bytes - 2)));
  const probe = async bytes => {
    fill('d', bytes);
    // Le nom d’une note retirée ne resert pas.
    const noteId = `sonde-${bytes}`;
    const { status } = await f.round(f.owner, save(roundId, noteId, image));
    if (status === 200) await f.round(f.owner, { action: 'delete-note', roundId, noteId });
    return status;
  };
  for (const author of ['a', 'b', 'c']) fill(author, 8_000_000);
  // Deux tailles qui encadrent le total exact, dans le même palier : même réponse.
  assert.deepEqual([await probe(7_750_001), await probe(7_999_000), await probe(7_999_990)], [409, 409, 409]);
  assert.deepEqual([await probe(7_250_001), await probe(7_499_990)], [200, 200]);
  // Une salle entière pose chacun une petite image.
  for (const author of ['a', 'b', 'c', 'd']) db.prepare('DELETE FROM board_objects WHERE id = ?').run(`:private:${roundId}:${author}:photo`);
  for (let index = 0; index < 120; index++) fill(`personne-${index}`, 400);
  assert.equal((await f.round(f.owner, save(roundId, 'sonde', image))).status, 200);
});

test('without authors, a revealed picture or table names nobody, and a removed tool stops only new pictures', { timeout: 30_000 }, async t => {
  const f = await fixture(t);
  const { snapshot: { draftScope } } = await f.listen(f.owner);
  const roundId = await f.start({ anonymous: true });
  for (const [id, object] of [['photo', image], ['grille', table]]) assert.equal((await f.round(f.author, save(roundId, id, object))).status, 200);
  assert.equal((await f.send(f.owner, `${f.path}/workshop/tools?participantTools=1`, 'PATCH', { expectedVersion: 0, draftScope, active: true, hidden: ['images', 'tables'] })).status, 200);
  for (const [id, object] of [['photo', { ...image, url: image.url.replace('YAAAAf', 'YAAAAg') }], ['photo-2', image], ['grille-2', table]]) assert.equal((await f.round(f.author, save(roundId, id, object))).data.code, 'workshop_tool_restricted', id);
  assert.equal((await f.round(f.author, save(roundId, 'grille', { ...table, text: tableText('Suite') }))).status, 200);
  assert.equal((await f.round(f.owner, { action: 'close', roundId })).status, 200);
  const { data } = await f.send(f.owner, f.path);
  assert.deepEqual(data.objects.map(({ type, x, y, w, h }) => [type, x, y, w, h]).sort(), [['image', 100, 200, 330, 210], ['table', 100, 200, 300, 150]]);
  const history = await f.send(f.owner, `${f.path}/history`);
  assert.ok(!JSON.stringify([data.objects, history.data]).includes(f.author.id));
});

for (const release of ['63cd2828', '7fd81eda']) {
  test(`version ${release} never shows a kept content, and what it leaves is swept at the next start`, { timeout: 60_000, skip: missingRelease(release) }, async t => {
    const f = await fixture(t);
    const roundId = await f.start();
    for (const [id, object] of [['photo', image], ['grille', table]]) assert.equal((await f.round(f.author, save(roundId, id, object))).status, 200);
    await f.restart(path => startRelease(release, path));
    for (const user of [f.owner, f.viewer, f.author]) {
      const { frames } = await f.listen(user);
      assert.ok(!frames.some(reveals) && !reveals(JSON.stringify((await f.round(user)).data)));
    }
    assert.equal((await f.round(f.owner, { action: 'close', roundId })).status, 200);
    const { objects } = (await f.send(f.owner, f.path)).data;
    assert.ok(!reveals(JSON.stringify(objects)));
    assert.deepEqual(objects.map(({ type }) => type), ['sticky', 'sticky'], 'deux post-it vides à leur place : écrit dans le guide de retour');
    await f.restart();
    assert.ok(!reveals(JSON.stringify((await f.send(f.owner, f.path)).data)));
    assert.deepEqual(f.hidden(), []);
  });
}

test('leftovers never prevent a start while another server holds the database', { timeout: 30_000 }, async t => {
  const f = await fixture(t);
  using db = new DatabaseSync(f.database.path);
  db.prepare("INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ':private:finie:personne:note', '{}', 0, 1)").run(f.boardId);
  const writing = { exec: sql => { throw Object.assign(new Error(`database is locked: ${sql.slice(0, 20)}`), { code: 'ERR_SQLITE_ERROR', errcode: 5 }); } };
  // Seule l’écriture est refusée : les lectures et les déclencheurs passent.
  const contents = createHeldContent({ prepare: sql => db.prepare(sql), exec: sql => sql.startsWith('DELETE') ? writing.exec(sql) : db.exec(sql) });
  assert.equal(f.hidden().length, 1);
  contents.sweep(f.boardId);
  assert.deepEqual(f.hidden(), []);
});
