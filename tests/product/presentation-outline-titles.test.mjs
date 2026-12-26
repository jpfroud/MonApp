import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { account, designate, request, startServer, temporaryDatabase } from './support.mjs';

const titles = { 'X-Canevif-Outline-Titles': '1' };
const instructions = { 'X-Canevif-Outline-Instructions': '1' };
const previous = process.env.CANEVIF_OUTLINE_TITLES_PREVIOUS_SERVER;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;

async function result(promise, status, code) {
  const response = await promise;
  assert.equal(response.status, status, response.data?.message ?? response.data?.code);
  if (code) assert.equal(response.data.code, code);
  return response.data;
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const options = { staticDir: null, secureCookies: false, authRateLimit: false };
  let app = await startServer(database.path, options);
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  const [owner, editor, viewer, outsider] = await Promise.all(['Lou Origine', 'Jo Édition', 'Ari Lecture', 'Robin Extérieur']
    .map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, headers = {}) => request(app.url, path, {
    cookie: actor?.cookie, method, body, headers: { ...(actor && { 'X-Canevif-Account': actor.id }), ...headers },
  });
  const notes = ['Ouvrir', 'Conclure'].map((text, index) => ({
    id: randomUUID(), type: 'sticky', text, x: index * 190, y: 30, w: 158, h: 110,
  }));
  const { board } = await result(call(owner, '/api/boards/import', 'POST', { name: 'Titres du Plan', objects: notes }), 201);
  const boardPath = '/api/boards/' + board.id;
  const path = boardPath + '/presentation-outline';
  await Promise.all([[editor, 'editor'], [viewer, 'viewer']].map(([actor, role]) =>
    result(call(owner, boardPath + '/share', 'POST', { email: actor.email, role }), 200)));
  await designate(app.url, board.id, owner, editor);
  const read = (actor, headers) => call(actor, path, 'GET', undefined, headers);
  const scene = actor => result(call(actor, boardPath), 200);
  const editorScene = await scene(editor);
  const patch = (actor, objectId, action, expectedVersion, fields = {}, headers) => call(actor, path, 'PATCH', {
    action, objectId, expectedVersion, observedRevision: editorScene.revision, draftScope: editorScene.draftScope, ...fields,
  }, headers);
  const rename = (actor, step, text, expectedTitleVersion, outline, headers = titles) =>
    patch(actor, step.id, 'rename', outline.version, { generation: step.generation, text, expectedTitleVersion }, headers);
  const setInstructions = (step, text, manifest) => call(editor, path + '/instructions', 'PATCH', {
    objectId: step.id, generation: step.generation, text, expectedVersion: null, expectedOutlineVersion: manifest.version,
    observedRevision: editorScene.revision, draftScope: editorScene.draftScope,
  });
  const readInstructions = step => call(viewer, path + '/instructions?' + new URLSearchParams({
    objectId: step.id, generation: step.generation,
  }));
  let { outline } = await result(read(editor), 200);
  for (const note of notes) {
    ({ outline } = await result(patch(editor, note.id, 'add', outline.version), 200));
  }
  async function restart(factory = startServer) {
    const current = app;
    app = undefined;
    await current.close();
    app = await factory(database.path, options);
  }
  return { owner, editor, viewer, outsider, outline, read, editorScene, scene, patch, rename, setInstructions, readInstructions, restart };
}

async function serverFrom(path) {
  const { createCanevifServer } = await import(pathToFileURL(path).href);
  return async (dbPath, options) => {
    const app = createCanevifServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: 'http://127.0.0.1:' + app.server.address().port, close: app.close };
  };
}

test('negotiated titles use an independent authoring version and leave outline rank and scene intact', async t => {
  const f = await fixture(t);
  const [first, second] = f.outline.steps;
  const open = await result(f.read(f.viewer, titles), 200);
  assert.deepEqual(open, { outline: { ...f.outline, titlesSupported: true } });
  await result(f.read(f.outsider, titles), 404);
  await result(f.rename(f.editor, first, 'Ancien client', null, f.outline, {}), 400, 'invalid_request');
  await result(f.rename(f.viewer, first, 'Lecteur', null, f.outline), 403);
  await result(f.rename(f.editor, first, 'Première ligne\nSeconde ligne', null, f.outline), 400);
  await result(f.rename(f.editor, first, '🟢'.repeat(81), null, f.outline), 400);

  const concurrent = ['Ouvrir <la discussion>', '🟢'.repeat(80)];
  const outcomes = await Promise.all(concurrent.map(title => f.rename(f.editor, first, title, null, f.outline)));
  assert.deepEqual(outcomes.map(item => item.status).sort(), [200, 409]);
  assert.equal(outcomes.find(item => item.status === 409).data.code, 'presentation_outline_title_changed');
  const current = outcomes.find(item => item.status === 200).data;
  const saved = current.outline.steps[0];
  assert.ok(concurrent.includes(saved.title));
  assert.match(saved.titleVersion, uuid);
  assert.deepEqual(current, { outline: { ...f.outline, titlesSupported: true, steps: [saved, second] } });
  assert.deepEqual(await result(f.read(f.viewer), 200), { outline: f.outline });
  assert.deepEqual(await result(f.read(f.viewer, titles), 200), current);
  assert.deepEqual(await result(f.rename(f.editor, first, saved.title, saved.titleVersion, f.outline), 200), current);
  await result(f.rename(f.editor, { ...first, generation: first.generation + 1 },
    'Incarnation différente', null, f.outline), 409, 'presentation_outline_object_changed');

  const { outline: moved } = await result(f.patch(f.editor, first.id, 'move', f.outline.version, { anchorId: second.id, side: 'after' }), 200);
  await result(f.rename(f.editor, first, 'Ancien ordre', saved.titleVersion, f.outline), 409, 'presentation_outline_changed');
  const { outline: cleared } = await result(f.rename(f.editor, first, '  ', saved.titleVersion, moved), 200);
  assert.deepEqual(cleared.steps[0], second);
  assert.equal(cleared.steps[1].title, null);
  assert.match(cleared.steps[1].titleVersion, uuid);
  assert.notEqual(cleared.steps[1].titleVersion, saved.titleVersion);
  assert.equal(cleared.version, moved.version);
  await result(f.rename(f.editor, first, 'Titre périmé', saved.titleVersion, moved), 409, 'presentation_outline_title_changed');
  assert.deepEqual(await f.scene(f.editor), f.editorScene);
});

test('the previous binary reorders titles and instructions without reviving removed metadata', {
  skip: previous ? false : 'Set CANEVIF_OUTLINE_TITLES_PREVIOUS_SERVER to the exact predecessor server/index.mjs.',
}, async t => {
  const f = await fixture(t);
  const [first, second] = f.outline.steps;
  const kept = await result(f.rename(f.editor, first, 'Ouvrir le travail', null, f.outline), 200);
  await result(f.rename(f.editor, second, 'Ancien titre à retirer', null, f.outline), 200);
  const before = await result(f.setInstructions(first, 'Poser une question.', f.outline), 200);
  await result(f.setInstructions(second, 'Ancienne consigne à retirer.', f.outline), 200);

  await f.restart(await serverFrom(previous));
  assert.deepEqual(await result(f.read(f.viewer, titles), 200), { outline: f.outline });
  const { outline: moved } = await result(f.patch(f.editor, first.id, 'move', f.outline.version,
    { anchorId: second.id, side: 'after' }), 200);
  assert.deepEqual(moved.steps, [second, first]);
  assert.deepEqual((await result(f.readInstructions(first), 200)).instruction, before.instruction);
  const { outline: removed } = await result(f.patch(f.editor, second.id, 'remove', moved.version), 200);
  const { outline: repinned } = await result(f.patch(f.editor, second.id, 'add', removed.version), 200);
  assert.deepEqual(repinned.steps, [first, second]);

  await f.restart();
  const { outline: returned } = await result(f.read(f.viewer, { ...titles, ...instructions }), 200);
  assert.equal(returned.version, repinned.version);
  assert.deepEqual(returned.steps, [{ ...kept.outline.steps[0], instructionPreview: before.instruction.text }, second]);
  assert.deepEqual((await result(f.readInstructions(second), 200)).instruction, { text: null, version: null });
  assert.deepEqual(await f.scene(f.editor), f.editorScene);
});
