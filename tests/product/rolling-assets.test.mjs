import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { publishRollingAssets } from '../../server/rolling-assets.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'canevif-assets-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const db = join(root, 'data', 'app.sqlite');
  async function release(version, files) {
    const dist = join(root, version);
    await mkdir(join(dist, 'assets'), { recursive: true });
    await writeFile(join(dist, 'index.html'), version);
    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(dist, 'assets', name), content);
    }
    return dist;
  }
  return { db, release };
}

test('both releases can resolve immutable bundles after the other dist disappears', async t => {
  const { db, release } = await fixture(t);
  const old = await release('one', {
    'App-BS9TpK7j.css': 'style', 'NotoSans-Regular-BRSqef3-.ttf': 'font',
    'index.html': 'excluded', 'plain.js': 'excluded', 'source-BS9TpK7j.js.map': 'excluded',
    'secret-BS9TpK7j.html': 'excluded',
  });
  const current = await release('two', {
    'App-MPE4IxYt.js': 'app', 'pdf.worker.min-B5Yc7dP4.mjs': 'worker',
  });
  const first = await publishRollingAssets(old, db);
  const second = await publishRollingAssets(current, db);
  await rm(old, { recursive: true });
  assert.equal(await readFile(await second('/assets/App-BS9TpK7j.css'), 'utf8'), 'style');
  assert.equal(await readFile(await first('/assets/App-MPE4IxYt.js'), 'utf8'), 'app');
  const directory = dirname(await first('/assets/App-MPE4IxYt.js'));
  assert.deepEqual((await readdir(directory)).sort(), [
    'App-BS9TpK7j.css', 'App-MPE4IxYt.js', 'NotoSans-Regular-BRSqef3-.ttf', 'pdf.worker.min-B5Yc7dP4.mjs',
  ]);
  for (const path of ['/index.html', '/assets/index.html', '/assets/plain.js', '/assets/missing-BS9TpK7j.js',
    '/assets/../assets/App-MPE4IxYt.js', '/assets/..\\assets\\App-MPE4IxYt.js', '/assets/%2e%2e%2fApp-MPE4IxYt.js',
    '/other/App-MPE4IxYt.js', '/assets/App-MPE4IxYt.js\0']) {
    assert.equal(await second(path), null);
  }
  const isolated = await publishRollingAssets(current, join(dirname(db), 'other.sqlite'));
  assert.equal(await isolated('/assets/App-BS9TpK7j.css'), null);
});

test('simultaneous publishers preserve the winner and reject a different payload', async t => {
  const { db, release } = await fixture(t);
  const name = 'App-MPE4IxYt.js';
  const one = await release('one', { [name]: 'one' });
  const two = await release('two', { [name]: 'two' });
  const results = await Promise.allSettled([one, two].map(dist => publishRollingAssets(dist, db)));
  const winner = results.findIndex(result => result.status === 'fulfilled');
  assert.notEqual(winner, -1);
  assert.match(results[1 - winner].reason.message, /collision/);
  const path = await results[winner].value(`/assets/${name}`);
  assert.equal(await readFile(path, 'utf8'), ['one', 'two'][winner]);
  const same = [one, two][winner];
  await Promise.all([publishRollingAssets(same, db), publishRollingAssets(same, db)]);
  assert.deepEqual(await readdir(dirname(path)), [name]);
});

test('a symlink cannot redirect the private assets directory', async t => {
  const { db, release } = await fixture(t);
  const dist = await release('one', { 'App-MPE4IxYt.js': 'one' });
  const lookup = await publishRollingAssets(dist, db);
  const directory = dirname(await lookup('/assets/App-MPE4IxYt.js'));
  await rm(directory, { recursive: true });
  await symlink(join(dist, 'assets'), directory, 'junction');
  assert.equal(await lookup('/assets/App-MPE4IxYt.js'), null);
  await assert.rejects(publishRollingAssets(dist, db), /private directory/);
});
