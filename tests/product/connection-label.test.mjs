import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { connectionGeometry, connectionPointAt, connectionPositionAt } from '../../src/connection-line.ts';
import { copyObjects } from '../../src/clipboard.ts';
import { deriveMindMapBranches } from '../../src/mind-map.ts';
import { applyBoardObjectPatch } from '../../src/model.ts';
import { attachMindMapNode, invertMindMapLink, labelMindMapBranch } from '../../src/mind-map-tools/link-operations.ts';
import { concealCovered } from '../../server/outline-covered-view.mjs';
import { writtenByCreation } from '../../server/private-writing.mjs';
import { boardObjectInput, operationInput } from '../../server/validation.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const line = fields => ({ id: 'line', type: 'connector', x: 0, y: 0, w: 400, h: 200, points: [{ x: 0, y: 0 }, { x: 400, y: 200 }], text: 'oui', ...fields });
const near = (point, x, y, gap = 0.5) => assert.ok(Math.hypot(point.x - x, point.y - y) <= gap, `${JSON.stringify(point)} loin de ${x}, ${y}`);
const node = (id, mindMapParentId, x, fields) => ({ id, type: 'rect', mindMapParentId, x, y: 0, w: 176, h: 56, text: id, ...fields });
const root = node('root', null, 0), child = node('child', 'root', 300), leaf = node('leaf', 'child', 600), other = node('other', null, 900);

test('un libellé suit la longueur du trait, quel que soit son trajet', () => {
  const objects = new Map();
  assert.equal(connectionGeometry(line(), objects).labelCenter, undefined, 'sans place, le milieu d’avant');
  near(connectionGeometry(line({ labelPosition: 0.25 }), objects).labelCenter, 100, 50);
  // À angle droit : 200 à l’horizontale, 200 à la verticale, 200 à l’horizontale.
  near(connectionGeometry(line({ lineRoute: 'elbow', labelPosition: 0.25 }), objects).labelCenter, 150, 0);
  near(connectionGeometry(line({ lineRoute: 'elbow', labelPosition: 0.5 }), objects).labelCenter, 200, 100);
  for (const lineRoute of ['straight', 'elbow', 'curve']) {
    const geometry = connectionGeometry(line({ lineRoute }), objects);
    near(connectionPointAt(geometry, 0), 0, 0);
    near(connectionPointAt(geometry, 1), 400, 200);
    for (const position of [0, 0.13, 0.5, 0.82, 1]) {
      assert.ok(Math.abs(connectionPositionAt(geometry, connectionPointAt(geometry, position)) - position) < 1e-6, `${lineRoute} ${position}`);
    }
  }
  const still = { path: { kind: 'polyline', points: [{ x: 5, y: 5 }, { x: 5, y: 5 }] } };
  near(connectionPointAt(still, 0.3), 5, 5);
  assert.equal(connectionPositionAt(still, { x: 9, y: 9 }), 0.5);
});

test('la place d’un libellé est bornée et réservée aux lignes', () => {
  assert.equal(boardObjectInput(line({ labelPosition: 0.3 })).labelPosition, 0.3);
  assert.equal(Object.hasOwn(boardObjectInput(line({ labelPosition: null })), 'labelPosition'), false);
  for (const labelPosition of [-0.1, 1.1, '0.5', Infinity]) assert.throws(() => boardObjectInput(line({ labelPosition })), { code: 'invalid_request' });
  assert.throws(() => boardObjectInput({ ...root, labelPosition: 0.3 }), { code: 'invalid_request' });
  assert.equal(applyBoardObjectPatch(line({ labelPosition: 0.3 }), { labelPosition: null }).labelPosition, undefined);
  for (const mindMapBranchLabel of [{ text: '' }, { text: 'x'.repeat(513) }, { text: 'a', labelPosition: 2 }, { text: 'a', url: 'b' }, 'a']) {
    assert.throws(() => boardObjectInput({ ...child, mindMapBranchLabel }), { code: 'invalid_request' });
  }
  assert.throws(() => boardObjectInput(line({ mindMapBranchLabel: { text: 'a' } })), { code: 'invalid_request' });
  assert.equal(boardObjectInput({ ...root, mindMapBranchLabel: { text: 'a' } }).mindMapBranchLabel, undefined, 'une racine n’a pas de liaison');
  for (const patch of [{ mindMapParentId: 'other' }, { mindMapBranchLabel: { text: 'a' } }]) {
    assert.throws(() => operationInput({ id: 'x', kind: 'update', objectId: 'child', patch }), { code: 'invalid_request' });
  }
});

test('l’étiquette d’une branche se copie, se cache et se retire avec elle', () => {
  const labelled = { ...child, mindMapBranchLabel: { text: 'parce que', labelPosition: 0.3 } };
  const [branch] = deriveMindMapBranches([root, labelled]);
  assert.equal(branch.text, 'parce que');
  assert.equal(branch.labelPosition, 0.3);
  assert.equal(copyObjects([root, labelled])[1].mindMapBranchLabel.text, 'parce que');
  assert.equal(copyObjects([labelled])[0].mindMapBranchLabel, undefined);
  const shown = concealCovered([root, labelled], [{ id: 'root' }]).objects.find(({ id }) => id === 'child');
  assert.equal(shown.mindMapParentId, null);
  assert.equal(shown.mindMapBranchLabel, undefined);
  assert.deepEqual(writtenByCreation({ ...labelled, text: '' }), [['mindMapBranchLabel.text', 'parce que']]);
  assert.equal(labelMindMapBranch(labelled, { text: ' parce que ' }, 1), undefined, 'rien ne change');
  const removal = labelMindMapBranch(labelled, { text: ' ' }, 1);
  assert.equal(removal.patch.mindMapBranchLabel, null);
  assert.deepEqual(invertMindMapLink(removal).patch, { mindMapBranchLabel: labelled.mindMapBranchLabel });
  assert.equal(applyBoardObjectPatch(labelled, { mindMapParentId: null }).mindMapBranchLabel, undefined);
});

async function fixture(t, objects = [root, child, leaf, other, line({ id: 'link' })]) {
  const app = await startServer(':memory:', { staticDir: null });
  const peers = [];
  t.after(async () => { await Promise.all(peers.map(peer => peer.close())); await app.close(); });
  const owner = await account(app.url, 'Lien propriétaire'), reader = await account(app.url, 'Lien lecture'), editor = await account(app.url, 'Lien édition');
  const call = (actor, path, method = 'GET', body, headers = {}) => request(app.url, path, { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id, ...headers } });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Liaisons', objects });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id, path = `/api/boards/${boardId}`;
  for (const [actor, role] of [[reader, 'viewer'], [editor, 'editor']]) assert.equal((await call(owner, `${path}/share`, 'POST', { email: actor.email, role })).status, 200);
  async function connect(actor, id = boardId) {
    const peer = connectBoard(app.url, id, actor.cookie, [['account', actor.id]]);
    peers.push(peer);
    await peer.open;
    const snapshot = await peer.next(message => message.type === 'snapshot');
    return { peer, snapshot, async send(body) {
      const op = { id: randomUUID(), ...body };
      peer.send({ type: 'op', draftScope: snapshot.draftScope, op });
      return peer.next(message => message.op?.id === op.id || message.opId === op.id);
    } };
  }
  const scene = async () => (await call(owner, path)).data;
  return { app, owner, reader, editor, call, path, connect, scene, read: async id => (await scene()).objects.find(object => object.id === id) };
}

test('le serveur enregistre une place, la rend au milieu et la refuse à un lecteur', async t => {
  const f = await fixture(t);
  const owner = await f.connect(f.owner), reader = await f.connect(f.reader);
  assert.equal(owner.snapshot.shapeLinkChoices, true);
  const move = labelPosition => ({ kind: 'update', objectId: 'link', patch: { labelPosition } });
  assert.equal((await owner.send(move(0.2))).type, 'op');
  assert.equal((await f.read('link')).labelPosition, 0.2);
  assert.equal((await reader.send(move(0.9))).code, 'forbidden');
  assert.equal((await owner.send(move(2))).code, 'invalid_request');
  assert.equal((await owner.send({ kind: 'update', objectId: 'root', patch: { labelPosition: 0.2 } })).code, 'invalid_request');
  assert.equal((await owner.send(move(null))).type, 'op');
  assert.equal(Object.hasOwn(await f.read('link'), 'labelPosition'), false);
});

test('l’étiquette et le parent d’un nœud changent avec leur témoin, sans boucle', async t => {
  const f = await fixture(t);
  const owner = await f.connect(f.owner), editor = await f.connect(f.editor), reader = await f.connect(f.reader);
  const revision = async () => (await f.scene()).revision;
  const label = labelMindMapBranch(child, { text: 'parce que' }, await revision());
  assert.equal((await reader.send(label)).code, 'forbidden');
  const saved = await owner.send(label);
  assert.equal(saved.type, 'op');
  const received = await editor.peer.next(message => message.op?.id === saved.op.id);
  assert.equal(Object.hasOwn(received.op, 'expectedMindMapLink'), false, 'le témoin ne se diffuse pas');
  assert.deepEqual((await f.read('child')).mindMapBranchLabel, { text: 'parce que' });
  assert.equal((await editor.send(label)).code, 'frame_layout_changed', 'l’étiquette vue n’est plus la bonne');
  const search = async () => (await f.call(f.owner, '/api/search', 'POST', { query: 'parce' })).data.results.length;
  assert.equal(await search(), 1, 'l’étiquette se retrouve depuis l’accueil');

  const kept = await f.read('child');
  assert.equal((await owner.send(attachMindMapNode(kept, 'leaf', await revision()))).code, 'mind_map_cycle');
  assert.equal((await owner.send(attachMindMapNode(kept, 'link', await revision()))).code, 'object_replaced');
  assert.equal((await owner.send(attachMindMapNode(kept, 'absent', await revision()))).code, 'object_replaced');
  assert.equal((await owner.send({ ...attachMindMapNode(kept, 'other', await revision()), patch: { mindMapParentId: 'other', x: 3 } })).code, 'invalid_request');
  const attach = attachMindMapNode(kept, 'other', await revision());
  assert.equal((await editor.send(attach)).type, 'op');
  assert.equal((await f.read('child')).mindMapParentId, 'other');
  assert.equal((await f.read('child')).mindMapBranchLabel.text, 'parce que', 'l’étiquette suit la branche');
  assert.equal((await owner.send(attach)).code, 'frame_layout_changed');
  assert.equal((await owner.send(invertMindMapLink(attach))).type, 'op');
  assert.equal((await f.read('child')).mindMapParentId, 'root');

  // Une carte entière se rattache par son nœud principal, puis redevient une carte.
  const grow = attachMindMapNode(other, 'leaf', await revision());
  assert.equal((await owner.send(grow)).type, 'op');
  assert.equal((await owner.send(invertMindMapLink(grow))).type, 'op');
  assert.equal((await f.read('other')).mindMapParentId, null);

  assert.equal((await owner.send({ kind: 'update', objectId: 'other', patch: { locked: true } })).type, 'op');
  assert.equal((await owner.send(attachMindMapNode(leaf, 'other', await revision()))).code, 'object_locked');
});

test('deux rattachements croisés ne ferment jamais de boucle', async t => {
  const f = await fixture(t);
  const [first, second] = [await f.connect(f.owner), await f.connect(f.editor)];
  const { revision } = await f.scene();
  const answers = await Promise.all([first.send(attachMindMapNode(root, 'other', revision)), second.send(attachMindMapNode(other, 'root', revision))]);
  assert.equal(answers.filter(({ type }) => type === 'op').length, 1);
  assert.ok(answers.some(({ code }) => code === 'mind_map_cycle'), JSON.stringify(answers));
});

test('pendant une manche privée, une étiquette attend et une branche reste en place', async t => {
  const f = await fixture(t);
  const owner = await f.connect(f.owner);
  const { revision } = await f.scene();
  const started = await f.call(f.owner, `${f.path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  assert.equal((await owner.send(labelMindMapBranch(child, { text: 'secret' }, revision))).code, 'text_private_workshop');
  assert.equal((await owner.send(attachMindMapNode(child, 'other', revision))).code, 'text_private_workshop');
  const create = { kind: 'create', object: node('neuf', 'root', 40, { text: '', mindMapBranchLabel: { text: 'secret' } }) };
  assert.equal((await owner.send(create)).code, 'text_private_workshop');
  assert.doesNotMatch(JSON.stringify(await f.scene()), /secret/u);
});

test('détacher ne retire pas une étiquette écrite entre-temps', async t => {
  const f = await fixture(t);
  const [owner, editor] = [await f.connect(f.owner), await f.connect(f.editor)];
  const revision = async () => (await f.scene()).revision;
  const attach = attachMindMapNode(other, 'root', await revision());
  assert.equal((await owner.send(attach)).type, 'op');
  assert.equal((await editor.send(labelMindMapBranch({ ...other, mindMapParentId: 'root' }, { text: 'mienne' }, await revision()))).type, 'op');
  assert.equal((await owner.send(invertMindMapLink(attach))).code, 'frame_layout_changed');
  assert.deepEqual((await f.read('other')).mindMapBranchLabel, { text: 'mienne' });
});

test('une branche se rattache à deux cents niveaux au plus, et une très longue chaîne ne se remonte pas', async t => {
  const f = await fixture(t);
  const chain = Array.from({ length: 2000 }, (_, index) => node(`n${index}`, index ? `n${index - 1}` : null, index));
  const { data: { board: { id } } } = await f.call(f.owner, '/api/boards/import', 'POST', { name: 'Chaîne', objects: [...chain, node('libre', null, -50)] });
  const owner = await f.connect(f.owner, id);
  const { objects, revision } = (await f.call(f.owner, `/api/boards/${id}`)).data;
  const free = objects.find(({ text }) => text === 'libre') ?? objects.find(object => object.id === 'libre');
  const named = index => objects.find(object => object.y === chain[index].y && object.x === chain[index].x).id;
  assert.equal((await owner.send(attachMindMapNode(free, named(1999), revision))).code, 'mind_map_depth');
  assert.equal((await owner.send(attachMindMapNode(free, named(200), revision))).code, 'mind_map_depth');
  assert.equal((await owner.send(attachMindMapNode(free, named(199), revision))).type, 'op');
});

test('changer de parent ne découvre ni ne cache l’étiquette d’une branche à un lecteur sans compte', async t => {
  const f = await fixture(t);
  const [owner, editor] = [await f.connect(f.owner), await f.connect(f.editor)];
  const revision = async () => (await f.scene()).revision;
  assert.equal((await owner.send(labelMindMapBranch(child, { text: 'confidentiel' }, await revision()))).type, 'op');
  // Le parent passe sous une étape masquée ; l’enfant reste visible.
  const step = { id: 'step', type: 'frame', text: 'Étape', x: 5000, y: 5000, w: 400, h: 300 };
  assert.equal((await owner.send({ kind: 'create', object: step })).type, 'op');
  assert.equal((await owner.send({ kind: 'update', objectId: 'root', patch: { x: 5050, y: 5100 } })).type, 'op');
  const headers = { 'X-Canevif-Outline-Paragraphs': '1', 'X-Canevif-Outline-Frames': '1', 'X-Canevif-Outline-Nesting': '1', 'X-Canevif-Outline-Objects': '1' };
  const outlinePath = `${f.path}/presentation-outline`;
  const outline = async () => (await f.call(f.owner, outlinePath, 'GET', undefined, headers)).data.outline;
  const scene = await f.scene();
  assert.equal((await f.call(f.owner, outlinePath, 'PATCH', { action: 'add', objectId: 'step', kind: 'frame', observedRevision: scene.revision,
    expectedVersion: (await outline()).version, draftScope: scene.draftScope }, headers)).status, 200);
  const { generation } = (await outline()).steps.find(({ id }) => id === 'step');
  assert.equal((await f.call(f.owner, `${outlinePath}/covers`, 'PATCH', { action: 'hide', objectId: 'step', generation, draftScope: scene.draftScope })).status, 200);
  const labelled = await f.read('child');
  assert.equal((await editor.send(attachMindMapNode(labelled, 'other', await revision()))).code, 'presentation_outline_step_hidden');
  assert.equal((await f.read('child')).mindMapParentId, 'root');
  assert.equal((await owner.send(attachMindMapNode(labelled, 'other', await revision()))).type, 'op');
  assert.equal((await editor.send(attachMindMapNode(await f.read('child'), 'root', await revision()))).code, 'presentation_outline_step_hidden');
});

const previousServer = process.env.CANEVIF_CONNECTION_LABEL_PREVIOUS_SERVER;
test('une base qui porte ces champs s’ouvre sous un serveur antérieur', {
  skip: previousServer ? false : 'Indiquer dans CANEVIF_CONNECTION_LABEL_PREVIOUS_SERVER le server/index.mjs de 21e63d8 ou e45dd7c.',
}, async t => {
  const database = await temporaryDatabase();
  const labelled = { ...child, mindMapBranchLabel: { text: 'parce que', labelPosition: 0.3 } };
  const current = await startServer(database.path, { staticDir: null });
  const owner = await account(current.url, 'Retour arrière');
  const call = (url, path, method = 'GET', body) => request(url, path, { cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id } });
  const imported = await call(current.url, '/api/boards/import', 'POST', { name: 'Retour', objects: [root, labelled, other, line({ id: 'link', labelPosition: 0.2 })] });
  assert.equal(imported.status, 201);
  await current.close();
  const { createCanevifServer } = await import(pathToFileURL(previousServer).href);
  const old = createCanevifServer({ dbPath: database.path, staticDir: null, secureCookies: false, authRateLimit: false });
  old.server.listen(0, '127.0.0.1');
  await once(old.server, 'listening');
  const url = `http://127.0.0.1:${old.server.address().port}`, id = imported.data.board.id, path = `/api/boards/${id}`;
  const peer = connectBoard(url, id, owner.cookie, [['account', owner.id]]);
  t.after(async () => { await peer.close(); await old.close(); await database.close(); });
  await peer.open;
  const { draftScope, shapeLinkChoices } = await peer.next(message => message.type === 'snapshot');
  assert.equal(shapeLinkChoices, undefined);
  const send = async body => {
    const op = { id: randomUUID(), ...body };
    peer.send({ type: 'op', draftScope, op });
    return peer.next(message => message.op?.id === op.id || message.opId === op.id);
  };
  for (const objectId of ['child', 'link']) assert.equal((await send({ kind: 'update', objectId, patch: { x: 12, text: 'repris' } })).type, 'op');
  assert.equal((await send({ kind: 'delete', objectId: 'other' })).type, 'op');
  const { objects } = (await call(url, path)).data;
  const kept = Object.fromEntries(objects.map(object => [object.id, object]));
  assert.equal(kept.child.x, 12);
  assert.deepEqual(kept.child.mindMapBranchLabel, labelled.mindMapBranchLabel, 'rien ne se perd pendant le retour arrière');
  assert.equal(kept.link.labelPosition, 0.2);
  assert.equal((await send({ kind: 'update', objectId: 'link', patch: { labelPosition: 0.4 } })).code, 'invalid_request');
  assert.equal((await send({ kind: 'create', object: { ...kept.link, id: 'copie' } })).code, 'invalid_request', 'une copie attend le retour de la version récente');
});
