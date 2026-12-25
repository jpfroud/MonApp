/** Les contrats facultatifs sur une vraie base PostgreSQL : chacun s’active par une commande, et le service démarre avec. */
import { sealedName } from '../../../server/former-name.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createStore } from '../../../server/store.mjs';
import { contracts, migrations, plan } from '../../../server/postgres/frozen.mjs';
import { query, serviceBase } from './support.mjs';

const installed = async base => (await query(base.name, 'SELECT name FROM cv_schema UNION ALL SELECT name FROM cv_steps')).map(({ name }) => name).toSorted((a, b) => order.indexOf(a) - order.indexOf(b));
const order = [...migrations, ...contracts];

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

test('la réparation remet les protections de l’administration générale et ferme ce qu’un compte suspendu a gardé ouvert', { timeout: 60_000 }, async t => {
  const base = await serviceBase(t, { contracts: ['application-administration'] });
  const sql = (text, values) => query(base.name, text, values);
  const store = createStore(base.address());
  const user = store.createUser('Nour', `${randomUUID()}@example.test`, 'x');
  const board = store.createBoard(user.id, 'Intégré');
  store.close();
  const session = () => sql('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [randomUUID(), user.id, Date.now() + 3_600_000]);
  assert.match((await base.manage('repair')).stdout, /^Rien à réparer/u);

  await sql(`DROP TRIGGER application_suspended_account_session ON sessions; ALTER TABLE application_account_suspensions DISABLE TRIGGER application_suspended_account_grants;
    CREATE OR REPLACE FUNCTION application_visitor_link_ceiling_fn() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END'`);
  assert.throws(() => createStore(base.address()), { code: 'postgres_schema_incomplete' });
  const now = Date.now();
  const embed = () => sql(`INSERT INTO board_live_embeds (id, board_id, owner_id, parent_origin, days, created_at, expires_at, digest) VALUES ($1, $2, $3, 'https://site.test', 1, $4, $5, $6)`,
    [randomUUID(), board.id, user.id, now, now + 86_400_000, 'a'.repeat(64)]);
  await embed();
  await sql('INSERT INTO application_account_suspensions (user_id, suspended_at) VALUES ($1, $2)', [user.id, now]);
  await session();

  assert.match((await base.manage('repair')).stdout, /remises en place/u);
  createStore(base.address()).close();
  assert.deepEqual(await sql('SELECT digest, reason FROM board_live_embeds'), [{ digest: null, reason: 'owner_suspended' }]);
  assert.deepEqual(await sql('SELECT user_id, suspended_at::float8 AS at FROM application_account_suspensions'), [{ user_id: user.id, at: now }]);
  assert.deepEqual(await sql('SELECT 1 FROM sessions'), []);
  await assert.rejects(session(), new RegExp(`${sealedName}_account_suspended`, 'u'));
  assert.match((await base.manage('repair')).stdout, /^Rien à réparer/u);
  assert.equal((await sql("SELECT 1 FROM application_audit WHERE type = 'application.contract.repaired'")).length, 1);

  // Remis à la main : le schéma est entier, le tableau intégré ne doit pas rester public.
  await sql('ALTER TABLE application_account_suspensions DISABLE TRIGGER application_suspended_account_grants; DELETE FROM application_account_suspensions; DELETE FROM board_live_embeds');
  await embed();
  await sql('INSERT INTO application_account_suspensions (user_id, suspended_at) VALUES ($1, $2)', [user.id, now]);
  await sql('ALTER TABLE application_account_suspensions ENABLE TRIGGER application_suspended_account_grants');
  createStore(base.address()).close();
  assert.equal((await base.manage('repair')).stdout, 'Accès de comptes suspendus fermés : 1.\n');
  assert.deepEqual(await sql('SELECT digest, reason FROM board_live_embeds'), [{ digest: null, reason: 'owner_suspended' }]);

  // Même nom, même fonction, autre portée : une protection vidée se voit et se remet.
  for (const changed of ['BEFORE INSERT ON sessions FOR EACH ROW WHEN (false)', 'BEFORE UPDATE ON sessions FOR EACH ROW', 'AFTER INSERT ON sessions FOR EACH ROW']) {
    await sql(`DROP TRIGGER application_suspended_account_session ON sessions; CREATE TRIGGER application_suspended_account_session ${changed} EXECUTE FUNCTION application_suspended_account_session_fn()`);
    assert.throws(() => createStore(base.address()), { code: 'postgres_schema_incomplete' }, changed);
    assert.match((await base.manage('repair')).stdout, /remises en place/u);
    await assert.rejects(session(), new RegExp(`${sealedName}_account_suspended`, 'u'));
  }

  // Un autre défaut annule tout : la réparation ne le cache pas.
  await sql('DROP TRIGGER application_suspended_account_session ON sessions; ALTER TABLE boards ALTER COLUMN name DROP NOT NULL');
  await assert.rejects(base.manage('repair'), { stderr: /boards\.name/u });
  assert.deepEqual(await sql("SELECT 1 FROM pg_trigger WHERE tgname = 'application_suspended_account_session'"), []);
  await sql('ALTER TABLE boards ALTER COLUMN name SET NOT NULL; DROP TABLE application_audit');
  await assert.rejects(base.manage('repair'), { stderr: /application_audit/u });
  const bare = await serviceBase(t);
  await assert.rejects(bare.manage('repair'), { stderr: /pas installée/u });
  await query(bare.name, "ALTER TABLE boards ALTER COLUMN name DROP NOT NULL");
  await assert.rejects(bare.manage('repair'), { stderr: /boards\.name/u });
});

test('le contrat des réactions ne se pose pas sur une réaction restée après sa note', { timeout: 60_000 }, async t => {
  const base = await serviceBase(t);
  const store = createStore(base.address());
  const user = store.createUser('Nour', `${randomUUID()}@example.test`, 'x');
  const board = store.createBoard(user.id, 'Réactions');
  store.close();
  const note = randomUUID();
  await query(base.name, `INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES ($1, $2, '{"type":"sticky","text":"\\ud83d"}', 1)`, [board.id, note]);
  await query(base.name, 'INSERT INTO board_sticky_reactions (board_id, object_id, created_revision, user_id, kind) VALUES ($1, $2, 1, $3, $4)', [board.id, note, user.id, 'love']);
  // Les protections de la base l’empêchent ; une base abîmée à la main peut le contenir.
  await query(base.name, 'SET session_replication_role = replica; UPDATE board_objects SET created_revision = 2');
  await assert.rejects(base.manage('migrate', '--contract', 'sticky-reaction-counters'), { stderr: /note qui n’existe plus/u });
  assert.deepEqual(await query(base.name, "SELECT 1 FROM cv_schema WHERE name = 'sticky-reaction-counters'"), []);
  await query(base.name, 'SET session_replication_role = replica; UPDATE board_objects SET created_revision = 1');
  await base.manage('migrate', '--contract', 'sticky-reaction-counters');
  createStore(base.address()).close();
});
