import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const outlinePath = id => `${boardPath(id)}/presentation-outline`;
const object = (type, text, fields = {}) => ({ id: randomUUID(), type, text, x: 20, y: 30, w: 200, h: 140, ...fields });

async function status(promise, expected, code) {
  const { status, data } = await promise;
  assert.equal(status, expected, data?.code);
  if (code) assert.equal(data?.code, code);
  return data;
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const options = { staticDir: null };
  let app = await startServer(database.path, options);
  const sockets = new Set();
  async function stop() {
    await Promise.all([...sockets].map(socket => socket.close()));
    sockets.clear();
    await app.close();
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, reader, outsider] = await Promise.all(['Lou', 'Jo', 'Ari', 'Robin'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, pin = actor?.id, headers = {}) => request(app.url, path,
    { cookie: actor?.cookie, method, body, headers: { ...(pin && { 'X-MonApp-Account': pin }), ...headers } });
  const importBoard = async objects => (await status(call(owner, '/api/boards/import', 'POST',
    { name: 'Plan de présentation', objects }), 201)).board.id;
  const share = (id, actor, role) => status(call(owner, `${boardPath(id)}/share`, 'POST', { email: actor.email, role }), 200);
  const read = (id, actor = owner) => call(actor, outlinePath(id));
  const patch = (id, actor, body, headers) => call(actor, outlinePath(id), 'PATCH', body, actor.id, headers);
  const scene = (id, actor = owner) => status(call(actor, boardPath(id)), 200);
  async function open(id, actor = owner, supportsOutline = true, supportsOrder = false) {
    const features = [...(supportsOutline ? [['presentationOutline', '1']] : []),
      ...(supportsOrder ? [['presentationOutlineOrder', '1']] : [])];
    const socket = connectBoard(app.url, id, actor.cookie, [['account', actor.id], ...features]);
    sockets.add(socket);
    await socket.open;
    return { socket, snapshot: await socket.next(({ type }) => type === 'snapshot') };
  }
  async function write(client, input) {
    const op = { id: randomUUID(), ...input };
    const commit = client.socket.next(message => message.op?.id === op.id || message.opId === op.id);
    client.socket.send({ type: 'op', draftScope: client.snapshot.draftScope, op });
    const result = await commit;
    assert.equal(result.type, 'op', result.code);
    return result;
  }
  return { owner, editor, reader, outsider, call, importBoard, share, read, patch, scene, open, write,
    async restart() { await stop(); app = await startServer(database.path, options); } };
}

const frames = { 'X-MonApp-Outline-Paragraphs': '1', 'X-MonApp-Outline-Frames': '1' };

function command(outline, { draftScope, revision }, source, action = 'add') {
  return { action, objectId: source.id, observedRevision: revision, expectedVersion: outline.version, draftScope };
}

test('outline order compares its observed manifest across two sessions of the same editor', async t => {
  const f = await fixture(t);
  const credentials = { email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` };
  const registered = await f.call(null, '/api/auth/register', 'POST', { name: 'Lou Ordre', ...credentials });
  assert.equal(registered.status, 201);
  const login = await f.call(null, '/api/auth/login', 'POST', credentials);
  assert.equal(login.status, 200);
  assert.notEqual(registered.cookie, login.cookie);
  const firstSession = { ...registered.data.user, cookie: registered.cookie };
  const secondSession = { ...login.data.user, cookie: login.cookie };
  assert.equal(firstSession.id, secondSession.id);
  const [first, second, third, extra] = ['Commencer', 'Idées', 'Conclusion', 'Retour'].map(title => object('sticky', title));
  const id = await f.importBoard([first, second, third, extra]);
  await Promise.all([f.share(id, firstSession, 'editor'), f.share(id, f.reader, 'viewer')]);
  const [firstBoard, secondBoard] = await Promise.all([f.scene(id, firstSession), f.scene(id, secondSession)]);
  const [capable, observer] = await Promise.all([f.open(id, firstSession, true, true), f.open(id, f.reader)]);
  assert.equal(capable.snapshot.presentationOutlineOrder, true);
  assert.equal(observer.snapshot.presentationOutlineOrder, undefined);
  let { outline } = await status(f.read(id, firstSession), 200);
  for (const note of [first, second, third]) {
    ({ outline } = await status(f.patch(id, firstSession, command(outline, firstBoard, note)), 200));
  }
  const move = (source, anchor, side, manifest = outline, board = firstBoard) =>
    ({ ...command(manifest, board, source, 'move'), anchorId: anchor.id, side });
  const orderedIds = value => value.steps.map(({ id }) => id);
  assert.deepEqual(orderedIds(outline), [first.id, second.id, third.id]);
  await status(f.patch(id, f.reader, move(first, third, 'after')), 403);
  await status(f.patch(id, firstSession, move(first, first, 'after')), 400);
  await status(f.patch(id, firstSession, move(first, third, 'above')), 400);
  await status(f.patch(id, firstSession, move(extra, third, 'after')), 409, 'presentation_outline_object_changed');
  await status(f.patch(id, firstSession, move(first, extra, 'after')), 409, 'presentation_outline_object_changed');
  assert.deepEqual(await status(f.patch(id, firstSession, move(first, second, 'before')), 200), { outline });

  const staleBeforeAdd = move(first, third, 'after');
  ({ outline } = await status(f.patch(id, secondSession, command(outline, secondBoard, extra)), 200));
  await status(f.patch(id, firstSession, staleBeforeAdd), 409, 'presentation_outline_changed');
  const concurrent = [
    { actor: firstSession, input: move(first, second, 'after'), order: [second.id, first.id, third.id, extra.id] },
    { actor: secondSession, input: move(first, third, 'after', outline, secondBoard), order: [second.id, third.id, first.id, extra.id] },
  ];
  const outcomes = await Promise.all(concurrent.map(({ actor, input }) => f.patch(id, actor, input)));
  assert.deepEqual(outcomes.map(result => result.status).sort(), [200, 409]);
  const winner = outcomes.findIndex(result => result.status === 200);
  const accepted = outcomes[winner].data.outline;
  assert.deepEqual(orderedIds(accepted), concurrent[winner].order);
  assert.equal(outcomes[1 - winner].data.code, 'presentation_outline_changed');
  assert.deepEqual(await status(f.read(id, f.reader), 200), { outline: accepted });
  assert.deepEqual(await f.scene(id, firstSession), firstBoard);

  await f.restart();
  assert.deepEqual(await status(f.read(id, f.reader), 200), { outline: accepted });
  const staleBeforeRemove = move(first, extra, 'after', accepted, firstBoard);
  const { outline: removed } = await status(f.patch(id, secondSession, command(accepted, secondBoard, extra, 'remove')), 200);
  await status(f.patch(id, firstSession, staleBeforeRemove), 409, 'presentation_outline_changed');
  await status(f.patch(id, firstSession, move(first, extra, 'after', removed, firstBoard)), 409, 'presentation_outline_object_changed');

  const owner = await f.open(id);
  await f.write(owner, { kind: 'update', objectId: third.id, patch: { opacity: 0 } });
  await status(f.patch(id, firstSession, move(first, third, 'after', removed, firstBoard)), 409, 'presentation_outline_changed');
  const { outline: visible } = await status(f.read(id, f.reader), 200);
  assert.equal(visible.steps.some(step => step.id === third.id), false);
  await status(f.patch(id, firstSession, move(first, third, 'after', visible, firstBoard)), 409, 'presentation_outline_object_changed');
});

test('a pinned editor registers notes in their own CAS outline without changing the board or its frame sequence', async t => {
  const f = await fixture(t);
  const firstFrame = object('frame', 'Premier cadre', { x: 430, w: 420, h: 320 });
  const secondFrame = object('frame', 'Second cadre', { x: 930, w: 420, h: 320 });
  const first = object('sticky', 'Idée préparée', { linkUrl: 'https://example.test/plan', color: '#b7e5cd' });
  const second = object('sticky', 'Conclusion', { x: 270 });
  const nested = object('sticky', 'Dans le cadre', { x: 520, frameParentId: firstFrame.id });
  const grouped = object('sticky', 'Membre d’un groupe', { x: -490, groupId: randomUUID() });
  const concealed = object('sticky', 'Transparente', { x: -720, opacity: 0 });
  const paragraph = object('text', 'Paragraphe libre', { x: -250 });
  const id = await f.importBoard([firstFrame, secondFrame, first, second, nested, grouped, concealed, paragraph]);
  const origin = object('sticky', 'Origine liée');
  const sourceBoardId = await f.importBoard([origin]);
  const linked = { id: randomUUID() };
  await status(f.call(f.owner, `${boardPath(id)}/synced-copies`, 'POST', {
    id: linked.id, draftScope: (await f.scene(id)).draftScope, sourceBoardId, sourceObjectId: origin.id, x: 320, y: 190,
  }), 201);
  const linkedFrame = { id: randomUUID() };
  const frameBoardId = await f.importBoard([firstFrame]);
  await status(f.call(f.owner, `${boardPath(id)}/synced-copies`, 'POST', {
    id: linkedFrame.id, draftScope: (await f.scene(id)).draftScope, sourceBoardId: frameBoardId, sourceObjectId: firstFrame.id, x: -800, y: 120,
  }), 201);
  await Promise.all([f.share(id, f.editor, 'editor'), f.share(id, f.reader, 'viewer')]);
  const before = await f.scene(id, f.editor);
  const frameSequence = (await status(f.call(f.owner, `${boardPath(id)}/presentation-sequence`), 200)).sequence;
  const { outline: initial } = await status(f.read(id, f.reader), 200);
  assert.deepEqual(initial.steps, []);
  const proposed = command(initial, before, first);
  await status(f.patch(id, f.editor, { ...command(initial, before, linkedFrame), kind: 'frame' }, frames),
    409, 'presentation_outline_object_changed');
  await status(f.read(id, null), 401);
  await status(f.read(id, f.outsider), 404);
  await status(f.call(f.editor, outlinePath(id), 'GET', undefined, null), 403);
  await status(f.call(f.editor, outlinePath(id), 'GET', undefined, f.owner.id), 403);
  await status(f.patch(id, f.reader, proposed), 403);
  await status(f.patch(id, f.editor, { ...proposed, draftScope: randomUUID() }), 403, 'write_scope_changed');
  await status(f.patch(id, f.editor, { ...proposed, object: first }), 400);
  for (const incompatible of [firstFrame, nested, grouped, concealed, paragraph, linked]) {
    await status(f.patch(id, f.editor, command(initial, before, incompatible)), 409, 'presentation_outline_object_changed');
  }
  assert.deepEqual(await status(f.read(id), 200), { outline: initial });

  const observer = await f.open(id, f.reader);
  const legacy = await f.open(id, f.reader, false);
  assert.equal(observer.snapshot.presentationOutline, true);
  assert.equal(legacy.snapshot.presentationOutline, undefined);
  const updates = [];
  legacy.socket.socket.on('message', raw => updates.push(JSON.parse(raw.toString()).type));
  const changed = observer.socket.next(({ type }) => type === 'presentation-outline-changed');
  const candidates = [first, second];
  const raced = await Promise.all(candidates.map(note => f.patch(id, f.editor, command(initial, before, note))));
  assert.deepEqual(raced.map(({ status }) => status).sort(), [200, 409]);
  assert.equal(raced.find(result => result.status === 409).data.code, 'presentation_outline_changed');
  const winningIndex = raced.findIndex(result => result.status === 200);
  const included = candidates[winningIndex];
  const other = candidates[1 - winningIndex];
  const { outline: current } = raced[winningIndex].data;
  assert.notEqual(current.version, initial.version);
  assert.deepEqual(current.steps.map(step => step.id), [included.id]);
  assert.ok(Number.isSafeInteger(current.steps[0].generation));
  assert.deepEqual(Object.keys(current.steps[0]).sort(), ['generation', 'id']);
  assert.deepEqual(await changed, { type: 'presentation-outline-changed' });
  assert.deepEqual(await status(f.patch(id, f.editor, command(current, before, included)), 200), { outline: current });
  assert.equal(updates.includes('presentation-outline-changed'), false);

  const { outline: appended } = await status(f.patch(id, f.editor, command(current, before, other)), 200);
  assert.deepEqual(appended.steps.map(step => step.id), [included.id, other.id]);
  assert.deepEqual(await f.scene(id, f.editor), before);
  await f.restart();
  assert.deepEqual(await status(f.read(id, f.reader), 200), { outline: appended });
  const host = await f.open(id);
  const breakout = host.socket.next(({ type, session }) => type === 'breakout-state' && Boolean(session?.id));
  host.socket.send({ type: 'breakout-start', draftScope: host.snapshot.draftScope,
    rooms: [firstFrame, secondFrame].map(({ id: frameId, text }) => ({ frameId, name: text })), assignments: [] });
  const { session } = await breakout;
  await status(f.read(id, f.reader), 409, 'presentation_outline_workshop');
  await status(f.patch(id, f.owner, command(appended, host.snapshot, included, 'remove')), 409, 'presentation_outline_workshop');
  host.socket.send({ type: 'breakout-stop', id: session.id, draftScope: host.snapshot.draftScope });
  await host.socket.next(({ type, session }) => type === 'breakout-state' && session === null);
  assert.deepEqual(await status(f.read(id, f.reader), 200), { outline: appended });
  const { board: copy } = await status(f.call(f.owner, `${boardPath(id)}/duplicate`, 'POST'), 201);
  assert.deepEqual((await status(f.read(copy.id), 200)).outline.steps, []);
  assert.deepEqual((await status(f.call(f.owner, `${boardPath(copy.id)}/presentation-sequence`), 200)).sequence.frames, frameSequence.frames);

  const { outline: removed } = await status(f.patch(id, f.editor, command(appended, before, included, 'remove')), 200);
  assert.deepEqual(removed.steps.map(step => step.id), [other.id]);
  assert.deepEqual(await f.scene(id, f.editor), before);
  assert.deepEqual((await status(f.call(f.owner, `${boardPath(id)}/presentation-sequence`), 200)).sequence, frameSequence);
});

test('a recovered post-it has a new generation and does not inherit the deleted presentation step', async t => {
  const f = await fixture(t);
  const note = object('sticky', 'Note d’origine');
  const id = await f.importBoard([note]);
  const client = await f.open(id);
  const previous = await f.scene(id);
  const { outline: initial } = await status(f.read(id), 200);
  const { outline: added } = await status(f.patch(id, f.owner, command(initial, previous, note)), 200);
  const instructions = `${outlinePath(id)}/instructions`;
  const readInstruction = ({ generation }) => f.call(f.owner, `${instructions}?${new URLSearchParams({ objectId: note.id, generation })}`);
  const [original] = added.steps;
  const saved = await status(f.call(f.owner, instructions, 'PATCH', { objectId: note.id, generation: original.generation,
    text: 'Consigne de la note d’origine', expectedVersion: null, expectedOutlineVersion: added.version,
    observedRevision: previous.revision, draftScope: previous.draftScope }), 200);
  assert.deepEqual(await status(readInstruction(original), 200), saved);

  await f.write(client, { kind: 'update', objectId: note.id, patch: { x: 120, text: 'Note déplacée' } });
  assert.deepEqual(await status(f.read(id), 200), { outline: added });
  const deletion = await f.write(client, { kind: 'delete', objectId: note.id });
  const { outline: afterDelete } = await status(f.read(id), 200);
  assert.deepEqual(afterDelete.steps, []);
  await status(readInstruction(original), 409, 'presentation_outline_object_changed');
  const recovery = await status(f.call(f.owner, `${boardPath(id)}/history/${deletion.revision}`, 'POST',
    { draftScope: previous.draftScope, operationId: randomUUID() }), 200);
  assert.equal(recovery.op.object.id, note.id);
  const fresh = await f.scene(id);
  assert.deepEqual(fresh.objects, [{ ...note, x: 120, text: 'Note déplacée' }]);
  const { outline: afterRecovery } = await status(f.read(id), 200);
  assert.deepEqual(afterRecovery.steps, []);
  await status(f.patch(id, f.owner, command(afterRecovery, previous, note)), 409, 'presentation_outline_object_changed');
  const { outline: readded } = await status(f.patch(id, f.owner, command(afterRecovery, fresh, note)), 200);
  assert.deepEqual(readded.steps.map(step => step.id), [note.id]);
  assert.ok(readded.steps[0].generation > added.steps[0].generation);
  assert.deepEqual(await status(readInstruction(readded.steps[0]), 200), {
    instruction: { text: null, version: null }, outlineVersion: readded.version,
  });
});

test('private workshops suppress the outline and classification reserves changes to a board owner', async t => {
  const f = await fixture(t);
  const { organization } = await status(f.call(f.owner, '/api/organizations', 'POST', { name: 'Organisation de présentation' }), 201);
  const path = `/api/organizations/${organization.id}`;
  const { space } = await status(f.call(f.owner, `${path}/spaces`, 'POST', { name: 'Espace de présentation' }), 201);
  const { token } = await status(f.call(f.owner, `${path}/invites`, 'POST'), 201);
  await status(f.call(f.editor, '/api/organization-invites/redeem', 'POST', { token }), 200);
  await status(f.call(f.owner, `/api/spaces/${space.id}/members/${f.editor.id}`, 'PUT', { role: 'editor' }), 200);
  const classification = { id: 'restricted', name: 'Diffusion restreinte', description: '', color: 'amber', guidelineUrl: null, restrictReplication: true };
  const { state } = await status(f.call(f.owner, `${path}/classification`, 'PUT',
    { expectedVersion: 0, catalog: { labels: [classification], defaultId: classification.id } }), 200);
  await status(f.call(f.owner, `${path}/classification/publish`, 'POST', { expectedVersion: state.version }), 200);
  const { board } = await status(f.call(f.owner, '/api/boards', 'POST', { name: 'Présentation restreinte', spaceId: space.id }), 201);
  const id = board.id;
  const client = await f.open(id);
  const note = object('sticky', 'Note publique du tableau');
  const area = object('frame', 'Zone du tableau');
  await f.write(client, { kind: 'create', object: note });
  await f.write(client, { kind: 'create', object: area });
  const ownerScene = await f.scene(id);
  const editorScene = await f.scene(id, f.editor);
  assert.equal(editorScene.board.classification.restrictReplication, true);
  const { outline: initial } = await status(f.read(id), 200);
  await status(f.patch(id, f.editor, command(initial, editorScene, note)), 403, 'presentation_outline_replication_restricted');
  const { outline: accepted } = await status(f.patch(id, f.owner, command(initial, ownerScene, note)), 200);

  const addArea = scene => ({ ...command(accepted, scene, area), kind: 'frame' });
  await status(f.patch(id, f.editor, addArea(editorScene), frames), 403, 'presentation_outline_replication_restricted');
  const { outline: full } = await status(f.patch(id, f.owner, addArea(ownerScene), frames), 200);

  const workshopPath = `${boardPath(id)}/private-workshop`;
  const { round } = await status(f.call(f.owner, workshopPath, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false }), 200);
  await status(f.read(id), 409, 'presentation_outline_workshop');
  await status(f.patch(id, f.owner, command(full, ownerScene, area, 'remove'), frames), 409, 'presentation_outline_workshop');
  await status(f.patch(id, f.owner, command(accepted, ownerScene, note, 'remove')), 409, 'presentation_outline_workshop');
  await status(f.call(f.owner, workshopPath, 'POST', { action: 'close', roundId: round.id }), 200);
  assert.deepEqual(await status(f.read(id), 200), { outline: accepted });
});
