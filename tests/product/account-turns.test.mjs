/** Un compte n’occupe qu’une place des travaux partagés : les autres gardent la leur. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createBoardBatchImportExecutor } from '../../server/board-batch-import-executor.mjs';
import { createBoardCreations } from '../../server/board-creations.mjs';
import { createNoteKeywordExecutor } from '../../server/note-keyword-executor.mjs';

const busy = code => ({ status: 503, code });

test('one account holds one import preparation, and others still get theirs', async t => {
  const executor = createBoardBatchImportExecutor();
  t.after(() => executor.close());
  const objects = Array.from({ length: 400 }, (_, n) => ({ id: `n${n}`, type: 'sticky', x: n, y: 0, w: 160, h: 160, text: 'Idée', color: '#fff2a8' }));
  const prepare = account => executor.prepare(new TextEncoder().encode(JSON.stringify({ importId: `import-${account}`, boards: [{ name: 'Tableau', objects }] })).buffer, { account });
  const first = prepare('ana');
  await assert.rejects(prepare('ana'), busy('board_batch_import_busy'));
  const others = ['ben', 'chloe', 'dina', 'elie'].map(prepare);
  assert.deepEqual((await Promise.all([first, ...others])).map(plan => plan.requestId), ['ana', 'ben', 'chloe', 'dina', 'elie'].map(name => `import-${name}`));
  assert.equal((await prepare('ana')).requestId, 'import-ana', 'la place se rend');
});

test('one account holds one keyword analysis, and others still get theirs', async t => {
  const executor = createNoteKeywordExecutor();
  t.after(() => executor.close());
  const notes = ['budget voyage', 'budget train'].map((text, n) => ({ id: `n${n}`, type: 'sticky', x: n * 200, y: 0, w: 160, h: 160, text, color: '#fff2a8' }));
  const plan = account => executor.plan(notes, { requestId: `demande-${account}` }, { account });
  const first = plan('ana');
  await assert.rejects(plan('ana'), busy('note_keyword_cluster_busy'));
  for (const answer of await Promise.all([first, ...['ben', 'chloe', 'dina', 'elie'].map(plan)])) assert.ok(answer.groups.length);
  assert.ok((await plan('ana')).groups.length, 'la place se rend');
});

test('creations are played one at a time, account by account, behind the gestures already received', async () => {
  const running = [];
  const played = [];
  const desks = {
    parallel: true,
    turn(boardId, done) { played.push(`tour ${boardId}`); done(); },
    run(_line, _work, [, member], done, kind) { assert.equal(kind, 'loose'); played.push(member.userId); running.push(() => done(null, member.userId)); },
  };
  const creating = createBoardCreations({ desks, lead: boardId => played.push(`gestes ${boardId}`) });
  const ask = (userId, boardId) => creating({ userId, sessionHash: 's' }, create => create('duplicateBoard', [], boardId));
  const asked = [ask('ana'), ask('ana'), ask('ana'), ask('ana'), ask('ben', 'tableau')];
  await assert.rejects(ask('ana'), { status: 429 });
  while (running.length) { assert.equal(running.length, 1); running.shift()(); }
  await Promise.all(asked);
  assert.deepEqual(played, ['ana', 'gestes tableau', 'tour tableau', 'ben', 'ana', 'ana', 'ana']);
  assert.equal(await Promise.race([ask('ana'), Promise.resolve('attend')]), 'attend');
});
