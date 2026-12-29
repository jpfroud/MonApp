/** PostgreSQL n’a plus de place : la personne le lit, au lieu d’une erreur sans cause. Le refus vient de la vraie base, par un déclencheur. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { account, request, startServer } from '../../product/support.mjs';
import { query, serviceBase } from './support.mjs';

test('disque de la base plein : dit à la personne, puis tout reprend une fois la place rendue', { timeout: 60_000 }, async t => {
  const base = await serviceBase(t);
  const app = await startServer(base.address());
  t.after(() => app.close());
  const user = await account(app.url, 'Mae');
  const call = (path, method, body) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id, Origin: app.url } });
  assert.equal((await call('/api/boards', 'POST', { name: 'Atelier' })).status, 201);
  await query(base.name, `CREATE FUNCTION essai_plein() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'plein' USING ERRCODE = '53100'; END $$`);
  await query(base.name, 'CREATE TRIGGER essai_plein BEFORE INSERT ON boards FOR EACH ROW EXECUTE FUNCTION essai_plein()');
  const refused = await call('/api/boards', 'POST', { name: 'Trop' });
  assert.deepEqual([refused.status, refused.data.code], [500, 'internal_error']);
  assert.match(refused.data.message, /n’a plus de place/u);
  assert.equal((await call('/api/boards', 'GET')).status, 200, 'la lecture continue');
  await query(base.name, 'DROP TRIGGER essai_plein ON boards');
  assert.equal((await call('/api/boards', 'POST', { name: 'De nouveau' })).status, 201);
});
