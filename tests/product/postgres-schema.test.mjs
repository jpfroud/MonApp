/** Le schéma PostgreSQL figé, sans PostgreSQL : il suit celui du serveur, et l’accès refuse ce qu’il doit refuser avant toute connexion. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { altered, frozen, frozenFiles, stepFiles } from '../../scripts/postgres-schema.mjs';
import { openScratchDatabase } from '../../server/database.mjs';
import { additive, contracts, migrations, plan, requireInstalled, step } from '../../server/postgres/frozen.mjs';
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

/** Ce qu’une étape additive a le droit de dire, fonctions et commentaires mis à part. Ajouter une colonne n’en est pas : un « SELECT * » déjà préparé par la version qui sert échouerait. */
function beyondAdding(sql, earlier = migrations) {
  const statements = sql.replace(/(\$\w*\$)[^]*?\1/gu, '').replace(/^\s*--.*$/gmu, '').replace(/'(?:[^']|'')*'/gu, "''").split(';').map(text => text.trim()).filter(Boolean);
  const created = new Set(statements.flatMap(text => /^CREATE TABLE (\w+) \(/u.exec(text)?.[1] ?? []));
  // Une surcharge ou une clé vers une table existante changerait ce que la version qui sert appelle ou peut supprimer.
  const taken = new Set([...earlier, ...contracts].map(name => step(name).sql).flatMap(text => [...text.matchAll(/^CREATE (?:OR REPLACE )?FUNCTION (\w+)/gmu)].map(([, name]) => name)));
  return statements.filter(text => {
    if ([...text.matchAll(/\bREFERENCES\s+"?(\w+)/giu)].some(([, target]) => !created.has(target)) || /\bON CONFLICT\b/u.test(text)) return true;
    const called = /^CREATE FUNCTION (\w+)\(/u.exec(text)?.[1];
    if (called) return taken.has(called);
    if (/^CREATE (?:TABLE \w+ \(|SEQUENCE \w+)/u.test(text)) return false;
    const on = /^CREATE (?:UNIQUE )?INDEX \w+ ON (\w+)/u.exec(text) ?? /^CREATE TRIGGER \w+ [^]*? ON (\w+)/u.exec(text) ?? /^ALTER TABLE (\w+) (?:ADD FOREIGN KEY|SET UNLOGGED$)/u.exec(text) ?? /^INSERT INTO (\w+)/u.exec(text);
    return !on || !(created.has(on[1]) || on[1] === 'cv_meta' && text.startsWith('INSERT'));
  });
}
test('a step declared additive only adds beside what the previous version uses', () => {
  for (const name of additive) { assert.ok(migrations.indexOf(name) > 0, name); assert.deepEqual(beyondAdding(step(name).sql, migrations.slice(0, migrations.indexOf(name))), [], name); }
  for (const sql of ['ALTER TABLE boards ADD COLUMN essai bigint', 'CREATE INDEX essai ON boards (id)', 'CREATE OR REPLACE FUNCTION cv_parsed(x text) RETURNS text', "SELECT cv_drop_trigger('essai')", 'DROP TABLE boards', 'ALTER TABLE boards SET UNLOGGED',
    'CREATE TABLE essais (id text REFERENCES boards (id))', 'CREATE TABLE essais (id text references\n "boards" (id))', 'CREATE FUNCTION cv_parsed(x bigint) RETURNS text', 'INSERT INTO cv_meta (slot) VALUES (1) ON CONFLICT (slot) DO UPDATE SET value = 0',
    'CREATE TRIGGER essai BEFORE INSERT ON boards FOR EACH ROW EXECUTE FUNCTION essai()', "UPDATE boards SET name = 'x'"]) assert.equal(beyondAdding(sql).length, 1, sql);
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
  const given = postgresLocation('postgres://canevif@base.interne:5433/canevif?passwordFile=/run/secrets/base&ca=/run/ca.crt&files=/var/lib/monapp');
  assert.deepEqual(given, { user: 'canevif', database: 'canevif', host: 'base.interne', port: 5433, passwordFile: '/run/secrets/base', ca: '/run/ca.crt', encrypted: true, files: '/var/lib/monapp' });
  assert.equal(postgresLocation('postgres://a@b/c').encrypted, true);
  assert.equal(postgresLocation('postgres://a@b/c?tls=off').encrypted, false);
  for (const address of ['postgres://a:secret@b/c', 'postgres://a@b/c?sslmode=disable', 'postgres://a@b/c?tls=non', 'postgres://a@b/c?tls=off&ca=/x', 'postgres://a@b/c?passwordFile=x', 'postgres://b/c', 'postgres://a@b/', 'postgres://a@b/c/d']) {
    assert.throws(() => postgresLocation(address), error => error.code === 'postgres_location_invalid' && !error.message.includes('secret'), address);
  }
});
