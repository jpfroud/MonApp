import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const storage = new URL('../../scripts/container-storage.mjs', import.meta.url).href;
const node = promisify(execFile);

test('avec PostgreSQL, le conteneur vérifie le dossier de l’application et n’y crée aucune base', async t => {
  const files = await mkdtemp(join(await realpath(tmpdir()), 'monapp-container-storage-'));
  t.after(() => rm(files, { recursive: true, force: true }));
  const run = address => node(process.execPath, ['--import', storage, '--eval', ''], { env: { ...process.env, MONAPP_DB: address }, timeout: 8_000 });
  await run(`postgres://canevif@base.example.test:5432/canevif?files=${files}`);
  assert.deepEqual(await readdir(files), []);
  await assert.rejects(run('postgres://canevif@base.example.test:5432/canevif'), /files doit désigner un dossier existant/u);
});
