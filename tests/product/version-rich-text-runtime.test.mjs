import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const hour = 60 * 60 * 1000;
const text = 'Plan\nSuite';
const note = { id: 'note', type: 'sticky', text, x: 30, y: 20, w: 200, h: 170 };
const shape = { id: 'forme', type: 'ellipse', text: 'Revue', x: 260, y: 20, w: 180, h: 100 };
const shapeLink = 'https://links.example.test/version-forme';
const shapeEntry = { objectId: shape.id, format: { version: 1, label: { basis: shape.text,
  runs: [{ start: 0, end: 5, italic: true, link: shapeLink }] } } };
const privateLink = 'https://links.example.test/version-source';
const saved = { version: 1, label: { basis: text,
  runs: [{ start: 0, end: 4, bold: true, link: privateLink }], list: [{ start: 5, kind: 'bullet', depth: 1 }] } };
const later = { version: 1, label: { basis: text, runs: [{ start: 0, end: 4, italic: true }] } };
const versionFormats = { 'X-Canevif-Version-Text-Formats': '1' };
const versionShapes = { ...versionFormats, 'X-Canevif-Version-Shape-Labels': '1' };
const nativeShapes = { 'X-Canevif-Native-Archive-Shape-Labels': '1' };
const nativeFormats = { 'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Links': '1' };

for (const kind of ['named', 'automatic']) {
  test(`the ${kind} version freezes private rich text and restores an independently editable copy`, { timeout: 15_000 }, async t => {
    const database = await temporaryDatabase();
    let time = Date.UTC(2032, 5, 16, 11);
    let tick;
    const app = await startServer(database.path, { staticDir: null, versionOptions: {
      now: () => time,
      schedule(run) { tick = run; return () => { tick = undefined; }; },
    } });
    t.after(async () => { try { await app.close(); } finally { await database.close(); } });
    const owner = await account(app.url, 'Salomé Atelier');
    const reader = await account(app.url, 'Alix Lecteur');
    async function call(path, { method = 'GET', body, status = 200, actor = owner, pin = true, headers = {} } = {}) {
      const response = await request(app.url, path, { method, body, cookie: actor.cookie,
        headers: { ...(pin && { 'X-Canevif-Account': actor.id }), ...headers } });
      assert.equal(response.status, status, response.data?.code);
      return response.data;
    }
    const { board } = await call('/api/boards/import', { method: 'POST', status: 201, headers: nativeShapes,
      body: { format: 'canevif-board', version: 2, name: 'Historique de mise en forme',
        scene: { objects: [note, shape], textFormats: [shapeEntry] } } });
    const path = `/api/boards/${board.id}`;
    await call(`${path}/share`, { method: 'POST', body: { email: reader.email, role: 'viewer' } });
    const client = connectBoard(app.url, board.id, owner.cookie, [['account', owner.id],
      ['richText', '1'], ['richTextLists', '1'], ['richTextLinks', '1']]);
    await client.open;
    const { draftScope, revision } = await client.next(message => message.type === 'snapshot');

    async function changeFormat(atRevision, previous, next) {
      const op = { id: randomUUID(), kind: 'update', objectId: note.id, observedRevision: atRevision,
        expectedText: text, expectedTextFormat: previous, patch: {}, textFormat: next };
      client.send({ type: 'op-rich-text', draftScope, op });
      const result = await client.next(message => message.op?.id === op.id || message.opId === op.id);
      assert.equal(result.type, 'op', result.code);
      assert.deepEqual(result.textFormat, next);
      return result.revision;
    }

    const savedRevision = await changeFormat(revision, null, saved);
    let version;
    if (kind === 'named') {
      ({ version } = await call(`${path}/versions`, { method: 'POST', status: 201, body: { name: 'Avant revue' } }));
    } else {
      time += hour;
      await tick();
      const { versions } = await call(`${path}/versions`);
      version = versions.find(entry => entry.kind === 'automatic' && entry.revision === savedRevision);
    }
    assert.equal(version?.revision, savedRevision);
    await changeFormat(savedRevision, saved, later);

    const versionPath = `${path}/versions/${version.id}`;
    const view = await call(versionPath);
    assert.equal(view.textFormats, undefined);
    assert.equal(JSON.stringify(view).includes(privateLink), false);
    const preview = await call(versionPath, { headers: versionFormats });
    assert.deepEqual(preview.textFormats, [{ objectId: note.id, format: saved }]);
    assert.equal(JSON.stringify(preview).includes(shapeLink), false);
    const modernPreview = await call(versionPath, { headers: versionShapes });
    assert.equal(modernPreview.shapeLabels, true);
    assert.deepEqual(modernPreview.textFormats, [shapeEntry, ...preview.textFormats]);
    await call(versionPath, { headers: versionShapes, pin: false, status: 403 });
    await call(versionPath, { headers: versionShapes, actor: reader, status: 403 });
    assert.equal(preview.objects[0].text, text);

    const { board: copy } = await call(versionPath, { method: 'POST', status: 201, body: { name: 'Copie de revue' } });
    assert.notEqual(copy.id, board.id);
    const archiveHeaders = { ...nativeFormats, ...nativeShapes };
    assert.deepEqual((await call(`/api/boards/${copy.id}/native-archive`, { headers: archiveHeaders })).textFormats, modernPreview.textFormats);
    assert.deepEqual((await call(`${path}/native-archive`, { headers: archiveHeaders })).textFormats, [shapeEntry, { objectId: note.id, format: later }]);

    const restore = { operationId: randomUUID(), draftScope, objectId: note.id, expectedText: text };
    assert.equal((await call(versionPath, { method: 'PATCH', status: 409, body: restore })).code, 'version_rich_text_required');
    const conflict = await call(versionPath, { method: 'PATCH', status: 409, body: { ...restore, expectedTextFormat: null } });
    assert.equal(conflict.code, 'rich_text_changed');
    const confirmed = { ...restore, expectedTextFormat: later };
    const result = await call(versionPath, { method: 'PATCH', body: confirmed });
    const commit = await client.next(message => message.op?.id === restore.operationId);
    assert.equal(result.revision, savedRevision + 2);
    assert.equal(commit.revision, result.revision);
    assert.deepEqual(commit.textFormat, saved);
    assert.deepEqual(await call(versionPath, { method: 'PATCH', body: confirmed }), result);
    assert.deepEqual((await call(`${path}/native-archive`, { headers: archiveHeaders })).textFormats, modernPreview.textFormats);
    await client.close();
  });
}
