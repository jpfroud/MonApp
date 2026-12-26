import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Worker } from 'node:worker_threads';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

function result(response, status, code) {
  assert.equal(response.status, status, response.data?.code);
  if (code) assert.equal(response.data.code, code);
  return response.data;
}

async function holdPlan(t, requestId, submit, meanwhile) {
  const parked = Promise.withResolvers();
  const postMessage = Worker.prototype.postMessage;
  const patch = t.mock.method(Worker.prototype, 'postMessage', function (message, ...args) {
    if (message?.type !== 'keyword-plan' || message.requestId !== requestId) return postMessage.call(this, message, ...args);
    parked.resolve(() => postMessage.call(this, message, ...args));
  });
  try {
    const pending = submit();
    const release = await Promise.race([parked.promise, pending.then(response =>
      assert.fail(`La demande HTTP s’est terminée (${response.status}) avant l’envoi du calcul lexical au fil dédié.`))]);
    try { await meanwhile(); }
    finally { release(); }
    return await pending;
  } finally {
    patch.mock.restore();
  }
}

test('HTTP rechecks the selected notes and current editing rights after lexical planning', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  let app;
  const live = [];
  t.after(async () => {
    try { await Promise.all(live.map(client => client.close())); }
    finally {
      try { await app?.close(); }
      finally { await database.close(); }
    }
  });
  app = await startServer(database.path, { secureCookies: false, staticDir: null });
  const [owner, editor] = await Promise.all([account(app.url, 'Lou Responsable'), account(app.url, 'Noa Édition')]);
  const notes = [
    { id: 'keyword-race-first', type: 'sticky', x: -180, y: -70, w: 150, h: 95, text: 'Retour client' },
    { id: 'keyword-race-second', type: 'sticky', x: 145, y: 160, w: 165, h: 90, text: 'Synthèse CLIENT' },
  ];
  const call = (actor, path, method = 'GET', body) => request(app.url, path, { cookie: actor.cookie, method, body,
    headers: { Origin: app.url, 'X-Canevif-Account': actor.id } });
  const { board } = result(await call(owner, '/api/boards/import', 'POST', { name: 'Concurrence de la recette', objects: notes }), 201);
  const path = `/api/boards/${board.id}`;
  const clusterPath = `${path}/note-keyword-clusters`;
  result(await call(owner, `${path}/share`, 'POST', { email: editor.email, role: 'editor' }), 200);

  const writer = connectBoard(app.url, board.id, owner.cookie);
  const requester = connectBoard(app.url, board.id, editor.cookie);
  live.push(writer, requester);
  await Promise.all(live.map(client => client.open));
  const { draftScope: ownerScope } = await writer.next(event => event.type === 'snapshot');
  const { draftScope: editorScope } = await requester.next(event => event.type === 'snapshot');
  assert.equal(typeof ownerScope, 'string');
  assert.equal(typeof editorScope, 'string');

  async function snapshot() {
    const { revision, objects } = result(await call(owner, path), 200);
    return { revision, objects };
  }

  async function newConfirmation() {
    const body = { draftScope: editorScope, requestId: randomUUID(), noteIds: notes.map(note => note.id) };
    const { preview } = result(await call(editor, `${clusterPath}/preview`, 'POST', body), 200);
    assert.equal(preview.groups.length, 1);
    assert.equal(preview.groups[0].keyword, 'client');
    return { ...body, previewToken: preview.token };
  }

  const before = await snapshot();
  const stale = await newConfirmation();
  let edited;
  const conflicted = await holdPlan(t, stale.requestId, () => call(editor, clusterPath, 'POST', stale), async () => {
    const op = { id: randomUUID(), kind: 'update', objectId: notes[0].id, patch: { x: notes[0].x + 42 } };
    writer.send({ type: 'op', op, draftScope: ownerScope });
    const commit = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
    assert.equal(commit.type, 'op', commit.code);
    assert.equal(commit.revision, before.revision + 1);
    edited = await snapshot();
    assert.deepEqual(edited, { revision: commit.revision, objects: [{ ...before.objects[0], x: op.patch.x }, before.objects[1]] });
  });
  result(conflicted, 409, 'note_cluster_changed');
  assert.deepEqual(await snapshot(), edited);

  const toRevoke = await newConfirmation();
  const revoked = await holdPlan(t, toRevoke.requestId, () => call(editor, clusterPath, 'POST', toRevoke), async () => {
    const query = new URLSearchParams({ email: editor.email });
    const { members } = result(await call(owner, `${path}/share?${query}`, 'DELETE'), 200);
    assert.ok(members.every(member => member.userId !== editor.id));
  });
  result(revoked, 404, 'board_not_found');
  assert.deepEqual(await snapshot(), edited);
});
