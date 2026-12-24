/** Reprise à sens unique d’une base SQLite, sur des données synthétiques ; compte de l’application ; bases impropres. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createStore } from '../../../server/store.mjs';
import { account, request, startServer, temporaryDatabase } from '../../product/support.mjs';
import { node, query, root, serviceBase, until } from './support.mjs';

const print = async path => createHash('sha256').update(await readFile(path)).digest('hex');

/** Une organisation d’essai : tableau, objets, commentaire, version, lien de partage, fichier joint, accents et octets quelconques. */
async function original(t) {
  const database = await temporaryDatabase();
  t.after(() => database.close());
  const app = await startServer(database.path);
  try {
    const owner = await account(app.url, 'Mae');
    const reader = await account(app.url, 'Zoé Ünal');
    const send = async (path, method = 'GET', body, user = owner) => {
      const answer = await request(app.url, path, { cookie: user.cookie, method, body });
      assert.ok(answer.status < 300, `${method} ${path} : ${answer.status} ${JSON.stringify(answer.data)}`);
      return answer.data;
    };
    const objects = Array.from({ length: 300 }, (_, index) => ({ id: randomUUID(), type: 'sticky', x: index * 1.1, y: -index / 3, w: 80, h: 60, text: `Idée ${index} « été » 🌱 \\ \t fin\nsuite` }));
    const { board } = await send('/api/boards/import', 'POST', { name: 'Préparation d’été', objects });
    const path = `/api/boards/${board.id}`;
    await send(`${path}/share`, 'POST', { email: reader.email, role: 'viewer' });
    await send(`${path}/comments`, 'POST', { text: 'À relire', objectId: objects[0].id });
    await send(`${path}/versions`, 'POST', { name: 'Avant la revue' });
    const { draftScope } = await send(path);
    const bytes = Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(300_000), Buffer.from('\n%%EOF\n')]);
    const file = randomUUID();
    const sent = await fetch(`${app.url}${path}/attachments/${file}`, { method: 'PUT', body: bytes, headers: {
      Cookie: owner.cookie, 'X-MonApp-Account': owner.id, 'X-MonApp-Draft-Scope': draftScope, 'X-MonApp-File-Name': 'plan.pdf', 'Content-Type': 'application/octet-stream' } });
    assert.equal(sent.status, 201);
    return { path: database.path, owner, reader, board: path, file, bytes, before: { board: await send(path), versions: await send(`${path}/versions`) } };
  } finally { await app.close(); }
}

test('à blanc rien n’est écrit ; la reprise réelle sert les mêmes tableaux, fichiers compris, sans toucher à l’original', { timeout: 90_000 }, async t => {
  const from = await original(t);
  const marks = async () => ({ print: await print(from.path), changed: (await stat(from.path)).mtimeMs });
  const before = await marks();
  const base = await serviceBase(t, { migrated: false });

  const { stdout } = await base.manage('import', '--from', from.path);
  assert.match(stdout, /Comparées une à une, sans écart\. Fichiers joints : 1/u);
  assert.match(stdout, /rien n’a été écrit/u);
  assert.equal((await query(base.name, "SELECT count(*)::integer AS total FROM pg_class WHERE relnamespace = 'public'::regnamespace"))[0].total, 0);

  assert.match((await base.manage('import', '--from', from.path, '--apply')).stdout, /Reprise enregistrée/u);
  assert.deepEqual(await marks(), before);
  const app = await startServer(base.address());
  t.after(() => app.close());
  const read = async (path, user = from.owner) => (await request(app.url, path, { cookie: user.cookie })).data;
  const after = { board: await read(from.board), versions: await read(`${from.board}/versions`) };
  assert.deepEqual(after, from.before);
  assert.equal((await request(app.url, from.board, { cookie: from.reader.cookie })).status, 200, 'sessions et partages suivent');
  const file = await fetch(`${app.url}${from.board}/attachments/${from.file}`, { headers: { Cookie: from.owner.cookie, 'X-MonApp-Account': from.owner.id } });
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), from.bytes);
  assert.equal((await request(app.url, '/api/boards', { cookie: from.owner.cookie, method: 'POST', body: { name: 'Neuf' } })).status, 201, 'les compteurs repartent après les lignes reprises');

  await assert.rejects(base.manage('import', '--from', from.path, '--apply'), /sert cette base/u);
  await app.close();
  await assert.rejects(base.manage('import', '--from', from.path, '--apply'), /n’est pas vide/u);
});

test('une base déjà occupée, une valeur que PostgreSQL ne sait pas garder ou un autre schéma arrêtent la reprise', { timeout: 90_000 }, async t => {
  const from = await original(t);
  const altered = async (name, sql) => {
    const path = join(from.path, '..', name);
    await copyFile(from.path, path);
    const db = new DatabaseSync(path);
    db.exec(sql);
    db.close();
    return path;
  };
  const busy = await serviceBase(t, { migrated: false });
  await query(busy.name, 'CREATE TABLE ailleurs (id integer); GRANT ALL ON ailleurs TO PUBLIC');
  await assert.rejects(busy.manage('import', '--from', from.path, '--apply'), /contient d’autres tables/u);

  const base = await serviceBase(t);
  const cases = [
    ['nul.sqlite', "UPDATE boards SET name = 'a' || char(0) || 'b'", /boards\.name contient un caractère nul/u],
    ['octets.sqlite', "UPDATE boards SET name = CAST(x'41FF42' AS TEXT)", /boards\.name n’est pas de l’UTF-8/u],
    ['autre.sqlite', 'CREATE TABLE ailleurs (id INTEGER PRIMARY KEY)', /n’est pas celui de cette version.*ailleurs/u],
  ];
  for (const [name, sql, message] of cases) await assert.rejects(base.manage('import', '--from', await altered(name, sql), '--apply'), message);
  assert.deepEqual(await query(base.name, 'SELECT count(*)::integer AS total FROM boards'), [{ total: 0 }]);
  assert.match((await base.manage('import', '--from', from.path, '--apply')).stdout, /Reprise enregistrée/u, 'une base seulement installée reste acceptée');
});

test('interrompue, une reprise ne laisse aucune copie de la base ; un reste d’avant est signalé', { timeout: 60_000 }, async t => {
  const from = await original(t);
  const base = await serviceBase(t, { migrated: false });
  const temporary = await mkdtemp(join(base.files, 'tmp-'));
  const child = spawn(process.execPath, ['server/postgres/manage.mjs', 'import', '--database', base.owner, '--account', 'service_canevif', '--from', from.path, '--apply'],
    { cwd: root, env: { ...process.env, TMPDIR: temporary }, stdio: 'ignore' });
  const stopped = once(child, 'exit');
  await until(async () => (await readdir(temporary)).length);
  child.kill('SIGINT');
  assert.deepEqual(await stopped, [130, null]);
  assert.deepEqual(await readdir(temporary), []);
  await mkdir(join(temporary, 'canevif-reprise-ancien'));
  const { stdout } = await node(['server/postgres/manage.mjs', 'import', '--database', base.owner, '--account', 'service_canevif', '--from', from.path], { env: { ...process.env, TMPDIR: temporary } });
  assert.match(stdout, /Copies laissées par une reprise interrompue.*canevif-reprise-ancien/u);
  assert.deepEqual(await readdir(temporary), ['canevif-reprise-ancien']);
});

test('le service refuse un compte trop puissant, une base sans schéma ou un autre classement', { timeout: 60_000 }, async t => {
  const base = await serviceBase(t);
  assert.throws(() => createStore(base.owner), { code: 'postgres_account_too_powerful' });
  await query(base.name, 'GRANT CREATE ON SCHEMA public TO service_canevif');
  assert.throws(() => createStore(base.address()), { code: 'postgres_account_too_powerful' });
  await query(base.name, 'REVOKE CREATE ON SCHEMA public FROM service_canevif');
  createStore(base.address()).close();
  // Un compte à part : les rôles valent pour tout le PostgreSQL d’essai.
  const reader = `lecteur_${randomBytes(6).toString('hex')}`;
  await query(base.name, `CREATE ROLE ${reader} LOGIN IN ROLE service_canevif`);
  t.after(() => query(base.name, `DROP OWNED BY ${reader}`).then(() => query('postgres', `DROP ROLE ${reader}`)));
  const inherited = base.address().replace('service_canevif', reader);
  for (const role of ['pg_read_server_files', 'pg_write_all_data', 'pg_signal_backend', 'pg_monitor']) {
    await query(base.name, `GRANT ${role} TO ${reader}`);
    if (role === 'pg_monitor') createStore(inherited).close(); // Des mesures seulement.
    else assert.throws(() => createStore(inherited), { code: 'postgres_account_too_powerful' }, role);
    await query(base.name, `REVOKE ${role} FROM ${reader}`);
  }
  for (const [grant, revoke] of [['UPDATE ON cv_schema TO', 'UPDATE ON cv_schema FROM'], ['TRIGGER ON boards TO', 'TRIGGER ON boards FROM']]) {
    await query(base.name, `GRANT ${grant} ${reader}`);
    assert.throws(() => createStore(inherited), { code: 'postgres_account_too_powerful' }, grant);
    await query(base.name, `REVOKE ${revoke} ${reader}`);
  }
  const denied = async sql => {
    await assert.rejects(query(base.name, `BEGIN; SET LOCAL ROLE service_canevif; ${sql}; COMMIT`), { code: '42501' }, sql);
  };
  for (const sql of ['DROP TABLE boards', 'ALTER TABLE boards DISABLE TRIGGER ALL', 'CREATE TABLE ailleurs (id integer)', "UPDATE cv_schema SET digest = ''", 'TRUNCATE boards']) await denied(sql);

  const bare = await serviceBase(t, { migrated: false });
  assert.throws(() => createStore(bare.address()), /manage\.mjs migrate/u);
  const other = `${bare.name}_langue`;
  await query('postgres', `CREATE DATABASE ${other} OWNER service_proprietaire TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C.UTF-8'`);
  t.after(() => query('postgres', `DROP DATABASE ${other} WITH (FORCE)`));
  const address = bare.owner.replace(bare.name, other);
  await assert.rejects(bare.manage('migrate', '--database', address), /LOCALE 'C'/u);
});
