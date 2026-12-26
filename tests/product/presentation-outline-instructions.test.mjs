import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, designate, request, startServer, temporaryDatabase } from './support.mjs';

const previous = process.env.CANEVIF_OUTLINE_INSTRUCTIONS_PREVIOUS_SERVER;
const previousParagraphs = process.env.CANEVIF_OUTLINE_PARAGRAPHS_PREVIOUS_SERVER;
const previousFrames = process.env.CANEVIF_OUTLINE_FRAMES_PREVIOUS_SERVER;
const negotiated = { 'X-Canevif-Outline-Instructions': '1' };
const mixed = { 'X-Canevif-Outline-Paragraphs': '1' };
const frameHeader = { 'X-Canevif-Outline-Frames': '1' };
const allKinds = { ...mixed, ...frameHeader, ...negotiated, 'X-Canevif-Outline-Titles': '1' };

async function status(promise, expected, code) {
  const result = await promise;
  assert.equal(result.status, expected, result.data?.message ?? result.data?.code);
  if (code) assert.equal(result.data?.code, code);
  return result.data;
}

async function fixture(t, withParagraph = false, extraObjects = [], gridAreas = []) {
  const database = await temporaryDatabase();
  const options = { staticDir: null, secureCookies: false, authRateLimit: false };
  let app = await startServer(database.path, options);
  t.after(async () => { try { await app?.close(); } finally { await database.close(); } });
  const [owner, editor, viewer, outsider] = await Promise.all(['Lou Origine', 'Jo Édition', 'Ari Lecture', 'Robin Extérieur']
    .map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, headers = {}) => request(app.url, path, {
    cookie: actor?.cookie, method, body, headers: { ...(actor && { 'X-Canevif-Account': actor.id }), ...headers },
  });
  const notes = ['Imaginer', 'Décider'].map((text, index) => ({
    id: randomUUID(), type: 'sticky', text, x: index * 190, y: 30, w: 158, h: 110,
  }));
  const paragraph = withParagraph ? { id: randomUUID(), type: 'text', text: 'Préparer le compte rendu', x: -210, y: 0, w: 190, h: 90 } : undefined;
  const hidden = withParagraph ? { ...paragraph, id: randomUUID(), text: 'Hors du Plan', opacity: 0 } : undefined;
  const objects = [...notes, ...(paragraph ? [paragraph, hidden] : []), ...extraObjects];
  const { board } = await status(call(owner, '/api/boards/import', 'POST', {
    name: 'Consignes de recette', ...(gridAreas.length
      ? { format: 'canevif-board', version: 3, scene: { objects, gridAreas, textFormats: [] } } : { objects }),
  }), 201);
  const path = '/api/boards/' + board.id;
  await Promise.all([[editor, 'editor'], [viewer, 'viewer']].map(([actor, role]) =>
    status(call(owner, path + '/share', 'POST', { email: actor.email, role }), 200)));
  await designate(app.url, board.id, owner, editor);

  const outlinePath = path + '/presentation-outline';
  const instructionPath = outlinePath + '/instructions';
  const scene = actor => status(call(actor, path), 200);
  const readOutline = (actor = owner, headers) => call(actor, outlinePath, 'GET', undefined, headers);
  const read = (actor, step, headers) => call(actor, instructionPath + '?' + new URLSearchParams({
    objectId: step.id, generation: step.generation,
  }), 'GET', undefined, headers);
  const change = (actor, body, headers) => call(actor, instructionPath, 'PATCH', body, headers);
  const outlineCommand = (actor, boardScene, manifest, action, id, fields = {}, headers) => call(actor, outlinePath, 'PATCH', {
    action, objectId: id, observedRevision: boardScene.revision,
    expectedVersion: manifest.version, draftScope: boardScene.draftScope, ...fields,
  }, headers);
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
  async function applyOperation(operation) {
    const socket = connectBoard(app.url, board.id, owner.cookie, [['account', owner.id]]);
    try {
      await socket.open;
      const { draftScope } = await socket.next(message => message.type === 'snapshot');
      const op = { id: randomUUID(), ...operation };
      socket.send({ type: 'op', op, draftScope });
      const result = await socket.next(message => message.op?.id === op.id || message.opId === op.id);
      assert.equal(result.type, 'op');
      return result;
    } finally { await socket.close(); }
  }
  const updateObject = (objectId, patch) => applyOperation({ kind: 'update', objectId, patch });
  return { owner, editor, viewer, outsider, outline, editorScene, paragraph, hidden, call, scene, outlineCommand, readOutline, read,
    change, instruction, restart, updateObject, applyOperation, path, dbPath: database.path, boardId: board.id };
}

async function oldServer(path) {
  const { createCanevifServer } = await import(pathToFileURL(path).href);
  return async (dbPath, options) => {
    const app = createCanevifServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: 'http://127.0.0.1:' + app.server.address().port, close: app.close };
  };
}

test('speaker instructions have independent concurrent versions and only the authorized opt-in preview', async t => {
  const f = await fixture(t);
  const [first, second] = f.outline.steps;
  const empty = { instruction: { text: null, version: null }, outlineVersion: f.outline.version };
  assert.deepEqual(await status(f.read(f.viewer, first), 200), empty);
  await status(f.read(null, first), 401);
  await status(f.read(f.outsider, first), 404);
  await status(f.read(f.viewer, first, { 'X-Canevif-Account': f.owner.id }), 403);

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
  skip: previous ? false : 'Set CANEVIF_OUTLINE_INSTRUCTIONS_PREVIOUS_SERVER to the exact predecessor server/index.mjs.',
}, async t => {
  const f = await fixture(t);
  const [first, second] = f.outline.steps;
  const kept = await status(f.change(f.editor, f.instruction(first, 'Garder cette consigne.')), 200);
  await status(f.change(f.editor, f.instruction(second, 'Retirer cette consigne.')), 200);

  await f.restart(await oldServer(previous));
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

test('a mixed outline exposes only native visible paragraphs and a legacy client preserves their rank and instructions', async t => {
  const f = await fixture(t, true);
  const { editor, viewer, editorScene, paragraph, hidden } = f;
  const [first, second] = f.outline.steps;
  const { outline: initial } = await status(f.readOutline(viewer, mixed), 200);
  assert.deepEqual(initial, { ...f.outline, paragraphsSupported: true });
  const add = (actor, note, kind) => f.outlineCommand(actor, editorScene, initial, 'add', note.id, { kind }, mixed);
  await status(add(viewer, paragraph, 'text'), 403);
  await status(add(editor, hidden, 'text'), 409, 'presentation_outline_object_changed');
  await status(add(editor, paragraph, 'sticky'), 409, 'presentation_outline_object_changed');
  await status(f.outlineCommand(editor, editorScene, f.outline, 'add', paragraph.id), 409, 'presentation_outline_object_changed');

  const { outline: added } = await status(add(editor, paragraph, 'text'), 200);
  const step = added.steps.at(-1);
  assert.deepEqual(step, { id: paragraph.id, generation: -2, kind: 'text' });
  const { outline: arranged } = await status(f.outlineCommand(editor, editorScene, added, 'move', step.id,
    { anchorId: second.id, side: 'before' }, mixed), 200);
  assert.deepEqual(arranged.steps, [first, step, second]);
  const saved = await status(f.change(editor, f.instruction(step, 'Préparer les décisions.', null, arranged), mixed), 200);
  await status(f.read(viewer, step), 409, 'presentation_outline_object_changed');
  await status(f.read(f.outsider, step, mixed), 404);
  assert.deepEqual(await status(f.read(viewer, step, mixed), 200), saved);
  assert.deepEqual(await status(f.readOutline(viewer), 200), { outline: f.outline });

  const keptOrder = await status(f.outlineCommand(editor, editorScene, f.outline, 'move', first.id,
    { anchorId: second.id, side: 'before' }), 200);
  assert.deepEqual(keptOrder, { outline: f.outline });
  assert.deepEqual((await status(f.readOutline(viewer, mixed), 200)).outline.steps, [first, step, second]);
  const { outline: legacyMove } = await status(f.outlineCommand(editor, editorScene, f.outline, 'move', second.id,
    { anchorId: first.id, side: 'before' }), 200);
  assert.deepEqual(legacyMove.steps, [second, first]);
  assert.deepEqual((await status(f.readOutline(viewer, mixed), 200)).outline.steps, [second, first, step]);
  assert.deepEqual(await f.scene(editor), editorScene);

  await f.updateObject(paragraph.id, { opacity: 0 });
  await status(f.read(viewer, step, mixed), 409, 'presentation_outline_object_changed');
  const { outline: masked } = await status(f.readOutline(viewer, { ...mixed, ...negotiated }), 200);
  assert.deepEqual(masked.steps, [second, first]);
  const whileHidden = await f.scene(editor);
  const { outline: movedWhileHidden } = await status(f.outlineCommand(editor, whileHidden, masked, 'move', first.id,
    { anchorId: second.id, side: 'before' }, mixed), 200);
  assert.deepEqual(movedWhileHidden.steps, [first, second]);
  const { outline: legacyWhileHidden } = await status(f.readOutline(viewer), 200);
  await status(f.outlineCommand(editor, whileHidden, legacyWhileHidden, 'move', second.id, { anchorId: first.id, side: 'before' }), 200);
  await f.updateObject(paragraph.id, { opacity: 1 });
  const { outline: restored } = await status(f.readOutline(viewer, { ...mixed, ...negotiated }), 200);
  assert.deepEqual(restored.steps, [second, first, { ...step, instructionPreview: saved.instruction.text }]);
  assert.deepEqual((await status(f.read(viewer, step, mixed), 200)).instruction, saved.instruction);

  const deletion = await f.applyOperation({ kind: 'delete', objectId: paragraph.id });
  await status(f.read(viewer, step, mixed), 409, 'presentation_outline_object_changed');
  const { draftScope } = await f.scene(f.owner);
  await status(f.call(f.owner, `${f.path}/history/${deletion.revision}`, 'POST', { draftScope, operationId: randomUUID() }), 200);
  const { outline: afterRecovery } = await status(f.readOutline(viewer, mixed), 200);
  assert.deepEqual(afterRecovery.steps, [second, first]);
  const { outline: repinned } = await status(f.outlineCommand(editor, await f.scene(editor), afterRecovery, 'add', paragraph.id,
    { kind: 'text' }, mixed), 200);
  const fresh = repinned.steps.at(-1);
  assert.ok(fresh.generation > step.generation);
  assert.deepEqual((await status(f.read(viewer, fresh, mixed), 200)).instruction, { text: null, version: null });
});

test('historical server can edit the scene while an atomic database guard protects the mixed outline on rollback', {
  skip: previousParagraphs ? false : 'Set CANEVIF_OUTLINE_PARAGRAPHS_PREVIOUS_SERVER to the 8e84a1b server/index.mjs.',
}, async t => {
  const f = await fixture(t, true);
  const { editor, viewer, owner, editorScene, paragraph } = f;
  const [first, second] = f.outline.steps;
  const { outline: added } = await status(f.outlineCommand(editor, editorScene, f.outline, 'add', paragraph.id, { kind: 'text' }, mixed), 200);
  const step = added.steps.at(-1);
  const { outline: ordered } = await status(f.outlineCommand(editor, editorScene, added, 'move', step.id,
    { anchorId: first.id, side: 'before' }, mixed), 200);
  const saved = await status(f.change(editor, f.instruction(step, 'Consigne intacte après retour.', null, ordered), mixed), 200);

  await f.restart(await oldServer(previousParagraphs));
  assert.deepEqual(await status(f.readOutline(viewer, mixed), 200), { outline: f.outline });
  await status(f.outlineCommand(editor, editorScene, f.outline, 'move', first.id, { anchorId: second.id, side: 'after' }), 500);
  await f.updateObject(paragraph.id, { text: 'Paragraphe édité sous le binaire précédent' });
  const sticky = { id: randomUUID(), type: 'sticky', text: 'Post-it seul', x: 0, y: 0, w: 158, h: 110 };
  const { board: historicalBoard } = await status(f.call(owner, '/api/boards/import', 'POST', { name: 'Plan historique', objects: [sticky] }), 201);
  const legacyPath = `/api/boards/${historicalBoard.id}`;
  const legacyScene = await status(f.call(owner, legacyPath), 200);
  const { outline: legacyOutline } = await status(f.call(owner, `${legacyPath}/presentation-outline`), 200);
  await status(f.call(owner, `${legacyPath}/presentation-outline`, 'PATCH', { action: 'add', objectId: sticky.id,
    draftScope: legacyScene.draftScope, observedRevision: legacyScene.revision, expectedVersion: legacyOutline.version }), 200);
  assert.deepEqual((await status(f.readOutline(viewer), 200)).outline.steps, [first, second]);

  await f.restart();
  assert.deepEqual((await status(f.readOutline(viewer, mixed), 200)).outline.steps, [step, first, second]);
  assert.deepEqual(await status(f.read(viewer, step, mixed), 200), saved);
  const after = await f.scene(editor);
  assert.equal(after.revision, editorScene.revision + 1);
  assert.equal(after.objects.find(item => item.id === paragraph.id).text, 'Paragraphe édité sous le binaire précédent');
});

const area = { id: 'area', type: 'frame', text: 'Étape', x: -610, y: 30, w: 340, h: 230 };

test('only negotiated free root frames are pinned, versioned and annotated without affecting the scene or sequence', async t => {
  const nested = { ...area, id: 'nested', frameParentId: area.id };
  const hidden = { ...area, id: 'hidden', opacity: 0 };
  const zeroWidth = { ...area, id: 'zero-width', w: 0, frameTitleHidden: true };
  const zeroHeight = { ...area, id: 'zero-height', h: 0 };
  const grid = { ...area, id: 'grid', h: 80 };
  const prototype = { ...area, id: 'hotspot', type: 'sticky', prototypeTargetId: area.id };
  const f = await fixture(t, true, [area, nested, hidden, zeroWidth, zeroHeight, grid, prototype], [{ objectId: grid.id, noteIds: [] }]);
  const { editor, viewer, editorScene } = f;
  const sequence = () => status(f.call(viewer, f.path + '/presentation-sequence'), 200);
  const before = await sequence();
  const read = async headers => (await status(f.readOutline(viewer, headers), 200)).outline;
  const initial = await read(allKinds);
  assert.deepEqual(initial, { ...f.outline, paragraphsSupported: true, framesSupported: true,
    titlesSupported: true, instructionsSupported: true });
  const add = (object, headers = allKinds, actor = editor) =>
    f.outlineCommand(actor, editorScene, initial, 'add', object.id, { kind: object.type }, headers);
  for (const headers of [frameHeader, { ...mixed, 'X-Canevif-Outline-Frames': '0' }]) {
    await status(f.readOutline(viewer, headers), 400);
    await status(add(area, headers), 400);
  }
  await status(add(area, mixed), 400);
  await status(add(area, allKinds, viewer), 403);
  for (const object of [nested, hidden, zeroWidth, zeroHeight, grid, prototype, { ...area, type: 'sticky' }]) {
    await status(add(object), 409, 'presentation_outline_object_changed');
  }
  const { outline: pinned } = await status(add(area), 200);
  const step = pinned.steps.at(-1);
  assert.deepEqual(step, { id: area.id, generation: step.generation, kind: 'frame' });
  assert.ok(Number.isSafeInteger(step.generation));
  assert.notEqual(pinned.version, initial.version);
  assert.deepEqual(await read(mixed), { ...f.outline, paragraphsSupported: true });
  const change = (manifest, action, fields, headers = allKinds, actor = editor) =>
    f.outlineCommand(actor, editorScene, manifest, action, area.id, fields, headers);
  assert.deepEqual(await status(change(pinned, 'add', { kind: 'frame' }), 200), { outline: pinned });
  const title = { generation: step.generation, expectedTitleVersion: null, text: 'Accueil' };
  const legacy = { ...mixed, ...negotiated, 'X-Canevif-Outline-Titles': '1' };
  await status(change(initial, 'rename', title, legacy), 409, 'presentation_outline_object_changed');
  await status(change(initial, 'remove', {}, mixed), 409, 'presentation_outline_object_changed');
  await status(change(pinned, 'rename', title, allKinds, viewer), 403);
  await status(change(pinned, 'rename', title), 200);
  await status(change(pinned, 'rename', title), 409, 'presentation_outline_title_changed');
  const input = f.instruction(step, 'Consigne de zone', null, pinned);
  await status(f.change(editor, { ...input, expectedOutlineVersion: initial.version }, mixed), 409, 'presentation_outline_object_changed');
  await status(f.change(viewer, input, allKinds), 403);
  await status(f.change(editor, input, frameHeader), 400);
  const saved = await status(f.change(editor, input, allKinds), 200);
  await status(f.read(viewer, step, frameHeader), 400);
  await status(f.read(viewer, step, mixed), 409, 'presentation_outline_object_changed');
  await status(f.read(f.outsider, step, allKinds), 404);
  assert.deepEqual(await status(f.read(viewer, step, allKinds), 200), saved);
  const annotated = (await read(allKinds)).steps.at(-1);
  assert.equal(annotated.title, title.text);
  assert.equal(annotated.instructionPreview, input.text);
  assert.deepEqual((await read(legacy)).steps, f.outline.steps);
  const [first, second] = f.outline.steps;
  const raced = await Promise.all([first, second].map(anchor => change(pinned, 'move', { anchorId: anchor.id, side: 'before' })));
  assert.deepEqual(raced.map(r => r.status).sort(), [200, 409]);
  assert.equal(raced.find(r => r.status === 409).data.code, 'presentation_outline_changed');
  const moved = raced.find(r => r.status === 200).data.outline;
  assert.ok(moved.steps.findIndex(s => s.id === area.id) < 2);
  assert.deepEqual(await read(allKinds), moved);
  await status(f.change(editor, input, allKinds), 409, 'presentation_outline_changed');
  const { outline: removed } = await status(change(moved, 'remove', {}), 200);
  assert.deepEqual(removed, initial);
  assert.deepEqual((await status(add(area), 200)).outline, pinned);
  assert.deepEqual(await f.scene(editor), editorScene);
  assert.deepEqual(await sequence(), before);
});

test('older projections preserve temporarily hidden pins, their titles and instructions, but never revive a deleted frame', async t => {
  const f = await fixture(t, true, [area]);
  const { editor, viewer, editorScene, paragraph } = f;
  const [first, second] = f.outline.steps;
  const read = async headers => (await status(f.readOutline(viewer, headers), 200)).outline;
  const add = (object, manifest, scene = editorScene) =>
    f.outlineCommand(editor, scene, manifest, 'add', object.id, { kind: object.type }, allKinds);
  const { outline: mixedPlan } = await status(add(paragraph, f.outline), 200);
  const { outline: pinned } = await status(add(area, mixedPlan), 200);
  const step = pinned.steps.at(-1);
  const saved = await status(f.change(editor, f.instruction(step, 'À lire', null, pinned), allKinds), 200);
  const { outline: annotated } = await status(f.outlineCommand(editor, editorScene, pinned, 'rename', area.id,
    { generation: step.generation, expectedTitleVersion: null, text: 'Ensemble' }, allKinds), 200);
  const frame = annotated.steps.at(-1);
  const legacy = await read(mixed);
  await status(f.outlineCommand(editor, editorScene, legacy, 'move', first.id, { anchorId: step.id, side: 'after' }, mixed),
    409, 'presentation_outline_object_changed');
  await status(f.outlineCommand(editor, editorScene, legacy, 'move', second.id, { anchorId: first.id, side: 'before' }, mixed), 200);
  assert.deepEqual((await read(allKinds)).steps, [second, first, mixedPlan.steps.at(-1), frame]);
  for (const object of [area, paragraph, first]) await f.updateObject(object.id, { opacity: 0 });
  await status(f.read(viewer, step, allKinds), 409, 'presentation_outline_object_changed');
  const masked = await read(allKinds);
  assert.deepEqual(masked.steps, [second]);
  const now = await f.scene(editor);
  await status(f.outlineCommand(editor, now, masked, 'remove', second.id), 200);
  assert.deepEqual((await read(allKinds)).steps, []);
  for (const object of [area, paragraph, first]) await f.updateObject(object.id, { opacity: 1 });
  await f.restart();
  assert.deepEqual((await read(allKinds)).steps, [first, mixedPlan.steps.at(-1), frame]);
  assert.deepEqual((await status(f.read(viewer, step, allKinds), 200)).instruction, saved.instruction);
  const deletion = await f.applyOperation({ kind: 'delete', objectId: area.id });
  const { draftScope } = await f.scene(f.owner);
  await status(f.call(f.owner, f.path + '/history/' + deletion.revision, 'POST', { draftScope, operationId: randomUUID() }), 200);
  const recovered = await read(allKinds);
  assert.deepEqual(recovered.steps, [first, mixedPlan.steps.at(-1)]);
  await status(f.read(viewer, step, allKinds), 409, 'presentation_outline_object_changed');
  await status(add(area, recovered, now), 409, 'presentation_outline_object_changed');
  const { outline: fresh } = await status(add(area, recovered, await f.scene(editor)), 200);
  const repinned = fresh.steps.at(-1);
  assert.deepEqual(repinned, { id: area.id, generation: repinned.generation, kind: 'frame' });
  assert.ok(repinned.generation > step.generation);
  assert.deepEqual((await status(f.read(viewer, repinned, allKinds), 200)).instruction, { text: null, version: null });
});

// Une version antérieure écrivait aussi « INSERT OR REPLACE » : PostgreSQL n’a pas cette forme, et ces versions ne l’ouvrent pas.
for (const [title, replacing] of [
  ['the frame guard survives restart and refuses a rollback writer holding only the paragraph permit', []],
  ['the frame guard also refuses the INSERT OR REPLACE of an older SQLite release', ["INSERT OR REPLACE INTO board_presentation_outlines (board_id, steps) VALUES (?, '[]')"]],
]) test(title, async t => {
  const f = await fixture(t, false, [area]);
  const { outline } = await status(f.outlineCommand(f.editor, f.editorScene, f.outline, 'add', area.id, { kind: 'frame' }, allKinds), 200);
  const step = outline.steps.at(-1);
  const saved = await status(f.change(f.editor, f.instruction(step, 'Préserver', null, outline), allKinds), 200);
  await f.restart();
  const db = new DatabaseSync(f.dbPath);
  try {
    const permit = db.prepare('INSERT INTO board_presentation_outline_frame_writes (board_id) VALUES (?)');
    assert.throws(() => permit.run(f.boardId), /FOREIGN KEY/);
    db.exec('BEGIN IMMEDIATE');
    db.prepare('INSERT INTO board_presentation_outline_paragraph_writes (board_id) VALUES (?)').run(f.boardId);
    for (const sql of [
      "UPDATE board_presentation_outlines SET steps = '[]' WHERE board_id = ?",
      'DELETE FROM board_presentation_outlines WHERE board_id = ?',
      "INSERT INTO board_presentation_outlines (board_id, steps) VALUES (?, '[]') ON CONFLICT(board_id) DO UPDATE SET steps = excluded.steps",
      ...replacing,
    ]) {
      assert.throws(() => db.prepare(sql).run(f.boardId), /presentation_outline_frame_client_required/);
    }
    db.exec('ROLLBACK');
    assert.equal(db.prepare('SELECT count(*) AS total FROM board_presentation_outline_frame_writes').get().total, 0);
  } finally { db.close(); }
  assert.deepEqual(await status(f.read(f.viewer, step, allKinds), 200), saved);
  const expected = { ...outline, steps: [...f.outline.steps, { ...step, instructionPreview: saved.instruction.text }] };
  assert.deepEqual((await status(f.readOutline(f.viewer, allKinds), 200)).outline, expected);
});

test('rolling back to the paragraph server cannot overwrite a frame pin or its metadata', {
  skip: previousFrames ? false : 'Set CANEVIF_OUTLINE_FRAMES_PREVIOUS_SERVER to the 25bd757 server/index.mjs.',
}, async t => {
  const f = await fixture(t, false, [area]);
  const { editor, viewer, editorScene } = f;
  const { outline } = await status(f.outlineCommand(editor, editorScene, f.outline, 'add', area.id, { kind: 'frame' }, allKinds), 200);
  const step = outline.steps.at(-1);
  const saved = await status(f.change(editor, f.instruction(step, 'Consigne à conserver', null, outline), allKinds), 200);
  const named = await status(f.outlineCommand(editor, editorScene, outline, 'rename', area.id,
    { generation: step.generation, expectedTitleVersion: null, text: 'Préparer' }, allKinds), 200);
  await f.restart(await oldServer(previousFrames));
  const [first, second] = f.outline.steps;
  assert.deepEqual((await status(f.readOutline(viewer, mixed), 200)).outline, { ...f.outline, paragraphsSupported: true });
  await status(f.outlineCommand(editor, editorScene, f.outline, 'move', first.id, { anchorId: second.id, side: 'after' }, mixed), 500);
  await f.updateObject(area.id, { text: 'Nouvelle zone' });
  await f.restart();
  assert.deepEqual(await status(f.readOutline(viewer, allKinds), 200), named);
  assert.deepEqual(await status(f.read(viewer, step, allKinds), 200), saved);
  assert.equal((await f.scene(editor)).objects.find(item => item.id === area.id).text, 'Nouvelle zone');
});

test('la mise en forme d’une consigne suit sa version, survit au plan et reste facultative', async t => {
  const f = await fixture(t);
  const [first, second] = f.outline.steps;
  const marked = { 'X-Canevif-Outline-Marks': '1' };
  const text = '• Lire la question\n• Répondre seul\n1. Voter';
  const marks = [[2, 6, 1], [20, 28, 6]];
  assert.deepEqual((await status(f.read(f.viewer, first, marked), 200)).instruction, { text: null, version: null, marks: [] });
  const saved = await status(f.change(f.editor, { ...f.instruction(first, text), marks }), 200);
  assert.deepEqual(saved, { instruction: { text, version: saved.instruction.version, marks }, outlineVersion: f.outline.version });
  assert.deepEqual((await status(f.read(f.viewer, first, marked), 200)).instruction, saved.instruction);
  // Une page plus ancienne ne reçoit que le texte, listes comprises, et le plan reste le même.
  assert.deepEqual((await status(f.read(f.viewer, first), 200)).instruction, { text, version: saved.instruction.version });
  assert.deepEqual((await status(f.readOutline(f.viewer), 200)).outline, f.outline);

  const { version } = saved.instruction;
  for (const wrong of ['x', [[0, 0, 1]], [[3, 2, 1]], [[0, 301, 1]], [[0, 2, 8]], [[0, 2, 0]], [[0, 5, 1], [4, 6, 2]], [[0, 1.5, 1]], [[0, 1]], [null],
    Array.from({ length: 201 }, (_, index) => [index, index + 1, 1])]) {
    await status(f.change(f.editor, { ...f.instruction(first, 'A'.repeat(300), version), marks: wrong }), 400);
  }
  await status(f.change(f.editor, { ...f.instruction(first, ' décalé', version), marks }), 400);
  await status(f.change(f.viewer, { ...f.instruction(first, text, version), marks: [] }), 403);
  await status(f.read(f.viewer, first, { 'X-Canevif-Outline-Marks': '2' }), 400);

  // Déplacer une étape, en habiller une autre ou redémarrer ne touche pas à celle-ci.
  const { outline } = await status(f.outlineCommand(f.editor, f.editorScene, f.outline, 'move', first.id, { anchorId: second.id, side: 'after' }), 200);
  await status(f.change(f.editor, { ...f.instruction(second, 'Autre étape', null, outline), marks: [[0, 5, 2]] }), 200);
  await f.restart();
  assert.deepEqual((await status(f.read(f.viewer, first, marked), 200)).instruction, saved.instruction);

  // Le même texte sans gras est une nouvelle version ; le renvoyer tel quel n’en est pas une.
  const again = { ...f.instruction(first, text, version, outline), marks };
  assert.equal((await status(f.change(f.editor, again), 200)).instruction.version, version);
  const plain = await status(f.change(f.editor, { ...again, marks: [] }), 200);
  assert.notEqual(plain.instruction.version, version);
  await status(f.change(f.editor, again), 409, 'presentation_outline_instruction_changed');

  // Un texte réécrit par une page plus ancienne ne garde pas des passages qui ne lui vont plus.
  const bold = await status(f.change(f.editor, { ...again, expectedVersion: plain.instruction.version }), 200);
  const legacy = await status(f.change(f.editor, f.instruction(first, 'Tout autre texte', bold.instruction.version, outline)), 200);
  assert.deepEqual((await status(f.read(f.viewer, first, marked), 200)).instruction, { ...legacy.instruction, marks: [] });
  const cleared = await status(f.change(f.editor, { ...f.instruction(first, null, legacy.instruction.version, outline), marks: [] }), 200);
  assert.equal(cleared.instruction.text, null);

  // La page qui vide le champ envoie un texte vide.
  const back = await status(f.change(f.editor, { ...f.instruction(first, text, cleared.instruction.version, outline), marks }), 200);
  await status(f.change(f.editor, { ...f.instruction(first, '', back.instruction.version, outline), marks: [[0, 1, 1]] }), 400);
  const emptied = await status(f.change(f.editor, { ...f.instruction(first, '', back.instruction.version, outline), marks: [] }), 200);
  assert.equal(emptied.instruction.text, null);
});
