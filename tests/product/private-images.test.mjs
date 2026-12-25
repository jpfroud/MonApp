import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { boardCoverJpeg } from '../support/board-cover-fixture.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const picture = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWlb/HwAEnAJP5k9yaQAAAABJRU5ErkJggg==';
const other = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const secret = 'Plan de réorganisation';
const image = more => ({ id: randomUUID(), type: 'image', x: 0, y: 0, w: 80, h: 80, url: picture, imageAlt: secret, ...more });

test('during a private round, no new picture, drawing or file reaches the others, by any write', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  const sockets = [];
  t.after(async () => { await Promise.all(sockets.map(live => live.close())); await app.close(); await database.close(); });
  const [owner, author, viewer] = await Promise.all(['Nour', 'Zélie', 'Camille'].map(name => account(app.url, name)));
  const send = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id } });
  const shared = image({ imageAlt: 'Logo commun' });
  const removed = image({ imageAlt: 'Affiche', x: 200 });
  const pen = { id: randomUUID(), type: 'pen', x: 0, y: 200, w: 100, h: 50, color: '#33404b', points: [{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 100, y: 20 }] };
  const plain = { id: randomUUID(), type: 'rect', x: 300, y: 0, w: 80, h: 80 };
  const table = { id: randomUUID(), type: 'table', x: 800, y: 0, w: 300, h: 150, text: 'canevif/table\n[["Tâche","Qui"]]' };
  const frame = { id: randomUUID(), type: 'frame', x: 500, y: 0, w: 200, h: 200, text: 'Zone' };
  const { board } = (await send(owner, '/api/boards/import', 'POST', { name: 'Atelier', objects: [shared, removed, pen, plain, frame, table] })).data;
  const path = `/api/boards/${board.id}`;
  for (const [user, role] of [[author, 'editor'], [viewer, 'viewer']]) assert.equal((await send(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  const listen = async user => {
    const live = connectBoard(app.url, board.id, user.cookie);
    sockets.push(live);
    const frames = [];
    live.socket.on('message', raw => frames.push(raw.toString()));
    await live.open;
    return { live, frames, draftScope: (await live.next(({ type }) => type === 'snapshot')).draftScope };
  };
  const [mine, theirs] = [await listen(author), await listen(viewer)];
  const write = async body => {
    const op = { id: randomUUID(), ...body };
    mine.live.send({ type: 'op', op, draftScope: mine.draftScope });
    return mine.live.next(message => message.opId === op.id || message.op?.id === op.id);
  };
  const upload = async () => {
    const bytes = Buffer.concat([Buffer.from('1a45dfa387428284', 'hex'), Buffer.from('webm')]);
    return fetch(`${app.url}${path}/attachments/${randomUUID()}`, { method: 'PUT', body: bytes, headers: { cookie: author.cookie, origin: app.url, 'X-Canevif-Account': author.id,
      'X-Canevif-Draft-Scope': mine.draftScope, 'Content-Type': 'application/octet-stream', 'X-Canevif-File-Name': encodeURIComponent('reorganisation.webm') } });
  };
  // Hors manche, tout passe : les refus qui suivent viennent bien du mode privé.
  assert.equal((await write({ kind: 'delete', objectId: removed.id })).type, 'op');
  assert.equal((await write({ kind: 'delete', objectId: plain.id })).type, 'op');
  assert.equal((await write({ kind: 'delete', objectId: table.id })).type, 'op');
  assert.equal((await write({ kind: 'update', objectId: shared.id, patch: { url: other } })).type, 'op');
  assert.equal((await write({ kind: 'update', objectId: shared.id, patch: { url: picture } })).type, 'op');
  assert.equal((await upload()).status, 201);

  assert.equal((await send(owner, `${path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false })).status, 200);
  const revision = async () => (await send(owner, path)).data.revision;
  const before = await revision();
  const seen = theirs.frames.length;
  const refused = async (body, what) => {
    const answer = await write(body);
    assert.deepEqual([answer.type, answer.code], ['error', 'text_private_workshop'], what);
  };
  await refused({ kind: 'create', object: image() }, 'image neuve');
  await refused({ kind: 'create', object: image({ imageAlt: undefined }) }, 'image sans texte');
  await refused({ kind: 'create', object: image({ imageAlt: 'Logo commun' }) }, 'copie d’une image commune');
  await refused({ kind: 'create', object: { ...removed, url: other } }, 'autre image sous un identifiant retiré');
  await refused({ kind: 'create', object: { ...removed, imageAlt: secret } }, 'autre texte sous un identifiant retiré');
  for (const type of ['frame', 'rect', 'table']) await refused({ kind: 'create', object: { id: randomUUID(), type, x: 0, y: 0, w: 80, h: 80, url: picture } }, `image cachée dans ${type}`);
  await refused({ kind: 'create', object: { ...plain, url: picture } }, 'image cachée sous une forme retirée');
  await refused({ kind: 'update', objectId: frame.id, patch: { url: picture } }, 'image cachée dans une zone');
  await refused({ kind: 'create', object: { ...table, id: randomUUID(), text: 'canevif/table\n[["Budget caché"]]' } }, 'tableau rempli');
  await refused({ kind: 'create', object: { ...table, id: randomUUID(), text: '' } }, 'tableau vide');
  await refused({ kind: 'create', object: { ...table, id: randomUUID() } }, 'copie d’un tableau commun');
  await refused({ kind: 'update', objectId: shared.id, patch: { url: other } }, 'image remplacée');
  await refused({ kind: 'update', objectId: shared.id, patch: { imageAlt: secret }, expectedImageAlt: 'Logo commun' }, 'texte alternatif');
  await refused({ kind: 'update', objectId: pen.id, patch: { points: [{ x: 0, y: 50 }, { x: 50, y: 0 }, { x: 100, y: 50 }] } }, 'dessin refait');
  await refused({ kind: 'update', objectId: pen.id, patch: { points: [...pen.points, { x: 90, y: 40 }] } }, 'dessin prolongé');
  const batch = { type: 'op-batch-create', id: randomUUID(), draftScope: mine.draftScope, operations: [image(), image({ x: 100 })].map(object => ({ id: randomUUID(), kind: 'create', object })) };
  mine.live.send(batch);
  const answer = await mine.live.next(message => message.id === batch.id && message.type.startsWith('batch'));
  assert.deepEqual([answer.type, answer.code], ['batch-error', 'text_private_workshop']);
  const file = await upload();
  assert.deepEqual([file.status, (await file.json()).code], [409, 'file_private_workshop']);
  assert.equal(await revision(), before);
  assert.ok(!theirs.frames.slice(seen).some(frame => frame.includes(secret) || frame.includes(other) || frame.includes('reorganisation')));

  // Changer d’échelle et rétablir une image déjà vue restent permis.
  assert.equal((await write({ kind: 'update', objectId: pen.id, patch: { w: 200, h: 100, points: pen.points.map(({ x, y }) => ({ x: x * 2, y: y * 2 })) } })).type, 'op');
  assert.equal((await write({ kind: 'create', object: removed })).type, 'op');
  assert.equal((await write({ kind: 'create', object: table })).type, 'op');
  // Une taille déclarée énorme ou nulle n’excuse pas un dessin refait.
  for (const size of [1e6, 0.001]) {
    assert.equal((await write({ kind: 'update', objectId: pen.id, patch: { w: size, h: size } })).type, 'op');
    await refused({ kind: 'update', objectId: pen.id, patch: { points: [{ x: 0, y: 100 }, { x: 100, y: 0 }, { x: 200, y: 90 }] } }, `dessin refait, taille ${size}`);
  }
  // Écrasé puis agrandi, un dessin ne devient pas un autre dessin.
  await refused({ kind: 'update', objectId: pen.id, patch: { points: pen.points.map(({ x, y }) => ({ x: x / 1000, y: y / 1000 })) } }, 'dessin écrasé');
  await refused({ kind: 'update', objectId: pen.id, patch: { points: pen.points.map(({ x }) => ({ x, y: 0 })) } }, 'dessin aplati');
  const image64 = boardCoverJpeg().toString('base64');
  const covered = await send(owner, `${path}/cover`, 'PUT', { image: image64, expectedTag: null, draftScope: (await send(owner, path)).data.draftScope });
  assert.equal(covered.data.code, 'cover_private_workshop', JSON.stringify(covered.data));
  const { round } = (await send(owner, `${path}/private-workshop`)).data;
  assert.equal((await send(owner, `${path}/private-workshop`, 'POST', { action: 'close', roundId: round.id })).status, 200);
  assert.equal((await write({ kind: 'create', object: image() })).type, 'op');
});
