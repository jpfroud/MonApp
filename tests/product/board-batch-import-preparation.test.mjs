import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBoardBatchImportExecutor } from '../../server/board-batch-import-executor.mjs';
import { boardBatchImportDigest, prepareBoardBatchImport } from '../../server/board-batch-import-plan.mjs';

const encode = body => new TextEncoder().encode(JSON.stringify(body)).buffer;
const object = (index) => ({
  id: `note-${index}`, type: 'sticky', x: index, y: 40, w: 150, h: 90,
  text: `Équipe ${index}\nParagraphe 📝`,
});
const boards = [
  { name: ' Premier tableau ', objects: Array.from({ length: 620 }, (_, index) => object(index)) },
  { name: 'Second tableau', objects: [object(0)] },
];

test('prepared batches retain the exact historical signature across preparation chunks', async () => {
  const requestId = 'empreinte-import';
  for (const suppliedSpace of [undefined, null, 'espace-prive']) {
    const plan = await prepareBoardBatchImport(encode({ importId: requestId, spaceId: suppliedSpace, boards }));
    assert.equal(plan.requestId, requestId);
    assert.equal(plan.spaceId, suppliedSpace ?? undefined);
    assert.equal(plan.inputs[0].name, 'Premier tableau');
    assert.equal(plan.inputs[0].objects.length, 620);
    assert.equal(plan.digest, boardBatchImportDigest(plan.inputs, plan.spaceId));
  }
  const duplicate = [{ name: boards[0].name, objects: [...boards[0].objects, object(0)] }];
  await assert.rejects(prepareBoardBatchImport(encode({ importId: requestId, boards: duplicate })), { code: 'invalid_request' });
});

test('batch preparation bounds waiting work, preserves empty-body errors and cancels without blocking other work', async t => {
  const executor = createBoardBatchImportExecutor();
  t.after(() => executor.close());
  await assert.rejects(executor.prepare(new ArrayBuffer(0)), { status: 400, code: 'invalid_request' });

  const active = new AbortController();
  const waiting = new AbortController();
  const operation = (id, signal) => executor.prepare(encode({ importId: id, boards }), { signal });
  const first = assert.rejects(operation('premier-import', active.signal), { name: 'AbortError' });
  const second = assert.rejects(operation('deuxieme-import', waiting.signal), { name: 'AbortError' });
  const third = operation('troisieme-import');
  await assert.rejects(operation('quatrieme-import'), { status: 503, code: 'board_batch_import_busy' });
  waiting.abort();
  active.abort();
  await Promise.all([first, second]);
  assert.equal((await third).requestId, 'troisieme-import');
  await executor.close();
  await assert.rejects(operation('apres-arret'), { status: 503, code: 'board_batch_import_unavailable' });
});
