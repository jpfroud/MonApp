/** Le schéma PostgreSQL figé, sans PostgreSQL : il suit celui du serveur, et l’accès refuse ce qu’il doit refuser avant toute connexion. */
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { frozenFiles } from '../../scripts/postgres-schema.mjs';
import { contracts, migrations, plan, requireInstalled, step } from '../../server/postgres/frozen.mjs';
import { postgresLocation } from '../../server/postgres/location.mjs';
import { certainRefusal } from '../../server/postgres/refusals.mjs';

test('the frozen PostgreSQL schema says exactly what the server gives a new database', async () => {
  const folder = new URL('../../server/postgres/schema/', import.meta.url);
  const files = frozenFiles();
  assert.deepEqual((await readdir(folder)).toSorted(), [...files.keys()].toSorted());
  for (const [name, content] of files) {
    assert.ok(await readFile(new URL(name, folder), 'utf8') === content,
      `${name} diffère : le schéma a changé. Voir « Changer le schéma » dans docs/operations/postgresql.md.`);
  }
  assert.deepEqual([...files.keys()].filter(name => name.endsWith('.sql')).map(name => name.slice(0, -4)).toSorted(), [...migrations, ...contracts].toSorted());
});

test('a database of another version is refused, and a contract brings those it needs', () => {
  const [socle] = migrations.map(name => ({ name, digest: step(name).digest }));
  requireInstalled([socle]);
  assert.throws(() => requireInstalled([]), { code: 'postgres_schema_incompatible' });
  assert.throws(() => requireInstalled([{ ...socle, digest: 'autre' }]), { code: 'postgres_schema_incompatible' });
  assert.throws(() => requireInstalled([socle, { name: '0099-plus-tard', digest: 'x' }]), /inconnue de cette version/u);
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
