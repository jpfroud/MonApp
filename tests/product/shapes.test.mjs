import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer } from './support.mjs';

test('shape styles persist through import and collaboration with bounded values', { timeout: 15_000 }, async (t) => {
  const app = await startServer(':memory:');
  let live;
  t.after(async () => {
    await live?.close();
    await app.close();
  });
  const owner = await account(app.url, 'Camille');
  const savedShape = {
    id: randomUUID(), type: 'rect', x: 24, y: 12, w: 180, h: 100,
    shape: 'triangle', fill: '#c5e8ff', stroke: '#194c77', strokeWidth: 3.5, opacity: 0.75,
    text: 'Décision', textColor: '#152a42', fontSize: 18, fontWeight: 'bold', fontStyle: 'italic', textAlign: 'center',
  };
  const legacyShape = { id: randomUUID(), type: 'ellipse', x: 24, y: 136, w: 160, h: 100 };
  const imported = await request(app.url, '/api/boards/import', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Formes de l’atelier', objects: [savedShape, legacyShape] },
  });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  live = connectBoard(app.url, boardId, owner.cookie);
  await live.open;
  assert.deepEqual((await live.next(message => message.type === 'snapshot')).objects, [savedShape, legacyShape]);

  function update(patch) {
    const id = randomUUID();
    live.send({ type: 'op', op: { id, kind: 'update', objectId: savedShape.id, patch } });
    return id;
  }

  const styles = { shape: 'star', strokeWidth: 0, opacity: 0.4, textAlign: 'right', fontWeight: 'normal', fontStyle: 'normal' };
  const id = update(styles);
  assert.deepEqual((await live.next(message => message.type === 'op' && message.op.id === id)).op.patch, styles);
  for (const invalidStyle of [{ shape: 'oval' }, { opacity: -0.1 }, { opacity: 1.1 }, { strokeWidth: 33 }, { textAlign: 'justify' }]) {
    const rejected = update(invalidStyle);
    assert.equal((await live.next(message => message.type === 'error' && message.opId === rejected)).code, 'invalid_request');
  }

  const persisted = await request(app.url, `/api/boards/${boardId}`, { cookie: owner.cookie });
  assert.equal(persisted.status, 200);
  assert.equal(persisted.data.revision, 1);
  assert.deepEqual(persisted.data.objects, [{ ...savedShape, ...styles }, legacyShape]);
});
