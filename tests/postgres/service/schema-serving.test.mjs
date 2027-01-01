/** Une étape de schéma additive se pose pendant qu’un Canevif sert et écrit ; toute autre est refusée, sans rien changer. */
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { appendFile, cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';
import pg from 'pg';
import { stepFiles } from '../../../scripts/postgres-schema.mjs';
import { openScratchDatabase } from '../../../server/database.mjs';
import { beyondAdding } from '../../../server/postgres/additive.mjs';
import { additive, migrations, step } from '../../../server/postgres/frozen.mjs';
import { folder, node, pod, query, root, serviceBase, until } from './support.mjs';

const exec = promisify(execFile);
const options = { timeout: 90_000 };
/** La dernière version publiée avant l’étape 0002 : elle ne connaît ni cv_steps, ni les pods. */
const formerCommit = 'c44e148f';

/** Écrit sans relâche, et ne compte une note que si le serveur l’a confirmée. */
const writer = `
import { randomUUID } from 'node:crypto';
import { createStore } from './server/store.mjs';
const store = createStore(process.env.BASE);
const user = store.createUser('Nour', randomUUID() + '@example.test', 'x');
const { id } = store.createBoard(user.id, 'Pendant');
const scope = store.snapshot(id, user.id, { metadataOnly: true }).draftScope;
let running = true; let confirmed = 0; let slowest = 0; const refused = [];
process.on('message', () => { running = false; });
process.send({ board: id });
while (running) {
  const at = performance.now();
  try {
    store.applyOperation(id, user.id, { id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 80, h: 60, text: 'note' } }, scope);
    confirmed += 1;
  } catch (error) { refused.push(error.code + ' ' + error.message); }
  slowest = Math.max(slowest, performance.now() - at);
  if (confirmed % 20 === 0) process.send({ confirmed });
  await new Promise(next => setTimeout(next, 5));
}
store.close();
process.send({ board: id, confirmed, slowest, refused, done: true }, () => process.exit(0));
`;

async function writing(t, cwd, address) {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', writer], { cwd, env: { ...process.env, BASE: address }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  t.after(() => child.kill('SIGKILL'));
  const state = { child, said: '', last: {} };
  child.stderr.setEncoding('utf8').on('data', text => { state.said += text; });
  child.on('message', message => { state.last = { ...state.last, ...message }; });
  const more = async count => { const from = state.last.confirmed ?? 0; await until(() => { assert.equal(child.exitCode, null, state.said); return (state.last.confirmed ?? 0) >= from + count; }); };
  await more(20);
  return { more, stop: async () => { child.send('stop'); await until(() => state.last.done); return state.last; } };
}
const notes = async (base, board) => Number((await query(base.name, 'SELECT count(*) AS total FROM board_objects WHERE board_id = $1', [board]))[0].total);
const epoch = async base => (await query(base.name, 'SELECT epoch::text FROM cv_service'))[0].epoch;
const steps = async base => (await query(base.name, 'SELECT name FROM cv_steps ORDER BY rank')).map(({ name }) => name);
const rights = base => query(base.name, `SELECT relname, coalesce(relacl, acldefault(CASE relkind WHEN 'S' THEN 's' ELSE 'r' END::"char", relowner))::text AS acl
  FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'S') ORDER BY relname`);
const has = async (base, table) => (await query(base.name, 'SELECT to_regclass($1) IS NOT NULL AS present', [`public.${table}`]))[0].present;

/** La version d’après, telle qu’elle serait : une étape déclarée additive de plus. Rend sa commande `migrate`. */
async function following(t, base, sql, statements, { then, listed = true } = {}) {
  statements ??= ['CREATE TABLE essais (id TEXT PRIMARY KEY) STRICT'];
  const later = await mkdtemp(join(folder, 'apres-'));
  t.after(() => rm(later, { recursive: true, force: true }));
  await cp(join(root, 'server'), join(later, 'server'), { recursive: true });
  await cp(join(root, 'package.json'), join(later, 'package.json'));
  await symlink(join(root, 'node_modules'), join(later, 'node_modules'));
  await writeFile(join(later, 'server/postgres/schema/9999-essai.sql'), sql);
  await writeFile(join(later, 'server/postgres/schema/9999-essai.sqlite.json'), JSON.stringify({ statements }));
  const frozen = join(later, 'server/postgres/frozen.mjs');
  assert.match(await readFile(frozen, 'utf8'), /^export const additive = \[/mu);
  const names = ['9999-essai'];
  if (then) {
    names.push('9999-suite');
    await writeFile(join(later, 'server/postgres/schema/9999-suite.sql'), then.sql);
    await writeFile(join(later, 'server/postgres/schema/9999-suite.sqlite.json'), JSON.stringify({ statements: then.statements }));
  }
  for (const name of names) await appendFile(frozen, `\nmigrations.push('${name}'); order.splice(migrations.length - 1, 0, '${name}');${listed ? ` additive.push('${name}');` : ''}\n`);
  return (...contracts) => node(['server/postgres/manage.mjs', 'migrate', '--database', base.owner, '--account', 'service_canevif', ...contracts], { cwd: later });
}
/** Une colonne, son contrôle, une clé vers une autre table et un index, tels que scripts/postgres-schema.mjs les écrit. */
function widening(t, base, rule = "genre IN ('libre', 'atelier')") {
  const shadow = openScratchDatabase();
  try {
    shadow.exec('PRAGMA foreign_keys = OFF');
    for (const name of migrations) for (const sql of step(name).statements) shadow.exec(sql);
    const files = stepFiles(shadow, '9999-essai', "ALTER TABLE boards ADD COLUMN genre TEXT NOT NULL DEFAULT 'libre'; ALTER TABLE boards ADD COLUMN garant TEXT; ALTER TABLE board_objects ADD COLUMN poids INTEGER; CREATE INDEX boards_garant ON boards(garant); CREATE INDEX board_objects_poids ON board_objects(poids)", '',
      `ALTER TABLE boards ADD CONSTRAINT cv_9999_genre CHECK (${rule}) NOT VALID;\nALTER TABLE boards ADD CONSTRAINT cv_9999_garant FOREIGN KEY (garant) REFERENCES users (id) ON DELETE SET NULL NOT VALID;\n`);
    const sql = files.get('9999-essai.sql');
    assert.deepEqual(beyondAdding(sql), []);
    return following(t, base, sql, JSON.parse(files.get('9999-essai.sqlite.json')).statements);
  } finally { shadow.close(); }
}
const columns = async (base, table) => (await query(base.name, 'SELECT attname FROM pg_attribute WHERE attrelid = $1::regclass AND attnum > 0 ORDER BY attnum', [table])).map(({ attname }) => attname);
const finished = async base => (await query(base.name, `SELECT (SELECT count(*) FROM pg_constraint WHERE conname LIKE 'cv\\_9999\\_%' AND convalidated)::integer AS rules,
  (SELECT count(*) FROM pg_index WHERE indexrelid IN (to_regclass('boards_garant'), to_regclass('board_objects_poids')) AND indisvalid)::integer AS indexes`))[0];

describe('étape de schéma pendant le service', { concurrency: 4 }, () => {
  let former;
  before(async () => {
    former = join(folder, `avant-${randomUUID()}`);
    await exec('git', ['worktree', 'add', '--detach', former, formerCommit], { cwd: root });
    await symlink(join(root, 'node_modules'), join(former, 'node_modules'));
  });
  after(async () => { await exec('git', ['worktree', 'remove', '--force', former], { cwd: root }); await rm(former, { recursive: true, force: true }); });

  /** Une base installée par la version d’avant. */
  const formerBase = async t => {
    const base = await serviceBase(t, { migrated: false });
    await node([join(former, 'server/postgres/manage.mjs'), 'migrate', '--database', base.owner, '--account', 'service_canevif'], { cwd: former });
    assert.equal(await has(base, 'cv_steps'), false);
    return base;
  };

  test('la version d’avant écrit sans une demande perdue pendant que l’étape se pose, puis continue', options, async t => {
    const base = await formerBase(t);
    const service = await writing(t, former, base.address());
    const served = await epoch(base);
    const [first, second] = await Promise.all([base.manage('migrate'), base.manage('migrate')]);
    assert.deepEqual([first, second].map(({ stdout }) => stdout.split('\n')[0]).toSorted(), ['Schema already up to date.', `Steps installed: ${additive.join(', ')}.`].toSorted(), 'une seule migration à la fois');
    await service.more(40);
    assert.match((await base.manage('migrate')).stdout, /^Schema already up to date/u, 'rejouable');
    const { board, confirmed, refused, slowest } = await service.stop();
    assert.deepEqual(refused, []);
    assert.equal(await notes(base, board), confirmed);
    assert.ok(slowest < 2500, `écriture la plus lente : ${slowest} ms`);
    assert.equal(await epoch(base), served, 'aucun pod n’est écarté');
    // Mêmes droits qu’une installation service arrêté.
    assert.deepEqual(await rights(base), await rights(await serviceBase(t)));
    const again = await writing(t, former, base.address());
    assert.deepEqual((await again.stop()).refused, [], 'la version d’avant redémarre sur le nouveau schéma');
    const next = await writing(t, root, base.address());
    assert.deepEqual((await next.stop()).refused, []);
  });

  test('une étape qui n’est pas additive est refusée pendant le service, et rien ne change', options, async t => {
    const base = await formerBase(t);
    const service = await writing(t, former, base.address());
    await assert.rejects(base.manage('migrate', '--contract', 'visitor-options'), { code: 1, stderr: /can only be installed while the service is stopped.*nothing changed/u });
    assert.equal(await has(base, 'cv_steps'), false, 'pas même l’étape additive demandée avec elle');
    assert.deepEqual((await service.stop()).refused, []);
    assert.match((await base.manage('migrate', '--contract', 'visitor-options')).stdout, /^Steps installed: 0002-pods, .*visitor-options/u);
  });

  test('une étape qui échoue ne laisse rien ; des droits de trop sont repris pendant le service', options, async t => {
    const base = await formerBase(t);
    const service = await writing(t, former, base.address());
    await query(base.name, 'CREATE TABLE cv_news (essai integer)');
    await assert.rejects(base.manage('migrate'), { code: 1, stderr: /cv_news/u });
    assert.equal(await has(base, 'cv_steps'), false);
    assert.equal(await has(base, 'cv_numbers'), false);
    await query(base.name, 'DROP TABLE cv_news');
    await base.manage('migrate');
    const right = await rights(await serviceBase(t));
    assert.deepEqual(await rights(base), right);
    await query(base.name, 'GRANT INSERT ON cv_steps TO service_canevif; GRANT UPDATE ON SEQUENCE cv_numbers TO service_canevif; GRANT SELECT ON users TO PUBLIC; REVOKE DELETE ON boards FROM service_canevif');
    assert.notDeepEqual(await rights(base), right);
    assert.match((await base.manage('migrate')).stdout, /^Schema already up to date/u);
    assert.deepEqual(await rights(base), right);
    await service.more(20);
    assert.deepEqual((await service.stop()).refused, []);
  });

  test('un verrou occupé : l’étape recommence sans retenir longtemps le service, ni prendre ses verrous', options, async t => {
    const base = await serviceBase(t);
    const service = await writing(t, root, base.address());
    const migrate = await following(t, base, 'LOCK TABLE boards IN ACCESS EXCLUSIVE MODE;\nCREATE TABLE essais (id text PRIMARY KEY);\n');
    const reader = new pg.Client({ host: folder, user: 'canevif', database: base.name });
    reader.on('error', () => {}); // Le nettoyage supprime la base avant de fermer cette liaison.
    await reader.connect();
    t.after(() => reader.end().catch(() => {}));
    await reader.query('BEGIN');
    await reader.query('SELECT 1 FROM boards LIMIT 1'); // Une longue lecture, comme une sauvegarde.
    const migrating = migrate();
    const waits = new Set();
    await until(async () => {
      const seen = await query(base.name, `SELECT a.query_start::text AS at, (SELECT array_agg(objid::integer) FROM pg_locks l WHERE l.pid = a.pid AND locktype = 'advisory') AS kept
        FROM pg_stat_activity a JOIN pg_locks w ON w.pid = a.pid AND NOT w.granted AND w.relation = 'boards'::regclass AND w.mode = 'AccessExclusiveLock'`);
      for (const { at, kept } of seen) { waits.add(at); assert.deepEqual(kept, [6]); }
      return waits.size >= 3;
    });
    await service.more(10);
    assert.equal(await has(base, 'essais'), false);
    await reader.query('COMMIT');
    assert.match((await migrating).stdout, /^Steps installed: 9999-essai/u);
    const { board, confirmed, refused, slowest } = await service.stop();
    assert.deepEqual(refused, []);
    assert.equal(await notes(base, board), confirmed);
    assert.ok(slowest > 300 && slowest < 2500, `une écriture a attendu derrière l’étape, brièvement : ${slowest} ms`);
  });

  test('une colonne, ses règles et ses index se posent pendant que des pods écrivent ; droits et tableaux se lisent comme avant', options, async t => {
    const base = await serviceBase(t);
    const [a, b] = [await pod(t, base.address(), 'pod-a'), await pod(t, base.address(), 'pod-b')];
    const user = await a.run('user');
    const boards = await Promise.all([a, b].map(async one => { const { id, scope } = await one.run('board', user); await one.run('enter', id); return { one, id, scope }; }));
    const listed = await a.run('list', user);
    assert.deepEqual(listed.map(({ role }) => role), ['owner', 'owner']);
    const migrate = await widening(t, base);
    const hammering = boards.map(({ one, id, scope }) => one.run('hammer', id, user, scope, 6000));
    await until(() => boards.every(({ one }) => one.heard('written').length > 20));
    const served = await epoch(base);
    assert.match((await migrate()).stdout, /^Steps installed: 9999-essai/u);
    assert.deepEqual(await finished(base), { rules: 2, indexes: 2 });
    const at = boards.map(({ one }) => one.heard('written').length);
    for (const [rank, { done, refused }] of (await Promise.all(hammering)).entries()) {
      assert.deepEqual(refused, {});
      assert.ok(done > at[rank] + 20, 'les pods écrivent encore après l’étape');
      assert.equal(await notes(base, boards[rank].id), done);
    }
    assert.equal(await epoch(base), served);
    assert.ok((await columns(base, 'boards')).includes('genre'));
    const seen = one => one.map(({ id, name, role }) => ({ id, name, role })).toSorted((x, y) => x.id < y.id ? -1 : 1);
    assert.deepEqual(seen(await a.run('list', user)), seen(listed));
    await b.run('board', user);
    await a.run('close');
    const again = await pod(t, base.address(), 'pod-a');
    assert.deepEqual((await again.run('list', user)).map(({ role }) => role), ['owner', 'owner', 'owner'], 'redémarrée, elle lit encore les bons rôles');
    assert.match((await migrate()).stdout, /^Schema already up to date/u);
  });

  test('une version qui lit « * » : aucune colonne ne s’ajoute pendant qu’elle sert, et elle refuse la base ensuite', options, async t => {
    const base = await formerBase(t);
    const service = await writing(t, former, base.address());
    await base.manage('migrate');
    const migrate = await widening(t, base);
    await assert.rejects(migrate(), { code: 1, stderr: /does not support an extra column.*This step changed nothing/u });
    assert.equal((await columns(base, 'boards')).includes('genre'), false);
    assert.deepEqual((await service.stop()).refused, []);
    // Une ancienne version qui attend son tour a déjà lu les étapes : elle compte aussi.
    const waiting = new pg.Client({ host: folder, user: 'canevif', database: base.name, application_name: 'canevif' });
    await waiting.connect();
    await assert.rejects(migrate(), { code: 1, stderr: /does not support an extra column/u });
    await assert.rejects(migrate('--contract', 'visitor-options'), { code: 1, stderr: /does not support an extra column/u });
    assert.equal((await columns(base, 'boards')).includes('genre'), false);
    await waiting.end();
    assert.match((await migrate()).stdout, /^Steps installed: (?:.*, )?9999-essai/u);
    await assert.rejects(writing(t, former, base.address()), /"colonnes-nommees", unknown to this version|« colonnes-nommees », inconnue de cette version/u);
    assert.deepEqual((await (await writing(t, root, base.address())).stop()).refused, []);
  });

  test('une règle que la valeur par défaut enfreint : l’étape est refusée, elle bloquerait les écritures de la version en service', options, async t => {
    const base = await serviceBase(t);
    for (const rule of ["genre = 'atelier'", 'garant IS NOT NULL']) {
      await assert.rejects((await widening(t, base, rule))(), { code: 1, stderr: /violates check constraint/u });
      assert.equal((await columns(base, 'boards')).includes('genre'), false);
    }
    assert.equal((await query(base.name, "SELECT 1 FROM cv_schema WHERE name = 'colonnes-nommees'")).length, 0);
    await (await widening(t, base))();
    await query(base.name, 'ALTER TABLE board_objects DROP COLUMN poids');
    await assert.rejects((await widening(t, base))(), { code: 1, stderr: /column board_objects\.poids/u });
  });

  test('deux étapes d’un coup sur la même table ; à l’arrêt, une règle peut porter sur une colonne existante', options, async t => {
    const base = await serviceBase(t);
    const add = name => ({ sql: `ALTER TABLE boards ADD COLUMN ${name} bigint;\nALTER TABLE boards ADD CONSTRAINT cv_9999_${name} CHECK (${name} IS NULL OR ${name} > 0) NOT VALID;\n`, statements: [`ALTER TABLE boards ADD COLUMN ${name} INTEGER`] });
    const [one, two] = [add('premiere'), add('seconde')];
    const service = await writing(t, root, base.address());
    assert.match((await (await following(t, base, one.sql, one.statements, { then: two }))()).stdout, /^Steps installed: 9999-essai, 9999-suite/u);
    assert.deepEqual((await service.stop()).refused, []);
    assert.equal((await finished(base)).rules, 2);
    const still = await serviceBase(t);
    const heavy = await following(t, still, "ALTER TABLE boards ADD COLUMN premiere bigint;\nALTER TABLE boards ADD CONSTRAINT cv_9999_nom CHECK (name <> '') NOT VALID;\n", one.statements, { listed: false });
    assert.match((await heavy()).stdout, /^Steps installed: 9999-essai/u);
    assert.equal((await finished(still)).rules, 1);
  });

  test('une version qui lit « * » et démarre pendant l’ajout attend sa fin, puis refuse', options, async t => {
    const base = await formerBase(t);
    await base.manage('migrate');
    const adding = new pg.Client({ host: folder, user: 'canevif', database: base.name });
    adding.on('error', () => {}); // Le nettoyage supprime la base avant de fermer cette liaison.
    await adding.connect();
    t.after(() => adding.end().catch(() => {}));
    // Ce que fait requireNamedColumns, arrêté juste avant la fin de sa transaction.
    await adding.query("BEGIN; LOCK TABLE cv_schema IN ACCESS EXCLUSIVE MODE; INSERT INTO cv_schema (name, digest) VALUES ('colonnes-nommees', 'colonnes-nommees')");
    const refused = assert.rejects(writing(t, former, base.address()), /"colonnes-nommees", unknown to this version|« colonnes-nommees », inconnue de cette version/u);
    await until(async () => (await query(base.name, "SELECT 1 FROM pg_locks WHERE relation = 'cv_schema'::regclass AND NOT granted")).length);
    await adding.query('COMMIT');
    await refused;
  });

  test('un achèvement coupé reprend au « migrate » suivant ; la version en service redémarre entre-temps', options, async t => {
    const base = await serviceBase(t);
    const migrate = await widening(t, base);
    await migrate();
    await query(base.name, `DROP INDEX boards_garant; ALTER TABLE boards DROP CONSTRAINT cv_9999_genre;
      ALTER TABLE boards ADD CONSTRAINT cv_9999_genre CHECK (genre IN ('libre', 'atelier')) NOT VALID; UPDATE pg_index SET indisvalid = false WHERE indexrelid = 'board_objects_poids'::regclass`);
    assert.deepEqual(await finished(base), { rules: 1, indexes: 0 });
    const service = await writing(t, root, base.address());
    assert.match((await migrate()).stdout, /^Schema already up to date/u);
    assert.deepEqual(await finished(base), { rules: 2, indexes: 2 });
    assert.deepEqual((await service.stop()).refused, []);
  });

  test('une étape posée pendant qu’un Canevif attend son tour : il refuse de servir avec le schéma d’avant', options, async t => {
    const base = await serviceBase(t);
    const holder = new pg.Client({ host: folder, user: 'canevif', database: base.name });
    holder.on('error', () => {}); // Le nettoyage supprime la base avant de fermer cette liaison.
    await holder.connect();
    t.after(() => holder.end().catch(() => {}));
    await holder.query('SELECT pg_advisory_lock(2)'); // Une maintenance.
    const starting = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', "import { createStore } from './server/store.mjs'; createStore(process.env.BASE).close();"], { cwd: root, env: { ...process.env, BASE: base.address() } });
    t.after(() => starting.kill('SIGKILL'));
    let said = '';
    starting.stderr.setEncoding('utf8').on('data', text => { said += text; });
    const stopped = once(starting, 'exit');
    await until(async () => (await query(base.name, "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND query LIKE 'SELECT holder, since, epoch FROM cv_service%'")).length);
    const { sql, digest } = step('organization-sso');
    await holder.query(sql);
    await holder.query("INSERT INTO cv_schema (name, digest) VALUES ('organization-sso', $1)", [digest]);
    await holder.query('SELECT pg_advisory_unlock(2)');
    assert.equal((await stopped)[0], 1);
    assert.match(said, /The database schema changed during this startup/u);
  });

  test('l’étape suivante se pose pendant que des pods de cette version servent', options, async t => {
    const base = await serviceBase(t);
    const [a, b] = [await pod(t, base.address(), 'pod-a'), await pod(t, base.address(), 'pod-b')];
    const user = await a.run('user');
    const boards = await Promise.all([a, b].map(async one => { const { id, scope } = await one.run('board', user); await one.run('enter', id); return { one, id, scope }; }));
    const served = await epoch(base);
    const migrate = await following(t, base, 'CREATE TABLE essais (id text PRIMARY KEY);\n');
    const hammering = boards.map(({ one, id, scope }) => one.run('hammer', id, user, scope, 6000));
    await until(() => boards.every(({ one }) => one.heard('written').length > 20));
    assert.match((await migrate()).stdout, /^Steps installed: 9999-essai/u);
    const at = boards.map(({ one }) => one.heard('written').length);
    for (const [rank, { done, refused }] of (await Promise.all(hammering)).entries()) {
      assert.deepEqual(refused, {});
      assert.ok(done > at[rank] + 20, 'les pods écrivent encore après l’étape');
      assert.equal(await notes(base, boards[rank].id), done);
    }
    assert.ok((await a.run('state')).alive && (await b.run('state')).alive);
    assert.equal(await epoch(base), served);
    assert.equal((await steps(base)).at(-1), '9999-essai');
    await a.run('close');
    assert.ok((await (await pod(t, base.address(), 'pod-a')).run('state')).alive, 'cette version sert encore la base après l’étape suivante');
  });
});
