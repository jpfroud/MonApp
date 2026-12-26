import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

test('ce qui a été écrit pendant une manche privée suit ses règles, même reçu après elle', { timeout: 30_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
    await database.close();
  });
  const owner = await account(app.url, 'Lou');
  const place = { x: 0, y: 0, w: 200, h: 120 };
  const grid = serializeTableText([['Un', 'Deux'], ['Trois', 'Quatre']]);
  const [table, note] = [{ id: randomUUID(), type: 'table', text: grid, ...place }, { id: randomUUID(), type: 'sticky', text: 'Commun', ...place }];
  const made = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', headers: { 'X-Canevif-Account': owner.id }, body: { name: 'Trop tard', objects: [table, note] } });
  const { id: boardId } = made.data.board;
  const open = async () => {
    const live = connectBoard(app.url, boardId, owner.cookie, [['account', owner.id]]);
    sockets.push(live);
    live.heard = '';
    live.socket.on('message', raw => { live.heard += raw; });
    await live.open;
    const { draftScope, privateWrites } = await live.next(({ type }) => type === 'snapshot');
    assert.equal(privateWrites, true);
    return { ...live, live, draftScope };
  };
  const [author, watcher] = [await open(), await open()];
  const send = async (body, privateRound = true) => {
    const op = { id: randomUUID(), ...body };
    author.send({ type: 'op', op, draftScope: author.draftScope, ...(privateRound && { privateRound }) });
    const answer = await author.next(message => message.opId === op.id || message.op?.id === op.id || message.operations?.some(entry => entry.op.id === op.id));
    return answer.type === 'error' ? answer : 'enregistré';
  };
  const update = (object, patch, expectedText) => ({ kind: 'update', objectId: object.id, patch, ...(expectedText !== undefined && { expectedText }) });

  const refused = await send(update(table, { text: grid.replace('Un', 'secret') }, grid));
  assert.equal(refused.code, 'text_private_workshop');
  assert.match(refused.message, /mode privé est terminé/u);
  assert.equal((await send({ kind: 'create', object: { id: randomUUID(), type: 'sticky', text: 'secret', ...place } })).code, 'sticky_private_workshop');
  assert.equal((await send({ kind: 'create', object: { id: randomUUID(), type: 'rect', text: 'secret', ...place } })).code, 'text_private_workshop');
  // Une place, un contenu inchangé ou un retrait annulé ne disent rien de neuf.
  assert.equal(await send(update(note, { x: 40 })), 'enregistré');
  assert.equal(await send(update(table, { text: grid, x: 10 }, grid)), 'enregistré');
  assert.equal(await send({ kind: 'delete', objectId: note.id }), 'enregistré');
  // Rétabli avec un texte que personne n’a lu, l’objet le montrerait.
  assert.equal((await send({ kind: 'create', object: { ...note, x: 40, text: 'Commun secret' } })).code, 'text_private_workshop');
  assert.equal(await send({ kind: 'create', object: { ...note, x: 40 } }), 'enregistré');
  assert.ok(!watcher.live.heard.includes('secret'));
  assert.equal(await send(update(note, { text: 'Montré' }, 'Commun'), false), 'enregistré', 'sans marque, rien ne change');
});
