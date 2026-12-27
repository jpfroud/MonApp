import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ignoredSwitches } from '../../server/startup.mjs';
import { temporaryDatabase } from './support.mjs';

const entry = fileURLToPath(new URL('../../server/index.mjs', import.meta.url));

/** Lance le produit comme l’installation, jusqu’à sa sortie ou sa première ligne « Canevif · ». */
async function start(settings) {
  const env = Object.fromEntries(Object.entries({ ...process.env, HOST: '127.0.0.1', PORT: '0', ...settings }).filter(([, value]) => value !== undefined));
  const child = spawn(process.execPath, [entry], { env });
  let out = '', err = '';
  child.stdout.on('data', data => { out += data; if (out.includes('Canevif ·')) child.kill('SIGTERM'); });
  child.stderr.on('data', data => { err += data; });
  const [code] = await once(child, 'close');
  return { code, out, err };
}

test('a wrong setting is told in one sentence, without a program trace', async t => {
  const database = await temporaryDatabase();
  const taken = createServer();
  taken.listen(0, '127.0.0.1');
  await once(taken, 'listening');
  t.after(async () => { taken.close(); await database.close(); });
  const expected = [
    [{ CANEVIF_DB: undefined }, /CANEVIF_DB doit donner l’adresse/u],
    [{ CANEVIF_DB: database.path, PORT: 'abc' }, /PORT doit être un nombre entre 0 et 65535/u],
    [{ CANEVIF_DB: database.path, CANEVIF_PUBLIC_ORIGIN: 'exemple.test' }, /CANEVIF_PUBLIC_ORIGIN/u],
    [{ CANEVIF_DB: database.path, PORT: String(taken.address().port) }, /un autre programme utilise déjà ce port.*EADDRINUSE/u],
  ];
  for (const [settings, message] of expected) {
    const { code, err } = await start(settings);
    assert.equal(code, 1);
    assert.match(err, message);
    assert.match(err, /^Canevif ne démarre pas : /mu);
    assert.doesNotMatch(err, /^\s+at |Node\.js v/mu);
  }
});

test('a switch that is neither 0 nor 1 is announced, and its value is not repeated', async t => {
  assert.deepEqual(ignoredSwitches({ CANEVIF_VISITOR_LINKS: '1', CANEVIF_SECURE_COOKIES: '0', CANEVIF_BOARD_CALLS: '' }), []);
  const database = await temporaryDatabase();
  t.after(() => database.close());
  const { code, out, err } = await start({ CANEVIF_DB: database.path, CANEVIF_VISITOR_LINKS: 'valeur-saisie' });
  assert.equal(code, 0);
  assert.match(out, /^Canevif · http:/mu);
  assert.match(err, /CANEVIF_VISITOR_LINKS n’est pas compris/u);
  assert.doesNotMatch(err, /valeur-saisie/u);
});
