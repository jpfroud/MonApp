import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import pg from 'pg';
import { createStore } from '../../../server/store.mjs';
import { folder, query, serviceBase } from './support.mjs';

test('une restauration ferme les sessions, visites, jetons et invitations de la sauvegarde, et garde le reste', { timeout: 120_000 }, async t => {
  const script = await readFile(new URL('../../../kubernetes/base/postgres/restaurer.sh', import.meta.url), 'utf8');
  const [closing] = /DO \$fermer\$[\s\S]*?END \$fermer\$;/u.exec(script);
  const base = await serviceBase(t);
  const store = createStore(base.address(), {}, {}, undefined, { visitorLinksEnabled: true });
  t.after(() => store.close());
  const owner = store.createUser('Nour', `${randomUUID()}@example.test`, 'fixture-unused');
  const board = store.createBoard(owner.id, 'Atelier');
  store.replaceSession(null, 'a'.repeat(64), owner.id, Date.now(), Date.now() + 60_000, 'password');
  store.visitorLinks.redeem(store.visitorLinks.create(board.id, owner.id, 3_600_000).token, null);
  const count = async table => (await query(base.name, `SELECT count(*)::int AS total FROM ${table}`))[0].total;
  for (const table of ['sessions', 'session_metadata', 'board_visitor_links', 'board_visitor_sessions']) assert.equal(await count(table), 1, table);
  await query(base.name, "INSERT INTO board_invites (token_hash, board_id, role, expires_at) VALUES ('general:essai', $1, 'viewer', 9007199254740991), ('perimee', $1, 'viewer', 1)", [board.id]);
  const client = new pg.Client({ host: folder, user: 'canevif', database: base.name });
  await client.connect();
  await client.query(closing);
  const { rows: [{ told }] } = await client.query("SELECT current_setting('canevif.fermes') AS told");
  await client.end();
  assert.equal(told, 'sessions : 1 · visites : 1 · liens de visite : 1 · accès généraux par lien : 1');
  for (const table of ['sessions', 'session_metadata', 'board_visitor_links', 'board_visitor_sessions']) assert.equal(await count(table), 0, table);
  assert.equal(await count('users'), 1);
  assert.equal(await count('boards'), 1);

  // Une table ajoutée plus tard avec un jeton d’accès doit rejoindre la liste, ou dépendre d’une table qui y est.
  const closed = [...closing.matchAll(/'(\w+)'/gu)].map(([, name]) => name);
  const holders = await query(base.name, `SELECT DISTINCT table_name AS name FROM information_schema.columns WHERE table_schema = 'public'
    AND (column_name = 'token_hash' OR column_name = 'digest' AND table_name LIKE '%grants')`);
  const cascades = new Set(['session_metadata', 'session_oidc_proofs']);
  assert.deepEqual(holders.map(({ name }) => name).filter(name => !closed.includes(name) && !cascades.has(name)), []);
});
