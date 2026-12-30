import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { newPlanner } from '../../server/planner.mjs';
import { newFrameStyle } from '../../server/frame-appearance.mjs';
import { buildEditablePowerPointScene } from '../../src/board-pptx-editable-scene.ts';
import { renderEditableBoardPresentationPptx } from '../../src/board-pptx.ts';
import { objectsOutsideBranches } from '../../src/export-coverage.ts';
import { gridAreaPlan } from '../../src/grid-area.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => '/api/boards/' + id;
const exportPath = id => boardPath(id) + '/presentation-sequence/editable-export';
const richExport = { 'X-Canevif-Pptx-Text-Formats': '1' };
const frame = (text, x = 0) => ({ id: randomUUID(), type: 'frame', text, x, y: 0, w: 400, h: 300 });
const shape = (text, parent) => ({ id: randomUUID(), type: 'rect', shape: 'rectangle', text,
  x: (parent?.x ?? 0) + 35, y: 45, w: 110, h: 80, frameParentId: parent?.id });
const rank = (object, omitted = false) => ({ id: object.id, omitted });

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = [];
  let app;
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await app?.close(); } finally { await database.close(); } }
  });
  app = await startServer(database.path, { secureCookies: false, staticDir: null });
  const [owner, reader, outsider] = await Promise.all(['Lou', 'Yaël', 'Nora'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body, pin = user?.id, headers = {}) => request(app.url, path, {
    cookie: user?.cookie, method, body, headers: { ...(pin != null && { 'X-Canevif-Account': pin }), ...headers },
  });
  async function importBoard(objects, presentationSequence) {
    const result = await call(owner, '/api/boards/import', 'POST', { name: 'Présentation de recette', objects, presentationSequence });
    assert.equal(result.status, 201, result.data?.message);
    return result.data.board;
  }
  async function open(id, user = owner) {
    const socket = connectBoard(app.url, id, user.cookie, [['account', user.id]]);
    sockets.push(socket);
    await socket.open;
    const { draftScope } = await socket.next(event => event.type === 'snapshot');
    return { socket, draftScope };
  }
  return { owner, reader, outsider, call, open, importBoard,
    exportScene: (user, id, pin, headers) => call(user, exportPath(id), 'GET', undefined, pin, headers) };
}

async function commit({ socket, draftScope }, body) {
  const op = { id: randomUUID(), ...body };
  socket.send({ type: 'op', op, draftScope });
  const result = await socket.next(event => event.opId === op.id || event.type === 'op' && event.op.id === op.id);
  assert.equal(result.type, 'op', result.code);
}

test('editable scene requires the exact account pin and current membership, and refuses a private round', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const root = frame('Zone accessible');
  const board = await f.importBoard([root, shape('Carte autorisée', root)]);
  const path = boardPath(board.id);
  assert.equal((await f.call(f.owner, path + '/share', 'POST', { role: 'viewer', email: f.reader.email })).status, 200);
  const visible = await f.exportScene(f.reader, board.id);
  assert.equal(visible.status, 200);
  assert.equal(visible.data.objects[1].text, 'Carte autorisée');
  assert.equal((await f.exportScene(f.owner, board.id)).status, 200);
  for (const pin of [null, f.owner.id, f.reader.id + ', ' + f.reader.id]) {
    const result = await f.exportScene(f.reader, board.id, pin);
    assert.equal(result.status, 403);
    assert.equal(result.data.code, 'editable_presentation_account_changed');
    assert.equal(Object.hasOwn(result.data, 'objects'), false);
  }
  assert.equal((await f.exportScene(null, board.id)).status, 401);
  const missing = await f.exportScene(f.reader, randomUUID());
  const forbidden = await f.exportScene(f.outsider, board.id);
  assert.equal(missing.status, 404);
  assert.deepEqual(forbidden, missing);

  const round = await f.call(f.owner, path + '/private-workshop', 'POST', {
    action: 'start', anonymous: true, allowOthersToClose: false,
  });
  assert.equal(round.status, 200);
  for (const user of [f.owner, f.reader]) {
    const blocked = await f.exportScene(user, board.id);
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.code, 'editable_presentation_private_workshop');
    assert.equal(Object.hasOwn(blocked.data, 'sequence'), false);
  }
  assert.equal((await f.call(f.owner, path + '/private-workshop', 'POST', { action: 'close', roundId: round.data.round.id })).status, 200);
  assert.deepEqual((await f.exportScene(f.reader, board.id)).data, visible.data);

  assert.equal((await f.call(f.owner, path + '/share?email=' + encodeURIComponent(f.reader.email), 'DELETE')).status, 200);
  assert.deepEqual(await f.exportScene(f.reader, board.id), missing);
});

test('editable scene emits only the ordered published branches and identifies linked copies by live generation', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const first = frame('Première zone');
  const second = frame('Seconde zone', 500);
  const omitted = frame('MarqueurCadreOmis', 900);
  const internalLink = 'https://example.test/usage-prive-endpoint';
  const included = { ...shape('Élément attendu', first), linkUrl: internalLink };
  const outside = shape('MarqueurObjetLibre');
  const omittedChild = { ...shape('MarqueurEnfantOmis', omitted), type: 'sticky' };
  const board = await f.importBoard([first, included, second, omitted, outside, omittedChild], [
    rank(second), rank(omitted, true), rank(first),
  ]);
  const path = boardPath(board.id);
  const owner = await f.open(board.id);
  const currentNote = await f.call(f.owner, path + '/presenter-notes/' + first.id);
  assert.equal(currentNote.status, 200);
  const privateNote = 'MarqueurNoteOrateurPrivée';
  const savedNote = await f.call(f.owner, path + '/presenter-notes/' + first.id, 'PUT', {
    frameRevision: currentNote.data.note.frameRevision, expectedVersion: currentNote.data.note.version, text: privateNote,
  });
  assert.equal(savedNote.status, 200);
  const privateStage = 'MarqueurPréparationPrivée';
  const staged = await f.call(f.owner, path + '/frame-stages/' + first.id, 'PUT', {
    frameRevision: currentNote.data.note.frameRevision, draftScope: owner.draftScope, expectedVersion: null, notes: [privateStage],
  });
  assert.equal(staged.status, 200, staged.data?.code);

  const original = { ...shape('MarqueurOrigineLiéePrivée'), type: 'sticky' };
  const sourceBoard = await f.importBoard([original]);
  const markerId = randomUUID();
  const markerX = 180, markerY = 50;
  const linked = await f.call(f.owner, path + '/synced-copies', 'POST', {
    id: markerId, sourceBoardId: sourceBoard.id, sourceObjectId: original.id,
    draftScope: owner.draftScope, x: markerX, y: markerY,
  });
  assert.equal(linked.status, 201, linked.data?.code);
  const unattached = await f.exportScene(f.owner, board.id);
  assert.equal(unattached.status, 200);
  assert.deepEqual(unattached.data.linkedCopyIds, []);
  assert.ok(unattached.data.objects.every(object => object.id !== markerId));
  await commit(owner, { kind: 'update', objectId: markerId, patch: { frameParentId: first.id },
    expectedFrameLayout: { x: markerX, y: markerY, parentId: null } });
  const overlapping = { ...shape('Objet de même calque', first), x: markerX, y: markerY };
  await commit(owner, { kind: 'create', object: overlapping });

  const before = await f.call(f.owner, path);
  assert.equal(before.data.objects.find(object => object.id === included.id).linkUrl, internalLink);
  const response = await f.exportScene(f.owner, board.id);
  assert.equal(response.status, 200, response.data?.code);
  assert.deepEqual(Object.keys(response.data).sort(), ['linkedCopyIds', 'objects', 'sequence']);
  const { sequence, objects, linkedCopyIds } = response.data;
  assert.deepEqual(sequence.frames, [rank(second), rank(first)]);
  assert.deepEqual(objects.map(object => object.id), [second.id, first.id, included.id, markerId, overlapping.id]);
  assert.deepEqual(linkedCopyIds, [markerId]);
  assert.ok(objects.every(object => !Object.hasOwn(object, 'linkUrl')));
  const exported = JSON.stringify(response.data);
  for (const secret of [omitted.id, omitted.text, omittedChild.text, outside.id, outside.text, privateNote, privateStage,
    sourceBoard.id, original.id, original.text, internalLink]) {
    assert.ok(!exported.includes(secret), 'Une donnée hors périmètre a été incluse.');
  }
  assert.equal((await f.call(f.owner, path)).data.revision, before.data.revision);

  await commit(owner, { kind: 'delete', objectId: markerId });
  await commit(owner, { kind: 'create', object: { ...overlapping, id: markerId, text: 'Nouvelle forme native' } });
  const recreated = await f.exportScene(f.owner, board.id);
  assert.equal(recreated.status, 200, recreated.data?.code);
  assert.deepEqual(recreated.data.linkedCopyIds, []);
  assert.equal(recreated.data.objects.find(object => object.id === markerId).text, 'Nouvelle forme native');
  assert.deepEqual(recreated.data.objects.map(object => object.id), [second.id, first.id, included.id, overlapping.id, markerId]);
});

test('classification permits board reads while restricting editable exports to its owner', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const created = await f.call(f.owner, '/api/organizations', 'POST', { name: 'Organisation de recette' });
  assert.equal(created.status, 201);
  const organizationPath = '/api/organizations/' + created.data.organization.id;
  const space = await f.call(f.owner, organizationPath + '/spaces', 'POST', { name: 'Espace privé de recette' });
  assert.equal(space.status, 201);
  const invite = await f.call(f.owner, organizationPath + '/invites', 'POST');
  assert.equal(invite.status, 201);
  assert.equal((await f.call(f.reader, '/api/organization-invites/redeem', 'POST', { token: invite.data.token })).status, 200);
  const spaceId = space.data.space.id;
  assert.equal((await f.call(f.owner, '/api/spaces/' + spaceId + '/members/' + f.reader.id, 'PUT', { role: 'viewer' })).status, 200);

  const label = { id: 'restricted', name: 'Accès restreint', color: 'red', description: '', guidelineUrl: null, restrictReplication: true };
  const catalogPath = organizationPath + '/classification';
  const draft = await f.call(f.owner, catalogPath, 'PUT', { expectedVersion: 0, catalog: { defaultId: label.id, labels: [label] } });
  assert.equal(draft.status, 200, draft.data?.code);
  const published = await f.call(f.owner, catalogPath + '/publish', 'POST', { expectedVersion: draft.data.state.version });
  assert.equal(published.status, 200, published.data?.code);
  const createdBoard = await f.call(f.owner, '/api/boards', 'POST', { name: 'Présentation classifiée', spaceId });
  assert.equal(createdBoard.status, 201, createdBoard.data?.code);
  const boardId = createdBoard.data.board.id;
  const root = frame('Zone classifié');
  const owner = await f.open(boardId);
  await commit(owner, { kind: 'create', object: root });
  await commit(owner, { kind: 'create', object: shape('Texte à accès restreint', root) });

  const regular = await f.call(f.reader, boardPath(boardId));
  assert.equal(regular.status, 200);
  assert.equal(regular.data.board.role, 'viewer');
  assert.equal(regular.data.board.classification.restrictReplication, true);
  assert.equal(regular.data.objects.length, 2);
  const blocked = await f.exportScene(f.reader, boardId);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.code, 'board_replication_restricted');
  assert.equal(Object.hasOwn(blocked.data, 'sequence'), false);
  assert.deepEqual(await f.exportScene(f.reader, boardId, f.reader.id, richExport), blocked);
  const allowed = await f.exportScene(f.owner, boardId);
  assert.equal(allowed.status, 200);
  assert.equal(allowed.data.objects[1].text, 'Texte à accès restreint');
});

test('an opted-in editable export includes only the format of a published object it can replicate', async t => {
  const f = await fixture(t);
  const root = frame('Zone incluse');
  const hidden = frame('Zone omise', 500);
  const target = { ...shape('Plan du jour', root), type: 'text', linkUrl: 'https://links.example.test/objet' };
  const hiddenText = { ...shape('Données de la zone omise', hidden), type: 'text' };
  const outside = { ...shape('Données du canevas libre'), type: 'text' };
  const destination = 'https://links.example.test/document?a=1&b=2';
  const entry = (object, link) => ({ objectId: object.id, format: { version: 1, label: { basis: object.text,
    runs: [{ start: 0, end: 4, bold: true, link }] } } });
  const expected = entry(target, destination);
  const imported = await f.call(f.owner, '/api/boards/import', 'POST', {
    format: 'canevif-board', version: 2, name: 'Présentation enrichie',
    scene: { objects: [root, hidden, target, hiddenText, outside], presentationSequence: [rank(root), rank(hidden, true)],
      textFormats: [expected, entry(hiddenText, 'https://links.example.test/omis'), entry(outside, 'https://links.example.test/libre')] },
  });
  assert.equal(imported.status, 201, imported.data?.code);
  const id = imported.data.board.id;
  const legacy = await f.exportScene(f.owner, id);
  assert.equal(legacy.status, 200);
  assert.equal(legacy.data.textFormats, undefined);
  assert.equal(JSON.stringify(legacy.data).includes(destination), false);

  const projected = await f.exportScene(f.owner, id, f.owner.id, richExport);
  assert.equal(projected.status, 200, projected.data?.code);
  assert.deepEqual(projected.data.textFormats, [expected]);
  assert.deepEqual(projected.data.objects, legacy.data.objects);
  assert.equal(JSON.stringify(projected.data).includes(target.linkUrl), false);
  assert.equal((await f.exportScene(f.owner, id, null, richExport)).status, 403);
  assert.equal((await f.exportScene(f.outsider, id, f.outsider.id, richExport)).status, 404);
  assert.equal((await f.exportScene(f.owner, id, f.owner.id, { 'X-Canevif-Pptx-Text-Formats': '1, 1' })).status, 400);
});

test('an editable slide shows a new grid under its title, and never a hidden title', async t => {
  const f = await fixture(t);
  const [hidden, note] = [{ ...frame('Budget', 900), ...newFrameStyle, frameTitleHidden: true }, { ...shape('Idée'), type: 'sticky', x: 20, y: 20 }];
  const board = await f.importBoard([hidden, shape('Libellé', hidden), note]);
  const { data: { revision, draftScope } } = await f.call(f.owner, boardPath(board.id));
  const { x, y, w, h } = note;
  const made = await f.call(f.owner, boardPath(board.id) + '/grid-areas', 'POST', { id: randomUUID(), draftScope, observedRevision: revision,
    areas: [{ id: randomUUID(), expected: null, next: { x: 0, y: 100, w: 300, text: 'Priorités', noteIds: [note.id] } }],
    notes: [{ id: note.id, expected: { x, y, w, h, parentId: null } }] });
  assert.equal(made.status, 200, made.data?.message);
  const { status, data } = await f.exportScene(f.owner, board.id, f.owner.id, richExport);
  assert.equal(status, 200, data.message);
  const slides = buildEditablePowerPointScene(data.objects, data.sequence, new Set(data.linkedCopyIds), data.textFormats);
  assert.deepEqual(slides.map(({ title, heading }) => [title, heading?.text]).sort(), [['Budget', undefined], ['Priorités', 'Priorités']]);
  const { heading, shapes: [ranged] } = slides.find(({ title }) => title === 'Priorités');
  assert.equal(heading.y, 16);
  assert.ok(ranged.y >= heading.y + heading.height, `${ranged.y} sous ${heading.y + heading.height}`);
});

test('un planificateur est refusé à une page qui ne sait pas le dessiner, plutôt que de donner une diapositive vide', async t => {
  const f = await fixture(t);
  const { zone } = newPlanner({ x: 0, y: 0 }, randomUUID);
  const board = await f.importBoard([zone]);
  const { status, data } = await f.exportScene(f.owner, board.id, f.owner.id, richExport);
  assert.equal(status, 409);
  assert.match(data.message, /planificateur « Planificateur »/u);
  for (const headers of [{ ...richExport, 'X-Canevif-Pptx-Planners': '2' }, { 'X-Canevif-Pptx-Planners': '1' }]) {
    assert.equal((await f.exportScene(f.owner, board.id, f.owner.id, headers)).status, 400);
  }
});

test('un planificateur donne une diapositive : fond et titre de chaque colonne, puis ses post-it', async t => {
  const f = await fixture(t);
  const { zone, columns } = newPlanner({ x: 0, y: 0 }, randomUUID);
  const [first, second] = columns;
  const notes = ['Maquette', 'Relecture'].map((text, index) => ({ id: randomUUID(), type: 'sticky', text, x: 3000 + index * 200, y: 0, w: 160, h: 160, fill: '#fff1a5' }));
  const board = await f.importBoard([frame('Suite', 2000), ...notes]);
  const path = boardPath(board.id);
  const read = async () => (await f.call(f.owner, path)).data;
  const laid = await f.call(f.owner, path + '/scene-placements', 'POST', { id: randomUUID(), draftScope: (await read()).draftScope, action: 'place', scene: {
    objects: [zone, ...columns].map(({ gridArea, ...object }) => object), gridAreas: columns.map(({ id }) => ({ objectId: id, noteIds: [] })) } });
  assert.equal(laid.status, 201, laid.data?.message);
  for (const [index, column] of [first, second].entries()) {
    const { objects, revision, draftScope } = await read();
    const byId = new Map(objects.map(object => [object.id, object]));
    const moved = await f.call(f.owner, path + '/grid-areas', 'POST', { id: randomUUID(), draftScope,
      ...gridAreaPlan(byId, revision, { kind: 'note', source: byId.get(notes[index].id), destination: { areaId: column.id, index: 0 } }) });
    assert.equal(moved.status, 200, moved.data?.message);
  }
  const live = (await read()).objects;
  const { status, data } = await f.exportScene(f.owner, board.id, f.owner.id, { ...richExport, 'X-Canevif-Pptx-Planners': '1' });
  assert.equal(status, 200, data.message);
  assert.equal(data.plannerColumnIds.length, 3);
  const slides = buildEditablePowerPointScene(data.objects, data.sequence, new Set(data.linkedCopyIds), data.textFormats, new Set(data.plannerColumnIds));
  assert.deepEqual(slides.map(({ title }) => title).sort(), ['Planificateur', 'Suite']);
  const { heading, shapes, width, height } = slides.find(({ title }) => title === 'Planificateur');
  assert.equal(heading.text, 'Planificateur');
  const placed = live.find(({ text }) => text === 'Planificateur');
  assert.deepEqual([width, height], [placed.w, placed.h]);
  const grounds = shapes.filter(({ kind, text }) => kind === 'rect' && !text);
  assert.deepEqual(grounds.map(({ fill }) => fill), columns.map(({ fill }) => fill));
  assert.ok(grounds.every(({ stroke, strokeWidth }) => stroke === '#cfd2e4' && strokeWidth === 1));
  const titles = shapes.filter(({ kind }) => kind === 'text');
  assert.deepEqual(titles.map(({ text }) => text), ['À faire', 'En cours', 'Fait']);
  titles.forEach((title, index) => assert.ok(title.x > grounds[index].x && title.y > grounds[index].y && title.y + title.height < grounds[index].y + grounds[index].height));
  const cards = shapes.filter(({ text }) => ['Maquette', 'Relecture'].includes(text));
  cards.forEach((card, index) => {
    assert.ok(shapes.indexOf(card) > shapes.indexOf(titles.at(-1)), 'un post-it passe devant les fonds');
    assert.ok(card.x >= grounds[index].x && card.y >= titles[index].y + titles[index].height);
  });
  assert.equal(cards.length, 2);
  const file = unzipSync(new Uint8Array(await (await renderEditableBoardPresentationPptx(slides)).arrayBuffer()));
  const xml = Object.entries(file).filter(([name]) => /slides\/slide\d+\.xml$/u.test(name)).map(([, bytes]) => strFromU8(bytes)).join('');
  for (const text of ['À faire', 'En cours', 'Fait', 'Maquette', 'Relecture']) assert.ok(xml.includes(text), text);
  // Le compte des objets laissés de côté sait que les colonnes sont parties avec leur planificateur.
  assert.deepEqual(objectsOutsideBranches(live, live.filter(({ text }) => ['Planificateur', 'Suite'].includes(text))), []);
});

test('le titre d’une colonne ne compte pas comme un objet : 512 objets passent, 513 non', async () => {
  const zone = { ...frame('Suivi'), w: 2000, h: 2000 };
  const columns = ['Un', 'Deux', 'Trois'].map((text, index) => ({ ...frame(text, 20 + index * 220), y: 100, w: 200, shape: 'rectangle', fill: '#e8f0fe', frameParentId: zone.id }));
  const build = count => buildEditablePowerPointScene([zone, ...columns, ...Array.from({ length: count }, () => shape('', zone))], undefined, new Set(), [], new Set(columns.map(({ id }) => id)));
  assert.ok((await renderEditableBoardPresentationPptx(build(508))).size > 0);
  assert.throws(() => build(509), /dépasse 512 objets/u);
});

test('the modern editable export accepts a post-it as an editable object', async t => {
  const f = await fixture(t);
  const root = frame('Atelier');
  const note = { ...shape('Question', root), type: 'sticky', color: '#bde9e1' };
  const board = await f.importBoard([root, note]);
  assert.equal((await f.exportScene(f.owner, board.id)).data.code, 'editable_presentation_object');
  const modern = await f.exportScene(f.owner, board.id, f.owner.id, richExport);
  assert.equal(modern.status, 200, modern.data?.code);
  assert.equal(modern.data.objects[1].type, 'sticky');
  assert.equal(modern.data.objects[1].color, note.color);
  assert.deepEqual(modern.data.textFormats, []);
});

test('editable PowerPoint preserves an enriched native ellipse and refuses a legacy projection', async t => {
  const f = await fixture(t);
  const root = frame('Zone incluse');
  const hidden = frame('Zone omise', 500);
  const target = { ...shape('Plan & suite\nAutre étape', root), type: 'ellipse', shape: 'ellipse' };
  const ignored = shape('Données hors de la présentation', hidden);
  const destination = 'https://links.example.test/plan?a=1&b=2';
  const format = { version: 1, label: { basis: target.text, runs: [
    { start: 0, end: 4, family: 'serif', bold: true, underline: true, link: destination },
  ], list: [{ start: 0, kind: 'bullet', depth: 1 }, { start: target.text.indexOf('\n') + 1, kind: 'bullet', depth: 1 }] } };
  const expected = { objectId: target.id, format };
  const archived = await f.call(f.owner, '/api/boards/import', 'POST', {
    format: 'canevif-board', version: 2, name: 'Présentation enrichie',
    scene: { objects: [root, hidden, target, ignored], presentationSequence: [rank(root), rank(hidden, true)],
      textFormats: [expected, { objectId: ignored.id, format: { ...format, label: {
        basis: ignored.text, defaults: { strikethrough: true },
      } } }] },
  }, f.owner.id, { 'X-Canevif-Native-Archive-Shape-Labels': '1' });
  assert.equal(archived.status, 201, archived.data?.code);
  const id = archived.data.board.id;
  const legacy = await f.exportScene(f.owner, id);
  assert.equal(legacy.status, 409);
  assert.equal(legacy.data.code, 'editable_presentation_shape_labels_required');
  assert.deepEqual(Object.keys(legacy.data).sort(), ['code', 'message']);

  const projected = await f.exportScene(f.owner, id, f.owner.id, richExport);
  assert.equal(projected.status, 200, projected.data?.code);
  const { sequence, objects, linkedCopyIds, textFormats } = projected.data;
  assert.deepEqual(textFormats, [expected]);
  assert.deepEqual(objects.map(object => object.id), [root.id, target.id]);
  const presentation = buildEditablePowerPointScene(objects, sequence, new Set(linkedCopyIds), textFormats);
  const file = await renderEditableBoardPresentationPptx(presentation);
  const parts = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const slide = strFromU8(parts['ppt/slides/slide1.xml']);
  const relationships = strFromU8(parts['ppt/slides/_rels/slide1.xml.rels']);
  assert.match(slide, /<a:prstGeom prst="ellipse">/u);
  assert.match(slide, /<a:rPr[^>]*b="1" u="sng">.*?<a:latin typeface="Georgia"\/><a:hlinkClick r:id="rId2"\/><\/a:rPr><a:t>Plan<\/a:t>/u);
  assert.match(slide, /<a:buChar char="•"\/>/u);
  assert.match(slide, /&amp; suite/u);
  assert.doesNotMatch(slide, /<p:pic>|Données hors de la présentation/u);
  assert.match(relationships, /Target="https:\/\/links\.example\.test\/plan\?a=1&amp;b=2" TargetMode="External"/u);
});

test('editable scene counts UTF-8 format bytes against the existing scene limit', async t => {
  const f = await fixture(t);
  const root = frame('Zone de grande taille');
  const text = 'é'.repeat(7600);
  const labels = Array.from({ length: 150 }, () => ({ ...shape(text, root), type: 'text' }));
  const format = { version: 1, label: { basis: text, runs: [{ start: 0, end: 1, bold: true }] } };
  const imported = await f.call(f.owner, '/api/boards/import', 'POST', {
    format: 'canevif-board', version: 2, name: 'Taille de la présentation',
    scene: { objects: [root, ...labels], textFormats: labels.map(({ id }) => ({ objectId: id, format })) },
  });
  assert.equal(imported.status, 201, imported.data?.code);
  const id = imported.data.board.id;
  assert.equal((await f.exportScene(f.owner, id)).data.objects.length, labels.length + 1);
  const rich = await f.exportScene(f.owner, id, f.owner.id, richExport);
  assert.equal(rich.status, 409);
  assert.equal(rich.data.code, 'editable_presentation_limit');
  assert.equal(Object.hasOwn(rich.data, 'textFormats'), false);
});

test('a drawn figure reaches the editable export, which refuses it instead of writing a plain rectangle', { timeout: 12_000 }, async t => {
  const f = await fixture(t);
  const root = frame('Zone');
  const cylinder = { ...shape('Stock', root), figure: 'cylinder' };
  const board = await f.importBoard([root, cylinder]);
  const { status, data } = await f.exportScene(f.owner, board.id);
  assert.equal(status, 200);
  assert.equal(data.objects.find(object => object.id === cylinder.id).figure, 'cylinder');
});

test('une étape masquée n’arrive que sous un rideau à qui ne peut pas la révéler, sans rien dire de son contenu', { timeout: 20_000 }, async t => {
  const f = await fixture(t);
  const secret = 'Verdict gardé';
  const [closed, shown] = [frame(`${secret}, titre`, 0), frame('Zone ouverte', 600)];
  // Une image et un groupe refuseraient l’export : leur présence ne doit pas se deviner.
  const inside = { ...shape(secret, closed), groupId: 'groupe' };
  const picture = { id: randomUUID(), type: 'image', x: 200, y: 45, w: 50, h: 50, frameParentId: closed.id, url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvyoAAAAASUVORK5CYII=' };
  const step = { id: randomUUID(), type: 'sticky', text: `${secret} aussi`, x: 635, y: 150, w: 100, h: 100, color: '#fff59d', frameParentId: shown.id };
  const beside = shape('Voisin', shown);
  const document = { id: randomUUID(), type: 'document', x: 20, y: 200, w: 100, h: 60, frameParentId: closed.id, text: encodeBoardDocument({ title: secret, blocks: [{ id: randomUUID(), kind: 'paragraph', text: secret }] }) };
  const board = await f.importBoard([closed, inside, picture, document, shown, step, beside]);
  const path = boardPath(board.id), outlineHeaders = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1' };
  assert.equal((await f.call(f.owner, path + '/share', 'POST', { role: 'editor', email: f.reader.email })).status, 200);
  const { draftScope, revision } = (await f.call(f.owner, path)).data;
  let { outline } = (await f.call(f.owner, path + '/presentation-outline', 'GET', undefined, undefined, outlineHeaders)).data;
  for (const target of [closed, step]) {
    const added = await f.call(f.owner, path + '/presentation-outline', 'PATCH', { action: 'add', kind: target.type, objectId: target.id, observedRevision: revision, expectedVersion: outline.version, draftScope }, undefined, outlineHeaders);
    assert.equal(added.status, 200, added.data?.message);
    ({ outline } = added.data);
    const { generation } = outline.steps.find(item => item.id === target.id);
    assert.equal((await f.call(f.owner, path + '/presentation-outline/covers', 'PATCH', { action: 'hide', objectId: target.id, generation, draftScope }, undefined, outlineHeaders)).status, 200);
  }
  const theirs = await f.exportScene(f.reader, board.id, undefined, richExport);
  assert.equal(theirs.status, 200, theirs.data?.message);
  const sent = JSON.stringify(theirs.data);
  assert.ok(!sent.includes('gardé'), sent);
  for (const { id } of [closed, inside, picture, document, step]) assert.ok(!sent.includes(id));
  assert.equal(theirs.data.objects.filter(({ text }) => text === 'Étape masquée').length, 2);
  const slides = buildEditablePowerPointScene(theirs.data.objects, theirs.data.sequence, new Set(), theirs.data.textFormats);
  assert.equal(slides.length, 2);
  // Qui anime reçoit le vrai contenu, donc le refus que ce format lui oppose.
  assert.equal((await f.exportScene(f.owner, board.id, undefined, richExport)).data.code, 'editable_presentation_object');

  const read = (user, status) => f.call(user, `${path}/document-export/${document.id}`).then(answer => { assert.equal(answer.status, status, answer.data?.message); return answer.data; });
  assert.equal((await read(f.reader, 409)).code, 'presentation_outline_step_hidden');
  assert.match((await read(f.owner, 200)).text, /gardé/u);
});

test('un tableau de cellules n’est donné, avec ses couleurs, qu’à une page qui sait le dessiner', async t => {
  const f = await fixture(t);
  const zone = frame('Suivi');
  const table = { id: randomUUID(), type: 'table', x: 20, y: 40, w: 300, h: 120, frameParentId: zone.id, text: 'canevif/table\n[["Qui","Quoi"],["Léa","relire"]]', points: [{ x: 1 * 256 + 255, y: 0xffeeaa }] };
  const board = await f.importBoard([zone, table]);
  const former = await f.exportScene(f.owner, board.id, f.owner.id, richExport);
  assert.equal(former.status, 409);
  assert.equal(former.data.code, 'editable_presentation_object');
  const { status, data } = await f.exportScene(f.owner, board.id, f.owner.id, { ...richExport, 'X-Canevif-Pptx-Tables': '1' });
  assert.equal(status, 200, data.message);
  assert.deepEqual(data.objects.find(({ id }) => id === table.id).points, table.points);
  assert.equal((await f.exportScene(f.owner, board.id, f.owner.id, { ...richExport, 'X-Canevif-Pptx-Tables': '2' })).status, 400);
  const [slide] = buildEditablePowerPointScene(data.objects, data.sequence, new Set(data.linkedCopyIds), data.textFormats);
  assert.equal(slide.shapes[0].kind, 'table');
});

test('images et liaisons ne sont données qu’à une page qui sait les dessiner, sans les octets de l’image', async t => {
  const f = await fixture(t);
  const zone = frame('Suivi');
  const url = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const image = { id: randomUUID(), type: 'image', url, x: 20, y: 40, w: 90, h: 60, frameParentId: zone.id, text: 'Légende', imageAlt: 'Un point' };
  const line = { id: randomUUID(), type: 'connector', x: 20, y: 120, w: 90, h: 30, points: [{ x: 0, y: 0 }, { x: 90, y: 30 }], frameParentId: zone.id, text: 'puis' };
  const board = await f.importBoard([zone, image, line]);
  const former = await f.exportScene(f.owner, board.id, f.owner.id, { ...richExport, 'X-Canevif-Pptx-Tables': '1' });
  assert.deepEqual([former.status, former.data.code], [409, 'editable_presentation_object']);
  const media = { ...richExport, 'X-Canevif-Pptx-Media': '1' };
  const { status, data } = await f.exportScene(f.owner, board.id, f.owner.id, media);
  assert.equal(status, 200, data.message);
  assert.ok(!JSON.stringify(data).includes('data:image'));
  assert.deepEqual(data.objects.filter(({ id }) => id !== zone.id).map(({ type, text, imageAlt }) => [type, text, imageAlt]).sort(), [['connector', 'puis', undefined], ['image', 'Légende', 'Un point']]);
  for (const value of ['2', '1, 1']) assert.equal((await f.exportScene(f.owner, board.id, f.owner.id, { ...richExport, 'X-Canevif-Pptx-Media': value })).status, 400);
});

test('dessin, croquis, angle et carte mentale : la page reçoit ce qu’il faut pour les dessiner', async t => {
  const f = await fixture(t);
  const zone = frame('Atelier');
  const root = { ...shape('Idée', zone), mindMapParentId: null };
  const note = { ...shape('Croquis', zone), type: 'sticky', stickySketch: [[[100, 100], [900, 900]]] };
  const pen = { id: randomUUID(), type: 'pen', x: 20, y: 120, w: 90, h: 30, points: [{ x: 0, y: 0 }, { x: 90, y: 30 }], frameParentId: zone.id };
  const turned = { ...shape('Penché', zone), rotation: 30, turned: true };
  const board = await f.importBoard([zone, root, note, pen, turned]);
  const former = await f.exportScene(f.owner, board.id, f.owner.id, richExport);
  assert.deepEqual([former.status, former.data.code], [409, 'editable_presentation_object']);
  const { status, data } = await f.exportScene(f.owner, board.id, f.owner.id, { ...richExport, 'X-Canevif-Pptx-Media': '1' });
  assert.equal(status, 200, data.message);
  const sent = new Map(data.objects.map(object => [object.id, object]));
  assert.deepEqual([sent.get(turned.id).rotation, sent.get(turned.id).turned], [30, true]);
  assert.deepEqual(sent.get(note.id).stickySketch, note.stickySketch);
  assert.equal(sent.get(root.id).mindMapParentId, null);
  assert.equal(sent.get(pen.id).points, undefined, 'la page a déjà le tracé');
});
