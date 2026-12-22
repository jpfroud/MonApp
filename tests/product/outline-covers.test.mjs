import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const object = (type, text, fields = {}) => ({ id: randomUUID(), type, text, x: 20, y: 30, w: 200, h: 140, ...fields });
const negotiated = { 'X-MonApp-Outline-Paragraphs': '1', 'X-MonApp-Outline-Frames': '1', 'X-MonApp-Outline-Nesting': '1' };

async function status(promise, expected, code) {
  const { status, data } = await promise;
  assert.equal(status, expected, data?.code);
  if (code) assert.equal(data?.code, code);
  return data;
}

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path, { staticDir: null });
  const sockets = new Set();
  const stop = async () => {
    await Promise.all([...sockets].map(socket => socket.close()));
    sockets.clear();
    await app.close();
  };
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, reader, outsider] = await Promise.all(['Lou', 'Jo', 'Ari', 'Robin'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, headers = {}) => request(app.url, path,
    { cookie: actor.cookie, method, body, headers: { 'X-MonApp-Account': actor.id, ...headers } });
  const { board: { id } } = await status(call(owner, '/api/boards/import', 'POST', { name: 'Étapes masquées', objects }), 201);
  const path = `/api/boards/${id}`;
  for (const [actor, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    await status(call(owner, `${path}/share`, 'POST', { email: actor.email, role }), 200);
  }
  const outlinePath = `${path}/presentation-outline`;
  const read = async (actor = owner, headers = negotiated) => (await status(call(actor, outlinePath, 'GET', undefined, headers), 200)).outline;
  /** Relit le plan et le tableau, comme le fait l’interface avant chaque commande. */
  async function change(actor, action, source, fields = {}, headers = negotiated) {
    const [outline, scene] = await Promise.all([read(actor, headers), status(call(actor, path), 200)]);
    return call(actor, outlinePath, 'PATCH', { action, objectId: source.id, observedRevision: scene.revision,
      expectedVersion: outline.version, draftScope: scene.draftScope, ...fields }, headers);
  }
  const pin = source => status(change(owner, 'add', source, { kind: source.type }), 200);
  async function cover(actor, action, source, fields = {}) {
    const { draftScope } = await status(call(actor, path), 200);
    const { generation } = (await read()).steps.find(step => step.id === source.id) ?? { generation: 0 };
    return call(actor, `${outlinePath}/covers`, 'PATCH', { action, objectId: source.id, generation, draftScope: draftScope ?? randomUUID(), ...fields });
  }
  async function open(actor = owner, supportsCovers = true) {
    const socket = connectBoard(app.url, id, actor.cookie,
      [['account', actor.id], ['presentationOutline', '1'], ...(supportsCovers ? [['outlineCovers', '1']] : [])]);
    sockets.add(socket);
    const received = [];
    socket.socket.on('message', raw => received.push(JSON.parse(raw.toString())));
    await socket.open;
    return { socket, received, snapshot: await socket.next(({ type }) => type === 'snapshot') };
  }
  async function covered() {
    const { socket, snapshot } = await open();
    await socket.close();
    sockets.delete(socket);
    return snapshot.outlineCovers.map(step => step.id);
  }
  async function write({ socket, snapshot }, input) {
    const op = { id: randomUUID(), ...input };
    const commit = socket.next(message => message.op?.id === op.id || message.opId === op.id);
    socket.send({ type: 'op', draftScope: snapshot.draftScope, op });
    const result = await commit;
    assert.equal(result.type, 'op', result.code);
    return op.id;
  }
  return { owner, editor, reader, outsider, call, read, change, pin, cover, open, covered, write, path, outlinePath, status,
    async restart() { await stop(); app = await startServer(database.path, { staticDir: null }); } };
}

const covers = ({ type }) => type === 'presentation-outline-covers-changed';

test('only the owner hides or reveals a step, and everyone on the board learns it from the first snapshot', async t => {
  const [note, area] = [object('sticky', 'Solution retenue'), object('frame', 'Budget', { x: 400, w: 500, h: 400 })];
  const f = await fixture(t, [note, area]);
  await f.pin(note);
  await f.pin(area);
  const before = await f.read();
  for (const actor of [f.editor, f.reader]) await status(f.cover(actor, 'hide', note), 403);
  // Une personne étrangère au tableau n’apprend même pas qu’il existe, avec une commande par ailleurs exacte.
  const { draftScope } = await status(f.call(f.owner, f.path), 200);
  await status(f.call(f.outsider, `${f.outlinePath}/covers`, 'PATCH',
    { action: 'hide', objectId: note.id, generation: before.steps[0].generation, draftScope }), 404);
  await status(f.call(f.owner, `${f.path}/share`, 'POST', { email: f.outsider.email, role: 'commenter' }), 200);
  await status(f.cover(f.outsider, 'hide', note), 403);
  assert.deepEqual(await f.covered(), []);

  const [viewer, former] = await Promise.all([f.open(f.reader), f.open(f.reader, false)]);
  assert.deepEqual(viewer.snapshot.outlineCovers, []);
  assert.equal('outlineCovers' in former.snapshot, false);
  const announced = viewer.socket.next(covers);
  const { covers: hidden } = await status(f.cover(f.owner, 'hide', note), 200);
  assert.deepEqual(hidden, [{ id: note.id, generation: before.steps[0].generation }]);
  assert.deepEqual((await announced).covers, hidden);
  // Masquer deux fois ne change rien et n’annonce rien.
  assert.deepEqual((await status(f.cover(f.owner, 'hide', note), 200)).covers, hidden);
  await status(f.cover(f.owner, 'hide', area), 200);
  assert.deepEqual((await viewer.socket.next(message => covers(message) && message.covers.length !== 1)).covers.map(step => step.id), [note.id, area.id]);

  // Un ancien client reçoit la suite du tableau, jamais le message qu’il ne connaît pas.
  const opId = await f.write(await f.open(), { kind: 'update', objectId: area.id, patch: { text: 'Budget 2027' } });
  await Promise.all([viewer, former].map(({ socket }) => socket.next(message => message.op?.id === opId)));
  assert.equal(viewer.received.filter(covers).length, 2);
  assert.equal(former.received.filter(covers).length, 0);

  // La première image du tableau connaît les caches ; la simple fiche d’un tableau n’en parle pas.
  assert.deepEqual((await status(f.call(f.reader, f.path), 200)).outlineCovers.map(step => step.id), [note.id, area.id]);
  assert.equal('outlineCovers' in await status(f.call(f.reader, `${f.path}?metadata=1`), 200), false);

  // Le plan garde sa version : une consigne en cours de saisie reste enregistrable, un ancien client lit la même réponse.
  assert.deepEqual(await f.read(), before);
  await f.restart();
  assert.deepEqual(await f.covered(), [note.id, area.id]);
  await status(f.cover(f.owner, 'reveal', note), 200);
  assert.deepEqual(await f.covered(), [area.id]);
});

test('no change of the plan or of the object reveals a hidden step by accident', async t => {
  const [first, hidden, last, area] = [object('sticky', 'Contexte'), object('sticky', 'Réponse'), object('text', 'Suite'),
    object('frame', 'Zone', { x: 500, w: 400, h: 300 })];
  const f = await fixture(t, [first, hidden, last, area]);
  for (const source of [first, hidden, last]) await f.pin(source);
  await status(f.cover(f.owner, 'hide', hidden), 200);

  await status(f.change(f.editor, 'add', area, { kind: 'frame' }), 200);
  await status(f.change(f.editor, 'move', last, { anchorId: first.id, side: 'before' }), 200);
  // Un client d’avant les zones et les textes réécrit tout le plan sans connaître le masquage.
  const flat = {};
  const legacy = await f.read(f.editor, flat);
  assert.deepEqual(legacy.steps.map(step => step.id), [first.id, hidden.id]);
  await status(f.change(f.editor, 'move', first, { anchorId: hidden.id, side: 'after' }, flat), 200);
  await status(f.change(f.editor, 'remove', first), 200);
  assert.deepEqual(await f.covered(), [hidden.id]);

  await status(f.change(f.editor, 'remove', hidden), 403, 'presentation_outline_step_hidden');
  const owner = await f.open();
  await f.write(owner, { kind: 'update', objectId: hidden.id, patch: { opacity: 0 } });
  assert.equal((await f.read()).steps.some(step => step.id === hidden.id), false);
  assert.deepEqual(await f.covered(), [hidden.id]);
  await f.write(owner, { kind: 'update', objectId: hidden.id, patch: { opacity: 1 } });

  // Convertir l’objet sort l’étape du plan affiché ; la réinscrire ne la dévoile pas.
  const scene = await status(f.call(f.editor, f.path), 200);
  await status(f.call(f.editor, `${f.path}/object-conversion/${hidden.id}`, 'POST', { requestId: randomUUID(), draftScope: scene.draftScope,
    observedRevision: scene.revision, currentObject: scene.objects.find(item => item.id === hidden.id), currentFormat: null, target: 'text' }), 201);
  assert.equal((await f.read()).steps.some(step => step.id === hidden.id), false);
  assert.deepEqual(await f.covered(), [hidden.id]);
  await status(f.change(f.editor, 'add', hidden, { kind: 'text' }), 200);
  assert.deepEqual(await f.covered(), [hidden.id]);

  const announced = owner.socket.next(covers);
  await status(f.change(f.owner, 'remove', hidden), 200);
  assert.deepEqual((await announced).covers, []);
  await f.pin({ ...hidden, type: 'text' });
  assert.deepEqual(await f.covered(), []);
});

test('a member cannot delete a hidden step, and one that is restored comes back behind its curtain', async t => {
  const [answer, idea, area, solution] = [object('sticky', 'Réponse'), object('sticky', 'Idée'), object('frame', 'Zone', { x: 500, w: 400, h: 300 }),
    object('frame', 'Corrigé', { x: 540, y: 60 })];
  const f = await fixture(t, [answer, idea]);
  const [owner, editor, viewer] = [await f.open(), await f.open(f.editor), await f.open(f.reader)];
  for (const source of [area, solution]) await f.write(owner, { kind: 'create', object: source });
  for (const source of [answer, idea, area, solution]) await f.pin(source);
  await f.write(owner, { kind: 'update', objectId: solution.id, patch: { frameParentId: area.id },
    expectedFrameLayout: { x: solution.x, y: solution.y, parentId: null } });
  for (const source of [answer, solution]) await status(f.cover(f.owner, 'hide', source), 200);

  const refused = async message => {
    const id = message.op?.id ?? message.id;
    const answered = editor.socket.next(reply => reply.opId === id || reply.id === id && reply.type !== 'ops');
    editor.socket.send({ draftScope: editor.snapshot.draftScope, ...message });
    const answer = await answered;
    assert.equal(answer.code, 'presentation_outline_step_hidden', answer.message);
  };
  const removal = source => ({ id: randomUUID(), kind: 'delete', objectId: source.id });
  const generations = new Map((await f.read()).steps.map(step => [step.id, step.generation]));
  await refused({ type: 'op', op: removal(answer) });
  await refused({ type: 'op-batch-delete', id: randomUUID(),
    operations: [solution, area].map(source => ({ ...removal(source), expectedCreatedRevision: generations.get(source.id) })) });
  assert.equal((await status(f.call(f.editor, f.path), 200)).objects.length, 4);

  await f.write(owner, removal(answer));
  assert.deepEqual(await f.covered(), [solution.id]);
  viewer.received.length = 0;
  const restored = await f.write(owner, { kind: 'create', object: answer });
  await viewer.socket.next(message => message.op?.id === restored);
  const [announced, operation] = [viewer.received.findIndex(covers), viewer.received.findIndex(message => message.op?.id === restored)];
  assert.ok(announced >= 0 && announced < operation, 'the curtain is known before the content');
  assert.deepEqual(viewer.received[announced].covers, (await f.open()).snapshot.outlineCovers);
  assert.deepEqual((await f.covered()).toSorted(), [answer.id, solution.id].toSorted());
  assert.deepEqual((await f.read()).steps.map(step => step.id), [answer.id, idea.id, area.id, solution.id]);

  // Le plan réécrit entre-temps ne perd pas le rideau, seulement la place.
  await f.write(owner, removal(answer));
  await status(f.change(f.editor, 'move', area, { anchorId: idea.id, side: 'before' }), 200);
  assert.deepEqual((await f.read()).steps.map(step => step.id), [area.id, solution.id, idea.id]);
  await f.restart();
  const reopened = await f.open();
  await f.write(reopened, { kind: 'create', object: answer });
  assert.deepEqual((await f.covered()).toSorted(), [answer.id, solution.id].toSorted());
  assert.deepEqual((await f.read()).steps.map(step => step.id), [area.id, solution.id, idea.id, answer.id]);
  await status(f.cover(f.owner, 'reveal', answer), 200);

  // Une étape visible reste modifiable par les éditeurs ; rétablie, elle ne revient pas seule dans le plan.
  const member = await f.open(f.editor);
  await f.write(member, removal(idea));
  await f.write(member, { kind: 'create', object: idea });
  assert.deepEqual((await f.read()).steps.map(step => step.id), [area.id, solution.id, answer.id]);
  assert.deepEqual(await f.covered(), [solution.id]);
});

test('a private round and a breakout suspend the command, then the plan is as it was', async t => {
  const [note, ...groups] = [object('sticky', 'Réponse'), object('frame', 'Groupe A', { x: 400 }), object('frame', 'Groupe B', { x: 900 })];
  const f = await fixture(t, [note, ...groups]);
  await f.pin(note);
  await status(f.cover(f.owner, 'hide', note), 200);
  const { draftScope } = await status(f.call(f.owner, f.path), 200);
  const [{ generation }] = (await f.read()).steps;
  const reveal = () => f.call(f.owner, `${f.outlinePath}/covers`, 'PATCH', { action: 'reveal', objectId: note.id, generation, draftScope });

  const { round } = await status(f.call(f.owner, `${f.path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false }), 200);
  await status(reveal(), 409, 'presentation_outline_workshop');
  await status(f.call(f.owner, `${f.path}/private-workshop`, 'POST', { action: 'close', roundId: round.id }), 200);

  const host = await f.open();
  const breakout = state => host.socket.next(({ type, session }) => type === 'breakout-state' && Boolean(session?.id) === state);
  const opened = breakout(true);
  host.socket.send({ type: 'breakout-start', draftScope: host.snapshot.draftScope,
    rooms: groups.map(({ id: frameId, text: name }) => ({ frameId, name })), assignments: [] });
  const { session } = await opened;
  await status(reveal(), 409, 'presentation_outline_workshop');
  const closed = breakout(false);
  host.socket.send({ type: 'breakout-stop', id: session.id, draftScope: host.snapshot.draftScope });
  await closed;
  assert.deepEqual(await f.covered(), [note.id]);
  await status(reveal(), 200);
  assert.deepEqual(await f.covered(), []);
});

test('a malformed, unpinned or outdated hide command is refused without touching the plan', async t => {
  const [note, free] = [object('sticky', 'Étape'), object('sticky', 'Hors du plan')];
  const f = await fixture(t, [note, free]);
  await f.pin(note);
  const { draftScope } = await status(f.call(f.owner, f.path), 200);
  const [{ generation }] = (await f.read()).steps;
  const send = (body, headers) => f.call(f.owner, `${f.outlinePath}/covers`, 'PATCH', body, headers);
  const command = { action: 'hide', objectId: note.id, generation, draftScope };
  for (const body of [{ ...command, action: 'toggle' }, { ...command, generation: '0' }, { ...command, hidden: true },
    { action: 'hide', objectId: note.id, draftScope }]) await status(send(body), 400);
  await status(send({ ...command, generation: generation + 1 }), 409, 'presentation_outline_object_changed');
  await status(f.cover(f.owner, 'hide', free), 409, 'presentation_outline_object_changed');
  await status(send({ ...command, draftScope: randomUUID() }), 403, 'write_scope_changed');
  await status(send(command, { 'X-MonApp-Account': f.editor.id }), 403);
  await status(f.call(f.owner, `${f.outlinePath}/covers`), 404);
  assert.deepEqual(await f.covered(), []);

  const owner = await f.open();
  await status(f.cover(f.owner, 'hide', note), 200);
  await f.write(owner, { kind: 'delete', objectId: note.id });
  assert.deepEqual(await f.covered(), []);
});
