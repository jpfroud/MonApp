import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const storage = new URL('../../scripts/container-storage.mjs', import.meta.url).href;
const node = promisify(execFile);

test('the container prepares SQLite without replacing existing data or running again inside a Worker', async t => {
  const temporaryRoot = await realpath(tmpdir());
  const root = await mkdtemp(join(temporaryRoot, 'monapp-container-storage-'));
  t.after(async () => {
    const verified = await realpath(root);
    assert.equal(dirname(verified), temporaryRoot);
    assert.match(basename(verified), /^monapp-container-storage-[A-Za-z0-9]{6}$/u);
    await rm(verified, { recursive: true, force: true });
  });
  const databasePath = join(root, 'data', 'monapp.sqlite');
  const run = (path, body = '') => node(process.execPath, ['--import', storage, '--eval', body], {
    env: { ...process.env, MONAPP_DB: path },
    timeout: 8_000,
  });

  const worker = `
    const { Worker } = require('node:worker_threads');
    const worker = new Worker("require('node:worker_threads').parentPort.postMessage('ready');", { eval: true });
    worker.once('message', message => console.log(message));
    worker.once('error', error => { throw error; });
  `;
  const result = await run(databasePath, worker);
  assert.equal(result.stdout.trim(), 'ready');
  assert.equal((await stat(databasePath)).size, 0);
  if (process.platform !== 'win32') assert.equal((await stat(databasePath)).mode & 0o777, 0o660);

  const original = Buffer.from('existing storage fixture');
  await writeFile(databasePath, original);
  await run(databasePath);
  assert.deepEqual(await readFile(databasePath), original);

  const invalid = join(root, 'directory-instead');
  await mkdir(invalid);
  await assert.rejects(run(invalid), { code: 1 });
  if (process.platform !== 'win32') {
    await chmod(databasePath, 0o644);
    await assert.rejects(run(databasePath), { code: 1 });
    assert.deepEqual(await readFile(databasePath), original);
  }
});

test('avec PostgreSQL, le conteneur vérifie le dossier de l’application et n’y crée aucune base', async t => {
  const files = await mkdtemp(join(await realpath(tmpdir()), 'monapp-container-storage-'));
  t.after(() => rm(files, { recursive: true, force: true }));
  const run = address => node(process.execPath, ['--import', storage, '--eval', ''], { env: { ...process.env, MONAPP_DB: address }, timeout: 8_000 });
  await run(`postgres://canevif@base.example.test:5432/canevif?files=${files}`);
  assert.deepEqual(await readdir(files), []);
  await assert.rejects(run('postgres://canevif@base.example.test:5432/canevif'), /files doit désigner un dossier existant/u);
});
