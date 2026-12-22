import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { copiedContent, fullContent, picture } from './portable-content.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const note = (text = 'Idée', more = {}) => ({ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 160, h: 160, text, fill: '#fff2a8', ...more });
const everything = [['richText', '1'], ['richTextLists', '1'], ['richTextLinks', '1'], ['richTextShapeLabels', '1'], ['richTextCells', '1'],
  ['richCopy', '1'], ['tableRowLayouts', '1'], ['prototypeBranches', '1']];

async function launch(t) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
    await database.close();
  });
  const owner = await account(app.url, 'Camille');
  const create = async (body = {}) => {
    const { status, data } = await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Atelier', ...body } });
    assert.equal(status, 201);
    return data.board.id;
  };
  const ask = (actor, path, method = 'GET', body, headers = {}) =>
    request(app.url, path, { cookie: actor?.cookie, method, body, headers: { ...(actor && { 'X-MonApp-Account': actor.id }), ...headers } });
  async function open(boardId, actor = owner, query = everything) {
    const live = connectBoard(app.url, boardId, actor.cookie, [['account', actor.id], ...query]);
    sockets.push(live);
    await live.open;
    return { live, snapshot: await live.next(message => message.type === 'snapshot') };
  }
  return { url: app.url, database, owner, create, ask, open, board: await create(),
    share: async (boardId, actor, role) => assert.equal((await ask(owner, `/api/boards/${boardId}/share`, 'POST', { email: actor.email, role })).status, 200),
    archive: async (boardId, actor = owner) => (await ask(actor, `/api/boards/${boardId}/native-archive`, 'GET', undefined, {
      'X-MonApp-Native-Archive-Version': '3', 'X-MonApp-Native-Archive-Links': '1', 'X-MonApp-Native-Archive-Shape-Labels': '1',
      'X-MonApp-Native-Archive-Cell-Formats': '1' })).data };
}
const placing = (f, boardId, body, actor = f.owner, headers) => f.ask(actor, `/api/boards/${boardId}/scene-placements`, 'POST', body, headers);
const name = entry => entry.id ?? entry.objectId ?? entry.label;
const byId = list => [...list].sort((a, b) => name(a).localeCompare(name(b)));
/** Le contenu d’un tableau sans son numéro de révision ni l’ordre de ses objets. */
function content({ objects, textFormats, gridAreas, tableFields, tableFormulas, tableRowLayouts, tableTextFormats, stickyTags }) {
  return Object.fromEntries(Object.entries({ objects, textFormats, gridAreas, tableFields, tableFormulas, tableRowLayouts, tableTextFormats, stickyTags })
    .flatMap(([field, value]) => value?.length ? [[field, byId(value)]] : []));
}
function denied(response, status, code) {
  assert.equal(response.status, status, JSON.stringify(response.data));
  assert.equal(response.data.code, code);
}

test('un contenu complet arrive en une fois, se retire en une fois et se repose sous les mêmes identifiants', async t => {
  const f = await launch(t);
  // L’archive d’un tableau ne garde pas les fonds de texte ; un essai à part les suit.
  const { textBackgrounds, ...source } = fullContent();
  const { status, data } = await f.ask(f.owner, '/api/boards/import', 'POST', { format: 'canevif-board', version: 3, name: 'Source', scene: source },
    { 'X-MonApp-Native-Archive-Shape-Labels': '1', 'X-MonApp-Native-Archive-Cell-Formats': '1' });
  assert.equal(status, 201, JSON.stringify(data));
  const reference = await f.archive(data.board.id);
  assert.equal(reference.objects.length, source.objects.length);

  const { live, snapshot } = await f.open(f.board);
  const kept = note('Déjà là');
  live.send({ type: 'op', op: { id: randomUUID(), kind: 'create', object: kept } });
  await live.next(message => message.type === 'op');
  const { revision: exported, archiveVersion, ...exact } = reference;
  const { scene, ids } = copiedContent(exact, 1000, -250);
  const id = randomUUID();
  const { draftScope } = snapshot;
  const placed = await placing(f, f.board, { action: 'place', id, draftScope, scene });
  assert.equal(placed.status, 201, JSON.stringify(placed.data));
  assert.deepEqual(placed.data.receipt, { id, action: 'place', revision: 1 + scene.objects.length });

  const after = await f.archive(f.board);
  assert.deepEqual(content({ ...after, objects: after.objects.filter(object => object.id !== kept.id) }), content(scene));
  const frame = after.objects.find(object => object.id === ids.get(source.objects[0].id));
  assert.deepEqual([frame.x, frame.y], [1000, -250]);

  const undone = await placing(f, f.board, { action: 'undo', id: randomUUID(), draftScope, previousId: id });
  assert.equal(undone.status, 201, JSON.stringify(undone.data));
  assert.equal(undone.data.receipt.revision, 1 + 2 * scene.objects.length);
  assert.deepEqual((await f.archive(f.board)).objects.map(object => object.text), ['Déjà là']);
  const leftovers = new DatabaseSync(f.database.path);
  try {
    for (const table of ['board_rich_text', 'board_rich_table_cells', 'board_table_fields', 'board_table_formula_layouts', 'board_table_row_layouts', 'board_object_preimages']) {
      assert.equal(leftovers.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE board_id = ?`).get(f.board).count, 0, table);
    }
  } finally { leftovers.close(); }

  // Sans dépendance ni double de carte, rétablir garde les identifiants : les gestes suivants de l’historique restent rejouables.
  const linked = new Set(scene.objects.filter(object => object.cardDependency || object.cardMirrorOf).map(object => object.id));
  const again = { ...scene, objects: scene.objects.filter(object => !linked.has(object.id)) };
  const restored = await placing(f, f.board, { action: 'place', id: randomUUID(), draftScope, scene: again });
  assert.equal(restored.status, 201, JSON.stringify(restored.data));
  const back = await f.archive(f.board);
  assert.deepEqual(content({ ...back, objects: back.objects.filter(object => object.id !== kept.id) }), content(again));
});

const texts = async (f, boardId = f.board) => (await f.ask(f.owner, `/api/boards/${boardId}`)).data.objects.map(object => object.text).toSorted();
async function placed(f, objects, { boardId = f.board, actor = f.owner, ...scene } = {}) {
  const { live, snapshot } = await f.open(boardId, actor);
  const { draftScope } = snapshot;
  const id = randomUUID();
  const response = await placing(f, boardId, { action: 'place', id, draftScope, scene: { objects, ...scene } }, actor);
  assert.equal(response.status, 201, JSON.stringify(response.data));
  await live.next(message => message.type === 'op' && message.revision === response.data.receipt.revision);
  const change = async operation => {
    const op = { id: randomUUID(), ...operation };
    live.send({ type: 'op', op });
    return live.next(message => message.op?.id === op.id || message.opId === op.id);
  };
  return { id, live, draftScope, change, revision: response.data.receipt.revision,
    undo: (previousId = id, undoId = randomUUID(), restored) => placing(f, boardId, { action: 'undo', id: undoId, draftScope, previousId, restored }, actor) };
}

test('un envoi répété ne pose et ne retire qu’une fois', async t => {
  const f = await launch(t);
  const { draftScope } = (await f.open(f.board)).snapshot;
  const body = { action: 'place', id: randomUUID(), draftScope, scene: { objects: [note('A'), note('B', { x: 200 })] } };
  const responses = await Promise.all([1, 2, 3, 4].map(() => placing(f, f.board, body)));
  assert.deepEqual(responses.map(({ status }) => status).toSorted(), [200, 200, 200, 201]);
  assert.ok(responses.every(({ data }) => data.receipt.revision === 2));
  denied(await placing(f, f.board, { ...body, scene: { objects: [note('C')] } }), 409, 'scene_placement_conflict');
  const back = { action: 'undo', id: randomUUID(), draftScope, previousId: body.id };
  assert.deepEqual((await Promise.all([1, 2, 3].map(() => placing(f, f.board, back)))).map(({ status }) => status).toSorted(), [200, 200, 201]);
  assert.deepEqual(await texts(f), []);
  denied(await placing(f, f.board, { ...back, previousId: randomUUID() }), 409, 'scene_placement_conflict');
  denied(await placing(f, f.board, { ...back, id: randomUUID(), previousId: back.id }), 409, 'scene_placement_conflict');
  // L’envoi d’origine revient bien après : il confirme sa pose passée sans rien remettre.
  assert.equal((await placing(f, f.board, body)).status, 200);
  assert.deepEqual(await texts(f), []);
});

test('chaque participant reçoit la pose et le retrait, avec les formats que sa page comprend', async t => {
  const f = await launch(t);
  const [reader, old] = await Promise.all([account(f.url, 'Robin'), account(f.url, 'Noa')]);
  await f.share(f.board, reader, 'viewer');
  await f.share(f.board, old, 'editor');
  const watching = await f.open(f.board, reader);
  const previous = await f.open(f.board, old, []);
  const { scene, ids } = copiedContent(fullContent());
  const own = await placed(f, scene.objects, Object.fromEntries(Object.entries(scene).filter(([field]) => field !== 'objects')));
  const total = scene.objects.length;
  const creations = [];
  for (let revision = 1; revision <= total; revision++) creations.push(await watching.live.next(message => message.type === 'op' && message.revision === revision));
  assert.ok(creations.every(({ op, userId }) => op.kind === 'create' && userId === f.owner.id && op.scenePlacement === undefined));
  assert.deepEqual(new Set(creations.map(({ op }) => op.object.id)), new Set(ids.values()));
  const formatted = creations.filter(({ textFormat }) => textFormat).map(({ op }) => op.object.id).toSorted();
  assert.deepEqual(formatted, scene.textFormats.map(({ objectId }) => objectId).toSorted());
  const table = creations.find(({ tableTextFormat }) => tableTextFormat);
  assert.equal(table.op.object.id, scene.tableFields[0].objectId);
  assert.deepEqual(table.tableTextFormat, scene.tableTextFormats[0].format);
  assert.equal(table.tableFields.fields.length, 4);
  const plain = await previous.live.next(message => message.type === 'op' && message.revision === total);
  assert.equal(plain.tableTextFormat, undefined);
  assert.equal((await own.undo()).status, 201);
  const last = await watching.live.next(message => message.type === 'op' && message.revision === 2 * total);
  assert.deepEqual([last.op.kind, last.op.expectedCreatedRevision, last.op.scenePlacement], ['delete', 1, undefined]);
});

test('un contenu de plusieurs photos passe en plusieurs envois et s’annule sans les renvoyer', async t => {
  const f = await launch(t);
  const viewer = await account(f.url, 'Robin');
  await f.share(f.board, viewer, 'viewer');
  const { live } = await f.open(f.board, viewer);
  const sizes = [];
  live.socket.on('message', raw => sizes.push(raw.length));
  const photos = Array.from({ length: 8 }, (_, index) => ({ id: randomUUID(), type: 'image', x: index * 120, y: 0, w: 100, h: 100, url: picture(740_000) }));
  const own = await placed(f, photos);
  await live.next(message => message.type === 'op' && message.revision === 8);
  assert.equal(sizes.filter(size => size > 700_000).length, 8);
  assert.ok(Math.max(...sizes) < 1024 * 1024);
  sizes.length = 0;
  assert.equal((await own.undo()).status, 201);
  await live.next(message => message.type === 'op' && message.revision === 16);
  assert.ok(sizes.reduce((sum, size) => sum + size, 0) < 10_000);
  assert.deepEqual(await texts(f), []);
});

test('l’annulation retire un contenu inchangé, même après des gestes eux-mêmes annulés', async t => {
  const f = await launch(t);
  const [first, second, third] = [note('Un'), note('Deux', { x: 200 }), note('Trois', { x: 400 })];
  const own = await placed(f, [first, second, third]);
  assert.equal((await own.change({ kind: 'update', objectId: first.id, patch: { x: 900, tags: ['Vu'] }, expectedTags: [] })).type, 'op');
  denied(await own.undo(), 409, 'scene_placement_changed');
  assert.deepEqual(await texts(f), ['Deux', 'Trois', 'Un']);
  assert.equal((await own.change({ kind: 'update', objectId: first.id, patch: { x: 0, tags: [] }, expectedTags: ['Vu'] })).type, 'op');
  // Un objet déjà supprimé à la main ne bloque pas le reste ; un objet étranger reste en place.
  assert.equal((await own.change({ kind: 'delete', objectId: second.id })).type, 'op');
  assert.equal((await own.change({ kind: 'create', object: note('Étranger') })).type, 'op');
  assert.equal((await own.undo()).status, 201);
  assert.deepEqual(await texts(f), ['Étranger']);
});

test('un geste annulé qui laisse une valeur par défaut ne retient pas le contenu', async t => {
  const f = await launch(t);
  const [first, second] = [note('Un', { opacity: 0.5 }), note('Deux', { x: 200 })];
  const text = { id: randomUUID(), type: 'text', x: 0, y: 300, w: 200, h: 40, text: 'Titre' };
  const own = await placed(f, [first, second, text]);
  const undo = fields => own.undo(own.id, randomUUID(), [{ objectId: first.id, fields }]);
  // La page écrit ces valeurs en annulant une mise au premier plan et une couleur de texte.
  assert.equal((await own.change({ kind: 'update', objectId: first.id, patch: { layer: 0, textColor: '#202020' } })).type, 'op');
  denied(await own.undo(), 409, 'scene_placement_changed');
  denied(await undo({ layer: 0 }), 409, 'scene_placement_changed');
  denied(await undo({ layer: 0, textColor: '#ff0000' }), 409, 'scene_placement_changed');
  // Un réglage que le contenu portait déjà ne passe jamais pour une valeur par défaut.
  assert.equal((await own.change({ kind: 'update', objectId: first.id, patch: { opacity: 1 } })).type, 'op');
  denied(await undo({ layer: 0, textColor: '#202020', opacity: 1 }), 409, 'scene_placement_changed');
  assert.equal((await own.change({ kind: 'update', objectId: first.id, patch: { opacity: 0.5 } })).type, 'op');
  // La page réajuste la hauteur d’un texte à chaque mise en forme ; sa largeur, elle, est choisie.
  assert.equal((await own.change({ kind: 'update', objectId: text.id, patch: { h: 35, w: 180 } })).type, 'op');
  denied(await undo({ layer: 0, textColor: '#202020' }), 409, 'scene_placement_changed');
  assert.equal((await own.change({ kind: 'update', objectId: text.id, patch: { w: 200 } })).type, 'op');
  assert.equal((await undo({ layer: 0, textColor: '#202020' })).status, 201);
  assert.deepEqual(await texts(f), []);
  for (const restored of [{}, [null], [{ objectId: first.id }], [{ objectId: first.id, fields: [] }], [{ objectId: first.id, fields: {}, more: 1 }],
    Array.from({ length: 201 }, () => ({ objectId: first.id, fields: {} })), [{ objectId: first.id, fields: { text: 'x'.repeat(300_000) } }]]) {
    denied(await own.undo(own.id, randomUUID(), restored), 400, 'invalid_request');
  }
});

test('l’annulation garde ce que d’autres ont confié, noté, coloré ou rendu', async t => {
  const f = await launch(t);
  const other = await account(f.url, 'Robin');
  await f.share(f.board, other, 'editor');
  const { live, snapshot } = await f.open(f.board, other, [...everything, ['textBackgrounds', '1']]);
  const write = async (operation, message = {}) => {
    const op = { id: randomUUID(), ...operation };
    live.send({ type: 'op', op, ...message });
    const answer = await live.next(received => received.op?.id === op.id || received.opId === op.id);
    assert.notEqual(answer.type, 'error', JSON.stringify(answer));
  };
  const text = (fields = {}) => ({ id: randomUUID(), type: 'text', x: 0, y: 400, w: 200, h: 40, text: 'Titre', ...fields });
  for (const [object, attach, code] of [
    [{ id: randomUUID(), type: 'card', x: 0, y: 0, w: 240, h: 120, text: 'Livrer', cardStatus: 'todo' },
      card => write({ kind: 'update', objectId: card.id, patch: { cardAssigneeId: f.owner.id } }), 'scene_placement_referenced'],
    [{ id: randomUUID(), type: 'frame', x: 900, y: 0, w: 300, h: 200, text: 'Étape' }, async frame => {
      const path = `/api/boards/${f.board}/presenter-notes/${frame.id}`;
      const { frameRevision, version } = (await f.ask(other, path)).data.note;
      const { status, data } = await f.ask(other, path, 'PUT', { frameRevision, expectedVersion: version, text: 'À dire' });
      assert.equal(status, 200, JSON.stringify(data));
    }, 'scene_placement_referenced'],
    [text(), (object, { revision }) => write({ kind: 'update', objectId: object.id, patch: {}, expectedTextBackground: { observedRevision: revision, expectedColor: null, color: '#ffe08a' } },
      { type: 'op-text-background', draftScope: snapshot.draftScope }), 'scene_placement_changed'],
    [note('Rendu'), async object => {
      await write({ kind: 'delete', objectId: object.id });
      await write({ kind: 'create', object });
    }, 'scene_placement_changed'],
  ]) {
    const own = await placed(f, [object]);
    await live.next(message => message.type === 'op' && message.op.object?.id === object.id);
    await attach(object, own);
    denied(await own.undo(), 409, code);
    assert.ok((await f.ask(f.owner, `/api/boards/${f.board}`)).data.objects.some(({ id }) => id === object.id), object.type);
  }
});

test('un fond de texte arrive avec son texte et repart avec lui', async t => {
  const f = await launch(t);
  const query = [...everything, ['textBackgrounds', '1']];
  const { live, snapshot } = await f.open(f.board, f.owner, query);
  const text = { id: randomUUID(), type: 'text', x: 0, y: 0, w: 200, h: 40, text: 'Titre' };
  const scene = { objects: [text], textBackgrounds: [{ objectId: text.id, color: '#ffe08a' }] };
  const id = randomUUID();
  assert.equal((await placing(f, f.board, { action: 'place', id, draftScope: snapshot.draftScope, scene })).status, 201);
  assert.equal((await live.next(message => message.op?.id === id)).textBackground, '#ffe08a');
  const shown = async () => (await f.open(f.board, f.owner, query)).snapshot.textBackgrounds;
  assert.deepEqual(await shown(), [{ objectId: text.id, color: '#ffe08a' }]);
  assert.equal((await placing(f, f.board, { action: 'undo', id: randomUUID(), draftScope: snapshot.draftScope, previousId: id })).status, 201);
  assert.deepEqual(await shown(), []);
  const plain = randomUUID();
  assert.equal((await placing(f, f.board, { action: 'place', id: plain, draftScope: snapshot.draftScope, scene: { objects: [text] } })).status, 201);
  assert.deepEqual(await shown(), []);
  for (const textBackgrounds of ['#ffe08a', [{ objectId: text.id }], [{ objectId: text.id, color: 'jaune' }], [{ objectId: randomUUID(), color: '#ffe08a' }],
    [{ objectId: text.id, color: '#ffe08a' }, { objectId: text.id, color: '#ffe08a' }]]) {
    denied(await placing(f, f.board, { action: 'place', id: randomUUID(), draftScope: snapshot.draftScope, scene: { objects: [{ ...text }], textBackgrounds } }), 400, 'invalid_request');
  }
});

test('un tableau bien rempli refuse un contenu lourd, pas un contenu léger, et s’ouvre toujours', async t => {
  const f = await launch(t);
  const photos = count => Array.from({ length: count }, (_, index) => ({ id: randomUUID(), type: 'image', x: index * 120, y: 0, w: 100, h: 100, url: picture(740_000) }));
  const { draftScope } = await placed(f, photos(7));
  const heavy = await placing(f, f.board, { action: 'place', id: randomUUID(), draftScope, scene: { objects: photos(2) } });
  denied(heavy, 413, 'scene_placement_board_full');
  assert.equal((await f.ask(f.owner, `/api/boards/${f.board}`)).data.objects.length, 7);
  assert.equal((await placing(f, f.board, { action: 'place', id: randomUUID(), draftScope, scene: { objects: [note('Léger')] } })).status, 201);
  assert.equal((await f.open(f.board)).snapshot.objects.length, 8);
});

test('un numéro déjà refusé par le tableau ne désigne aucune pose', async t => {
  const f = await launch(t);
  const { live, snapshot } = await f.open(f.board);
  const id = randomUUID();
  live.send({ type: 'op', op: { id, kind: 'update', objectId: randomUUID(), patch: { x: 10 } } });
  const refused = await live.next(message => message.op?.id === id || message.opId === id);
  assert.equal(refused.type, 'error');
  denied(await placing(f, f.board, { action: 'place', id, draftScope: snapshot.draftScope, scene: { objects: [note()] } }), 409, 'scene_placement_conflict');
  denied(await placing(f, f.board, { action: 'undo', id: randomUUID(), draftScope: snapshot.draftScope, previousId: id }), 409, 'scene_placement_conflict');
});

test('l’annulation garde un contenu verrouillé, ou auquel quelqu’un a ajouté quelque chose', async t => {
  const f = await launch(t);
  const path = `/api/boards/${f.board}`;
  const attempt = async (...request) => {
    const { status, data } = await f.ask(f.owner, ...request);
    assert.ok(status < 300, JSON.stringify(data));
    return data;
  };
  const vote = randomUUID();
  for (const [attach, status, code] of [
    [(own, object) => own.change({ kind: 'update', objectId: object.id, patch: { locked: true } }), 409, 'object_locked'],
    [(own, object) => attempt(`${path}/comments`, 'POST', { text: 'À garder', objectId: object.id }), 409, 'scene_placement_referenced'],
    [(own, object) => own.change({ kind: 'create', object: { id: randomUUID(), type: 'connector', x: 0, y: 0, w: 50, h: 0, fromId: object.id } }), 409, 'scene_placement_referenced'],
    [async (own, object) => {
      const reactions = `${path}/sticky-reactions/${object.id}`;
      const { createdRevision } = await attempt(`${reactions}?revision=${own.revision}`);
      return attempt(reactions, 'PUT', { createdRevision, kind: 'approve', present: true });
    }, 409, 'scene_placement_referenced'],
    [async ({ draftScope, revision }, object) => {
      const { outline } = await attempt(`${path}/presentation-outline`);
      return attempt(`${path}/presentation-outline`, 'PATCH',
        { action: 'add', objectId: object.id, expectedVersion: outline.version, draftScope, observedRevision: revision });
    }, 409, 'scene_placement_referenced'],
    [async (own, object) => {
      await attempt(`${path}/voting`, 'POST', { action: 'start', id: vote, name: 'Priorités', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null });
      return attempt(`${path}/voting`, 'POST', { action: 'vote', id: vote, expectedVersion: 0, votes: [object.id] });
    }, 409, 'scene_placement_referenced'],
  ]) {
    const object = note(randomUUID());
    const own = await placed(f, [object, note('Voisin', { x: 300 })]);
    const attached = await attach(own, object);
    assert.notEqual(attached.type, 'error', JSON.stringify(attached));
    denied(await own.undo(), status, code);
    assert.ok((await texts(f)).includes(object.text));
  }
});

test('une étiquette arrive avec sa couleur, sans changer celles que le tableau emploie déjà', async t => {
  const f = await launch(t);
  const { live, snapshot } = await f.open(f.board);
  const { draftScope } = snapshot;
  const received = [];
  live.socket.on('message', raw => received.push(JSON.parse(raw.toString())));
  const tags = async () => (await f.ask(f.owner, `/api/boards/${f.board}`)).data.boardTags.tags;
  const write = async op => {
    const id = randomUUID();
    live.send({ type: 'op', op: { id, ...op } });
    await live.next(message => message.type === 'op' && message.op.id === id);
  };
  // « Urgent » a déjà sa couleur ici ; « Idée » y est employée sans couleur.
  const here = note('Déjà là', { tags: ['Idée'] });
  await write({ kind: 'create', object: here });
  await write({ kind: 'update', objectId: here.id, patch: { tags: ['Idée', 'Urgent'] }, expectedTags: ['Idée'],
    boardTags: { expected: [], next: [{ label: 'Urgent', color: '#cc2222' }] } });
  const own = [{ label: 'Urgent', color: '#cc2222' }];
  const adopted = [...own, { label: 'Terrain', color: '#2266cc' }];
  assert.deepEqual(await tags(), own);

  const scene = { objects: [note('Apporté', { tags: ['Urgent', 'Idée', 'Terrain'] })],
    stickyTags: ['Urgent', 'Idée', 'Terrain'].map(label => ({ label, color: '#2266cc' })) };
  const place = async () => {
    const id = randomUUID();
    const response = await placing(f, f.board, { action: 'place', id, draftScope, scene });
    assert.equal(response.status, 201, JSON.stringify(response.data));
    await live.next(message => message.type === 'op' && message.op.id === id);
    return id;
  };
  const undo = async previousId => assert.equal((await placing(f, f.board, { action: 'undo', id: randomUUID(), draftScope, previousId })).status, 201);
  received.length = 0;
  const placement = await place();
  assert.deepEqual(await tags(), adopted);
  // La couleur est connue avant le post-it qui la porte.
  const shown = received.filter(({ type }) => type === 'board-tags' || type === 'op' || type === 'ops');
  assert.deepEqual([shown[0].type, shown[0].tags, shown.length], ['board-tags', adopted, 2]);
  await undo(placement);
  assert.deepEqual(await tags(), own);

  // Reprise par un autre post-it, elle reste après l’annulation.
  const again = await place();
  await write({ kind: 'create', object: note('Voisin', { tags: ['Terrain'] }) });
  await undo(again);
  assert.deepEqual(await tags(), adopted);
});

test('un contenu aux étiquettes en couleur se pose aussi quand la liste du tableau est pleine', async t => {
  const f = await launch(t);
  const { draftScope } = (await f.open(f.board)).snapshot;
  const full = Array.from({ length: 200 }, (_, index) => ({ label: `Étiquette ${index}` }));
  const db = new DatabaseSync(f.database.path);
  try {
    db.prepare("INSERT INTO board_objects (board_id, id, payload, created_revision, deleted) VALUES (?, ':tags', ?, 0, 1)")
      .run(f.board, JSON.stringify({ version: 1, tags: full }));
  } finally { db.close(); }
  const scene = { objects: [note('Apporté', { tags: ['Terrain'] })], stickyTags: [{ label: 'Terrain', color: '#2266cc' }] };
  assert.equal((await placing(f, f.board, { action: 'place', id: randomUUID(), draftScope, scene })).status, 201);
  const { data } = await f.ask(f.owner, `/api/boards/${f.board}`);
  assert.deepEqual(data.objects.map(({ tags }) => tags), [['Terrain']]);
  assert.deepEqual(data.boardTags.tags, full);
});

test('poser et retirer demandent le droit de modifier ce tableau', async t => {
  const f = await launch(t);
  const [editor, commenter, viewer, stranger] = await Promise.all(['Robin', 'Alix', 'Noa', 'Sacha'].map(name => account(f.url, name)));
  await Promise.all([[editor, 'editor'], [commenter, 'commenter'], [viewer, 'viewer']].map(([actor, role]) => f.share(f.board, actor, role)));
  const own = await placed(f, [note('Au propriétaire')]);
  const { draftScope } = own;
  const body = { action: 'place', id: randomUUID(), draftScope, scene: { objects: [note('Refusé')] } };
  for (const [actor, status, code] of [[commenter, 403, 'forbidden'], [viewer, 403, 'forbidden'], [stranger, 404, 'board_not_found'], [null, 401, 'unauthorized'],
    [editor, 403, 'write_scope_changed']]) denied(await placing(f, f.board, body, actor), status, code);
  denied(await placing(f, f.board, body, f.owner, { 'X-MonApp-Account': editor.id }), 403, 'scene_placement_account_changed');
  denied(await placing(f, f.board, { ...body, draftScope: randomUUID() }), 403, 'write_scope_changed');
  // L’annulation d’une autre personne ne désigne rien.
  const other = await f.open(f.board, editor);
  denied(await placing(f, f.board, { action: 'undo', id: randomUUID(), draftScope: other.snapshot.draftScope, previousId: own.id }, editor), 409, 'scene_placement_conflict');
  assert.equal((await f.ask(f.owner, `/api/boards/${f.board}/share?email=${encodeURIComponent(editor.email)}`, 'DELETE')).status, 200);
  denied(await placing(f, f.board, { ...body, draftScope: other.snapshot.draftScope }, editor), 404, 'board_not_found');
  assert.deepEqual(await texts(f), ['Au propriétaire']);
  assert.equal((await f.ask(f.owner, `/api/boards/${f.board}/archive`, 'POST', {})).status, 200);
  assert.ok([403, 404, 409].includes((await placing(f, f.board, body)).status));
});

test('les outils retirés et la manche privée s’appliquent à la pose entière', async t => {
  const f = await launch(t);
  const editor = await account(f.url, 'Robin');
  await f.share(f.board, editor, 'editor');
  const { snapshot: { draftScope: ownerScope } } = await f.open(f.board);
  const { snapshot: { draftScope } } = await f.open(f.board, editor);
  const tools = `/api/boards/${f.board}/workshop/tools`;
  assert.equal((await f.ask(f.owner, tools, 'PATCH', { expectedVersion: 0, draftScope: ownerScope, active: true, images: false, drawing: true })).status, 200);
  const body = objects => ({ action: 'place', id: randomUUID(), draftScope, scene: { objects } });
  const photo = { id: randomUUID(), type: 'image', x: 300, y: 0, w: 100, h: 100, url: picture(400) };
  denied(await placing(f, f.board, body([note('Avant la photo'), photo]), editor), 403, 'workshop_tool_restricted');
  assert.deepEqual(await texts(f), []);
  assert.equal((await placing(f, f.board, body([note('Seul')]), editor)).status, 201);
  assert.equal((await placing(f, f.board, { ...body([{ ...photo, id: randomUUID(), text: 'Photo' }]), draftScope: ownerScope })).status, 201);
  const round = await f.ask(f.owner, `/api/boards/${f.board}/private-workshop`, 'POST', { action: 'start', anonymous: false, allowOthersToClose: false });
  assert.ok(round.status < 300, JSON.stringify(round.data));
  denied(await placing(f, f.board, body([note('Pendant la manche')]), editor), 409, 'scene_placement_private_round');
  assert.deepEqual(await texts(f), ['Photo', 'Seul']);
});

test('un contenu déposé dans une zone y entre ; sans elle, il reste où il est tombé', async t => {
  const f = await launch(t);
  const zone = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 800, h: 600, text: 'Zone' };
  const locked = { ...zone, id: randomUUID(), x: 1000, locked: true, text: 'Verrouillée' };
  const own = await placed(f, [zone]);
  await own.change({ kind: 'create', object: locked });
  const inside = note('Dedans', { x: 40, y: 40, frameParentId: zone.id });
  const outside = note('Dehors', { x: 900, y: 40, frameParentId: zone.id });
  const refused = note('Zone fermée', { x: 1040, y: 40, frameParentId: locked.id });
  const gone = note('Zone absente', { x: 60, y: 260, frameParentId: randomUUID() });
  await placed(f, [inside, outside, refused, gone]);
  const objects = new Map((await f.ask(f.owner, `/api/boards/${f.board}`)).data.objects.map(object => [object.id, object]));
  assert.deepEqual([inside, outside, refused, gone].map(({ id }) => objects.get(id).frameParentId ?? null), [zone.id, null, null, null]);
  assert.deepEqual([objects.get(outside.id).x, objects.get(gone.id).y], [900, 260]);
  // La zone garde ce que d’autres y ont posé : son propre retrait attend.
  denied(await own.undo(), 409, 'scene_placement_referenced');
});

test('une demande de pose mal formée ne change rien', async t => {
  const f = await launch(t);
  const { draftScope } = (await f.open(f.board)).snapshot;
  const object = note();
  const good = { action: 'place', id: randomUUID(), draftScope, scene: { objects: [object] } };
  for (const body of [{ ...good, action: 'poser' }, { ...good, id: 'é' }, { ...good, scene: undefined }, { ...good, scene: { objects: [] } }, { ...good, extra: true },
    { ...good, previousId: randomUUID() }, { ...good, scene: { objects: [object, object] } }, { ...good, scene: { objects: [object], comments: [] } },
    { ...good, scene: { objects: [{ ...object, type: 'video', attachmentId: null }] } }, { action: 'undo', id: randomUUID(), draftScope },
    { ...good, scene: { objects: [{ id: randomUUID(), type: 'connector', x: 0, y: 0, w: 10, h: 0, fromId: randomUUID() }] } }]) {
    assert.equal((await placing(f, f.board, body)).status, 400, JSON.stringify(body).slice(0, 200));
  }
  denied(await placing(f, f.board, { ...good, scene: { objects: Array.from({ length: 201 }, () => note()) } }), 413, 'library_item_too_large');
  assert.equal((await f.ask(f.owner, `/api/boards/${f.board}/scene-placements`)).status, 404);
  const { data } = await f.ask(f.owner, `/api/boards/${f.board}`);
  assert.deepEqual([data.revision, data.objects], [0, []]);
});
