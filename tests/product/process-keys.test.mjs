/** La clé commune à plusieurs pods : celle d’un gabarit n’en est pas une. */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { processSecret } from '../../server/process-keys.mjs';

test('une clé trop simple ou répétée est refusée, sans être citée', async t => {
  const folder = await mkdtemp(path.join(tmpdir(), 'canevif-cles-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const read = async text => { await writeFile(path.join(folder, 'current'), text); return processSecret({ CANEVIF_KEYS: folder }, { required: true }); };
  for (const text of ['0'.repeat(64), '0123456789abcdef'.repeat(4), randomBytes(16).toString('hex').repeat(2), randomBytes(16).toString('hex')]) {
    await assert.rejects(read(text), error => error.code === 'shared_keys_invalid' && !error.message.includes(text));
  }
  await read(randomBytes(32).toString('hex'));
});
