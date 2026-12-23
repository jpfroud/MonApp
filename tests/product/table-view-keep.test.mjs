import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const at = (address, y = 1) => ({ x: address * 256 + 1, y });
const text = rows => `monapp-table/1\n${JSON.stringify(Array.from({ length: rows }, () => ['', '']))}`;

test('une page ouverte avant la mise à jour ne défait pas les lignes figées et masquées', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const owner = await account(app.url, 'Inès');
  const view = [at(9201), at(9202), at(9401)];
  const table = { id: randomUUID(), type: 'table', x: 0, y: 0, w: 400, h: 240, text: text(3), points: view };
  const { data: { board } } = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Suivi', objects: [table] } });
  const read = async () => (await request(app.url, `/api/boards/${board.id}`, { cookie: owner.cookie })).data.objects[0].points ?? [];
  async function open(params) {
    const live = connectBoard(app.url, board.id, owner.cookie, [['account', owner.id], ...params]);
    await live.open;
    const { draftScope } = await live.next(message => message.type === 'snapshot');
    t.after(() => live.socket.close());
    return async (patch, guards = {}) => {
      const op = { id: randomUUID(), kind: 'update', objectId: table.id, patch, ...guards };
      live.send({ type: 'op', draftScope, op });
      const reply = await live.next(message => message.op?.id === op.id || message.opId === op.id || message.operations?.some(entry => entry.op.id === op.id));
      assert.equal(reply.code, undefined, reply.message);
      return read();
    };
  }
  const older = await open([]), current = await open([['tableViews', '1']]);
  const fill = at(1);
  assert.deepEqual(await older({ points: [fill] }), [fill, ...view]);
  assert.deepEqual(await older({ points: [] }), view, 'retirer un fond laisse aussi les réglages');
  assert.deepEqual(await older({ text: text(4), points: [fill] }, { expectedText: text(3) }), [fill, at(9201), at(9202)], 'une ligne ajoutée décale les rangs masqués');
  assert.deepEqual(await current({ points: [fill] }), [fill], 'une page à jour, elle, peut ne plus rien figer');
});
