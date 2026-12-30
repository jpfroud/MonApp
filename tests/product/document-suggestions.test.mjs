import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { decodeBoardDocument, encodeBoardDocument } from '../../server/board-document.mjs';
import { createCanevifServer } from '../../server/index.mjs';
import { account, connectBoard, request, temporaryDatabase } from './support.mjs';

const title = { kind: 'title' };
const paragraph = { kind: 'block', blockId: 'detail' };
const initial = {
  title: 'Revue des étapes',
  blocks: [
    { id: 'detail', kind: 'paragraph', text: 'Contenu initial.' },
    { id: 'controle', kind: 'checklist', text: 'Vérifier la source.', checked: false },
  ],
};
const documentObject = (text = encodeBoardDocument(initial)) => ({
  id: randomUUID(), type: 'document', x: 30, y: 45, w: 350, h: 250, text,
});

async function expectJson(pending, expectedStatus, code) {
  const response = await pending;
  const data = await response.json();
  assert.equal(response.status, expectedStatus, data.code);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  if (code) assert.equal(data.code, code);
  return data;
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const app = createCanevifServer({ dbPath: database.path, staticDir: null, secureCookies: false, authRateLimit: false });
  const sockets = [];
  t.after(async () => {
    try {
      await Promise.all(sockets.map(socket => socket.close()));
      await app.close();
    } finally {
      await database.close();
    }
  });
  const listening = once(app.server, 'listening');
  app.server.listen(0, '127.0.0.1');
  await listening;
  const url = `http://127.0.0.1:${app.server.address().port}`;
  const [owner, author, reviewer, reader, outsider] = await Promise.all(
    ['Alix', 'Camille', 'Sam', 'Noé', 'Lou'].map(name => account(url, name)),
  );
  const document = documentObject();
  const call = (actor, path, method = 'GET', body) => request(url, path, { method, body, cookie: actor?.cookie });
  const imported = await call(owner, '/api/boards/import', 'POST', {
    name: 'Revue du document', objects: [document],
  });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  const suggestions = (objectId = document.id, board = path) => `${board}/document-suggestions/${objectId}`;
  async function share(actor, role) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: actor.email, role })).status, 200);
  }
  await Promise.all([share(author, 'editor'), share(reviewer, 'editor'), share(reader, 'viewer')]);
  async function snapshot(actor = owner, board = path) {
    const result = await call(actor, board);
    assert.equal(result.status, 200);
    return result.data;
  }
  const [ownerScope, authorScope, reviewerScope] = await Promise.all(
    [owner, author, reviewer].map(async actor => (await snapshot(actor)).draftScope),
  );
  const own = { actor: owner, scope: ownerScope };
  const write = { actor: author, scope: authorScope };
  const review = { actor: reviewer, scope: reviewerScope };

  function send({ actor, scope, pin = actor?.id, more }, body, endpoint = suggestions()) {
    return fetch(`${url}${endpoint}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(actor && { Cookie: actor.cookie }),
        ...(pin && { 'X-Canevif-Account': pin }),
        ...(body === undefined && scope !== undefined && { 'X-Canevif-Draft-Scope': scope }),
        ...(body !== undefined && { 'Content-Type': 'application/json' }), ...more,
      },
      ...(body !== undefined && { body: JSON.stringify({ ...body, draftScope: scope }) }),
      signal: AbortSignal.timeout(5_000),
    });
  }

  async function open(actor = owner) {
    const socket = connectBoard(url, boardId, actor.cookie);
    sockets.push(socket);
    const messages = [];
    socket.socket.on('message', raw => messages.push(JSON.parse(raw.toString())));
    await socket.open;
    const initial = await socket.next(event => event.type === 'snapshot');
    return { ...socket, messages, initial, actor };
  }

  function dropReceipt() {
    const committed = Promise.withResolvers();
    function intercept(incoming, reply) {
      if (incoming.method !== 'POST' || incoming.url !== suggestions()) return;
      app.server.off('request', intercept);
      reply.end = function () {
        committed.resolve(this.statusCode);
        this.destroy();
        return this;
      };
    }
    app.server.prependListener('request', intercept);
    return { status: committed.promise, close: () => app.server.off('request', intercept) };
  }

  return { boardId, document, owner, author, reviewer, reader, outsider, path, suggestions, call, share, snapshot, send,
    own, write, review, open, dropReceipt };
}

function propose(generation, target, expectedText, text) {
  return { action: 'propose', id: randomUUID(), generation, target, expectedText, text };
}

function decide(action, proposal) {
  return { action, id: proposal.id, generation: proposal.generation };
}

function receipt(proposal, status, changed, revision) {
  return { receipt: { id: proposal.id, status, ...(revision !== undefined && { revision }) }, changed };
}

function sendOperation(socket, operation, type = 'op') {
  const op = { id: randomUUID(), ...operation };
  socket.send({ type: 'op', op, draftScope: socket.initial.draftScope });
  return socket.next(event => event.type === type && (event.op?.id ?? event.opId) === op.id);
}

async function barrier(socket, marker) {
  socket.send({ type: 'presence', x: marker, y: 75, active: true });
  await socket.next(event => event.type === 'presence' && event.peers.some(peer =>
    peer.userId === socket.actor.id && peer.x === marker && peer.active));
}

test('pending suggestions stay outside snapshots and an accepted field keeps concurrent edits to other fields', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const [ownerSocket, readerSocket] = await Promise.all([f.open(), f.open(f.reader)]);
  const { generation, suggestions } = await expectJson(f.send(f.write), 200);
  assert.ok(Number.isSafeInteger(generation));
  assert.deepEqual(suggestions, []);
  const proposedTitle = propose(generation, title, initial.title, 'Revue CapSaphir');
  const proposedBlock = propose(generation, paragraph, initial.blocks[0].text, 'Détail CobaltNacre');
  const competingTitle = propose(generation, title, initial.title, 'Variante OcreVermillon');
  assert.deepEqual(await expectJson(f.send(f.write, proposedTitle), 201), receipt(proposedTitle, 'pending', true));
  assert.deepEqual(await expectJson(f.send(f.write, proposedTitle), 200), receipt(proposedTitle, 'pending', false));
  await expectJson(f.send(f.write, { ...proposedTitle, text: 'Utilisation différente' }), 409, 'document_suggestion_request_changed');
  assert.deepEqual(await expectJson(f.send(f.write, proposedBlock), 201), receipt(proposedBlock, 'pending', true));
  assert.deepEqual(await expectJson(f.send(f.review, competingTitle), 201), receipt(competingTitle, 'pending', true));
  assert.deepEqual(await ownerSocket.next(event => event.type === 'document-suggestions-changed'), {
    type: 'document-suggestions-changed', objectId: f.document.id,
  });
  const listed = (await expectJson(f.send(f.review), 200)).suggestions;
  assert.equal(listed.length, 3);
  const ownSuggestion = listed.find(item => item.id === proposedBlock.id);
  assert.ok(Number.isSafeInteger(ownSuggestion.createdAt) && ownSuggestion.createdAt > 0);
  assert.deepEqual(ownSuggestion, {
    id: proposedBlock.id, target: paragraph, before: initial.blocks[0].text, after: proposedBlock.text,
    authorId: f.author.id, authorName: f.author.name, createdAt: ownSuggestion.createdAt, stale: false,
  });

  const before = await f.snapshot(f.reader);
  assert.equal(before.revision, 0);
  assert.deepEqual(before.objects, [f.document]);
  const saved = await f.call(f.owner, `${f.path}/versions`, 'POST', { name: 'Avant validation de la revue' });
  assert.equal(saved.status, 201);
  const versionPath = `${f.path}/versions/${saved.data.version.id}`;
  const duplicate = await f.call(f.owner, `${f.path}/duplicate`, 'POST', { name: 'Copie du document publié' });
  assert.equal(duplicate.status, 201);
  const copyPath = `/api/boards/${duplicate.data.board.id}`;
  const copy = await f.snapshot(f.owner, copyPath);
  assert.deepEqual(copy.objects, [f.document]);
  const copyQueue = await expectJson(f.send({ actor: f.owner, scope: copy.draftScope }, undefined, f.suggestions(f.document.id, copyPath)), 200);
  assert.deepEqual(copyQueue.suggestions, []);
  for (const query of ['CapSaphir', 'CobaltNacre', 'OcreVermillon']) {
    const found = await f.call(f.author, '/api/search', 'POST', { query });
    assert.equal(found.status, 200);
    assert.deepEqual(found.data.results, []);
  }
  await barrier(readerSocket, 471);
  assert.doesNotMatch(JSON.stringify(readerSocket.messages), /CapSaphir|CobaltNacre|OcreVermillon/u);
  assert.equal(readerSocket.messages.some(event => event.type === 'document-suggestions-changed'), false);

  const concurrent = { ...initial, blocks: [{ ...initial.blocks[1], checked: true }, initial.blocks[0]] };
  assert.equal((await sendOperation(ownerSocket, {
    kind: 'update', objectId: f.document.id, expectedText: f.document.text, patch: { text: encodeBoardDocument(concurrent) },
  })).revision, 1);
  const unmodified = (await expectJson(f.send(f.review), 200)).suggestions;
  assert.ok(unmodified.every(entry => !entry.stale));

  const acceptTitle = decide('accept', proposedTitle);
  const dropped = f.dropReceipt();
  try {
    await assert.rejects(f.send(f.review, acceptTitle), { name: 'TypeError' });
    assert.equal(await dropped.status, 200);
  } finally {
    dropped.close();
  }
  const revisedTitle = { ...concurrent, title: proposedTitle.text };
  const publishTitle = await readerSocket.next(event => event.type === 'op' && event.revision === 2);
  assert.equal(publishTitle.userId, f.reviewer.id);
  assert.deepEqual(publishTitle.op.patch, { text: encodeBoardDocument(revisedTitle) });
  assert.deepEqual(await expectJson(f.send(f.review, acceptTitle), 200), receipt(proposedTitle, 'accepted', false, 2));

  const visible = (await expectJson(f.send(f.review), 200)).suggestions;
  assert.equal(visible.length, 2);
  assert.equal(visible.find(item => item.id === competingTitle.id).stale, true);
  assert.equal(visible.find(item => item.id === proposedBlock.id).stale, false);
  await expectJson(f.send(f.review, decide('accept', competingTitle)), 409, 'document_suggestion_changed');
  await expectJson(f.send(f.review, decide('accept', competingTitle)), 409, 'document_suggestion_changed');
  assert.equal((await f.snapshot()).revision, 2);
  assert.deepEqual(await expectJson(f.send(f.own, decide('accept', proposedBlock)), 200), receipt(proposedBlock, 'accepted', true, 3));
  const revised = { ...revisedTitle, blocks: [concurrent.blocks[0], { ...initial.blocks[0], text: proposedBlock.text }] };
  const published = await f.snapshot(f.reader);
  assert.equal(published.revision, 3);
  assert.deepEqual(decodeBoardDocument(published.objects[0].text), revised);
  const publishBlock = await readerSocket.next(event => event.type === 'op' && event.revision === 3);
  assert.deepEqual(publishBlock.op.patch, { text: encodeBoardDocument(revised) });
  await barrier(readerSocket, 472);
  assert.doesNotMatch(JSON.stringify(readerSocket.messages), /OcreVermillon/u);
  const restoredTitle = encodeBoardDocument({ ...revised, title: initial.title });
  assert.equal((await sendOperation(ownerSocket, {
    kind: 'update', objectId: f.document.id, expectedText: published.objects[0].text, patch: { text: restoredTitle },
  })).revision, 4);
  await expectJson(f.send(f.review, decide('accept', competingTitle)), 409, 'document_suggestion_changed');
  assert.equal((await f.snapshot()).revision, 4);
  const originalVersion = await f.call(f.owner, versionPath);
  assert.equal(originalVersion.status, 200);
  assert.deepEqual(originalVersion.data.objects, [f.document]);
});

test('a suggestion waits for the end of a private round, while a pending one can still be withdrawn', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const socket = await f.open();
  const { generation } = await expectJson(f.send(f.write), 200);
  const known = propose(generation, title, initial.title, 'Titre proposé avant');
  await expectJson(f.send(f.write, known), 201);
  await socket.next(event => event.type === 'document-suggestions-changed');
  const round = body => f.call(f.owner, `${f.path}/private-workshop`, 'POST', body);
  const started = await round({ action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  const hidden = propose(generation, paragraph, initial.blocks[0].text, 'Avis gardé pour soi');
  await expectJson(f.send(f.write, hidden), 409, 'text_private_workshop');
  assert.deepEqual((await expectJson(f.send(f.review), 200)).suggestions.map(({ id }) => id), [known.id]);
  await expectJson(f.send(f.write, decide('withdraw', known)), 200);
  assert.equal((await round({ action: 'close', roundId: started.data.round.id })).status, 200);
  await expectJson(f.send({ ...f.write, more: { 'X-Canevif-Private-Round': '1' } }, hidden), 409, 'text_private_workshop');
  await expectJson(f.send(f.write, hidden), 201);
});

test('suggestions enforce editor scope and object generation, and resolve without editing when rejected or withdrawn', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const { generation } = await expectJson(f.send(f.own), 200);
  await expectJson(f.send({ actor: f.reader, scope: f.own.scope }), 403, 'forbidden');
  await expectJson(f.send({ actor: f.outsider, scope: f.own.scope }), 404, 'board_not_found');
  await expectJson(f.send({ actor: f.author, scope: f.write.scope, pin: null }), 403, 'document_suggestion_account_changed');
  await expectJson(f.send({ ...f.write, pin: f.owner.id }), 403, 'document_suggestion_account_changed');
  await expectJson(f.send({ actor: f.author }), 403, 'write_scope_changed');
  await expectJson(f.send({ ...f.write, scope: f.own.scope }), 403, 'write_scope_changed');
  const rejected = propose(generation, title, initial.title, 'Proposition refusée');
  await expectJson(f.send({ actor: f.reader, scope: f.write.scope }, rejected), 403, 'forbidden');
  await expectJson(f.send(f.write, rejected), 201);
  await expectJson(f.send(f.review, decide('withdraw', rejected)), 403, 'forbidden');
  assert.deepEqual(await expectJson(f.send(f.review, decide('reject', rejected)), 200), receipt(rejected, 'rejected', true));
  assert.deepEqual(await expectJson(f.send(f.review, decide('reject', rejected)), 200), receipt(rejected, 'rejected', false));
  await expectJson(f.send(f.review, decide('accept', rejected)), 409, 'document_suggestion_decided');
  const withdrawn = propose(generation, paragraph, initial.blocks[0].text, 'Proposition retirée');
  await expectJson(f.send(f.write, withdrawn), 201);
  assert.deepEqual(await expectJson(f.send(f.write, decide('withdraw', withdrawn)), 200), receipt(withdrawn, 'withdrawn', true));
  assert.deepEqual((await expectJson(f.send(f.own), 200)).suggestions, []);
  assert.equal((await f.snapshot()).revision, 0);

  const pending = propose(generation, title, initial.title, 'Autre génération');
  await expectJson(f.send(f.own, pending), 201);
  const revokedAuthor = propose(generation, paragraph, initial.blocks[0].text, 'Proposition liée aux droits révoqués');
  await expectJson(f.send(f.write, revokedAuthor), 201);
  await f.share(f.author, 'viewer');
  await expectJson(f.send(f.write), 403, 'forbidden');
  await expectJson(f.send(f.write, decide('accept', pending)), 403, 'forbidden');
  await f.share(f.author, 'editor');
  const renewed = (await f.snapshot(f.author)).draftScope;
  assert.notEqual(renewed, f.write.scope);
  await expectJson(f.send(f.write), 403, 'write_scope_changed');
  await expectJson(f.send(f.write, decide('accept', pending)), 403, 'write_scope_changed');
  assert.deepEqual((await expectJson(f.send({ actor: f.author, scope: renewed }), 200)).suggestions.map(item => item.id), [pending.id]);

  const host = await f.open();
  assert.equal((await sendOperation(host, { kind: 'delete', objectId: f.document.id })).revision, 1);
  // La personne qui supprime apprend ce qui ne reviendra pas ; les autres ne reçoivent rien de plus.
  assert.deepEqual(await host.next(event => event.type === 'document-suggestions-cleared'), { type: 'document-suggestions-cleared', count: 1 });
  await expectJson(f.send(f.own), 404, 'document_not_found');
  assert.equal((await sendOperation(host, { kind: 'create', object: f.document })).revision, 2);
  const fresh = await expectJson(f.send(f.own), 200);
  assert.notEqual(fresh.generation, generation);
  assert.deepEqual(fresh.suggestions, []);
  await expectJson(f.send(f.own, decide('accept', pending)), 409, 'document_generation_changed');
  const newProposal = propose(fresh.generation, title, initial.title, 'Révision du nouveau document');
  assert.deepEqual(await expectJson(f.send(f.own, newProposal), 201), receipt(newProposal, 'pending', true));
  const after = await f.snapshot(f.reader);
  assert.equal(after.revision, 2);
  assert.deepEqual(after.objects, [f.document]);
});
