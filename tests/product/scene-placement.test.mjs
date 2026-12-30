import { objectsApart } from '../../server/large-scene.mjs';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { portableTableFields } from '../../server/table-field-data.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { growText } from '../../src/text-resize.ts';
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
    request(app.url, path, { cookie: actor?.cookie, method, body, headers: { ...(actor && { 'X-Canevif-Account': actor.id }), ...headers } });
  async function open(boardId, actor = owner, query = everything) {
    const live = connectBoard(app.url, boardId, actor.cookie, [['account', actor.id], ...query]);
    sockets.push(live);
    await live.open;
    return { live, snapshot: await live.next(message => message.type === 'snapshot') };
  }
  return { url: app.url, database, owner, create, ask, open, board: await create(),
    share: async (boardId, actor, role) => assert.equal((await ask(owner, `/api/boards/${boardId}/share`, 'POST', { email: actor.email, role })).status, 200),
    archive: async (boardId, actor = owner) => (await ask(actor, `/api/boards/${boardId}/native-archive`, 'GET', undefined, {
      'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Links': '1', 'X-Canevif-Native-Archive-Shape-Labels': '1',
      'X-Canevif-Native-Archive-Cell-Formats': '1' })).data };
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
    { 'X-Canevif-Native-Archive-Shape-Labels': '1', 'X-Canevif-Native-Archive-Cell-Formats': '1' });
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
    undo: (previousId = id, undoId = randomUUID(), restored) => placing(f, boardId, { action: 'undo', id: undoId, draftScope, previousId, restored }, actor),
    again: () => placing(f, boardId, { action: 'place', id: randomUUID(), draftScope, scene: { objects, ...scene } }, actor) };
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
  // Ce que quelqu’un a écrit n’est pas un réglage d’apparence : le nommer ne le fait pas passer pour une valeur par défaut.
  const { text: _none, ...empty } = note();
  const mute = await placed(f, [empty]);
  assert.equal((await mute.change({ kind: 'update', objectId: empty.id, patch: { text: 'À garder' } })).type, 'op');
  denied(await mute.undo(mute.id, randomUUID(), [{ objectId: empty.id, fields: { text: 'À garder' } }]), 409, 'scene_placement_changed');
  assert.deepEqual(await texts(f), ['À garder']);
  // Le serveur connaît l’état d’une carte qui n’en portait pas : « à faire », et rien d’autre.
  const card = { id: randomUUID(), type: 'card', x: 0, y: 500, w: 240, h: 120, text: 'Livrer' };
  const task = await placed(f, [card]);
  const progress = cardStatus => task.change({ kind: 'update', objectId: card.id, patch: { cardStatus } });
  assert.equal((await progress('done')).type, 'op');
  denied(await task.undo(task.id, randomUUID(), [{ objectId: card.id, fields: { cardStatus: 'done' } }]), 409, 'scene_placement_changed');
  assert.equal((await progress('todo')).type, 'op');
  assert.equal((await task.undo()).status, 201);
  for (const restored of [{}, [null], [{ objectId: first.id }], [{ objectId: first.id, fields: [] }], [{ objectId: first.id, fields: {}, more: 1 }],
    Array.from({ length: 601 }, () => ({ objectId: first.id, fields: {} })), [{ objectId: first.id, fields: { text: 'x'.repeat(300_000) } }]]) {
    denied(await own.undo(own.id, randomUUID(), restored), 400, 'invalid_request');
  }
});

test('un texte pivoté se retire après avoir changé de hauteur tout seul, pas après un déplacement', async t => {
  const f = await launch(t);
  for (const rotation of [30, 90, -143]) {
    const text = { id: randomUUID(), type: 'text', x: 40, y: 300, w: 200, h: 40, text: 'Titre', rotation, rotationActive: true };
    const own = await placed(f, [text]);
    const write = async patch => assert.equal((await own.change({ kind: 'update', objectId: text.id, patch })).type, 'op');
    // Mis en gras puis remis comme avant : la page mesure deux fois le texte et garde son bord supérieur en place.
    const bold = { ...text, ...growText(text, 73.5) };
    await write(growText(text, 73.5));
    await write(growText(bold, 34.25));
    const settled = { ...bold, ...growText(bold, 34.25) };
    assert.notEqual(Math.round(settled.x * 100), text.x * 100);
    for (const field of ['x', 'y']) {
      await write({ [field]: settled[field] + 2 });
      denied(await own.undo(), 409, 'scene_placement_changed');
      await write({ [field]: settled[field] });
    }
    assert.equal((await own.undo()).status, 201, `${rotation}°`);
    assert.deepEqual(await texts(f), []);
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
  const table = { id: randomUUID(), type: 'table', x: 0, y: 600, w: 360, h: 160, text: serializeTableText([['Tâche', 'Fin'], ['Cadrer', '2026-12-04']]) };
  const columns = ['text', 'date'].map(kind => ({ id: randomUUID(), kind }));
  for (const [object, attach, code, scene] of [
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
    [table, async ({ id }, { draftScope, revision }) => {
      const view = { version: 1, name: 'Par date', basis: 'fields', settings: { query: '', filterColumn: null, filterMode: 'all', rules: [],
        order: columns.map(column => column.id), hidden: [], sortColumn: columns[1].id, sortDirection: 'asc', groupColumn: null } };
      const { status, data } = await f.ask(f.owner, `/api/boards/${f.board}/table-shared-view/${id}?generation=${revision}`, 'PUT', { draftScope, expectedTag: null, view });
      assert.equal(status, 200, JSON.stringify(data));
    }, 'scene_placement_referenced', { tableFields: [{ objectId: table.id, fields: columns }] }],
  ]) {
    const own = await placed(f, [object], scene);
    await live.next(message => message.type === 'op' && message.op.object?.id === object.id);
    await attach(object, own);
    denied(await own.undo(), 409, code);
    assert.ok((await f.ask(f.owner, `/api/boards/${f.board}`)).data.objects.some(({ id }) => id === object.id), object.type);
  }
});

test('l’annulation garde les zones d’un classement de quiz en cours', async t => {
  const f = await launch(t);
  const zones = ['Question 1', 'Question 2', 'Résultats'].map((text, index) => ({ id: randomUUID(), type: 'frame', x: index * 500, y: 0, w: 400, h: 300, text }));
  const own = [];
  for (const zone of zones) own.push(await placed(f, [zone]));
  const { live, draftScope } = own[0];
  live.send({ type: 'shared-presentation-start', draftScope });
  const { presentation } = await live.next(message => message.type === 'shared-presentation' && message.presentation);
  const query = new URLSearchParams({ presentation: presentation.id, frame: presentation.frameId, step: String(presentation.step) });
  const quiz = async body => {
    const { status, data } = await f.ask(f.owner, `/api/boards/${f.board}/presentation-quiz?${query}`, 'POST', body);
    assert.equal(status, 200, JSON.stringify(data));
  };
  const id = randomUUID();
  await quiz({ action: 'create', id, frames: [zones[0].id, zones[1].id], finalFrame: zones[2].id });
  for (const scene of own) denied(await scene.undo(), 409, 'scene_placement_referenced');
  await quiz({ action: 'abandon', id });
  for (const scene of own) assert.equal((await scene.undo()).status, 201);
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
  for (const textBackgrounds of ['#ffe08a', [{ objectId: text.id }], [{ objectId: text.id, color: 'jaune' }], [{ objectId: text.id, color: ['#ffe08a'] }], [{ objectId: randomUUID(), color: '#ffe08a' }],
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

/** 200 textes courts dont les liens, rangés à côté d’eux, pèsent près de 6 Mo. */
function linkedTexts() {
  const objects = Array.from({ length: 200 }, (_, index) => ({ id: randomUUID(), type: 'text', x: index * 20, y: 0, w: 200, h: 40, text: 'abcdefghijklmn' }));
  return { objects, textFormats: objects.map(({ id, text }) => ({ objectId: id, format: { version: 1, label: { basis: text,
    runs: Array.from(text, (_, start) => ({ start, end: start + 1, link: `https://exemple.test/${start}/${'a'.repeat(1990)}` })) } } })) };
}

test('les liens et les mises en forme comptent dans la place d’un tableau, qui s’ouvre toujours', async t => {
  const f = await launch(t);
  const { objects, ...first } = linkedTexts();
  const { draftScope } = await placed(f, objects, first);
  denied(await placing(f, f.board, { action: 'place', id: randomUUID(), draftScope, scene: linkedTexts() }), 413, 'scene_placement_board_full');
  const { snapshot } = await f.open(f.board);
  assert.deepEqual([snapshot.objects.length, snapshot.textFormats.length], [200, 200]);
});

test('des contenus légers posés l’un après l’autre n’empêchent jamais le tableau de s’ouvrir', async t => {
  const f = await launch(t);
  const { snapshot: { draftScope } } = await f.open(f.board);
  let kept = 0;
  let last;
  do {
    const photo = { id: randomUUID(), type: 'image', x: 0, y: 0, w: 100, h: 100, url: picture(500_000) };
    last = await placing(f, f.board, { action: 'place', id: randomUUID(), draftScope, scene: { objects: [photo] } });
    if (last.status === 201) kept += 1;
  } while (last.status === 201 && kept < 20);
  // Un contenu lourd s’arrête à 6 Mo ; un contenu léger va un peu plus loin, sous la limite d’ouverture.
  denied(last, 413, 'scene_placement_board_full');
  assert.equal(kept, 14);
  assert.equal((await f.open(f.board)).snapshot.objects.length, kept);
});

/** Une demande dont le corps se fait attendre. `continue` dit que le serveur a lu l’en-tête, et vérifié ce qu’il vérifie avant le corps. */
async function upload(f, actor, path, method, body) {
  const bytes = Buffer.from(JSON.stringify(body));
  const sent = httpRequest(f.url + path, { method, agent: false, headers: { Cookie: actor.cookie, 'X-Canevif-Account': actor.id,
    'Content-Type': 'application/json', 'Content-Length': bytes.length, Expect: '100-continue' } });
  const answer = once(sent, 'response').then(async ([response]) => ({ status: response.statusCode, data: JSON.parse(Buffer.concat(await response.toArray()).toString()) }));
  sent.flushHeaders();
  await once(sent, 'continue');
  sent.write(bytes.subarray(0, 20));
  return { answer, finish: () => { sent.end(bytes.subarray(20)); return answer; }, abandon: () => { answer.catch(() => {}); sent.destroy(); } };
}

test('le droit d’écrire se vérifie avant de lire l’envoi, puis de nouveau pour l’appliquer', async t => {
  const f = await launch(t);
  const [editor, viewer, stranger] = await Promise.all(['Robin', 'Noa', 'Sam'].map(name => account(f.url, name)));
  await f.share(f.board, editor, 'editor');
  await f.share(f.board, viewer, 'viewer');
  const start = async actor => {
    const { draftScope } = (await f.open(f.board, editor)).snapshot;
    return upload(f, actor, `/api/boards/${f.board}/scene-placements`, 'POST', { action: 'place', id: randomUUID(), draftScope, scene: { objects: [note('Trop tard')] } });
  };
  // La réponse arrive alors que presque tout l’envoi manque.
  denied(await (await start(viewer)).answer, 403, 'forbidden');
  denied(await (await start(stranger)).answer, 404, 'board_not_found');
  // Le droit, puis la session, sont retirés pendant l’envoi.
  const demoted = await start(editor);
  await f.share(f.board, editor, 'viewer');
  denied(await demoted.finish(), 403, 'forbidden');
  await f.share(f.board, editor, 'editor');
  const leaving = await start(editor);
  assert.equal((await f.ask(editor, '/api/auth/logout', 'POST')).status, 200);
  denied(await leaving.finish(), 401, 'unauthorized');
  assert.deepEqual(await texts(f), []);
});

test('un compte envoie quatre contenus à la fois, et un envoi coupé rend sa place', async t => {
  const f = await launch(t);
  const other = await account(f.url, 'Robin');
  await f.share(f.board, other, 'editor');
  const scopes = new Map();
  for (const actor of [f.owner, other]) scopes.set(actor, (await f.open(f.board, actor)).snapshot.draftScope);
  const command = (text, actor = f.owner) => ({ action: 'place', id: randomUUID(), draftScope: scopes.get(actor), scene: { objects: [note(text)] } });
  const placements = `/api/boards/${f.board}/scene-placements`;
  const item = () => `/api/content-library/${randomUUID()}`;
  const kept = { name: 'Gardé', boardId: f.board, scene: { objects: [note()] } };
  const open = [await upload(f, f.owner, placements, 'POST', command('Coupé')), await upload(f, f.owner, placements, 'POST', command('Posé')),
    await upload(f, f.owner, item(), 'PUT', kept), await upload(f, f.owner, item(), 'PUT', kept)];
  // La bibliothèque et la pose partagent la même limite ; un autre compte ne la voit pas.
  denied(await placing(f, f.board, command('De trop')), 429, 'rate_limited');
  denied(await f.ask(f.owner, item(), 'PUT', kept), 429, 'rate_limited');
  assert.equal((await placing(f, f.board, command('Ailleurs', other), other)).status, 201);
  open.shift().abandon();
  // Le serveur apprend la coupure un peu après elle.
  let next = await placing(f, f.board, command('Suivant'));
  for (let turn = 0; next.status === 429 && turn < 100; turn++) {
    await delay(50);
    next = await placing(f, f.board, command('Suivant'));
  }
  assert.equal(next.status, 201, JSON.stringify(next.data));
  assert.deepEqual((await Promise.all(open.map(one => one.finish()))).map(({ status }) => status), [201, 201, 201]);
  assert.deepEqual(await texts(f), ['Ailleurs', 'Posé', 'Suivant']);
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

test('un retrait ne sonde pas un vote secret : un objet du vote est refusé de même avec ou sans bulletin', async t => {
  const f = await launch(t);
  const own = await placed(f, [note('Option'), note('Appât', { x: 300 })]);
  const voting = (action, more) => f.ask(f.owner, `/api/boards/${f.board}/voting`, 'POST', { action, id: vote, ...more });
  const [vote, second] = [randomUUID(), randomUUID()];
  assert.ok((await voting('start', { name: 'Priorités', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null })).status < 300);
  denied(await own.undo(), 409, 'scene_placement_referenced');
  assert.deepEqual(await texts(f), ['Appât', 'Option']);
  assert.ok((await voting('close')).status < 300);
  // Ce numéro, autrefois prévisible, faisait échouer l’écriture juste après le contrôle du vote : la réponse trahissait le bulletin sans rien retirer.
  const undoId = randomUUID();
  const expected = createHash('sha256').update(JSON.stringify(['scene-placement', undoId, 1])).digest('hex');
  assert.equal((await own.change({ id: expected, kind: 'create', object: note('Réservé') })).type, 'op');
  assert.equal((await own.undo(own.id, undoId)).status, 201);
  assert.deepEqual(await texts(f), ['Réservé']);

  assert.ok((await voting('start', { id: second, name: 'Suite', votes: 3, closers: 'owner', kinds: ['sticky'], objectIds: null })).status < 300);
  const next = await placed(f, [note('Choix'), note('Voisin', { x: 300 })]);
  const { objects } = (await f.ask(f.owner, `/api/boards/${f.board}`)).data;
  const choice = objects.find(({ text }) => text === 'Choix').id;
  denied(await next.undo(), 409, 'scene_placement_referenced');
  assert.ok((await voting('vote', { id: second, expectedVersion: 0, votes: [choice] })).status < 300);
  denied(await next.undo(), 409, 'scene_placement_referenced');
  assert.deepEqual(await texts(f), ['Choix', 'Réservé', 'Voisin'], 'un refus ne laisse rien à moitié retiré');
});

test('un retrait refusé en boucle s’arrête : il compte le poids du contenu qu’il relit', async t => {
  const f = await launch(t);
  const photos = Array.from({ length: 7 }, (_, index) => ({ id: randomUUID(), type: 'image', x: index * 200, y: 0, w: 160, h: 120, url: picture(700_000) }));
  const own = await placed(f, photos);
  assert.equal((await f.ask(f.owner, `/api/boards/${f.board}/comments`, 'POST', { text: 'À garder', objectId: photos[0].id })).status, 201);
  const answers = [];
  while (answers.length < 30 && answers.at(-1)?.status !== 429) answers.push(await own.undo());
  // 64 Mio par minute, pour une pose et des retraits de 4,7 Mio.
  assert.ok(answers.length > 8 && answers.length < 16, `${answers.length} demandes`);
  denied(answers.at(-1), 429, 'rate_limited');
  assert.ok(answers.slice(0, -1).every(({ data }) => data.code === 'scene_placement_referenced'));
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
  denied(await placing(f, f.board, body, f.owner, { 'X-Canevif-Account': editor.id }), 403, 'scene_placement_account_changed');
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

test('une carte synchronisée revient après le contenu de sa carte, jamais sur une autre carte du même identifiant', async t => {
  const f = await launch(t);
  const card = { id: randomUUID(), type: 'card', x: 0, y: 0, w: 228, h: 125, text: 'Carte', cardStatus: 'todo' };
  const twin = { id: randomUUID(), type: 'card', cardMirrorOf: card.id, x: 300, y: 0, w: 228, h: 125 };
  const own = await placed(f, [card]);
  const again = object => placing(f, f.board, { action: 'place', id: randomUUID(), draftScope: own.draftScope, scene: { objects: [object] } });
  let placement = own.id;
  for (const object of [card, card, { ...card, text: 'Autre carte' }]) {
    assert.equal((await own.change({ kind: 'create', object: twin })).type, 'op');
    assert.equal((await own.change({ kind: 'delete', objectId: twin.id })).type, 'op');
    assert.equal((await own.undo(placement)).status, 201);
    const { status, data } = await again(object);
    assert.equal(status, 201, JSON.stringify(data));
    placement = data.receipt.id;
  }
  assert.equal((await own.change({ kind: 'create', object: twin })).code, 'card_mirror_source');
});

test('une carte synchronisée ne revient pas sur la carte d’un contenu qui a repris l’identifiant de la sienne', async t => {
  const f = await launch(t);
  const card = { id: randomUUID(), type: 'card', x: 300, y: 0, w: 228, h: 125, text: 'Carte', cardStatus: 'todo' };
  const twin = { id: randomUUID(), type: 'card', cardMirrorOf: card.id, x: 600, y: 0, w: 228, h: 125 };
  const own = await placed(f, [note(), card]);
  assert.equal((await own.undo()).status, 201);
  const other = await placed(f, [{ ...card, text: 'Autre carte' }]);
  assert.equal((await other.change({ kind: 'create', object: twin })).type, 'op');
  for (const objectId of [twin.id, card.id]) assert.equal((await other.change({ kind: 'delete', objectId })).type, 'op');
  assert.equal((await own.again()).status, 201);
  assert.equal((await other.change({ kind: 'create', object: twin })).code, 'card_mirror_source');
});

test('un contenu qui revient ne prend pas la place d’un tableau supprimé, gardé avec ses cellules', async t => {
  const f = await launch(t);
  const objectId = randomUUID();
  const own = await placed(f, [note(), note('Sous l’identifiant du tableau', { id: objectId })]);
  assert.equal((await own.undo()).status, 201);
  const table = { id: objectId, type: 'table', x: 0, y: 0, w: 360, h: 160, text: serializeTableText([['Tâche', 'Fin'], ['Livrer', '2026-12-04']]) };
  const fields = ['text', 'date'].map(kind => ({ id: randomUUID(), kind }));
  const rowLayout = { ids: [randomUUID()], edges: [] };
  const format = { version: 1, cells: [{ rowId: rowLayout.ids[0], columnId: fields[0].id, format: { basis: 'Livrer', runs: [{ start: 0, end: 6, bold: true }] } }] };
  const other = await placed(f, [table], { ...portableTableFields([{ objectId, fields, rowLayout }]), tableTextFormats: [{ objectId, format }] });
  const id = randomUUID();
  other.live.send({ type: 'op-batch-delete-rich-text', id, draftScope: other.draftScope, operations: [{ id, kind: 'delete', objectId }],
    expectedScene: { observedRevision: other.revision, objects: [table], textFormats: [], tables: [{ objectId, fields, rowLayout, format }] } });
  assert.equal((await other.live.next(message => message.op?.id === id || message.id === id)).type, 'op');
  denied(await own.again(), 409, 'object_replaced');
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
  denied(await placing(f, f.board, { ...good, scene: { objects: Array.from({ length: 601 }, () => note()) } }), 413, 'library_item_too_large');
  // Au-delà de 200 objets, ce qui s’écrit un par un reste borné : soixante zones passent, pas soixante et une.
  const crowd = apart => ({ objects: Array.from({ length: 240 }, (_, index) => index < apart ? { id: randomUUID(), type: 'frame', x: index * 400, y: 0, w: 300, h: 200 } : note()) });
  denied(await placing(f, f.board, { ...good, scene: crowd(61) }), 413, 'scene_placement_too_many');
  assert.equal((await f.ask(f.owner, `/api/boards/${f.board}/scene-placements`)).status, 404);
  const { data } = await f.ask(f.owner, `/api/boards/${f.board}`);
  assert.deepEqual([data.revision, data.objects], [0, []]);
});

/** Contenu varié : presque tout s’écrit par ensembles, coupé par les objets qui gardent leur chemin. */
function mixedContent() {
  const { objects, textFormats, textBackgrounds, ...rest } = fullContent();
  const plain = [
    note('Premier'), note('Étiqueté', { tags: ['Terrain'] }), note('Dessiné', { stickySketch: [[[100, 100], [900, 900]]] }), note(''),
    { id: randomUUID(), type: 'rect', x: 10, y: 900, w: 120, h: 80, text: 'Forme "citée" \\ 🎯', rotation: 30, rotationActive: true },
    { id: randomUUID(), type: 'ellipse', x: 200, y: 900, w: 120, h: 80, text: 'Ronde', linkUrl: 'https://exemple.test/' },
    { id: randomUUID(), type: 'text', x: 400, y: 900, w: 200, h: 40, text: 'Libre', fontSize: 22 },
    { id: randomUUID(), type: 'text', x: 400, y: 960, w: 200, h: 40, text: 'Coloré' },
    { id: randomUUID(), type: 'line', x: 0, y: 1100, w: 200, h: 1 },
    { id: randomUUID(), type: 'pen', x: 700, y: 1100, w: 100, h: 60, points: [{ x: 0, y: 0 }, { x: 100, y: 60 }], color: '#aa3355', groupId: 'croquis' },
    { id: randomUUID(), type: 'pen', x: 700, y: 1200, w: 100, h: 60, points: [{ x: 0, y: 0 }, { x: 100, y: 60 }], color: '#aa3355' },
  ];
  // Rétablir refuse les dépendances et les doubles de cartes : un autre essai les suit.
  const kept = objects.filter(object => !object.cardDependency && !object.cardMirrorOf);
  const mixed = kept.flatMap((object, index) => plain[index] ? [plain[index], object] : [object]);
  return { objects: mixed, textFormats, textBackgrounds: [...textBackgrounds, { objectId: plain[7].id, color: '#c9f0d8' }], ...rest };
}

test('écrire par ensembles laisse exactement ce que laisse l’écriture objet par objet', async t => {
  const f = await launch(t);
  const step = { id: randomUUID(), type: 'frame', x: 50_000, y: 50_000, w: 300, h: 200, text: 'Étape' };
  const plan = Object.fromEntries(['Paragraphs', 'Frames', 'Nesting', 'Objects'].map(kind => [`X-Canevif-Outline-${kind}`, '1']));
  async function board(hide) {
    const id = await f.create();
    const { live, snapshot: { draftScope } } = await f.open(id);
    live.send({ type: 'op', op: { id: randomUUID(), kind: 'create', object: step } });
    await live.next(message => message.type === 'op');
    const outline = `/api/boards/${id}/presentation-outline`;
    const { data: { outline: { version } } } = await f.ask(f.owner, outline, 'GET', undefined, plan);
    const added = await f.ask(f.owner, outline, 'PATCH', { action: 'add', objectId: step.id, kind: 'frame', observedRevision: 1, expectedVersion: version, draftScope }, plan);
    assert.equal(added.status, 200, JSON.stringify(added.data));
    // Une étape masquée, loin du contenu, renvoie chaque objet sur le chemin ordinaire sans rien refuser à qui peut la révéler.
    if (hide) {
      const hidden = await f.ask(f.owner, `${outline}/covers`, 'PATCH', { action: 'hide', objectId: step.id, generation: 1, draftScope });
      assert.equal(hidden.status, 200, JSON.stringify(hidden.data));
    }
    return { id, live, draftScope };
  }
  const boards = [await board(false), await board(true)];
  const scene = mixedContent();
  const commented = scene.objects[0].id;
  const stored = new DatabaseSync(f.database.path);
  t.after(() => stored.close());
  /** Tout ce que la base garde d’un tableau ; les numéros tirés au sort s’effacent. */
  async function kept({ id }) {
    const rows = (sql, ...more) => stored.prepare(sql).all(id, ...more).map(row => ({ ...row }));
    const found = {
      revision: rows('SELECT revision FROM boards WHERE id = ?'),
      objects: rows('SELECT id, payload, deleted, created_revision FROM board_objects WHERE board_id = ? ORDER BY id'),
      journal: rows('SELECT revision, user_id, payload FROM board_operations WHERE board_id = ? ORDER BY revision').map(({ payload, ...row }) => {
        const { id: operation, scenePlacement, ...op } = JSON.parse(payload);
        const { id: request, placementId, request: digest, ...proof } = scenePlacement ?? {};
        return { ...row, op, proof, first: Boolean(operation && operation === request) };
      }),
      search: rows(`SELECT d.kind, d.source_id, s.body FROM library_search_documents d JOIN library_search_fts s ON s.rowid = d.document_id
        WHERE d.board_id = ? AND d.kind = 'object' ORDER BY d.source_id`),
      searched: rows('SELECT version FROM library_search_object_generations WHERE board_id = ?'),
    };
    for (const table of ['board_rich_text', 'board_rich_text_permits', 'board_rich_table_cells', 'board_table_fields', 'board_table_formula_layouts', 'board_table_row_layouts',
      'board_text_backgrounds', 'board_note_last_editor_proofs', 'board_note_last_editor_badges', 'board_object_preimages', 'board_grid_area_permits', 'board_facilitator_locks']) {
      found[table] = rows(`SELECT * FROM ${table} WHERE board_id = ?`).map(({ board_id, ...row }) => JSON.stringify(row)).toSorted();
    }
    found.places = rows('SELECT object_id FROM comments WHERE board_id = ? ORDER BY object_id');
    const { objects, textFormats, tableFields, tableTextFormats } = (await f.open(id)).snapshot;
    return JSON.parse(JSON.stringify({ ...found, shown: { objects, textFormats, tableFields, tableTextFormats } }));
  }
  async function same(moment) {
    const [sets, one] = [await kept(boards[0]), await kept(boards[1])];
    for (const part of Object.keys(one)) assert.deepEqual(sets[part], one[part], `${moment} : ${part}`);
    return sets;
  }
  const placement = randomUUID();
  const both = async (action, id, more) => {
    const answers = await Promise.all(boards.map(({ id: at, draftScope }) => placing(f, at, { action, id, draftScope, ...more })));
    for (const { status, data } of answers) assert.equal(status, 201, JSON.stringify(data));
    assert.deepEqual(answers[0].data.receipt, answers[1].data.receipt);
  };

  await both('place', placement, { scene });
  const placed = await same('pose');
  assert.deepEqual(placed.objects.filter(({ deleted }) => !deleted).map(({ id }) => id).toSorted(), [step, ...scene.objects].map(({ id }) => id).toSorted());
  assert.ok(placed.search.length > 20 && placed.board_rich_text.length === 3 && placed.board_text_backgrounds.length === 2);

  // Un fil effacé ne retient pas le contenu, mais garde la place de son objet.
  for (const { id } of boards) {
    const { data: { comment } } = await f.ask(f.owner, `/api/boards/${id}/comments`, 'POST', { text: 'À revoir', objectId: commented });
    assert.equal((await f.ask(f.owner, `/api/boards/${id}/comments/${comment.id}?expectedVersion=0`, 'DELETE')).status, 200);
  }
  await both('undo', randomUUID(), { previousId: placement });
  const undone = await same('annulation');
  assert.deepEqual(undone.objects.filter(({ deleted }) => !deleted).map(({ id }) => id), [step.id]);
  assert.match(undone.places[0].object_id, /^canvas-point_/u);

  await both('place', randomUUID(), { scene });
  await same('rétablissement');
  const op = { id: randomUUID(), kind: 'update', objectId: commented, patch: { text: 'Repris' }, expectedText: 'Premier' };
  for (const { live, draftScope } of boards) {
    live.send({ type: 'op', draftScope, op });
    await live.next(message => message.op?.id === op.id);
  }
  await same('modification');
});

test('un tracé refusé par l’atelier retient toute la pose, même entre des objets écrits par ensembles', async t => {
  const f = await launch(t);
  const participant = await account(f.url, 'Noé');
  await f.share(f.board, participant, 'editor');
  const { snapshot: { draftScope } } = await f.open(f.board);
  const tools = await f.ask(f.owner, `/api/boards/${f.board}/workshop/tools`, 'PATCH', { expectedVersion: 0, draftScope, active: true, images: true, drawing: false });
  assert.equal(tools.status, 200, JSON.stringify(tools.data));
  const { snapshot } = await f.open(f.board, participant);
  const pen = { id: randomUUID(), type: 'pen', x: 0, y: 300, w: 100, h: 60, points: [{ x: 0, y: 0 }, { x: 100, y: 60 }] };
  const place = objects => placing(f, f.board, { action: 'place', id: randomUUID(), draftScope: snapshot.draftScope, scene: { objects } }, participant);
  denied(await place([note(), pen, note()]), 403, 'workshop_tool_restricted');
  assert.deepEqual((await f.archive(f.board)).objects, []);
  assert.equal((await place([note(), note()])).status, 201);
});

test('une grande pose compte ce qu’elle écrit vraiment un par un', async t => {
  const f = await launch(t);
  const { draftScope } = (await f.open(f.board)).snapshot;
  const send = (objects, more = {}) => placing(f, f.board, { action: 'place', id: randomUUID(), draftScope, scene: { objects }, ...more });
  // La page écrit ces deux champs vides sur chaque copie : ils ne demandent rien.
  const copies = Array.from({ length: 240 }, () => note('Copie', { locked: false, frameParentId: null }));
  const place = randomUUID();
  assert.equal((await send(copies, { id: place })).status, 201);
  assert.equal((await placing(f, f.board, { action: 'undo', id: randomUUID(), draftScope, previousId: place })).status, 200 + 1);
  // Des identifiants déjà pris, sous un autre contenu, ne passent pas par les ensembles.
  denied(await send(copies.map(copy => ({ ...copy, text: 'Autre' }))), 413, 'scene_placement_too_many');
  // Une zone qui entre dans une autre déjà là emmène tout son contenu.
  const around = { id: randomUUID(), type: 'frame', x: -100, y: -100, w: 5_000, h: 5_000 };
  assert.equal((await send([around])).status, 201);
  const zone = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 900, h: 900, frameParentId: around.id };
  denied(await send([zone, ...Array.from({ length: 240 }, () => note('Dedans', { frameParentId: zone.id }))]), 413, 'scene_placement_too_many');
  assert.equal((await f.archive(f.board)).objects.length, 1);
});

test('retirer une grande copie laisse ce que quelqu’un a changé, commenté ou verrouillé, et ce qui en dépend', async t => {
  const f = await launch(t);
  const { live, snapshot: { draftScope } } = await f.open(f.board);
  const zone = { id: randomUUID(), type: 'frame', x: 0, y: 5_000, w: 900, h: 900, text: 'Zone' };
  const inside = note('Dedans', { y: 5_100, frameParentId: zone.id });
  const notes = Array.from({ length: 240 }, (_, index) => note(`n${index}`));
  const line = { id: randomUUID(), type: 'connector', x: 0, y: 0, w: 10, h: 0, fromId: notes[7].id, toId: notes[8].id };
  const place = randomUUID();
  assert.equal((await placing(f, f.board, { action: 'place', id: place, draftScope, scene: { objects: [zone, inside, ...notes, line] } })).status, 201);
  const write = async (objectId, patch, more) => {
    const op = { id: randomUUID(), kind: 'update', objectId, patch, ...more };
    live.send({ type: 'op', draftScope, op });
    await live.next(message => message.op?.id === op.id);
  };
  await write(inside.id, { text: 'Repris' }, { expectedText: 'Dedans' });
  await write(line.id, { color: '#aa3355' });
  await write(notes[3].id, { locked: true });
  assert.equal((await f.ask(f.owner, `/api/boards/${f.board}/comments`, 'POST', { text: 'À revoir', objectId: notes[20].id })).status, 201);
  const undo = { action: 'undo', id: randomUUID(), draftScope, previousId: place };
  assert.notEqual((await placing(f, f.board, undo)).status, 201, 'sans le demander, rien ne part');
  const done = await placing(f, f.board, { ...undo, id: randomUUID(), keepChanged: true });
  assert.equal(done.status, 201, JSON.stringify(done.data));
  const left = [zone, inside, line, notes[7], notes[8], notes[3], notes[20]].map(({ id }) => id).toSorted();
  assert.deepEqual((await f.archive(f.board)).objects.map(({ id }) => id).toSorted(), left);
  assert.equal(done.data.receipt.kept, left.length);
  const again = await placing(f, f.board, { ...undo, id: done.data.receipt.id, keepChanged: true });
  assert.deepEqual([again.status, again.data.receipt], [200, done.data.receipt]);
});

test('trop de fils retiennent toute une grande copie ; un groupe reste entier', async t => {
  const f = await launch(t);
  const { live, snapshot: { draftScope } } = await f.open(f.board);
  const notes = Array.from({ length: 240 }, (_, index) => note(`n${index}`, index < 3 ? { groupId: 'trio' } : index > 237 ? { groupId: 'duo' } : {}));
  const place = randomUUID();
  assert.equal((await placing(f, f.board, { action: 'place', id: place, draftScope, scene: { objects: notes } })).status, 201);
  const op = { id: randomUUID(), kind: 'update', objectId: notes[0].id, patch: { text: 'Repris' }, expectedText: 'n0' };
  live.send({ type: 'op', draftScope, op });
  await live.next(message => message.op?.id === op.id);
  const joining = note('Ajouté', { groupId: 'duo' });
  assert.equal((await placing(f, f.board, { action: 'place', id: randomUUID(), draftScope, scene: { objects: [joining, note('Autre', { groupId: 'duo' })] } })).status, 201);
  const comment = index => f.ask(f.owner, `/api/boards/${f.board}/comments`, 'POST', { text: 'À revoir', objectId: notes[index * 10].id });
  const made = [];
  for (let index = 1; index <= 21; index++) made.push((await comment(index)).data.comment);
  const undo = () => placing(f, f.board, { action: 'undo', id: randomUUID(), draftScope, previousId: place, keepChanged: true });
  denied(await undo(), 409, 'scene_placement_referenced');
  assert.equal((await f.archive(f.board)).objects.length, notes.length + 2);
  for (const { id } of made.slice(2)) assert.equal((await f.ask(f.owner, `/api/boards/${f.board}/comments/${id}?expectedVersion=0`, 'DELETE')).status, 200);
  assert.equal((await undo()).data.receipt.kept, 7);
  assert.deepEqual((await f.archive(f.board)).objects.filter(({ id }) => notes.some(one => one.id === id)).map(({ id }) => id).toSorted(), [0, 1, 2, 10, 20, 238, 239].map(index => notes[index].id).toSorted());
});

test('une zone garnie qui en rejoint une autre compte avec tout son contenu', () => {
  const zone = { id: randomUUID(), type: 'frame', frameParentId: randomUUID() };
  const inner = { id: randomUUID(), type: 'frame', frameParentId: zone.id };
  const inside = [zone, inner, ...Array.from({ length: 5 }, () => note('Dedans', { frameParentId: inner.id })), note('Dehors')];
  assert.equal(objectsApart(inside), 7);
  assert.equal(objectsApart(inside.map(object => object === zone ? { ...zone, frameParentId: null } : object)), 2);
});
