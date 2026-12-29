// Supprimer, remettre et changer le plan restent dans la portée du tableau : aucun autre tableau n’attend (server/postgres/footprint.mjs).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { watchLeaving } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { temporaryDatabase } from '../product/support.mjs';

test('supprimer puis remettre un objet n’arrête pas les autres tableaux, sauf s’il porte une copie liée', async t => {
  const database = await temporaryDatabase();
  const store = createStore(database.path);
  t.after(async () => { watchLeaving(undefined); store.close(); await database.close(); });
  const user = store.createUser('Mae', `${randomUUID()}@example.test`, 'x');
  const [board, other] = ['Un', 'Autre'].map(name => store.createBoard(user.id, name).id);
  const scope = store.snapshot(board, user.id, { metadataOnly: true }).draftScope;
  const note = (type = 'sticky', more = {}) => ({ id: randomUUID(), type, x: 0, y: 0, w: 160, h: 110, text: 'Idée', ...more });
  const outside = [];
  const write = operation => {
    outside.length = 0;
    watchLeaving(sql => outside.push(sql.replaceAll(/\s+/gu, ' ').slice(0, 160)));
    try { store.withinBoard(board, () => store.applyOperation(board, user.id, { id: randomUUID(), ...operation }, scope)); }
    finally { watchLeaving(undefined); }
    return [...outside];
  };
  const [first, frame] = [note(), note('frame')];
  for (const object of [first, frame]) write({ kind: 'create', object });
  for (const object of [first, frame]) {
    assert.deepEqual(write({ kind: 'delete', objectId: object.id }), []);
    assert.deepEqual(write({ kind: 'create', object }), []);
  }
  // Au-delà de cent copies gardées, chaque suppression en évince une.
  const many = Array.from({ length: 102 }, () => note());
  for (const object of many) write({ kind: 'create', object });
  for (const object of many) assert.deepEqual(write({ kind: 'delete', objectId: object.id }), []);
  // Témoin : un original suivi dans un autre tableau écrit chez lui, et cette écriture se voit ici.
  const followed = note();
  write({ kind: 'create', object: followed });
  const target = store.snapshot(other, user.id, { metadataOnly: true }).draftScope;
  store.syncedCopies.create(other, user.id, { id: randomUUID(), sourceBoardId: board, sourceObjectId: followed.id, draftScope: target, x: 0, y: 0 });
  write({ kind: 'delete', objectId: followed.id });
  assert.match(write({ kind: 'create', object: followed }).join(), /UPDATE board_synced_copies/u);
});
