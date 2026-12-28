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
  const root = { id: randomUUID(), type: 'rect', text: 'Racine', mindMapParentId: null, ...place }, other = { id: randomUUID(), type: 'rect', text: 'Autre racine', mindMapParentId: null, ...place, y: 400 }, swapped = { id: randomUUID(), type: 'sticky', text: 'Remplacé', ...place, x: 900 }, branch = { id: randomUUID(), type: 'rect', text: 'Branche', ...place, x: 400, mindMapParentId: root.id };
  const made = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', headers: { 'X-Canevif-Account': owner.id }, body: { name: 'Trop tard', objects: [table, note, root, branch, other, swapped] } });
  const { id: boardId } = made.data.board;
  const open = async () => {
    const live = connectBoard(app.url, boardId, owner.cookie, [['account', owner.id], ...['richText', 'richTextShapeLabels', 'richTextLists', 'richTextLinks', 'richCopy', 'stickyClearBatches', 'stickyContentSwaps'].map(name => [name, '1'])]);
    sockets.push(live);
    live.heard = '';
    live.socket.on('message', raw => { live.heard += raw; });
    await live.open;
    const { draftScope, privateWrites, revision } = await live.next(({ type }) => type === 'snapshot');
    assert.equal(privateWrites, true);
    return { ...live, live, draftScope, revision };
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
  // L’étiquette d’une branche et le croquis d’un post-it se lisent aussi.
  const label = { ...update(branch, { mindMapBranchLabel: { text: 'secret' } }), expectedMindMapLink: { observedRevision: author.revision, parentId: root.id, label: null } };
  assert.equal((await send(label)).code, 'text_private_workshop');
  const sketch = { ...update(note, { stickySketch: [[[200, 300], [720, 340]]] }), expectedFrameLayout: { x: note.x, y: note.y, parentId: null, stickySketch: { observedRevision: author.revision, strokes: null } } };
  const drawn = await send(sketch);
  assert.equal(drawn.code, 'sticky_sketch_private_workshop');
  assert.match(drawn.message, /mode privé est terminé/u);
  // Le même croquis, quand il remplace le texte de la note, part par une autre commande.
  const swap = privateRound => {
    const id = randomUUID(), traits = [[[200, 300], [720, 340]]], side = (text, stickySketch) => ({ text, textFormat: null, stickySketch });
    author.send({ type: 'op-batch-sticky-clear', id, draftScope: author.draftScope, ...(privateRound && { privateRound }),
      stickyClear: { direction: 'swap', observedRevision: author.revision, items: [{ objectId: swapped.id, before: side('Remplacé', null), after: side('', traits) }] },
      operations: [{ id: randomUUID(), kind: 'update', objectId: swapped.id, patch: { text: '', stickySketch: traits } }] });
    return author.next(message => message.batchId === id || message.id === id);
  };
  const late = await swap(true);
  assert.equal(late.code, 'sticky_sketch_private_workshop');
  assert.ok(!watcher.live.heard.includes('[720,340]'));
  // Changer de parent ne montre aucun texte, et une marque ne dure pas au-delà de son message.
  const moved = { ...update(branch, { mindMapParentId: other.id }), expectedMindMapLink: { observedRevision: author.revision, parentId: root.id } };
  assert.equal(await send(moved), 'enregistré');
  assert.equal(await send({ ...update(branch, { mindMapParentId: root.id }), expectedMindMapLink: { observedRevision: author.revision + 1, parentId: other.id } }), 'enregistré');
  // Une place, un contenu inchangé ou un retrait annulé ne disent rien de neuf.
  assert.equal(await send(update(note, { x: 40 })), 'enregistré');
  assert.equal(await send(update(table, { text: grid, x: 10 }, grid)), 'enregistré');
  assert.equal(await send({ kind: 'delete', objectId: note.id }), 'enregistré');
  // Rétabli avec un texte que personne n’a lu, l’objet le montrerait.
  assert.equal((await send({ kind: 'create', object: { ...note, x: 40, text: 'Commun secret' } })).code, 'text_private_workshop');
  assert.equal(await send({ kind: 'create', object: { ...note, x: 40 } }), 'enregistré');
  assert.ok(!watcher.live.heard.includes('secret'));
  // Une marque ne vaut que pour son message : la commande suivante, sans elle, n’en hérite pas.
  await send(update(table, { text: grid.replace('Un', 'secret') }, grid));
  const copy = randomUUID();
  author.send({ type: 'table-independent-copy', command: { id: copy } });
  const next = await author.next(message => message.opId === copy || message.requestId === copy);
  assert.notEqual(next.code, 'text_private_workshop');
  assert.equal(await send(label, false), 'enregistré', 'la même étiquette, sans marque');
  assert.equal(await send(update(note, { text: 'Montré' }, 'Commun'), false), 'enregistré', 'sans marque, rien ne change');
});

test('une manche sans auteurs laisse une trace que la page relit à son retour, une manche signée non', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const sockets = [];
  t.after(async () => { await Promise.all(sockets.map(socket => socket.close())); await app.close(); await database.close(); });
  const owner = await account(app.url, 'Lou');
  const call = async (path, method, body) => (await request(app.url, path, { cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id } })).data;
  const { board } = await call('/api/boards', 'POST', { name: 'Manches' });
  const known = async () => {
    const live = connectBoard(app.url, board.id, owner.cookie);
    sockets.push(live);
    await live.open;
    return { live, rounds: (await live.next(({ type }) => type === 'snapshot')).anonymousRounds };
  };
  const { live, rounds } = await known();
  assert.equal(rounds, 0);
  const play = async anonymous => {
    const { round } = await call(`/api/boards/${board.id}/private-workshop`, 'POST', { action: 'start', anonymous, allowOthersToClose: false });
    await call(`/api/boards/${board.id}/private-workshop`, 'POST', { action: 'close', roundId: round.id });
  };
  await play(true);
  assert.equal((await live.next(({ type, active }) => type === 'private-workshop-changed' && active)).anonymousRounds, 1);
  assert.equal((await known()).rounds, 1);
  await play(false);
  assert.equal((await known()).rounds, 1);
  await play(true);
  assert.equal((await known()).rounds, 2);
});
