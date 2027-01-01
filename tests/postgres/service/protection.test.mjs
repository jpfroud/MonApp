/** Liaison chiffrée et mot de passe lu dans un fichier, sur un PostgreSQL à part ; sauvegarde et restauration par les commandes du guide. */
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmod, chown, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import pg from 'pg';
import { createStore } from '../../../server/store.mjs';
import { folder, query, root, serviceBase, until } from './support.mjs';

const run = promisify(execFile);

/** Une autorité et un certificat pour « localhost », valables un jour. */
async function certificates(directory, name) {
  const path = item => join(directory, `${name}-${item}`);
  const openssl = (...args) => run('openssl', args, { cwd: directory });
  await openssl('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1', '-subj', `/CN=${name}`, '-keyout', path('ca.key'), '-out', path('ca.crt'));
  await openssl('req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-subj', '/CN=localhost', '-keyout', path('base.key'), '-out', path('base.csr'));
  await writeFile(path('san'), 'subjectAltName=DNS:localhost\n');
  await openssl('x509', '-req', '-in', path('base.csr'), '-CA', path('ca.crt'), '-CAkey', path('ca.key'), '-CAcreateserial', '-days', '1', '-extfile', path('san'), '-out', path('base.crt'));
  return { ca: path('ca.crt'), key: path('base.key'), certificate: path('base.crt') };
}

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

test('la liaison est chiffrée, le certificat et l’hôte vérifiés, et le mot de passe relu dans son fichier à chaque connexion', { timeout: 60_000 }, async t => {
  const directory = await mkdtemp(join(folder, 'tls-'));
  await chmod(directory, 0o755);
  const port = await freePort();
  const env = { ...process.env, PGPORT: String(port) };
  const good = await certificates(directory, 'bonne');
  const bad = await certificates(directory, 'autre');
  if (process.getuid() === 0) await chown(good.key, ...['-u', '-g'].map(option => Number(execFileSync('id', [option, 'postgres'], { encoding: 'utf8' }))));
  await writeFile(join(directory, 'acces'), 'local all all trust\nhostssl all all all scram-sha-256\n');
  t.after(async () => {
    await run(join(root, 'tests/postgres/stop.sh'), [join(directory, 'base')], { env }).catch(() => {});
    await rm(directory, { recursive: true, force: true });
  });
  await run(join(root, 'tests/postgres/start.sh'), [join(directory, 'base'), `listen_addresses = '127.0.0.1'\nssl = on\nssl_cert_file = '${good.certificate}'\nssl_key_file = '${good.key}'\nhba_file = '${join(directory, 'acces')}'`], { env });
  await run(join(root, 'tests/postgres/service.sh'), [join(directory, 'base'), 'canevif'], { env });
  const secret = async (name, value) => { const path = join(directory, name); await writeFile(path, `${value}\n`, { mode: 0o600 }); return path; };
  const admin = async sql => {
    const client = new pg.Client({ host: join(directory, 'base'), port, user: 'canevif', database: 'postgres' });
    await client.connect();
    try { return (await client.query(sql)).rows; } finally { await client.end(); }
  };
  const [first, second, owner] = [randomUUID(), randomUUID(), randomUUID()];
  await admin(`ALTER ROLE service_canevif PASSWORD '${first}'; ALTER ROLE service_proprietaire PASSWORD '${owner}'`);
  const password = await secret('mot-de-passe', first);
  const files = await mkdtemp(join(directory, 'fichiers-'));
  const address = ({ user = 'service_canevif', host = 'localhost', passwordFile = password, ca = good.ca, more = '' } = {}) => `postgres://${user}@${host}:${port}/canevif?files=${files}${passwordFile ? `&passwordFile=${passwordFile}` : ''}${ca ? `&ca=${ca}` : ''}${more}`;
  await run(process.execPath, ['server/postgres/manage.mjs', 'migrate', '--account', 'service_canevif'],
    { cwd: root, env: { ...process.env, CANEVIF_POSTGRES_OWNER: address({ user: 'service_proprietaire', passwordFile: await secret('proprietaire', owner) }) } });

  const store = createStore(address());
  t.after(() => store.close());
  const [link] = await admin("SELECT s.ssl, s.version FROM pg_stat_ssl s JOIN pg_stat_activity a USING (pid) WHERE a.usename = 'service_canevif'");
  assert.equal(link.ssl, true);
  assert.match(link.version, /^TLSv1\.[23]$/u);

  const unreachable = { code: 'postgres_unreachable' };
  assert.throws(() => createStore(address({ ca: bad.ca })), unreachable, 'autre autorité');
  assert.throws(() => createStore(address({ ca: null })), unreachable, 'autorité inconnue du système');
  assert.throws(() => createStore(address({ host: '127.0.0.1' })), unreachable, 'certificat d’un autre hôte');
  assert.throws(() => createStore(address({ ca: null, more: '&tls=off' })), unreachable, 'liaison en clair, que la base refuse');
  assert.throws(() => createStore(address({ passwordFile: null })), unreachable, 'sans mot de passe');
  const wrong = randomUUID();
  const refused = await secret('faux', wrong);
  assert.throws(() => createStore(address({ passwordFile: refused })), error => error.code === 'postgres_unreachable' && !error.message.includes(wrong));

  // Mot de passe changé des deux côtés : la reconnexion lit le nouveau, sans redémarrage.
  await admin(`ALTER ROLE service_canevif PASSWORD '${second}'`);
  await secret('mot-de-passe', second);
  await admin("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = 'service_canevif'");
  await until(() => store.isDatabaseReady());
});

test('une sauvegarde pg_dump prise pendant le service se restaure ailleurs, à l’identique', { timeout: 90_000 }, async t => {
  const base = await serviceBase(t, { contracts: ['visitor-options'] });
  const store = createStore(base.address());
  const user = store.createUser('Mae', `${randomUUID()}@example.test`, 'x');
  const objects = Array.from({ length: 200 }, (_, index) => ({ id: randomUUID(), type: 'sticky', x: index, y: 0, w: 80, h: 60, text: `Idée « été » ${index} 🌱\n\\` }));
  const { id } = store.importBoard(user.id, 'Atelier', objects);
  const { draftScope } = store.snapshot(id, user.id, { metadataOnly: true });
  store.applyOperation(id, user.id, { id: randomUUID(), kind: 'create', object: { ...objects[0], id: randomUUID() } }, draftScope);

  const archive = join(base.files, 'canevif.dump');
  await run('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', '-h', folder, '-U', 'service_proprietaire', '-f', archive, base.name]);
  store.applyOperation(id, user.id, { id: randomUUID(), kind: 'create', object: { ...objects[0], id: randomUUID(), text: 'Après la sauvegarde' } }, draftScope);
  store.close();

  const other = await serviceBase(t, { migrated: false });
  await run('pg_restore', ['--no-owner', '--no-privileges', '--exit-on-error', '--single-transaction', '-h', folder, '-U', 'service_proprietaire', '-d', other.name, archive]);
  assert.match((await other.manage('migrate')).stdout, /Schema already up to date[^]*visitor-options/u, 'les droits du compte de l’application sont redonnés');

  const print = async name => {
    const tables = await query(name, "SELECT relname AS name FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace ORDER BY relname");
    return Promise.all(tables.map(async table => [table.name, (await query(name, `SELECT count(*)::integer AS total, md5(coalesce(string_agg(t::text, E'\\n' ORDER BY t::text), '')) AS print FROM "${table.name}" t`))[0]]));
  };
  const [before, after] = [new Map(await print(base.name)), new Map(await print(other.name))];
  assert.deepEqual([...after.keys()], [...before.keys()]);
  const moved = [...before].filter(([name, { print: mark }]) => after.get(name).print !== mark).map(([name]) => name);
  assert.ok(moved.includes('board_objects') && moved.every(name => /^(?:board|cv_|library_search|sqlite_sequence)/u.test(name)), `seule l’écriture d’après manque : ${moved}`);
  assert.equal(after.get('board_objects').total, before.get('board_objects').total - 1);

  const restored = createStore(other.address());
  t.after(() => restored.close());
  const scene = restored.snapshot(id, user.id);
  assert.equal(scene.objects.length, 201);
  assert.deepEqual(new Set(scene.objects.map(item => item.text)), new Set(objects.map(item => item.text)));
  assert.equal(restored.applyOperation(id, user.id, { id: randomUUID(), kind: 'create', object: { ...objects[0], id: randomUUID() } }, draftScope).duplicate, false);
});
