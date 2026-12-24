/** Les contrats facultatifs sur une vraie base PostgreSQL : chacun s’active par une commande, et le service démarre avec. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createStore } from '../../../server/store.mjs';
import { contracts, plan } from '../../../server/postgres/frozen.mjs';
import { query, serviceBase } from './support.mjs';

const installed = async base => (await query(base.name, 'SELECT name FROM cv_schema ORDER BY rank')).map(({ name }) => name);

for (const ranking of [false, true]) test(`le service démarre avec chaque contrat, seul ou accumulé, classement du quiz ${ranking ? 'allumé' : 'éteint'}`, { timeout: 120_000 }, async t => {
  const served = base => {
    const store = createStore(base.address(), undefined, undefined, undefined, { audienceQuizRankingEnabled: ranking });
    try {
      const user = store.createUser('Nour', `${randomUUID()}@example.test`, 'x');
      const board = store.createBoard(user.id, 'Tableau');
      assert.equal(store.snapshot(board.id, user.id).board.name, 'Tableau');
      assert.equal(store.isDatabaseReady(), true);
    } finally { store.close(); }
  };
  for (const name of ['visitor-history-v13', 'facilitator-lock-v3', 'sticky-reaction-compensation', 'application-administration']) {
    const base = await serviceBase(t, { contracts: [name] });
    assert.deepEqual(await installed(base), plan([name]), name);
    served(base);
  }
  const base = await serviceBase(t);
  for (const name of contracts) {
    await base.manage('migrate', '--contract', name);
    served(base);
  }
  assert.deepEqual((await installed(base)).sort(), plan(contracts).sort());
});
