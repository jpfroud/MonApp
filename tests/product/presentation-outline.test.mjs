import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, designate, request, startServer, temporaryDatabase } from './support.mjs';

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
    { cookie: actor?.cookie, method, body, headers: { ...(pin && { 'X-Canevif-Account': pin }), ...headers } });
  const importBoard = async objects => (await status(call(owner, '/api/boards/import', 'POST',
    { name: 'Plan de présentation', objects }), 201)).board.id;
  /** Modifier le plan demande le rôle d’animateur : un éditeur le reçoit ici, sauf demande contraire. */
  const share = async (id, actor, role, facilitator = role === 'editor') => {
    await status(call(owner, `${boardPath(id)}/share`, 'POST', { email: actor.email, role }), 200);
    if (facilitator) await designate(app.url, id, owner, actor);
  };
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
  return { owner, editor, reader, outsider, call, importBoard, share, read, patch, scene, open, write, dbPath: database.path,
    async restart() { await stop(); app = await startServer(database.path, options); } };
}

const frames = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1' };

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
  const firstFrame = object('frame', 'Première zone', { x: 430, w: 420, h: 320 });
  const secondFrame = object('frame', 'Seconde zone', { x: 930, w: 420, h: 320 });
  const first = object('sticky', 'Idée préparée', { linkUrl: 'https://example.test/plan', color: '#b7e5cd' });
  const second = object('sticky', 'Conclusion', { x: 270 });
  const nested = object('sticky', 'Dans la zone', { x: 520, frameParentId: firstFrame.id });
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
  for (const incompatible of [firstFrame, grouped, concealed, paragraph, linked]) {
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

// Avant la 1.0.6, l’étape et sa consigne se perdaient : décision renversée au lot 136, l’objet remis tel quel les retrouve.
test('a recovered post-it has a new generation and keeps its presentation step, while a different object under its id does not', async t => {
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
  assert.deepEqual(afterRecovery.steps.map(step => step.id), [note.id]);
  assert.ok(afterRecovery.steps[0].generation > added.steps[0].generation);
  await status(readInstruction(original), 409, 'presentation_outline_object_changed');
  assert.deepEqual(await status(readInstruction(afterRecovery.steps[0]), 200), { instruction: saved.instruction, outlineVersion: afterRecovery.version });

  await f.write(client, { kind: 'delete', objectId: note.id });
  await f.write(client, { kind: 'create', object: { ...note, text: 'Un autre contenu sous le même identifiant' } });
  const { outline: afterReplacement } = await status(f.read(id), 200);
  assert.deepEqual(afterReplacement.steps, []);
  await status(f.patch(id, f.owner, command(afterReplacement, previous, note)), 409, 'presentation_outline_object_changed');
  const { outline: readded } = await status(f.patch(id, f.owner, command(afterReplacement, await f.scene(id), note)), 200);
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
  await status(f.call(f.owner, `${boardPath(id)}/facilitators/${f.editor.id}`, 'PUT', { facilitator: true }), 200);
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

  // Un rideau suit la même règle : même désigné, l’éditeur n’en retire rien, par aucun geste.
  const [{ generation }] = accepted.steps;
  const cover = (actor, { draftScope }, action) => f.call(actor, `${outlinePath(id)}/covers`, 'PATCH', { action, objectId: note.id, generation, draftScope });
  for (let time = 0; time < 2; time += 1) await status(cover(f.owner, ownerScene, 'hide'), 200);
  await status(cover(f.editor, editorScene, 'reveal'), 403, 'presentation_outline_replication_restricted');
  const editing = await f.open(id, f.editor);
  for (const change of [{ kind: 'delete' }, { kind: 'update', patch: { x: note.x + 2_000 }, expectedFrameLayout: { x: note.x, y: note.y, parentId: null } }]) {
    const op = { id: randomUUID(), objectId: note.id, ...change };
    const answered = editing.socket.next(message => message.opId === op.id || message.op?.id === op.id);
    editing.socket.send({ type: 'op', draftScope: editing.snapshot.draftScope, op });
    assert.equal((await answered).code, 'presentation_outline_step_hidden');
  }
  await status(cover(f.owner, ownerScene, 'reveal'), 200);

  // Masquer puis révéler laisse deux traces dans l’audit de l’organisation ; masquer une étape déjà masquée n’en ajoute pas.
  const { events } = await status(f.call(f.owner, `${path}/audit`), 200);
  assert.deepEqual(events.filter(({ type }) => type.startsWith('board.outline_step.')).map(({ type, actorId, subjectId }) => [type, actorId, subjectId]),
    ['revealed', 'hidden'].map(change => [`board.outline_step.${change}`, f.owner.id, note.id]));
});

const flat = { ...frames, 'X-Canevif-Outline-Titles': '1', 'X-Canevif-Outline-Instructions': '1' };
const nested = { ...flat, 'X-Canevif-Outline-Nesting': '1' };
const ids = outline => outline.steps.map(step => step.id);

async function nestedFixture(t) {
  const f = await fixture(t);
  const { owner, reader, editor } = f;
  const objects = ['chapter', 'root', 'leaf', 'other', 'sibling', 'deep', 'sticky', 'text', 'extra']
    .map(id => object(id === 'text' || id === 'sticky' ? id : 'frame', id, { id }));
  const id = await f.importBoard(objects);
  await Promise.all([f.share(id, editor, 'editor'), f.share(id, reader, 'viewer')]);
  const path = outlinePath(id);
  const get = (headers = nested) => f.call(reader, path, 'GET', undefined, reader.id, headers);
  const read = async headers => (await status(get(headers), 200)).outline;
  const scene = () => f.scene(id, editor);
  const initial = await scene();
  const patch = (outline, action, objectId, fields = {}, headers = nested, actor = editor) =>
    f.patch(id, actor, { ...command(outline, initial, { id: objectId }, action), ...fields }, headers);
  const edit = async (...args) => (await status(patch(...args), 200)).outline;
  let pins = await read(flat);
  for (const { id, type } of objects) pins = await edit(pins, 'add', id, { kind: type }, flat);
  const client = await f.open(id, owner);
  const update = (objectId, patch, expectedFrameLayout) => f.write(client, { kind: 'update', objectId, patch, expectedFrameLayout });
  const attach = (objectId, frameParentId, parentId = null) => update(objectId, { frameParentId }, { x: 20, y: 30, parentId });
  const instruction = ({ id, generation }, headers = nested) => f.call(reader,
    path + '/instructions?' + new URLSearchParams({ objectId: id, generation }), 'GET', undefined, reader.id, headers);
  return { ...f, id, path, pins, get, read, scene, patch, edit, update, attach, instruction, client };
}

test('a note can be pinned from an area, but not from a grid area that owns its order', async t => {
  const f = await nestedFixture(t);
  await f.attach('sticky', 'root');
  let outline = await f.edit(await f.read(), 'remove', 'sticky');
  assert.equal(outline.steps.some(step => step.id === 'sticky'), false);
  outline = await f.edit(outline, 'add', 'sticky', { kind: 'sticky' });
  assert.deepEqual(outline.steps.at(-1), { id: 'sticky', generation: f.pins.steps[6].generation });
  const db = new DatabaseSync(f.dbPath);
  try {
    db.exec('PRAGMA busy_timeout = 1000');
    db.exec('BEGIN IMMEDIATE');
    for (const id of ['root', 'sticky']) db.prepare('INSERT INTO board_grid_area_permits(board_id, object_id) VALUES (?, ?)').run(f.id, id);
    db.prepare("UPDATE board_objects SET payload = json_set(payload, '$.gridArea', json(?)) WHERE board_id = ? AND id = 'root'")
      .run(JSON.stringify({ version: 1, noteIds: ['sticky'] }), f.id);
    db.prepare('DELETE FROM board_grid_area_permits WHERE board_id = ?').run(f.id);
    db.exec('COMMIT');
  } finally { db.close(); }
  const grid = await f.read();
  assert.equal(grid.steps.some(step => step.id === 'sticky'), false);
  await status(f.patch(grid, 'add', 'sticky', { kind: 'sticky' }), 409, 'presentation_outline_object_changed');
});

test('nesting requires HTTP negotiation and only projects two generations of eligible pinned areas', async t => {
  const f = await nestedFixture(t);
  for (const headers of [{ 'X-Canevif-Outline-Nesting': '1' }, { ...flat, 'X-Canevif-Outline-Nesting': '0' },
    { ...flat, 'X-Canevif-Outline-Nesting': '1, 1' }]) {
    await status(f.get(headers), 400);
    await status(f.instruction(f.pins.steps[0], headers), 400);
  }
  assert.deepEqual(await f.read(), { ...f.pins, nestingSupported: true });
  for (const [id, parent] of [['deep', 'leaf'], ['leaf', 'chapter'], ['chapter', 'root'], ['sibling', 'root'],
    ['text', 'root'], ['sticky', 'root'], ['extra', 'other']]) await f.attach(id, parent);
  const [chapter, root, leaf, other, sibling, , sticky, text, extra] = f.pins.steps;
  const roots = await f.read(flat);
  assert.deepEqual(roots.steps, [root, other, sticky, text], 'a note keeps its place when an area takes it');
  assert.equal(roots.nestingSupported, undefined);
  const outline = await f.read();
  assert.deepEqual(outline.steps, [root, { ...chapter, parentId: 'root' }, { ...leaf, parentId: 'chapter' },
    { ...sibling, parentId: 'root' }, other, { ...extra, parentId: 'other' }, sticky, text]);
  assert.notEqual(outline.version, roots.version);
  // Une page qui ne connaît pas l’emboîtement ne peut pas y ajouter une zone rangée dans une autre.
  await status(f.patch(roots, 'add', 'chapter', { kind: 'frame' }, flat), 409, 'presentation_outline_object_changed');
  assert.deepEqual((await f.edit(outline, 'add', 'chapter', { kind: 'frame' })).steps, outline.steps);
  await status(f.patch(outline, 'add', 'deep', { kind: 'frame' }), 409, 'presentation_outline_object_changed');
  await status(f.patch(outline, 'remove', 'deep'), 409, 'presentation_outline_object_changed');
  await f.attach('deep', 'root', 'leaf');
  const sameOrder = await f.read();
  await f.attach('leaf', 'root', 'chapter');
  const changed = await f.read();
  assert.deepEqual(ids(changed), ids(sameOrder));
  assert.notEqual(changed.version, sameOrder.version);
  await status(f.patch(sameOrder, 'remove', 'deep'), 409, 'presentation_outline_changed');
});

test('outline moves compare only siblings, preserve unrelated ranks and reject cross-branch anchors', async t => {
  const f = await nestedFixture(t);
  await f.attach('chapter', 'root');
  await f.attach('leaf', 'chapter');
  await f.attach('sibling', 'root');
  await f.attach('extra', 'other');
  const before = await f.scene();
  const outline = await f.read();
  const move = (outline, id, anchorId, side = 'before') => f.patch(outline, 'move', id, { anchorId, side });
  assert.deepEqual(await status(move(outline, 'chapter', 'sibling'), 200), { outline });
  assert.deepEqual(await status(move(outline, 'root', 'other'), 200), { outline });
  for (const anchor of ['extra', 'leaf', 'root']) {
    await status(move(outline, 'chapter', anchor), 409, 'presentation_outline_object_changed');
  }
  const { outline: moved } = await status(move(outline, 'chapter', 'sibling', 'after'), 200);
  assert.deepEqual(ids(moved), ['root', 'sibling', 'chapter', 'leaf', 'other', 'extra', 'deep', 'sticky', 'text']);
  const { outline: reordered } = await status(move(moved, 'other', 'root'), 200);
  assert.deepEqual(ids(reordered), ['other', 'extra', 'root', 'sibling', 'chapter', 'leaf', 'deep', 'sticky', 'text']);
  const db = new DatabaseSync(f.dbPath, { readOnly: true });
  try {
    const stored = JSON.parse(db.prepare('SELECT steps FROM board_presentation_outlines WHERE board_id = ?').get(f.id).steps);
    assert.deepEqual(stored, [4, 3, 2, 1, 0, 5, 6, 7, 8].map(rank => f.pins.steps[rank]));
  } finally { db.close(); }
  assert.deepEqual(await f.scene(), before);
});

test('outline descendants retain titles and instructions while their parents are hidden or unpinned by a flat client', async t => {
  const f = await nestedFixture(t);
  await f.attach('chapter', 'root');
  await f.attach('leaf', 'chapter');
  const outline = await f.read();
  const [root, chapter, leaf] = outline.steps;
  assert.equal(leaf.parentId, chapter.id);
  const fields = { generation: leaf.generation, text: 'Étape de conclusion', expectedTitleVersion: null };
  await status(f.patch(outline, 'rename', leaf.id, fields, nested, f.reader), 403);
  await status(f.patch(outline, 'rename', leaf.id, { ...fields, generation: chapter.generation }), 409, 'presentation_outline_object_changed');
  const renamed = await f.edit(outline, 'rename', leaf.id, fields);
  const { draftScope, revision } = await f.scene();
  const input = { draftScope, observedRevision: revision, expectedOutlineVersion: renamed.version, objectId: leaf.id,
    generation: leaf.generation, expectedVersion: null, text: 'Relire la décision.' };
  const write = (actor, body) => f.call(actor, f.path + '/instructions', 'PATCH', body, actor.id, nested);
  await status(write(f.reader, input), 403);
  const saved = await status(write(f.editor, input), 200);
  assert.deepEqual(await status(f.instruction(leaf), 200), saved);
  await status(f.instruction(leaf, flat), 409, 'presentation_outline_object_changed');
  const annotated = (await f.read()).steps[2];
  assert.deepEqual(annotated, { ...leaf, title: fields.text, titleVersion: renamed.steps[2].titleVersion, instructionPreview: input.text });
  await f.update(root.id, { opacity: 0 });
  const masked = await f.read();
  assert.doesNotMatch(JSON.stringify(masked), /root|chapter|leaf|conclusion|décision/u);
  await status(f.instruction(leaf), 409, 'presentation_outline_object_changed');
  await status(write(f.editor, input), 409, 'presentation_outline_changed');
  await f.update(root.id, { opacity: 1 });
  const legacy = await f.read(flat);
  await status(f.patch(legacy, 'remove', leaf.id, {}, flat), 409, 'presentation_outline_object_changed');
  const moved = await f.edit(legacy, 'move', root.id, { anchorId: 'other', side: 'after' }, flat);
  const removed = await f.edit(moved, 'remove', root.id, {}, flat);
  assert.deepEqual(await f.read(), masked);
  await status(f.instruction(leaf), 409, 'presentation_outline_object_changed');
  await f.edit(removed, 'add', root.id, { kind: 'frame' }, flat);
  await f.restart();
  const restored = await f.read();
  assert.deepEqual(restored.steps.at(-1), annotated);
  assert.deepEqual(await status(f.instruction(leaf), 200), { ...saved, outlineVersion: restored.version });
  const withoutChapter = await f.edit(restored, 'remove', chapter.id);
  assert.equal(withoutChapter.steps.at(-1).id, root.id);
  await status(f.instruction(leaf), 409, 'presentation_outline_object_changed');
});

// Avant la 1.0.6, il fallait la détacher puis l’épingler de nouveau (lot 136).
test('a restored nested area returns to its rank under its parent with its new generation', async t => {
  const f = await nestedFixture(t);
  await f.attach('chapter', 'root');
  const previous = await f.read();
  const chapter = previous.steps[1];
  const deletion = await f.write(f.client, { kind: 'delete', objectId: chapter.id });
  assert.equal(ids(await f.read()).includes(chapter.id), false);
  await status(f.call(f.owner, `${boardPath(f.id)}/history/${deletion.revision}`, 'POST',
    { draftScope: f.client.snapshot.draftScope, operationId: randomUUID() }), 200);
  const after = await f.read();
  const { generation } = after.steps[1];
  assert.ok(generation > chapter.generation);
  assert.deepEqual(after.steps[1], { ...chapter, generation });
  assert.deepEqual(ids(after), ids(previous));
  await status(f.instruction(chapter), 409, 'presentation_outline_object_changed');
  await status(f.patch(previous, 'remove', chapter.id), 409, 'presentation_outline_changed');
});

test('a nested area joins the plan again under the area that holds it, never without it', async t => {
  const f = await nestedFixture(t);
  await f.attach('chapter', 'root');
  const seen = { observedRevision: (await f.scene()).revision };
  const without = await f.edit(await f.read(), 'remove', 'chapter', seen);
  const again = await f.edit(without, 'add', 'chapter', { kind: 'frame', ...seen });
  assert.equal(again.steps.find(({ id }) => id === 'chapter').parentId, 'root');
  // Sans la zone qui la tient, elle n’aurait pas de place au plan.
  const alone = await f.edit(await f.edit(again, 'remove', 'chapter', seen), 'remove', 'root', seen);
  await status(f.patch(alone, 'add', 'chapter', { kind: 'frame', ...seen }), 409, 'presentation_outline_object_changed');
});

test('one shape, card, grid or drawing makes a step for pages that know it, and keeps its place for the others', async t => {
  const f = await fixture(t);
  const objects = { ...frames, 'X-Canevif-Outline-Objects': '1' };
  const [shape, disc, card, table, pen, code, note, line, flat, grouped] = [object('rect', 'Boîte'), object('ellipse', ''), object('card', 'Budget'),
    object('table', `canevif/table\n${JSON.stringify([['Idée', 'Coût']])}`), object('pen', '', { points: [{ x: 20, y: 30 }, { x: 90, y: 80 }] }), object('code', 'const oui = 1;'),
    object('sticky', 'Note'), object('line', ''), object('rect', 'Trait plat', { h: 0 }), object('rect', 'En groupe', { groupId: randomUUID() })];
  const id = await f.importBoard([shape, disc, card, table, pen, code, note, line, flat, grouped]);
  await f.share(id, f.editor, 'editor');
  const board = await f.scene(id, f.editor);
  const { snapshot } = await f.open(id, f.editor);
  assert.equal(snapshot.presentationOutlineObjects, undefined);
  const list = async headers => (await status(f.call(f.editor, outlinePath(id), 'GET', undefined, f.editor.id, headers), 200)).outline;
  const add = (outline, source, headers = objects, kind = source.type) => f.patch(id, f.editor, { ...command(outline, board, source), kind }, headers);

  let outline = await list(objects);
  assert.equal(outline.objectsSupported, true);
  assert.equal((await list(frames)).objectsSupported, undefined);
  for (const headers of [{ 'X-Canevif-Outline-Objects': '1' }, { ...frames, 'X-Canevif-Outline-Objects': '0' }]) {
    await status(f.call(f.editor, outlinePath(id), 'GET', undefined, f.editor.id, headers), 400);
  }
  await status(add(outline, shape, frames), 400);
  await status(add(outline, line), 400);
  await status(add(outline, shape, objects, 'card'), 409, 'presentation_outline_object_changed');
  for (const refused of [flat, grouped]) await status(add(outline, refused), 409, 'presentation_outline_object_changed');
  for (const source of [shape, disc, card, table, pen, code]) ({ outline } = await status(add(outline, source), 200));
  const kinds = value => value.steps.map(({ id, kind }) => [id, kind]);
  const saved = [shape, disc, card, table, pen, code].map(({ id, type }) => [id, type]);
  assert.deepEqual(kinds(outline), saved);

  // Une page d’avant ne les voit pas ; ce qu’elle écrit les laisse à leur place.
  const previous = await list(frames);
  assert.deepEqual(previous.steps, []);
  await status(add(previous, note, frames), 200);
  assert.deepEqual(kinds(await list(objects)), [...saved, [note.id, undefined]]);

  const writer = await f.open(id);
  await f.write(writer, { kind: 'delete', objectId: card.id });
  await f.write(writer, { kind: 'update', objectId: table.id, patch: { opacity: 0 } });
  assert.deepEqual((await list(objects)).steps.map(step => step.id), [shape.id, disc.id, pen.id, code.id, note.id]);
});

test('a converted note keeps its step, cover included, for pages that know every type', async t => {
  const f = await fixture(t);
  const objects = { ...frames, 'X-Canevif-Outline-Objects': '1' };
  const note = object('sticky', 'Idée');
  const id = await f.importBoard([note]);
  const list = async headers => (await status(f.call(f.owner, outlinePath(id), 'GET', undefined, f.owner.id, headers), 200)).outline;
  const board = await f.scene(id);
  const { outline } = await status(f.patch(id, f.owner, { ...command(await list(objects), board, note), kind: 'sticky' }, objects), 200);
  const [{ generation }] = outline.steps;
  await status(f.call(f.owner, `${outlinePath(id)}/covers`, 'PATCH', { action: 'hide', objectId: note.id, generation, draftScope: board.draftScope }), 200);
  const convert = async target => {
    const { objects: [currentObject], revision, draftScope } = await f.scene(id);
    await status(f.call(f.owner, `${boardPath(id)}/object-conversion/${note.id}`, 'POST',
      { requestId: randomUUID(), draftScope, observedRevision: revision, currentObject, currentFormat: null, target }), 201);
  };
  await convert('rect');
  const converted = await list(objects);
  assert.deepEqual(converted.steps.map(({ id, generation, kind }) => ({ id, generation, kind })), [{ id: note.id, generation, kind: 'rect' }]);
  assert.notEqual(converted.version, outline.version);
  assert.deepEqual((await list(frames)).steps, []);
  assert.deepEqual((await f.scene(id)).outlineCovers, [{ id: note.id, generation }]);
  await convert('sticky');
  assert.deepEqual((await list(frames)).steps.map(step => step.id), [note.id]);
  const { outline: emptied } = await status(f.patch(id, f.owner, command(await list(objects), await f.scene(id), note, 'remove'), objects), 200);
  assert.deepEqual(emptied.steps, []);
});

test('malformed frame chains never promote a descendant or expose an invalid parent', async t => {
  const f = await nestedFixture(t);
  // The scene API blocks cycles and non-frame parents. Exercise the reader against invalid stored data.
  const db = new DatabaseSync(f.dbPath);
  try {
    const parent = db.prepare("UPDATE board_objects SET payload = json_set(payload, '$.frameParentId', ?) WHERE board_id = ? AND id = ?");
    for (const [child, id] of [['root', 'chapter'], ['chapter', 'root'], ['leaf', 'chapter'], ['other', 'missing'],
      ['sibling', 'text'], ['extra', 'sticky'], ['deep', 'deep']]) parent.run(id, f.id, child);
  } finally { db.close(); }
  const invalid = await f.read();
  assert.deepEqual(invalid.steps, f.pins.steps.slice(6, 8));
  assert.deepEqual(invalid, { ...await f.read(flat), nestingSupported: true });
  await status(f.instruction(f.pins.steps[2]), 409, 'presentation_outline_object_changed');
});

test('a sketch makes one step that cannot be hidden, and an already hidden stroke stays there to be revealed', async t => {
  const f = await fixture(t);
  const headers = { ...frames, 'X-Canevif-Outline-Objects': '1' };
  const stroke = (groupId, x) => object('pen', '', { x, groupId, points: [{ x: 0, y: 0 }, { x: 70, y: 50 }] });
  const [sketch, mixed] = [randomUUID(), randomUUID()];
  const [first, second, note, beside] = [{ ...stroke(sketch, 0), h: 0, points: [{ x: 0, y: 0 }, { x: 200, y: 0 }] }, stroke(sketch, 90), object('sticky', 'Mêlée', { groupId: mixed }), stroke(mixed, 400)];
  const id = await f.importBoard([first, second, note, beside]);
  const list = async () => (await status(f.call(f.owner, outlinePath(id), 'GET', undefined, f.owner.id, headers), 200)).outline;
  const change = async (source, action = 'add') => f.patch(id, f.owner, { ...command(await list(), await f.scene(id), source, action), ...(action === 'add' && { kind: source.type }) }, headers);
  const steps = async () => (await list()).steps.map(step => step.id);

  for (const refused of [note, beside]) await status(change(refused), 409, 'presentation_outline_object_changed');
  const { outline } = await status(change(first), 200);
  await status(change(second), 200);
  assert.deepEqual(await steps(), [first.id], 'un croquis ne fait qu’une étape');
  const cover = async action => f.call(f.owner, `${outlinePath(id)}/covers`, 'PATCH',
    { action, objectId: first.id, generation: outline.steps[0].generation, draftScope: (await f.scene(id)).draftScope });
  await status(cover('hide'), 409, 'presentation_outline_sketch_visible');

  const client = await f.open(id);
  await f.write(client, { kind: 'update', objectId: note.id, patch: { groupId: sketch } });
  assert.deepEqual(await steps(), [], 'le groupe n’est plus un croquis');
  await f.write(client, { kind: 'update', objectId: note.id, patch: { groupId: null } });
  assert.deepEqual(await steps(), [first.id], 'l’étape a gardé sa place');

  // Dégroupés, les deux traits font chacun une étape ; regroupés, une seule reste.
  for (const source of [first, second]) await f.write(client, { kind: 'update', objectId: source.id, patch: { groupId: null } });
  await status(change(second), 200);
  await status(cover('hide'), 200);
  for (const source of [first, second]) await f.write(client, { kind: 'update', objectId: source.id, patch: { groupId: sketch } });
  assert.deepEqual(await steps(), [first.id]);
  await status(cover('reveal'), 200);
  // Masqué seul puis regroupé, le second trait passe devant : son étape reste la seule façon de le révéler.
  for (const source of [first, second]) await f.write(client, { kind: 'update', objectId: source.id, patch: { groupId: null } });
  const { generation } = (await list()).steps.find(step => step.id === second.id);
  const coverSecond = async action => f.call(f.owner, `${outlinePath(id)}/covers`, 'PATCH', { action, objectId: second.id, generation, draftScope: (await f.scene(id)).draftScope });
  await status(coverSecond('hide'), 200);
  for (const source of [first, second]) await f.write(client, { kind: 'update', objectId: source.id, patch: { groupId: sketch } });
  assert.deepEqual(await steps(), [second.id]);
  await status(coverSecond('reveal'), 200);
  assert.deepEqual(await steps(), [first.id]);
  await status(change(first, 'remove'), 200);
  assert.deepEqual(await steps(), [second.id]);
});

test('erasing the stroke that holds a sketch in the plan hands its step, title and instruction to another', async t => {
  const f = await fixture(t);
  const headers = { ...frames, 'X-Canevif-Outline-Objects': '1', 'X-Canevif-Outline-Instructions': '1', 'X-Canevif-Outline-Titles': '1' };
  const groupId = randomUUID();
  const [note, ...strokes] = [object('sticky', 'Avant'), ...[0, 90, 180].map(x => object('pen', '', { x, groupId, points: [{ x: 0, y: 0 }, { x: 70, y: 50 }] }))];
  const id = await f.importBoard([note, ...strokes]);
  const list = async () => (await status(f.call(f.owner, outlinePath(id), 'GET', undefined, f.owner.id, headers), 200)).outline;
  for (const source of [strokes[0], note]) await status(f.patch(id, f.owner, { ...command(await list(), await f.scene(id), source), kind: source.type }, headers), 200);
  const [step] = (await list()).steps;
  await status(f.patch(id, f.owner, { ...command(await list(), await f.scene(id), strokes[0], 'rename'), generation: step.generation, expectedTitleVersion: null, text: 'La maison' }, headers), 200);
  const outline = await list();
  await status(f.call(f.owner, `${outlinePath(id)}/instructions`, 'PATCH', { objectId: step.id, generation: step.generation, text: 'Montrer le toit', expectedVersion: null,
    expectedOutlineVersion: outline.version, observedRevision: (await f.scene(id)).revision, draftScope: (await f.scene(id)).draftScope }, f.owner.id, headers), 200);

  const client = await f.open(id);
  await f.write(client, { kind: 'delete', objectId: strokes[0].id });
  const kept = (await list()).steps;
  assert.deepEqual(kept.map(({ id, title, instructionPreview }) => [id, title, instructionPreview]),
    [[strokes[1].id, 'La maison', 'Montrer le toit'], [note.id, undefined, undefined]]);
  await f.write(client, { kind: 'create', object: strokes[0] });
  assert.deepEqual((await list()).steps, kept, 'annuler ne double pas l’étape');
  // Le dernier trait est un dessin ordinaire ; sans aucun trait, l’étape part.
  await f.write(client, { kind: 'delete', objectId: strokes[0].id });
  await f.write(client, { kind: 'delete', objectId: strokes[1].id });
  const last = (await list()).steps[0];
  assert.equal(last.id, strokes[2].id);
  await status(f.call(f.owner, `${outlinePath(id)}/covers`, 'PATCH', { action: 'hide', objectId: last.id, generation: last.generation, draftScope: (await f.scene(id)).draftScope }), 200);
  await status(f.call(f.owner, `${outlinePath(id)}/covers`, 'PATCH', { action: 'reveal', objectId: last.id, generation: last.generation, draftScope: (await f.scene(id)).draftScope }), 200);
  await f.write(client, { kind: 'delete', objectId: strokes[2].id });
  assert.deepEqual((await list()).steps.map(({ id }) => id), [note.id]);
});
