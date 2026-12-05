import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const hour = 60 * 60 * 1000;
const boardPath = id => `/api/boards/${id}`;
const find = (snapshot, id) => snapshot.objects.find(object => object.id === id);
const a = { id: 'a', type: 'sticky', text: 'Plan A', x: 10, y: 20, w: 90, h: 65 };
const styledNote = { objectId: a.id, format: { version: 1, label: { basis: a.text, runs: [{ start: 0, end: 4, bold: true }] } } };
const b = { id: 'b', type: 'sticky', text: 'Plan B', x: 120, y: 20, w: 100, h: 82 };
const freeFrame = { id: 'legacy-frame', type: 'frame', text: 'Cadre libre', x: 0, y: 300, w: 320, h: 160 };
const freeNote = { id: 'legacy-note', type: 'sticky', text: '', x: 20, y: 320, w: 90, h: 65, frameParentId: freeFrame.id };
const grid = { x: 300, y: 100, w: 320, text: 'Zone à restaurer', noteIds: [a.id, b.id] };

for (const kind of ['named', 'automatic']) {
  test(`restoring the ${kind} version keeps the grid editable without changing the source or a legacy version`, { timeout: 15_000 }, async t => {
    const database = await temporaryDatabase();
    let time = Date.UTC(2032, 2, 18, 10, 5);
    let tick;
    const app = await startServer(database.path, { staticDir: null, versionOptions: {
      now: () => time,
      schedule(run) { tick = run; return () => { tick = undefined; }; },
    } });
    t.after(async () => { try { await app.close(); } finally { await database.close(); } });
    const owner = await account(app.url, 'Lou Historique de grille');
    async function call(path, { method = 'GET', body, status = 200, headers = {} } = {}) {
      const response = await request(app.url, path, {
        cookie: owner.cookie, method, body, headers: { 'X-MonApp-Account': owner.id, ...headers },
      });
      assert.equal(response.status, status, response.data?.code);
      return response.data;
    }
    const { board: source } = await call('/api/boards/import', { method: 'POST', status: 201,
      body: { name: 'Source de grille', format: 'canevif-board', version: 2,
        scene: { objects: [a, b, freeFrame, freeNote], textFormats: [styledNote] } } });
    const path = boardPath(source.id);
    const versions = path + '/versions';
    const socket = connectBoard(app.url, source.id, owner.cookie, [['account', owner.id]]);
    await socket.open;
    const { draftScope } = await socket.next(event => event.type === 'snapshot');
    const op = { id: randomUUID(), kind: 'update', objectId: freeNote.id, patch: { text: 'Héritage conservé' } };
    socket.send({ type: 'op', draftScope, op });
    await socket.next(event => event.type === 'op' && event.op.id === op.id);

    async function capture(name, snapshot) {
      if (kind === 'named') {
        return (await call(versions, { method: 'POST', status: 201, body: { name } })).version;
      }
      time += hour;
      await tick();
      const { versions: history } = await call(versions);
      const version = history.find(entry => entry.kind === 'automatic' && entry.revision === snapshot.revision);
      assert.ok(version, 'La capture automatique doit contenir la révision témoin.');
      return version;
    }

    async function edit(id, snapshot, area) {
      return call(boardPath(id) + '/grid-areas', { method: 'POST', body: {
        id: randomUUID(), draftScope: snapshot.draftScope, observedRevision: snapshot.revision, areas: [area],
        notes: grid.noteIds.map(noteId => {
          const { x, y, w, h, frameParentId } = find(snapshot, noteId);
          return { id: noteId, expected: { x, y, w, h, parentId: frameParentId ?? null } };
        }),
      } });
    }

    const beforeGrid = await call(path);
    const legacy = await capture('Cadre libre historique', beforeGrid);
    await edit(source.id, beforeGrid, { id: 'grid', expected: null, next: grid });
    const captured = await call(path);
    const modern = await capture('Grille modifiable', captured);
    const modernPath = `${versions}/${modern.id}`;
    const preview = await call(modernPath);
    assert.equal(preview.version.revision, captured.revision);
    assert.deepEqual(preview.objects, captured.objects);

    const expected = { ...grid, h: 122 };
    await edit(source.id, captured, { id: 'grid', expected, next: { ...grid, w: 180 } });
    const currentSource = await call(path);
    assert.equal(find(currentSource, 'grid').w, 180);
    assert.deepEqual(await call(modernPath), preview);

    const { board: copy } = await call(modernPath, { method: 'POST', status: 201, body: { name: 'Copie indépendante' } });
    assert.notEqual(copy.id, source.id);
    const copyPath = boardPath(copy.id);
    const restored = await call(copyPath);
    assert.equal(restored.revision, 0);
    assert.deepEqual(restored.objects, preview.objects);
    const archive = await call(`${copyPath}/native-archive`, { headers: { 'X-MonApp-Native-Archive-Version': '3' } });
    assert.deepEqual(archive.textFormats, [styledNote]);
    await edit(copy.id, restored, { id: 'grid', expected, next: { ...grid, w: 220 } });
    const changedCopy = await call(copyPath);
    assert.equal(find(changedCopy, 'grid').w, 220);
    assert.equal(find(changedCopy, b.id).y, 209);
    assert.deepEqual(await call(path), currentSource);

    const legacyPath = `${versions}/${legacy.id}`;
    const historical = await call(legacyPath);
    assert.deepEqual(historical.objects, beforeGrid.objects);
    const { board: legacyCopy } = await call(legacyPath, { method: 'POST', status: 201, body: { name: 'Ancien cadre libre' } });
    assert.deepEqual((await call(boardPath(legacyCopy.id))).objects, beforeGrid.objects);
    assert.deepEqual(await call(path), currentSource);
  });
}
