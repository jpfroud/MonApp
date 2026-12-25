/** Le schéma PostgreSQL figé, sans PostgreSQL : il suit celui du serveur, et l’accès refuse ce qu’il doit refuser avant toute connexion. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { altered, frozen, frozenFiles, stepFiles } from '../../scripts/postgres-schema.mjs';
import { openScratchDatabase } from '../../server/database.mjs';
import { addsColumns, beyondAdding, leftBy, statementsIn, toComplete, withoutIndexes } from '../../server/postgres/additive.mjs';
import { additive, contracts, migrations, plan, requireInstalled, step, witness } from '../../server/postgres/frozen.mjs';
import { postgresLocation } from '../../server/postgres/location.mjs';
import { certainRefusal } from '../../server/postgres/refusals.mjs';

test('the frozen PostgreSQL schema says exactly what the server gives a new database', async () => {
  const folder = new URL('../../server/postgres/schema/', import.meta.url);
  const files = frozenFiles();
  assert.deepEqual((await readdir(folder)).toSorted(), [...files.keys(), 'empreintes.json'].toSorted());
  for (const [name, content] of files) {
    assert.ok(await readFile(new URL(name, folder), 'utf8') === content,
      `${name} diffère : le schéma a changé. Voir « Changer le schéma » dans docs/operations/postgresql.md.`);
  }
  assert.deepEqual([...files.keys()].filter(name => name.endsWith('.sql')).map(name => name.slice(0, -4)).toSorted(), [...migrations, ...contracts].toSorted());
});

test('a step declared additive leaves everything the previous version uses as it was', () => {
  const functionsOf = names => new Set(names.flatMap(item => [...step(item).sql.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION (\w+)/gmu)].map(([, called]) => called)));
  const columnsOf = names => { const { shadow } = witness(plan(contracts).filter(name => names.includes(name))); return new Set(shadow.prepare("SELECT DISTINCT lower(c.name) AS name FROM sqlite_schema t, pragma_table_info(t.name) c WHERE t.type = 'table'").all().map(({ name }) => name)); };
  const earlier = name => [...migrations.slice(0, migrations.indexOf(name)), ...contracts];
  for (const name of additive) { assert.ok(migrations.indexOf(name) > 0, name); assert.deepEqual(beyondAdding(step(name).sql, { functions: functionsOf(earlier(name)), columns: columnsOf(earlier(name)) }), [], name); }
  // Une contrainte écrite à la main dans une étape doit être reconnue : sans quoi elle ne serait jamais validée.
  for (const name of migrations) assert.equal(toComplete(step(name).sql).constraints.length, statementsIn(step(name).sql).filter(text => /\bNOT\s+VALID\b/iu.test(text)).length, name);
  const taken = { functions: new Set(['cv_parsed']), columns: columnsOf(earlier(migrations.at(-1))) };
  const column = 'ALTER TABLE boards ADD COLUMN essai bigint;\n';
  for (const sql of [column, "ALTER TABLE boards ADD COLUMN genre text NOT NULL DEFAULT 'libre'", 'ALTER TABLE boards ADD COLUMN n bigint NOT NULL DEFAULT 0', 'CREATE INDEX essai ON boards (id)', 'CREATE INDEX essai ON boards ((owner_id), name DESC NULLS LAST)',
    `${column}ALTER TABLE boards ADD CONSTRAINT cv_0004_essai CHECK (essai IS NULL OR essai > 0) NOT VALID;`,
    `${column}ALTER TABLE boards ADD CONSTRAINT cv_0004_essai FOREIGN KEY (essai) REFERENCES users (id) ON DELETE SET NULL NOT VALID;`]) assert.deepEqual(beyondAdding(sql, taken), [], sql);
  for (const sql of ['ALTER TABLE boards ADD COLUMN essai bigint NOT NULL', 'ALTER TABLE boards ADD COLUMN essai bigint DEFAULT random()', 'ALTER TABLE boards ADD COLUMN essai bigint CHECK (essai > 0)', 'ALTER TABLE boards ADD COLUMN essai timestamptz DEFAULT now()',
    'ALTER TABLE boards ADD COLUMN essai text REFERENCES users (id)', 'ALTER TABLE boards ADD COLUMN essai bigint GENERATED ALWAYS AS (1) STORED', 'ALTER TABLE boards ADD COLUMN essai bigint UNIQUE', 'ALTER TABLE boards DROP COLUMN name', 'ALTER TABLE boards ALTER COLUMN name SET NOT NULL',
    'ALTER TABLE boards ADD COLUMN email text', 'ALTER TABLE boards ADD essai bigint', 'CREATE INDEX essai ON boards ((name::bigint))', 'CREATE INDEX essai ON boards (lower(name))',
    "ALTER TABLE boards ADD COLUMN essai text NOT NULL DEFAULT '';\nALTER TABLE boards ADD CONSTRAINT cv_0004_essai FOREIGN KEY (essai) REFERENCES users (id) ON DELETE SET NULL NOT VALID",
    'CREATE UNIQUE INDEX essai ON boards (id)', 'CREATE OR REPLACE FUNCTION cv_parsed(x text) RETURNS text', "SELECT cv_drop_trigger('essai')", 'DROP TABLE boards', 'ALTER TABLE boards SET UNLOGGED',
    'CREATE TABLE essais (id text REFERENCES boards (id))', 'CREATE TABLE essais (id text references\n "boards" (id))', 'CREATE FUNCTION cv_parsed(x bigint) RETURNS text', 'INSERT INTO cv_meta (slot) VALUES (1) ON CONFLICT (slot) DO UPDATE SET writes = 0',
    'CREATE TRIGGER essai BEFORE INSERT ON boards FOR EACH ROW EXECUTE FUNCTION essai()', "UPDATE boards SET name = 'x'",
    `${column}ALTER TABLE boards ADD CONSTRAINT cv_0004_essai CHECK (essai > 0 AND name <> 'x') NOT VALID`, `${column}ALTER TABLE boards ADD CONSTRAINT cv_0004_essai CHECK (essai > 0)`, `${column}ALTER TABLE boards ADD CONSTRAINT autre CHECK (essai > 0) NOT VALID`,
    `${column}ALTER TABLE boards ADD CONSTRAINT cv_0004_essai FOREIGN KEY (essai) REFERENCES users (id) NOT VALID`]) assert.equal(beyondAdding(sql, taken).length, 1, sql);
  // Les mêmes instructions, écrites autrement, restent reconnues.
  const loose = "-- un ; ici\n  alter  table boards\n add  column essai bigint; ALTER TABLE boards ADD CONSTRAINT cv_0004_essai\n CHECK (essai > 0)\n not valid; create index essai on boards (essai);";
  assert.ok(addsColumns(loose) && addsColumns('ALTER TABLE boards ADD essai bigint') && !addsColumns(step('0002-pods').sql));
  assert.deepEqual([toComplete(loose).constraints.map(({ table, name }) => ({ table, name })), toComplete(loose).indexes.map(({ name }) => name)], [[{ table: 'boards', name: 'cv_0004_essai' }], ['essai']]);
  const names = left => Object.values(left).map(items => items.map(({ name }) => name));
  assert.deepEqual(names(leftBy([loose])), [['essai'], ['cv_0004_essai'], ['essai']]);
  assert.deepEqual(names(leftBy([loose, 'ALTER TABLE boards DROP COLUMN essai'])), [[], [], []], 'retirée deux versions plus tard, avec sa règle et son index');
  assert.deepEqual(names(leftBy([loose, 'DROP INDEX essai; ALTER TABLE boards DROP CONSTRAINT cv_0004_essai'])), [['essai'], [], []]);
  assert.doesNotMatch(withoutIndexes(loose), /index/iu);
  assert.equal(withoutIndexes(step('0002-pods').sql), step('0002-pods').sql);
  assert.equal(beyondAdding('CREATE TABLE essais (id text PRIMARY KEY); ALTER TABLE essais ADD FOREIGN KEY (id) REFERENCES boards (id)').length, 1);
  assert.ok(beyondAdding(step('facilitator-lock-v3').sql).length > 0);
});

test('published steps are frozen, and the schema grows by one step more', () => {
  assert.deepEqual(altered(), [], 'une étape gelée ne se réécrit pas : ajouter une étape');
  for (const name of ['0001-socle', ...additive, ...contracts]) for (const end of ['.sql', '.sqlite.json']) assert.match(frozen[name + end], /^[0-9a-f]{64}$/u, name);
  const shadow = openScratchDatabase();
  try {
    for (const sql of step('0001-socle').statements) shadow.exec(sql);
    const files = stepFiles(shadow, '0002-essai', "ALTER TABLE boards ADD COLUMN essai INTEGER; CREATE TABLE essais (id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id)) STRICT; CREATE INDEX essais_board ON essais(board_id)");
    assert.match(files.get('0002-essai.sql'), /ALTER TABLE boards ADD COLUMN[^;]*essai bigint[^;]*;[^]*CREATE TABLE essais[^]*CREATE INDEX essais_board/u);
    assert.equal(JSON.parse(files.get('0002-essai.sqlite.json')).statements.length, 3);
    assert.throws(() => stepFiles(shadow, '0003-essai', 'DROP TABLE essais'), /une étape ajoute/u);
  } finally { shadow.close(); }
});

test('a fingerprint never changes once it was committed', t => {
  const git = (...args) => execFileSync('git', args, { cwd: new URL('../../', import.meta.url), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const path = 'server/postgres/schema/empreintes.json';
  try { git('rev-parse', 'HEAD'); } catch { return t.skip('hors d’un dépôt Git'); }
  assert.equal(git('rev-parse', '--is-shallow-repository').trim(), 'false', 'l’historique complet est nécessaire : fetch-depth: 0');
  const commits = git('log', '--format=%H', '--diff-filter=AM', 'HEAD', '--', path).trim().split('\n').filter(Boolean);
  assert.ok(commits.length, 'aucune empreinte dans l’historique');
  for (const commit of commits) {
    for (const [name, was] of Object.entries(JSON.parse(git('show', `${commit}:${path}`)))) assert.equal(frozen[name], was, `${name}, gelé dans ${commit.slice(0, 8)}, ne change plus : ajouter une étape`);
  }
});

test('a database of another version is refused, and a contract brings those it needs', () => {
  const all = migrations.map(name => ({ name, digest: step(name).digest }));
  const [socle, ...later] = all;
  assert.deepEqual(requireInstalled(all), all);
  assert.throws(() => requireInstalled([socle]), /n’est pas à jour \(0002-pods/u);
  assert.throws(() => requireInstalled([]), { code: 'postgres_schema_incompatible' });
  assert.throws(() => requireInstalled([{ ...socle, digest: 'autre' }, ...later]), { code: 'postgres_schema_incompatible' });
  assert.throws(() => requireInstalled([...all, { name: '0099-plus-tard', digest: 'x' }]), /inconnue de cette version/u);
  // Une étape plus récente qui n’a fait qu’ajouter laisse servir cette version ; une étape qui retire dit laquelle il faut connaître.
  assert.deepEqual(requireInstalled([...all, { name: '0099-plus-tard', digest: 'x', needs: '0001-socle' }]), all);
  assert.throws(() => requireInstalled([...all, { name: '0099-plus-tard', digest: 'x', needs: '0098-retrait' }]), /inconnue de cette version/u);
  assert.deepEqual(plan(['application-administration']), [...migrations, 'workspace-administration', 'visitor-options', 'space-openings', 'application-administration']);
  assert.throws(() => plan(['inconnu']), /Contrat inconnu/u);
});

test('only an answer of PostgreSQL that left nothing is a certain refusal', () => {
  for (const code of ['23505', '23503', '23514', '22P02', '25P02', '25006', '40001', '40P01', '42P01', '53100', '55P03', '57014', 'P0001', 'CV001']) assert.equal(certainRefusal(code), true, code);
  for (const code of ['08006', '08P01', '40003', '57P01', '57P02', '57P03', '58030', 'XX000', 'ECONNRESET', 'EPIPE', 'database_link_lost', '', undefined]) assert.equal(certainRefusal(code), false, String(code));
});

test('an address never carries the password, nor lowers the encryption without saying so', () => {
  const given = postgresLocation('postgres://canevif@base.interne:5433/canevif?passwordFile=/run/secrets/base&ca=/run/ca.crt&files=/var/lib/canevif');
  assert.deepEqual(given, { user: 'canevif', database: 'canevif', host: 'base.interne', port: 5433, passwordFile: '/run/secrets/base', ca: '/run/ca.crt', encrypted: true, files: '/var/lib/canevif' });
  assert.equal(postgresLocation('postgres://a@b/c').encrypted, true);
  assert.equal(postgresLocation('postgres://a@b/c?tls=off').encrypted, false);
  for (const address of ['postgres://a:secret@b/c', 'postgres://a@b/c?sslmode=disable', 'postgres://a@b/c?tls=non', 'postgres://a@b/c?tls=off&ca=/x', 'postgres://a@b/c?passwordFile=x', 'postgres://b/c', 'postgres://a@b/', 'postgres://a@b/c/d']) {
    assert.throws(() => postgresLocation(address), error => error.code === 'postgres_location_invalid' && !error.message.includes('secret'), address);
  }
});
