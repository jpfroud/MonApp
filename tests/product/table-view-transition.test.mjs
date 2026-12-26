import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

// Code d’une version précédente : CANEVIF_TABLE_VIEW_PREVIOUS désigne le dossier de son dépôt extrait.
const previous = process.env.CANEVIF_TABLE_VIEW_PREVIOUS;

async function startPrevious(dbPath) {
  const { createCanevifServer } = await import(pathToFileURL(join(previous, 'server/index.mjs')));
  const app = createCanevifServer({ dbPath, authRateLimit: false });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
}

test('frozen and hidden lines survive a return to the previous version', { skip: !previous && 'CANEVIF_TABLE_VIEW_PREVIOUS absent', timeout: 60_000 }, async t => {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { await app?.close(); await database.close(); });
  app = await startServer(database.path);
  const owner = await account(app.url, 'Inès');
  const call = (path, method = 'GET', body) => request(app.url, path, { cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id } });
  const id = randomUUID(), text = `canevif/table\n${JSON.stringify([['Quoi', 'Qui'], ['Salle', 'Luc'], ['Repas', 'Zoé']])}`;
  const { data: { board } } = await call('/api/boards/import', 'POST', { name: 'Suivi', objects: [{ id, type: 'table', x: 0, y: 0, w: 400, h: 240, text }] });
  const path = `/api/boards/${board.id}`;
  const read = async () => (await call(path)).data.objects[0];
  const operate = async (patch, fields) => {
    const live = connectBoard(app.url, board.id, owner.cookie, [['account', owner.id]]);
    await live.open;
    const { draftScope, tableViews } = await live.next(message => message.type === 'snapshot');
    const op = { id: randomUUID(), kind: 'update', objectId: id, patch, ...fields };
    live.send({ type: 'op', draftScope, op });
    const reply = await live.next(message => message.op?.id === op.id || message.opId === op.id || message.operations?.some(entry => entry.op.id === op.id));
    assert.equal(reply.code, undefined, reply.message);
    live.socket.close();
    return tableViews;
  };
  const points = [{ x: 9201 * 256 + 1, y: 1 }, { x: 9202 * 256 + 1, y: 1 }, { x: 9401 * 256 + 1, y: 1 },
    // Tableau dynamique : marque, colonne « État » et nom.
    { x: 9500 * 256 + 1, y: 5 }, { x: 9511 * 256 + 1, y: 17 }, { x: 9600 * 256 + 1, y: 0x4e6f6d }];
  assert.equal(await operate({ points, h: 160 }), true);
  await app.close();

  // La version précédente montre tout, laisse déplacer et réécrire le tableau, et garde les réglages.
  app = await startPrevious(database.path);
  assert.deepEqual((await read()).points, points);
  assert.equal(await operate({ x: 50 }), undefined, 'aucun drapeau : les commandes ne s’affichent pas');
  await operate({ text: text.replace('Zoé', 'Ana') }, { expectedText: text });
  const copy = await call(`${path}/duplicate`, 'POST', {});
  assert.ok(copy.status < 300, JSON.stringify(copy.data));
  await app.close();

  app = await startServer(database.path);
  const back = await read();
  assert.deepEqual([back.points, back.x, back.h, back.text.includes('Ana')], [points, 50, 160, true]);
});
