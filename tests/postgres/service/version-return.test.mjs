/**
 * Revenir à la version publiée d’avant sans rien taper dans la base : de gros travaux coupés net par la version d’ici laissent des restes que
 * l’ancienne ne montre pas, reprend ou efface elle-même. CANEVIF_FORMER : le dossier d’une version extraite de son image ; sinon, son commit.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { promisify } from 'node:util';
import { account, request } from '../../product/support.mjs';
import { serve } from './pod-servers.mjs';
import { folder, query, root, serviceBase, until } from './support.mjs';

const exec = promisify(execFile);
/** Canevif 1.0.3, tel que publié. */
const publishedCommit = '46bd670ccdc3c13b269df05910bb5246afe964d1';
let former = process.env.CANEVIF_FORMER;
if (!former) {
  before(async () => {
    former = join(folder, `publiee-${randomUUID()}`);
    await exec('git', ['worktree', 'add', '--detach', former, publishedCommit], { cwd: root });
    await symlink(join(root, 'node_modules'), join(former, 'node_modules'));
  });
  after(async () => { await exec('git', ['worktree', 'remove', '--force', former], { cwd: root }); await rm(former, { recursive: true, force: true }); });
}

const count = 700;
const notes = marker => Array.from({ length: count }, (_, n) => ({ id: randomUUID(), type: 'sticky', x: n % 50 * 200, y: Math.floor(n / 50) * 200, w: 160, h: 160, text: `${marker} ${n}`, color: '#fff2a8' }));

test('the published version starts on what interrupted large jobs left, shows none of it, and finishes or clears it', { timeout: 150_000 }, async t => {
  const base = await serviceBase(t, { contracts: ['workspace-administration'] });
  const ask = (server, person, path, method = 'GET', body) => request(server.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id } });
  const ok = async (...args) => { const { status, data } = await ask(...args); assert.ok(status < 300, `${args[2]} : ${status} ${data?.code}`); return data; };
  const number = async (text, values) => Number((await query(base.name, text, values))[0].n);
  const found = async (server, person, marker) => (await ok(server, person, '/api/search', 'POST', { query: marker })).results.length;
  const contentOf = async (server, person, id) => (await ok(server, person, `/api/boards/${id}`)).objects.map(({ text }) => text);
  await query(base.name, `CREATE FUNCTION arret() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF (SELECT count(*) FROM board_objects WHERE board_id = NEW.board_id) >= 600 THEN PERFORM pg_sleep(60); END IF; RETURN NEW; END $$`);
  /** Le travail s’arrête au milieu d’une part ; le serveur est tué net, sans rien ranger. */
  const interrupted = async job => {
    const server = await serve(t, base.address());
    await query(base.name, 'CREATE TRIGGER arret BEFORE INSERT ON board_objects FOR EACH ROW EXECUTE FUNCTION arret()');
    job(server).catch(() => {});
    await until(async () => await number("SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event = 'PgSleep'"));
    server.child.kill('SIGKILL');
    await once(server.child, 'exit');
    await query(base.name, "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()");
    await until(async () => !await number("SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()"));
    await query(base.name, 'DROP TRIGGER arret ON board_objects');
  };

  const first = await serve(t, base.address());
  const [nour, luc] = [await account(first.url, 'Nour'), await account(first.url, 'Luc')];
  const { board } = await ok(first, nour, '/api/boards/import', 'POST', { name: 'Origine', objects: notes('origine') });
  // Une mise en forme protège son objet dans la base : le reste le plus difficile à effacer.
  await query(base.name, `INSERT INTO board_rich_text (board_id, object_id, created_revision, format) SELECT board_id, id, created_revision,
    json_build_object('version', 1, 'label', json_build_object('basis', payload::json ->> 'text', 'runs', '[{"start":0,"end":4,"bold":true}]'::json))::text FROM board_objects WHERE board_id = $1`, [board.id]);
  first.child.kill('SIGTERM');
  await once(first.child, 'exit');

  await interrupted(server => ok(server, nour, `/api/boards/${board.id}/duplicate`, 'POST', {}));
  const resumed = { importId: randomUUID(), boards: [{ name: 'Repris', objects: notes('reprise') }] };
  await interrupted(server => ok(server, nour, '/api/boards/import-batch', 'POST', resumed));
  await interrupted(server => ok(server, luc, '/api/boards/import-batch', 'POST', { importId: randomUUID(), boards: [{ name: 'Laissé', objects: notes('abandon') }] }));
  assert.ok(await number('SELECT count(*) AS n FROM board_rich_text f JOIN boards b ON b.id = f.board_id WHERE b.archived = 2'), 'la copie coupée avait commencé');
  assert.ok(await number('SELECT count(*) AS n FROM library_search_documents d JOIN boards b ON b.id = d.board_id WHERE b.archived = 2'), 'sa recherche aussi');
  assert.equal(await number('SELECT count(*) AS n FROM board_batch_import_stages'), 2);

  const old = await serve(t, base.address(), undefined, { code: former });
  assert.deepEqual((await ok(old, nour, '/api/boards')).boards.map(({ name }) => name), ['Origine']);
  assert.deepEqual((await ok(old, luc, '/api/boards')).boards, []);
  assert.equal((await contentOf(old, nour, board.id)).length, count, 'rien de perdu');
  assert.ok(await found(old, nour, 'origine'));
  for (const marker of ['reprise', 'abandon']) for (const person of [nour, luc]) assert.equal(await found(old, person, marker), 0);
  // La même demande, renvoyée à l’ancienne version, finit le travail commencé.
  const { boards: [finished] } = await ok(old, nour, '/api/boards/import-batch', 'POST', resumed);
  assert.equal(new Set(await contentOf(old, nour, finished.id)).size, count);
  assert.ok(await found(old, nour, 'reprise'));
  // Ce que Luc a laissé s’efface à son échéance, et ses imports suivants passent.
  await query(base.name, 'UPDATE board_batch_import_stages SET expires_at = 0');
  await until(async () => !await number('SELECT count(*) AS n FROM board_batch_import_stages'), 30_000);
  await ok(old, luc, '/api/boards/import-batch', 'POST', { importId: randomUUID(), boards: [{ name: 'Nouveau', objects: notes('suite') }] });
  await ok(old, nour, `/api/boards/${board.id}/duplicate`, 'POST', {});
  assert.doesNotMatch(old.child ? old.child.said : '', /cleanup|Error/u);
  old.child.kill('SIGTERM');
  await once(old.child, 'exit');

  // De retour ici, le dernier reste s’en va seul, et rien d’autre ne bouge.
  await query(base.name, "UPDATE boards SET updated_at = '1970-01-01T00:00:00.000Z' WHERE archived = 2");
  const again = await serve(t, base.address());
  await until(async () => !await number('SELECT count(*) AS n FROM boards WHERE archived = 2'), 45_000);
  assert.equal((await ok(again, nour, '/api/boards')).boards.length, 3);
  assert.equal((await contentOf(again, nour, finished.id)).length, count);
  assert.doesNotMatch(again.child.said, /cleanup/u);
});
