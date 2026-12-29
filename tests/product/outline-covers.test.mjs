import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { unpackPreview } from '../../server/board-preview-format.mjs';
import { frameBox, newFrameStyle } from '../../server/frame-appearance.mjs';
import { gridBoard, ids, place, sticky } from './grid-board-support.mjs';
import { account, connectBoard, designate, request, startServer, temporaryDatabase } from './support.mjs';

const object = (type, text, fields = {}) => ({ id: randomUUID(), type, text, x: 20, y: 30, w: 200, h: 140, ...fields });
const negotiated = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Nesting': '1' };
const everyKind = { ...negotiated, 'X-Canevif-Outline-Objects': '1' };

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
    { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id, ...headers } });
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
  const pin = source => status(change(owner, 'add', source, { kind: source.type }, everyKind), 200);
  async function cover(actor, action, source, fields = {}) {
    const { draftScope } = await status(call(actor, path), 200);
    const { generation } = (await read(owner, everyKind)).steps.find(step => step.id === source.id) ?? { generation: 0 };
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
  const animate = (actor, facilitator = true) => designate(app.url, id, owner, actor, facilitator);
  return { dbPath: database.path, owner, editor, reader, outsider, animate, call, read, change, pin, cover, open, covered, write, path, outlinePath, status,
    async restart() { await stop(); app = await startServer(database.path, { staticDir: null }); } };
}

const covers = ({ type }) => type === 'presentation-outline-covers-changed';
const removal = ({ id: objectId }) => ({ id: randomUUID(), kind: 'delete', objectId });
const update = ({ id: objectId }, patch, fields = {}) => ({ id: randomUUID(), kind: 'update', objectId, patch, ...fields });
/** Déplacement d’un objet rangé dans une zone, tel que l’interface l’envoie. */
const framed = (source, patch) => update(source, patch, { expectedFrameLayout: { x: source.x, y: source.y, parentId: source.frameParentId ?? null } });

/** Envoie une commande que le rideau refuse, avec son motif. */
async function refuse({ socket, snapshot }, message) {
  const id = message.op?.id ?? message.id;
  const answered = socket.next(reply => reply.opId === id || reply.id === id && reply.type !== 'ops');
  socket.send({ draftScope: snapshot.draftScope, ...message });
  const answer = await answered;
  assert.equal(answer.code, 'presentation_outline_step_hidden', `${answer.type} ${answer.message}`);
}

test('only the people who facilitate hide or reveal a step, and everyone on the board learns it from the first snapshot', async t => {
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

  // Un éditeur désigné masque et révèle à son tour, tant qu’il garde ce rôle.
  await f.animate(f.editor);
  await status(f.cover(f.editor, 'hide', note), 200);
  await status(f.cover(f.editor, 'reveal', area), 200);
  assert.deepEqual(await f.covered(), [note.id]);
  await f.animate(f.editor, false);
  for (const [action, source] of [['reveal', note], ['hide', area]]) await status(f.cover(f.editor, action, source), 403, 'presentation_outline_facilitator_required');
  await status(f.cover(f.owner, 'hide', area), 200);
  await status(f.cover(f.owner, 'reveal', note), 200);

  // La commande suit la propriété du tableau.
  await status(f.call(f.owner, `${f.path}/ownership`, 'POST', { userId: f.reader.id }), 200);
  await status(f.cover(f.owner, 'reveal', area), 403);
  assert.deepEqual(await f.covered(), [area.id]);
  await status(f.cover(f.reader, 'reveal', area), 200);
  assert.deepEqual(await f.covered(), []);
});

test('no change of the plan or of the object reveals a hidden step by accident', async t => {
  const [first, hidden, last, area] = [object('sticky', 'Contexte'), object('sticky', 'Réponse'), object('text', 'Suite'),
    object('frame', 'Zone', { x: 500, w: 400, h: 300 })];
  const f = await fixture(t, [first, hidden, last, area]);
  for (const source of [first, hidden, last]) await f.pin(source);
  await status(f.cover(f.owner, 'hide', hidden), 200);
  await f.animate(f.editor);

  await status(f.change(f.editor, 'add', area, { kind: 'frame' }), 200);
  await status(f.change(f.editor, 'move', last, { anchorId: first.id, side: 'before' }), 200);
  // Un client d’avant les zones et les textes réécrit tout le plan sans connaître le masquage.
  const flat = {};
  const legacy = await f.read(f.editor, flat);
  assert.deepEqual(legacy.steps.map(step => step.id), [first.id, hidden.id]);
  await status(f.change(f.editor, 'move', first, { anchorId: hidden.id, side: 'after' }, flat), 200);
  await status(f.change(f.editor, 'remove', first), 200);
  assert.deepEqual(await f.covered(), [hidden.id]);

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

  // La retirer du plan, c’est la montrer : seul un animateur le peut.
  await f.animate(f.editor, false);
  await status(f.change(f.editor, 'remove', hidden), 403, 'presentation_outline_facilitator_required');
  assert.deepEqual(await f.covered(), [hidden.id]);
  await f.animate(f.editor);
  const announced = owner.socket.next(covers);
  await status(f.change(f.editor, 'remove', hidden), 200);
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

  const generations = new Map((await f.read()).steps.map(step => [step.id, step.generation]));
  await refuse(editor, { type: 'op', op: removal(answer) });
  await refuse(editor, { type: 'op-batch-delete', id: randomUUID(),
    operations: [solution, area].map(source => ({ ...removal(source), expectedCreatedRevision: generations.get(source.id) })) });
  await refuse(editor, { type: 'op-batch-area', id: randomUUID(), operations: [solution, area].map(removal) });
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

  // Le plan réécrit entre-temps ne perd ni le rideau ni la place : l’étape était la première.
  await f.write(owner, removal(answer));
  await status(f.change(f.owner, 'move', area, { anchorId: idea.id, side: 'before' }), 200);
  assert.deepEqual((await f.read()).steps.map(step => step.id), [area.id, solution.id, idea.id]);
  await f.restart();
  const reopened = await f.open();
  await f.write(reopened, { kind: 'create', object: answer });
  assert.deepEqual((await f.covered()).toSorted(), [answer.id, solution.id].toSorted());
  assert.deepEqual((await f.read()).steps.map(step => step.id), [answer.id, area.id, solution.id, idea.id]);
  // Une suppression groupée et son annulation ne dévoilent rien non plus.
  const together = [solution, area].map(source => ({ ...source, ...(source === solution && { frameParentId: area.id }) }));
  for (const operations of [together.map(removal), together.toReversed().map(source => ({ id: randomUUID(), kind: 'create', object: source }))]) {
    const done = reopened.socket.next(message => message.op?.id === operations[1].id || message.type === 'batch-error');
    reopened.socket.send({ type: 'op-batch-area', id: randomUUID(), draftScope: reopened.snapshot.draftScope, operations });
    assert.equal((await done).type, 'op', (await done).message);
  }
  assert.deepEqual((await f.covered()).toSorted(), [answer.id, solution.id].toSorted());
  assert.deepEqual((await f.read()).steps.map(step => step.id), [answer.id, area.id, solution.id, idea.id]);
  await status(f.cover(f.owner, 'reveal', answer), 200);

  // Une étape visible reste modifiable par les éditeurs ; rétablie, elle revient à son rang.
  const member = await f.open(f.editor);
  await f.write(member, removal(idea));
  await f.write(member, { kind: 'create', object: idea });
  assert.deepEqual((await f.read()).steps.map(step => step.id), [answer.id, area.id, solution.id, idea.id]);
  assert.deepEqual(await f.covered(), [solution.id]);
  await refuse(member, { type: 'op', op: removal(solution) });
  await f.animate(f.editor);
  await f.write(member, removal(solution));
  assert.deepEqual(await f.covered(), []);
});

test('only the people who facilitate take content out from under a curtain, whatever the command', async t => {
  const area = object('frame', 'Corrigé', { x: 500, y: 0, w: 600, h: 400 });
  const inside = object('sticky', 'Réponse', { x: 540, y: 40, frameParentId: area.id });
  const laid = object('text', 'Légende', { x: 800, y: 300, h: 40 });
  const free = object('sticky', 'Contexte', { x: 0, y: 500 });
  const link = object('connector', 'Barème', { x: 100, y: 110, w: 540, h: 460, fromId: free.id, toId: inside.id });
  const picture = object('rect', 'Schéma', { x: 1400, y: 0, w: 400, h: 300 });
  const caption = object('text', 'Titre du schéma', { x: 1420, y: 240, h: 40 });
  const f = await fixture(t, [area, inside, laid, free, link, picture, caption]);
  for (const source of [area, picture]) await f.pin(source);
  for (const source of [area, picture]) await status(f.cover(f.owner, 'hide', source), 200);
  const [owner, editor] = [await f.open(), await f.open(f.editor)];
  const read = async () => (await status(f.call(f.owner, f.path), 200)).objects;
  const before = await read();

  const exits = [framed(inside, { x: 0, frameParentId: null }), update(laid, { x: 0 }), update(laid, { w: 900 }), update(area, { w: 100 }),
    update(link, { toId: null, w: 200 }), removal(inside), removal(link), update(caption, { y: 280 }), update(picture, { x: 1500 })];
  for (const op of exits) await refuse(editor, { type: 'op', op });
  await refuse(editor, { type: 'op-batch', id: randomUUID(), operations: [update(free, { x: 20 }), update(laid, { x: 0 })] });
  const drop = [inside, free].map(source => ({ id: randomUUID(), objectId: source.id, patch: { x: source.x, y: source.y + 1_000, frameParentId: null },
    expected: { x: source.x, y: source.y, parentId: source.frameParentId ?? null, w: source.w, h: source.h, rotation: 0, groupId: null } }));
  await refuse(editor, { type: 'op-batch-frame-drop', id: drop[0].id, observedRevision: editor.snapshot.revision, operations: drop,
    frames: [{ id: area.id, x: area.x, y: area.y, w: area.w, h: area.h, parentId: null, locked: false }] });
  assert.deepEqual(await read(), before);

  // Ce qui reste masqué se modifie : le texte, la place sous le rideau, ou l’étape déplacée avec tout ce qu’elle porte.
  await f.write(editor, update(inside, { text: 'Réponse revue' }));
  await f.write(editor, framed(inside, { x: 600 }));
  const together = [framed(area, { x: 700 }), framed({ ...inside, x: 600 }, { x: 800 }), update(laid, { x: 1_000 })];
  const batchId = randomUUID();
  const moved = editor.socket.next(message => message.op?.id === together[2].id || message.id === batchId);
  editor.socket.send({ type: 'op-batch', id: batchId, draftScope: editor.snapshot.draftScope, operations: together });
  assert.equal((await moved).type, 'op', (await moved).message);
  assert.deepEqual(await f.covered(), [area.id, picture.id]);

  await f.write(owner, update(laid, { x: 0 }));
  await refuse(editor, { type: 'op', op: update(picture, { x: 1_600 }) });
  await f.animate(f.editor);
  await f.write(editor, update(picture, { x: 1_600 }));
  // Le rôle retiré, la commande suivante est de nouveau refusée.
  await f.write(owner, update(picture, { x: 1_400 }));
  await f.animate(f.editor, false);
  await refuse(editor, { type: 'op', op: update(picture, { x: 1_600 }) });
});

test('a link that its own end keeps hidden neither uncovers nor hides what is attached to it', async t => {
  const link = (text, x, y, fields) => object('connector', text, { x, y, w: 200, h: 100, ...fields });
  const step = object('rect', 'Corrigé', { x: 500, y: 0, w: 600, h: 400 });
  const under = link('', 540, 40, { fromId: step.id });
  const answer = link('Réponse 42', 540, 200);
  const beside = link('', 0, 600, { fromId: step.id });
  const shown = link('Contexte', 0, 800, { fromId: beside.id });
  const f = await fixture(t, [step, under, answer, beside, shown]);
  await f.pin(step);
  await status(f.cover(f.owner, 'hide', step), 200);
  const editor = await f.open(f.editor);
  // Sortie de dessous l’étape, la réponse reste cachée par la liaison à laquelle on l’attache.
  await f.write(editor, update(answer, { x: 0, y: 1_000, fromId: under.id }));
  await refuse(editor, { type: 'op', op: update(under, { x: 0, y: 1_200 }) });
  await refuse(editor, { type: 'op', op: update(beside, { x: 540, y: 40 }) });
  await f.write(editor, update(under, { x: 560 }));
  await f.write(editor, update(beside, { y: 700 }));
});

test('a grid that rearranges itself leaves nothing out from under a curtain', async t => {
  const g = await gridBoard(t, ids(6).map(id => sticky(id)));
  const [owner, member] = [await g.open(g.owner), await g.open(g.editor)];
  const [first, second] = await g.read().then(({ byId }) => ['n1', 'n2'].map(id => byId.get(id)));
  const curtain = { id: 'schema', type: 'rect', text: 'Schéma', x: first.x - 5, y: first.y - 5, w: second.x + second.w - first.x + 10, h: first.h + 10 };
  assert.equal((await owner.operate({ kind: 'create', object: curtain })).type, 'op');
  const { revision: observedRevision, draftScope } = await g.read(g.owner);
  const plan = `${g.path}/presentation-outline`;
  const { outline } = await status(g.call(g.owner, plan, 'GET', undefined, everyKind), 200);
  const { outline: { steps: [{ generation }] } } = await status(g.call(g.owner, plan, 'PATCH',
    { action: 'add', objectId: curtain.id, kind: 'rect', observedRevision, expectedVersion: outline.version, draftScope }, everyKind), 200);
  await status(g.call(g.owner, `${plan}/covers`, 'PATCH', { action: 'hide', objectId: curtain.id, generation, draftScope }), 200);

  // Un post-it ajouté en tête pousserait « n2 » à découvert : ni lui ni le rangement ne sont écrits.
  const added = { kind: 'create', object: sticky('n0', { frameParentId: 'grille' }), gridPlace: place(null, 0) };
  assert.equal((await member.operate(added)).code, 'presentation_outline_step_hidden');
  await g.expectOrder(ids(6));
  // Plus loin, la grille se range comme d’habitude.
  assert.equal((await member.operate({ kind: 'delete', objectId: 'n4' })).type, 'op');
  const held = ['n1', 'n2', 'n3', 'n5', 'n6'];
  await g.expectOrder(held);

  // Toute la grille ne part pas avec ce qu’elle a sous le rideau, mais elle peut s’en aller seule et revenir.
  const { byId } = await g.read();
  const removals = [...held, 'grille'].map(objectId => ({ kind: 'delete', objectId }));
  assert.equal((await member.batch(removals)).code, 'presentation_outline_step_hidden');
  await g.expectOrder(held);
  const attach = (parentId, next) => held.map(id => ({ kind: 'update', objectId: id, patch: { frameParentId: next },
    expectedFrameLayout: { x: byId.get(id).x, y: byId.get(id).y, parentId } }));
  assert.equal((await member.batch([...attach('grille', null), { kind: 'delete', objectId: 'grille' }])).code, undefined);
  const { gridArea, ...grid } = byId.get('grille');
  assert.equal((await member.batch([{ kind: 'create', object: grid, gridOrder: gridArea.noteIds }, ...attach(null, 'grille')])).code, undefined);
  await g.expectOrder(held);

  await designate(g.app.url, g.path.split('/').at(-1), g.owner, g.editor);
  assert.equal((await member.operate(added)).type, 'op');
  await g.expectOrder(['n0', ...held]);
  assert.equal((await member.batch([{ kind: 'delete', objectId: 'n0' }, ...removals])).code, undefined);
  assert.deepEqual((await g.read()).objects.map(({ id }) => id), ['schema']);
});

test('a hidden area that becomes a grid keeps its title, and what lies on it, behind the curtain', async t => {
  const area = { id: 'zone', type: 'frame', text: 'Budget', x: 1_500, y: 36, w: 400, h: 264, ...newFrameStyle };
  const label = { id: 'legende', type: 'text', text: 'Montant', x: 1_520, y: 60, w: 90, h: 30 };
  const aside = { id: 'libre', type: 'text', text: 'À côté', x: 1_520, y: -300, w: 90, h: 30 };
  const g = await gridBoard(t, ids(1).map(id => sticky(id)), { others: [area, label, aside] });
  const [owner, member] = [await g.open(g.owner), await g.open(g.editor)];
  const { revision: observedRevision, draftScope } = await g.read(g.owner);
  const plan = `${g.path}/presentation-outline`;
  const { outline } = await status(g.call(g.owner, plan, 'GET', undefined, everyKind), 200);
  const { outline: { steps: [{ generation }] } } = await status(g.call(g.owner, plan, 'PATCH',
    { action: 'add', objectId: 'zone', kind: 'frame', observedRevision, expectedVersion: outline.version, draftScope }, everyKind), 200);
  await status(g.call(g.owner, `${plan}/covers`, 'PATCH', { action: 'hide', objectId: 'zone', generation, draftScope }), 200);
  // La grille commence à ses post-it, 64 plus bas ; la zone que l’on voit garde son bord haut.
  const place = { x: area.x, y: area.y, w: area.w, h: area.h, parentId: null, noteIds: null, notes: [] };
  await status(g.call(g.owner, `${g.path}/area-layouts`, 'POST', { id: randomUUID(), draftScope, observedRevision, areaId: 'zone',
    expected: place, next: { ...place, y: 100, h: 80, noteIds: [] } }), 200);
  assert.deepEqual(frameBox((await g.read()).byId.get('zone')), { x: 1_500, y: 36, w: 400, h: 144 });

  const change = (objectId, patch) => ({ kind: 'update', objectId, patch });
  // Ni sortir ce que le titre cache, ni y glisser autre chose, ni réduire ce titre pour le découvrir.
  for (const gesture of [change('legende', { x: 2_400 }), change('legende', { y: -200 }), change('libre', { y: 60 }), change('zone', { fontSize: 14 })]) {
    assert.equal((await member.operate(gesture)).code, 'presentation_outline_step_hidden', JSON.stringify(gesture));
  }
  assert.equal((await member.operate(change('libre', { x: 2_400 }))).type, 'op');
  assert.equal((await member.operate(change('libre', { fontSize: 30 }))).type, 'op');
  assert.equal((await owner.operate(change('zone', { fontSize: 14 }))).type, 'op');
});

test('a content covered since it was placed stays whole until the step is revealed', async t => {
  const area = object('frame', 'Corrigé', { x: 0, y: 0, w: 900, h: 500 });
  const f = await fixture(t, [area]);
  await f.pin(area);
  const [from, to] = [object('sticky', 'Un', { x: 40, y: 40 }), object('sticky', 'Deux', { x: 1_200, y: 40 })];
  // La liaison et le post-it resté dehors se retirent avant celui que le rideau cache : ils doivent rester aussi.
  const objects = [object('connector', '', { x: 240, y: 110, w: 960, h: 1, fromId: from.id, toId: to.id }), to, from];
  const { draftScope } = await status(f.call(f.editor, f.path), 200);
  const placement = randomUUID();
  const withdraw = () => f.call(f.editor, `${f.path}/scene-placements`, 'POST', { action: 'undo', id: randomUUID(), draftScope, previousId: placement });
  const scene = async () => (await status(f.call(f.owner, f.path), 200)).objects.map(({ id }) => id).toSorted();
  await status(f.call(f.editor, `${f.path}/scene-placements`, 'POST', { action: 'place', id: placement, draftScope, scene: { objects } }), 201);
  await status(f.cover(f.owner, 'hide', area), 200);
  await status(withdraw(), 409, 'presentation_outline_step_hidden');
  assert.deepEqual(await scene(), [area, ...objects].map(({ id }) => id).toSorted());
  await status(f.cover(f.owner, 'reveal', area), 200);
  await status(withdraw(), 201);
  assert.deepEqual(await scene(), [area.id]);
});

test('a hidden area that is detached or wrapped in another one keeps what overflows it hidden', async t => {
  const area = object('frame', 'Corrigé', { x: 0, y: 0, w: 900, h: 600 });
  const inner = object('frame', 'Barème', { x: 40, y: 40, w: 300, h: 200, frameParentId: area.id });
  const note = object('sticky', 'Réponse', { x: 60, y: 60, w: 100, h: 100, frameParentId: inner.id });
  const mark = object('sticky', 'Repère', { x: 60, y: 400, w: 100, h: 100, frameParentId: area.id });
  const f = await fixture(t, [area, inner, note, mark]);
  await f.pin(area);
  await status(f.cover(f.owner, 'hide', area), 200);
  const editor = await f.open(f.editor);
  // Loin du rideau, la note reste cachée par sa zone.
  await f.write(editor, framed(note, { x: 2_000 }));
  await refuse(editor, { type: 'op', op: framed(inner, { frameParentId: null }) });
  // Créer une zone autour d’elle la détache aussi.
  const around = { draftScope: editor.snapshot.draftScope, requestId: randomUUID(), title: 'Autour', noteIds: [inner.id, mark.id], parentArea: true };
  const { preview: { token: previewToken } } = await status(f.call(f.editor, `${f.path}/note-clusters/preview`, 'POST', around), 200);
  await status(f.call(f.editor, `${f.path}/note-clusters`, 'POST', { ...around, previewToken }), 409, 'presentation_outline_step_hidden');
  const { objects } = await status(f.call(f.owner, f.path), 200);
  assert.deepEqual(objects.map(({ id, frameParentId }) => [id, frameParentId]),
    [[area.id, undefined], [inner.id, area.id], [note.id, inner.id], [mark.id, area.id]]);
  // Une zone cachée par sa seule place se range sous la même règle : ce qu’elle montre au-dehors ne disparaît pas.
  await f.animate(f.editor);
  await f.write(editor, framed(inner, { frameParentId: null }));
  await f.animate(f.editor, false);
  await refuse(editor, { type: 'op', op: update(inner, { frameParentId: area.id }, { expectedFrameLayout: { x: inner.x, y: inner.y, parentId: null } }) });
});

test('a gesture made of several changes is judged by where it ends, never by what happens on the way', async t => {
  const area = object('frame', 'Corrigé', { x: 0, y: 0, w: 600, h: 400 });
  const inner = object('frame', 'Barème', { x: 20, y: 20, w: 300, h: 200, frameParentId: area.id });
  // Cachée par sa seule zone : elle dépasse du rideau.
  const margin = object('frame', 'Marge', { x: 100, y: 100, w: 900, h: 80, frameParentId: inner.id });
  const session = object('frame', 'Séance', { x: 1_100, y: 0, w: 400, h: 300 });
  const question = object('sticky', 'Question', { x: 1_120, y: 20, w: 60, h: 60, frameParentId: session.id });
  const f = await fixture(t, [area, inner, margin, session, question]);
  await f.pin(area);
  await status(f.cover(f.owner, 'hide', area), 200);
  const editor = await f.open(f.editor);
  const read = async () => (await status(f.call(f.owner, f.path), 200)).objects;
  const before = await read();
  const gesture = operations => refuse(editor, { type: 'op-batch-area', id: randomUUID(), operations });
  // La zone visible passe un instant sous l’étape masquée, qui recouvre ensuite sa question.
  await gesture([framed(session, { frameParentId: inner.id }), framed(inner, { frameParentId: null }), framed(area, { x: -10, w: 1_300 })]);
  // Détachée d’abord, la zone cachée ne protégerait plus celle qu’elle contient.
  await gesture([framed(inner, { frameParentId: null }), removal(margin)]);
  assert.deepEqual(await read(), before);
});

test('moving a hidden step again and again reads a large board only so many times', async t => {
  const area = object('frame', 'Corrigé', { x: 0, y: 0, w: 600, h: 400 });
  const answer = object('sticky', 'Réponse', { x: 40, y: 40, w: 100, h: 100 });
  const crowd = Array.from({ length: 4_998 }, (_, rank) => object('rect', '', { x: 1_000 + rank * 30, w: 20, h: 20 }));
  const f = await fixture(t, [area, answer, ...crowd]);
  await f.pin(area);
  await status(f.cover(f.owner, 'hide', area), 200);
  const [owner, editor] = [await f.open(), await f.open(f.editor)];
  const attempt = async () => {
    const op = update(area, { x: 300 });
    const answered = editor.socket.next(reply => reply.opId === op.id || reply.op?.id === op.id);
    editor.socket.send({ type: 'op', draftScope: editor.snapshot.draftScope, op });
    return (await answered).code;
  };
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const codes = [];
  for (let time = 0; time < 12; time += 1) codes.push(await attempt());
  assert.deepEqual(codes, [...Array(8).fill('presentation_outline_step_hidden'), ...Array(4).fill('rate_limited')]);
  // Le reste du tableau s’écrit toujours, par cette personne aussi ; et le temps rend le crédit.
  await f.write(owner, update(crowd[0], { x: 900 }));
  await f.write(editor, update(crowd[1], { x: 900 }));
  t.mock.timers.tick(1_000);
  assert.equal(await attempt(), 'presentation_outline_step_hidden');
});

test('a turned object that changes its outline neither leaves the curtain nor slips under it', async t => {
  const turned = { w: 140, h: 140, rotation: 45, rotationActive: true };
  const picture = object('rect', 'Schéma', { x: 0, y: 0, w: 400, h: 300 });
  const round = object('sticky', 'Réponse', { ...turned, x: 2, y: 2, shape: 'ellipse' });
  const square = object('sticky', 'Question', { ...turned, x: 2, y: 150, shape: 'rounded-rectangle' });
  const tilted = object('sticky', 'Losange', { ...turned, x: 1_000, y: 0, w: 300, h: 300, shape: 'rounded-rectangle' });
  const corner = object('text', 'Pointe', { x: 945, y: 140, w: 40, h: 20 });
  const f = await fixture(t, [picture, round, square, tilted, corner]);
  for (const source of [picture, tilted]) {
    await f.pin(source);
    await status(f.cover(f.owner, 'hide', source), 200);
  }
  const editor = await f.open(f.editor);
  const outline = ({ id, x, y, w, h, shape }, next) => update({ id }, { shape: next }, { expectedFrameLayout: { x, y, parentId: null,
    stickyAppearance: { observedRevision: editor.snapshot.revision, w, h, shape, strokeWidth: 1 } } });
  for (const [source, shape] of [[round, 'rounded-rectangle'], [square, 'ellipse'], [tilted, 'ellipse']]) {
    await refuse(editor, { type: 'op', op: outline(source, shape) });
  }
  await f.animate(f.editor);
  await f.write(editor, outline(round, 'rounded-rectangle'));
});

test('whoever does not facilitate hides nothing either, so any accepted change can be undone', async t => {
  const area = object('frame', 'Séance', { x: 0, y: 0, w: 600, h: 400 });
  const root = object('frame', 'Corrigé', { x: 40, y: 40, w: 300, h: 300 });
  const step = { ...root, frameParentId: area.id };
  // Rangée à côté de l’étape et posée dessus : seule sa place la cache, et la liaison avec elle.
  const answer = object('sticky', 'Réponse', { x: 60, y: 60, w: 100, h: 100, frameParentId: area.id });
  const link = object('connector', 'Barème', { x: 160, y: 110, w: 260, h: 1, fromId: answer.id });
  const free = object('sticky', 'Question', { x: 1_000, y: 60, w: 100, h: 100 });
  const f = await fixture(t, [area, root, answer, link, free]);
  for (const source of [area, root]) await f.pin(source);
  await f.write(await f.open(), framed(root, { frameParentId: area.id }));
  await status(f.cover(f.owner, 'hide', step), 200);
  const editor = await f.open(f.editor);
  const move = by => [answer, link, step, area].map(source => (source === link ? update : framed)({ ...source, x: source.x + by.from }, { x: source.x + by.to }));
  const send = async operations => {
    const [id, last] = [randomUUID(), operations.at(-1).id];
    const answered = editor.socket.next(message => message.id === id || message.op?.id === last);
    editor.socket.send({ type: 'op-batch', id, draftScope: editor.snapshot.draftScope, operations });
    assert.equal((await answered).type, 'op', (await answered).message);
  };

  await refuse(editor, { type: 'op', op: update(free, { x: 80 }) });
  await refuse(editor, { type: 'op', op: update(step, { w: 1_200 }) });
  await refuse(editor, { type: 'op-batch', id: randomUUID(), operations: move({ from: 0, to: 950 }) });
  // Ailleurs, la zone part avec son étape masquée, et revient.
  await send(move({ from: 0, to: 2_000 }));
  await send(move({ from: 2_000, to: 0 }));

  await f.animate(f.editor);
  await f.write(editor, update(free, { x: 80 }));
  await f.write(editor, update(free, { x: 1_000 }));
  await send(move({ from: 0, to: 950 }));
  assert.deepEqual(await f.covered(), [step.id]);
});

test('the plan hides up to two hundred steps, restored ones included', async t => {
  const notes = Array.from({ length: 202 }, (_, rank) => object('sticky', `Étape ${rank + 1}`, { x: rank * 220 }));
  const f = await fixture(t, notes);
  await f.pin(notes[0]);
  const database = new DatabaseSync(f.dbPath);
  try {
    const { board, objects } = await status(f.call(f.owner, f.path), 200);
    assert.equal(objects.length, notes.length);
    const generations = new Map(database.prepare('SELECT id, created_revision AS generation FROM board_objects WHERE board_id = ?').all(board.id)
      .map(({ id, generation }) => [id, generation]));
    // Deux étapes visibles, puis deux cents masquées.
    const steps = notes.map(({ id }, rank) => ({ id, generation: generations.get(id), ...(rank > 1 && { hidden: true }) }));
    database.prepare('UPDATE board_presentation_outlines SET steps = ? WHERE board_id = ?').run(JSON.stringify(steps), board.id);
  } finally { database.close(); }
  assert.equal((await f.covered()).length, 200);
  await status(f.cover(f.owner, 'hide', notes[0]), 409, 'presentation_outline_hidden_limit');

  // Supprimée, une étape libère sa place ; elle ne la reprend pas si le plan est plein entre-temps.
  const owner = await f.open();
  await f.write(owner, removal(notes[2]));
  await status(f.cover(f.owner, 'hide', notes[0]), 200);
  const back = { id: randomUUID(), kind: 'create', object: notes[2] };
  const answer = owner.socket.next(message => message.opId === back.id || message.op?.id === back.id);
  owner.socket.send({ type: 'op', draftScope: owner.snapshot.draftScope, op: back });
  assert.equal((await answer).code, 'presentation_outline_hidden_limit');
  await status(f.cover(f.owner, 'reveal', notes[3]), 200);
  await f.write(owner, { kind: 'create', object: notes[2] });
  const covered = await f.covered();
  assert.deepEqual([covered.length, covered.includes(notes[0].id), covered.includes(notes[2].id)], [200, true, true]);
});

test('the home thumbnail hides what the board hides, without waiting for the next change', async t => {
  const area = object('frame', 'Corrigé', { x: 0, y: 0, w: 600, h: 400 });
  const [inside, free] = [object('sticky', 'Réponse', { x: 40, y: 40, frameParentId: area.id }), object('sticky', 'Question', { x: 700, y: 40 })];
  const f = await fixture(t, [area, inside, free]);
  await f.pin(area);
  const thumbnail = async () => {
    const data = await status(f.call(f.reader, `${f.path}/preview`), 200);
    return { revision: data.revision, texts: unpackPreview(data).map(({ text }) => text).toSorted() };
  };
  const open = await thumbnail();
  assert.deepEqual(open.texts, ['Corrigé', 'Question', 'Réponse']);
  await status(f.cover(f.owner, 'hide', area), 200);
  assert.deepEqual(await thumbnail(), { revision: open.revision, texts: ['Question', 'Étape masquée'] });
  await status(f.cover(f.owner, 'reveal', area), 200);
  assert.deepEqual(await thumbnail(), open);
});

test('what was deleted under a curtain never comes back uncovered', async t => {
  const area = object('frame', 'Corrigé', { x: 500, y: 0, w: 600, h: 400 });
  const [inside, overhang] = [object('sticky', 'Réponse', { x: 540, y: 40, frameParentId: area.id }), object('sticky', 'Barème', { x: 1_000, y: 40, frameParentId: area.id })];
  const link = object('connector', 'Deux points', { x: 100, y: 110, w: 440, h: 1, toId: inside.id });
  const f = await fixture(t, [area, inside, overhang, link]);
  await f.pin(area);
  await status(f.cover(f.owner, 'hide', area), 200);
  const owner = await f.open();
  const deletions = new Map();
  for (const source of [link, inside, overhang, area]) {
    const op = removal(source);
    const commit = owner.socket.next(message => message.op?.id === op.id);
    owner.socket.send({ type: 'op', draftScope: owner.snapshot.draftScope, op });
    deletions.set(source, (await commit).revision);
  }
  const recover = async (actor, source) => {
    const { draftScope } = await status(f.call(actor, f.path), 200);
    return f.call(actor, `${f.path}/history/${deletions.get(source)}`, 'POST', { operationId: randomUUID(), draftScope });
  };
  for (const source of [link, inside, overhang]) await status(recover(f.editor, source), 409, 'presentation_outline_step_hidden');
  // Ni l’étape : agrandie, elle cacherait le tableau ; réduite, elle laisserait revenir à découvert ce qu’elle cachait.
  await status(recover(f.editor, area), 409, 'presentation_outline_step_hidden');
  const editor = await f.open(f.editor);
  const creation = source => ({ id: randomUUID(), kind: 'create', object: source });
  for (const fields of [{}, { x: -5_000, y: -5_000, w: 10_000, h: 10_000 }, { w: 40, h: 40 }]) {
    await refuse(editor, { type: 'op', op: creation({ ...area, ...fields }) });
    await refuse(editor, { type: 'op-batch-area', id: randomUUID(), operations: [creation(object('sticky', 'À côté', { x: 2_000 })), creation({ ...area, ...fields })] });
  }
  assert.deepEqual((await status(f.call(f.editor, f.path), 200)).objects, []);

  // Une personne qui anime la remet, avec son rideau. Ce qui tient dessous peut alors revenir ; ce qui en dépasserait l’attend aussi.
  await status(recover(f.owner, area), 200);
  assert.deepEqual(await f.covered(), [area.id]);
  // Une liaison attend l’objet caché qui la cachait : sans lui, son étiquette se lirait.
  await status(recover(f.editor, link), 409, 'presentation_outline_step_hidden');
  await status(recover(f.editor, inside), 200);
  await status(recover(f.editor, link), 200);
  await status(recover(f.editor, overhang), 409, 'presentation_outline_step_hidden');
  await f.animate(f.editor);
  await status(recover(f.editor, overhang), 200);
  assert.deepEqual((await status(f.call(f.editor, f.path), 200)).objects.map(({ id }) => id).toSorted(), [area, inside, overhang, link].map(({ id }) => id).toSorted());
});

test('in a full room, the restored curtain is announced after the deletion and before the content', async t => {
  const answer = object('sticky', 'Réponse');
  const f = await fixture(t, [answer]);
  await f.pin(answer);
  await status(f.cover(f.owner, 'hide', answer), 200);
  const owner = await f.open();
  const [viewer] = await Promise.all(Array.from({ length: 24 }, () => f.open(f.reader)));
  const [deletion, restoration] = [removal(answer), { id: randomUUID(), kind: 'create', object: answer }];
  for (const op of [deletion, restoration]) owner.socket.send({ type: 'op', draftScope: owner.snapshot.draftScope, op });
  await viewer.socket.next(message => message.op?.id === restoration.id);
  const events = viewer.received.flatMap(message => message.type === 'ops' ? message.operations.map(({ op }) => op.id) : message.op?.id ?? (covers(message) ? 'rideau' : []));
  assert.deepEqual(events, [deletion.id, 'rideau', restoration.id]);
  assert.deepEqual(await f.covered(), [answer.id]);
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

test('whoever hides a step learns that a read token given earlier still shows it', async t => {
  const answer = object('sticky', 'Réponse');
  const f = await fixture(t, [answer]);
  await f.pin(answer);
  const hide = async () => (await status(f.cover(f.owner, 'hide', answer), 200)).readableElsewhere;
  assert.equal(await hide(), undefined);
  const { grant } = await status(f.call(f.owner, `${f.path}/read-grants`, 'POST', { label: 'Export du soir', lifetime: '1h' }), 201);
  assert.equal(await hide(), true);
  assert.equal((await status(f.cover(f.owner, 'reveal', answer), 200)).readableElsewhere, undefined);
  await status(f.call(f.owner, `${f.path}/read-grants/${grant.id}`, 'DELETE'), 200);
  assert.equal(await hide(), undefined);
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
  await status(send(command, { 'X-Canevif-Account': f.editor.id }), 403);
  await status(f.call(f.owner, `${f.outlinePath}/covers`), 404);
  assert.deepEqual(await f.covered(), []);

  const owner = await f.open();
  await status(f.cover(f.owner, 'hide', note), 200);
  await f.write(owner, { kind: 'delete', objectId: note.id });
  assert.deepEqual(await f.covered(), []);
});

test('un grand groupe refuse un objet sous une étape masquée, sauf à qui peut la révéler', async t => {
  const [step, under, apart] = [object('frame', 'Étape', { w: 400, h: 400 }), object('sticky', 'Dessous', { x: 60, y: 60 }), object('sticky', 'À côté', { x: 2_000 })];
  const f = await fixture(t, [step, under, apart]);
  await f.pin(step);
  await status(f.cover(f.owner, 'hide', step), 200);
  const [owner, editor] = [await f.open(f.owner), await f.open(f.editor)];
  const send = async ({ socket, snapshot }, groupId, expectedGroupId, objects) => {
    const id = randomUUID();
    const operations = objects.map(({ id: objectId }) => ({ id: randomUUID(), kind: 'update', objectId, patch: { groupId }, expectedGroupId }));
    return socket.answer({ type: 'op-batch-group', id, draftScope: snapshot.draftScope, operations }, message => message.id === id || message.op?.id === operations.at(-1).id);
  };
  const refused = await send(editor, 'ensemble', null, [apart, under]);
  assert.equal(refused.code, 'presentation_outline_step_hidden');
  const scene = async () => (await status(f.call(f.owner, f.path), 200)).objects.map(({ groupId }) => groupId ?? null);
  assert.deepEqual(await scene(), [null, null, null]);
  // Un geste seul ou un petit lot suit la même règle.
  const alone = source => update(source, { groupId: 'ensemble' });
  await refuse(editor, { type: 'op', op: alone(under) });
  await refuse(editor, { type: 'op-batch', id: randomUUID(), operations: [alone(apart), alone(under)] });
  assert.deepEqual(await scene(), [null, null, null]);
  assert.equal((await send(owner, 'ensemble', null, [apart, under])).type, 'op');
  assert.equal((await scene()).filter(Boolean).length, 2);
});
