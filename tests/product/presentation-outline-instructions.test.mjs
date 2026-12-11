import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const previous = process.env.MONAPP_OUTLINE_INSTRUCTIONS_PREVIOUS_SERVER;
const negotiated = { 'X-MonApp-Outline-Instructions': '1' };

async function status(promise, expected, code) {
  const result = await promise;
  assert.equal(result.status, expected, result.data?.message ?? result.data?.code);
  if (code) assert.equal(result.data?.code, code);
  return result.data;
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const options = { staticDir: null, secureCookies: false, authRateLimit: false };
  let app = await startServer(database.path, options);
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  const [owner, editor, viewer, outsider] = await Promise.all(['Lou Origine', 'Jo Édition', 'Ari Lecture', 'Robin Extérieur']
    .map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, headers = {}) => request(app.url, path, {
    cookie: actor?.cookie, method, body, headers: { ...(actor && { 'X-MonApp-Account': actor.id }), ...headers },
  });
  const notes = ['Imaginer', 'Décider'].map((text, index) => ({
    id: randomUUID(), type: 'sticky', text, x: index * 190, y: 30, w: 158, h: 110,
  }));
  const { board } = await status(call(owner, '/api/boards/import', 'POST', { name: 'Consignes de recette', objects: notes }), 201);
  const path = '/api/boards/' + board.id;
  await Promise.all([[editor, 'editor'], [viewer, 'viewer']].map(([actor, role]) =>
    status(call(owner, path + '/share', 'POST', { email: actor.email, role }), 200)));

  const outlinePath = path + '/presentation-outline';
  const instructionPath = outlinePath + '/instructions';
  const scene = actor => status(call(actor, path), 200);
  const readOutline = (actor = owner, headers) => call(actor, outlinePath, 'GET', undefined, headers);
  const read = (actor, step, headers) => call(actor, instructionPath + '?' + new URLSearchParams({
    objectId: step.id, generation: step.generation,
  }), 'GET', undefined, headers);
  const change = (actor, body) => call(actor, instructionPath, 'PATCH', body);
  const outlineCommand = (actor, boardScene, manifest, action, id, fields = {}) => call(actor, outlinePath, 'PATCH', {
    action, objectId: id, observedRevision: boardScene.revision,
    expectedVersion: manifest.version, draftScope: boardScene.draftScope, ...fields,
  });
  const editorScene = await scene(editor);
  let { outline } = await status(readOutline(editor), 200);
  for (const note of notes) {
    ({ outline } = await status(outlineCommand(editor, editorScene, outline, 'add', note.id), 200));
  }
  const instruction = (step, text, expectedVersion = null, manifest = outline) => ({
    objectId: step.id, generation: step.generation, text, expectedVersion, expectedOutlineVersion: manifest.version,
    observedRevision: editorScene.revision, draftScope: editorScene.draftScope,
  });

  async function restart(factory = startServer) {
    const current = app;
    app = undefined;
    await current.close();
    app = await factory(database.path, options);
  }
  return { owner, editor, viewer, outsider, outline, editorScene, call, scene, outlineCommand, readOutline, read, change, instruction, restart };
}

test('speaker instructions have independent concurrent versions and only the authorized opt-in preview', async t => {
  const f = await fixture(t);
  const [first, second] = f.outline.steps;
  const empty = { instruction: { text: null, version: null }, outlineVersion: f.outline.version };
  assert.deepEqual(await status(f.read(f.viewer, first), 200), empty);
  await status(f.read(null, first), 401);
  await status(f.read(f.outsider, first), 404);
  await status(f.read(f.viewer, first, { 'X-MonApp-Account': f.owner.id }), 403);

  const firstText = '🟢'.repeat(160) + ' À présenter après la synthèse.';
  const secondText = 'Présenter la décision <ensemble>.\nPuis passer à la suite.';
  await status(f.change(f.viewer, f.instruction(first, firstText)), 403);
  await status(f.change(f.editor, f.instruction(first, 'A'.repeat(2001))), 400);
  const outcomes = await Promise.all([firstText, secondText].map(text => f.change(f.editor, f.instruction(first, text))));
  assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 409]);
  assert.equal(outcomes.find(result => result.status === 409).data.code, 'presentation_outline_instruction_changed');
  const saved = outcomes.find(result => result.status === 200).data;
  assert.ok([firstText, secondText].includes(saved.instruction.text));
  assert.match(saved.instruction.version, /^[0-9a-f-]{36}$/u);
  assert.equal(saved.outlineVersion, f.outline.version);
  assert.deepEqual(await status(f.read(f.viewer, first), 200), saved);

  const normalized = await status(f.change(f.editor, f.instruction(first, '  ' + firstText + '\r\n', saved.instruction.version)), 200);
  assert.equal(normalized.instruction.text, firstText);
  assert.equal(normalized.outlineVersion, f.outline.version);
  assert.deepEqual(await status(f.change(f.editor, f.instruction(first, firstText, normalized.instruction.version)), 200), normalized);
  assert.deepEqual(await status(f.readOutline(f.viewer), 200), { outline: f.outline });
  const preview = await status(f.readOutline(f.viewer, negotiated), 200);
  assert.deepEqual(preview, { outline: { ...f.outline, instructionsSupported: true,
    steps: [{ ...first, instructionPreview: '🟢'.repeat(160) }, second],
  } });

  const moved = await status(f.outlineCommand(f.editor, f.editorScene, f.outline, 'move', first.id,
    { anchorId: second.id, side: 'after' }), 200);
  await status(f.change(f.editor, f.instruction(first, 'Manifeste périmé', normalized.instruction.version)), 409, 'presentation_outline_changed');
  await status(f.change(f.editor, f.instruction({ ...first, generation: first.generation + 1 },
    'Autre incarnation', null, moved.outline)), 409, 'presentation_outline_object_changed');
  const cleared = await status(f.change(f.editor, f.instruction(first, '   ', normalized.instruction.version, moved.outline)), 200);
  assert.equal(cleared.instruction.text, null);
  assert.notEqual(cleared.instruction.version, normalized.instruction.version);
  await status(f.change(f.editor, f.instruction(first, 'Jeton périmé', normalized.instruction.version, moved.outline)),
    409, 'presentation_outline_instruction_changed');
  const { outline: visible } = await status(f.readOutline(f.viewer, negotiated), 200);
  assert.deepEqual(visible, { ...moved.outline, instructionsSupported: true });
  assert.deepEqual(await f.scene(f.editor), f.editorScene);
});

test('the previous binary can reorder pins without erasing instructions or resurrecting a removed one', {
  skip: previous ? false : 'Set MONAPP_OUTLINE_INSTRUCTIONS_PREVIOUS_SERVER to the exact predecessor server/index.mjs.',
}, async t => {
  const f = await fixture(t);
  const [first, second] = f.outline.steps;
  const kept = await status(f.change(f.editor, f.instruction(first, 'Garder cette consigne.')), 200);
  await status(f.change(f.editor, f.instruction(second, 'Retirer cette consigne.')), 200);

  const { createMonAppServer } = await import(pathToFileURL(previous).href);
  await f.restart(async (dbPath, options) => {
    const app = createMonAppServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: 'http://127.0.0.1:' + app.server.address().port, close: app.close };
  });
  await status(f.read(f.viewer, first), 404);
  assert.deepEqual(await status(f.readOutline(f.viewer, negotiated), 200), { outline: f.outline });
  const moved = await status(f.outlineCommand(f.editor, f.editorScene, f.outline, 'move', first.id,
    { anchorId: second.id, side: 'after' }), 200);
  assert.deepEqual(moved.outline.steps, [second, first]);
  const removed = await status(f.outlineCommand(f.editor, f.editorScene, moved.outline, 'remove', second.id), 200);
  const repinned = await status(f.outlineCommand(f.editor, f.editorScene, removed.outline, 'add', second.id), 200);
  assert.deepEqual(repinned.outline.steps, [first, second]);

  await f.restart();
  assert.deepEqual(await status(f.read(f.viewer, first), 200), { ...kept, outlineVersion: repinned.outline.version });
  assert.deepEqual(await status(f.read(f.viewer, second), 200), {
    instruction: { text: null, version: null }, outlineVersion: repinned.outline.version,
  });
  assert.deepEqual(await status(f.readOutline(f.viewer, negotiated), 200), {
    outline: { ...repinned.outline, instructionsSupported: true,
      steps: [{ ...first, instructionPreview: kept.instruction.text }, second] },
  });
  assert.deepEqual(await f.scene(f.editor), f.editorScene);
});
