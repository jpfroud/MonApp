// Joue kubernetes/base/postgres/sauvegarder.sh sur des archives de tous âges, pg_dump imité : ce qui s’efface, et surtout ce qui reste.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const root = mkdtempSync(join(tmpdir(), 'canevif-purge-')), bin = join(root, 'bin');
after(() => rmSync(root, { recursive: true, force: true }));
mkdirSync(bin);
writeFileSync(join(bin, 'pg_dump'), '#!/bin/bash\nfor one; do case $one in --file=*) echo x > "${one#--file=}" ;; esac; done\n[ -z "$RATE" ]\n', { mode: 0o755 });
writeFileSync(join(bin, 'pg_restore'), '#!/bin/bash\n', { mode: 0o755 });
const source = readFileSync(new URL('../../kubernetes/base/postgres/sauvegarder.sh', import.meta.url), 'utf8');
const day = 86400000, stamp = age => new Date(Date.now() - age * day).toISOString().replaceAll(/[-:]|\.\d+Z/gu, '').replace('T', '-');
let count = 0;
function save(days, ages, env = {}) {
  const place = join(root, String(count += 1));
  mkdirSync(place);
  const put = (name, age) => { writeFileSync(join(place, name), 'x'); utimesSync(join(place, name), new Date(), new Date(Date.now() - age * day)); };
  const named = Object.fromEntries(ages.map(age => [`canevif-${stamp(age)}.dump`, age]));
  for (const [name, age] of Object.entries(named)) put(name, age);
  for (const name of ['a-moi.dump', 'canevif-notes.txt', 'restauration-essai.dump']) put(name, 900);
  put('.canevif-20260101-000000.dump', 1);
  put('.canevif-20260101-000001.dump', 0);
  assert.ok(source.includes('\ncd /sauvegardes\n'));
  const done = spawnSync('bash', ['-c', source.replace('\ncd /sauvegardes\n', `\ncd '${place}'\n`)], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CANEVIF_SAUVEGARDES_JOURS: days, ...env } });
  const left = readdirSync(place);
  return { ...done, kept: left.filter(name => name in named).map(name => named[name]).sort((a, b) => a - b), own: left.filter(name => ['a-moi.dump', 'canevif-notes.txt', 'restauration-essai.dump'].includes(name)).length, drafts: left.filter(name => name.startsWith('.canevif-')), added: left.filter(name => /^canevif-.*dump$/u.test(name) && !(name in named)).length };
}
const ages = [1, 2, 3, 10, 40, 41, 50];

test('un nombre de jours : seules partent les archives plus vieilles, jamais les trois dernières ni un autre fichier', () => {
  const thirty = save('30', ages);
  assert.deepEqual([thirty.status, thirty.kept, thirty.own, thirty.added], [0, [1, 2, 3, 10], 3, 1], thirty.stderr);
  assert.deepEqual(thirty.drafts, ['.canevif-20260101-000001.dump'], 'le reste d’un arrêt brutal part, celui d’une sauvegarde en cours reste');
  assert.deepEqual(save('1', [60, 61, 62, 63]).kept, [60, 61, 62], 'les trois dernières restent, même vieilles');
  const failed = save('1', [60, 61, 62, 63], { RATE: '1' });
  assert.deepEqual([failed.status, failed.kept, failed.added], [1, [60, 61, 62], 0], 'une sauvegarde ratée ne se compte pas');
});

test('vide, ou tout autre chose qu’un nombre de jours : aucune archive ne part, et la sauvegarde se fait', () => {
  for (const days of ['', '0', '-1', '+3', '1.5', 'jamais', '30 -o -name *']) {
    const done = save(days, ages);
    assert.deepEqual([done.status, done.kept, done.own, done.added], [0, ages, 3, 1], `« ${days} »`);
    assert.equal(done.stderr.includes('CANEVIF_SAUVEGARDES_JOURS'), Boolean(days), `« ${days} » : ${done.stderr}`);
  }
});
