import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdir, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { ignoredSwitches } from '../../server/startup.mjs';
import { knownSettings, unknownSettings } from '../../server/known-settings.mjs';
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
    [{ CANEVIF_DB: undefined }, /CANEVIF_DB must give the address/u],
    [{ CANEVIF_DB: database.path, PORT: 'abc' }, /PORT must be a number between 0 and 65535/u],
    [{ CANEVIF_DB: database.path, CANEVIF_PUBLIC_ORIGIN: 'exemple.test' }, /CANEVIF_PUBLIC_ORIGIN/u],
    [{ CANEVIF_DB: database.path, PORT: String(taken.address().port) }, /another program already uses this port.*EADDRINUSE/u],
  ];
  for (const [settings, message] of expected) {
    const { code, err } = await start(settings);
    assert.equal(code, 1);
    assert.match(err, message);
    assert.match(err, /^Canevif does not start: /mu);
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
  assert.match(err, /CANEVIF_VISITOR_LINKS is not understood/u);
  assert.doesNotMatch(err, /valeur-saisie/u);
});

test('un réglage mal écrit se dit, avec le nom voulu et jamais sa valeur', () => {
  assert.deepEqual(unknownSettings({ CANEVIF_VISITOR_LINK: 'valeur-privée', CANEVIF_COULEUR: '1', CANEVIF_DB: 'x', CANEVIF_AI_LABEL: 'x', AUTRE: '1', CANEVIF_VIDE: '',
    CANEVIF_SERVICE_HOST: '10.0.0.1', CANEVIF_PORT: 'tcp://10.0.0.1:4173', CANEVIF_PORT_4173_TCP_ADDR: '10.0.0.1' }), [
    'Canevif: CANEVIF_VISITOR_LINK is not a setting of this version and has no effect. Did you mean CANEVIF_VISITOR_LINKS?',
    'Canevif: CANEVIF_COULEUR is not a setting of this version and has no effect.']);
});

test('la liste des réglages est celle que lit le code', async () => {
  const folder = new URL('../../server/', import.meta.url);
  const files = (await readdir(folder, { recursive: true })).filter(file => file.endsWith('.mjs') && file !== 'known-settings.mjs').map(file => new URL(file, folder));
  files.push(...['container-healthcheck', 'container-storage'].map(name => new URL(`../../scripts/${name}.mjs`, import.meta.url)));
  const read = new Set((await Promise.all(files.map(file => readFile(file, 'utf8')))).join('\n').match(/\bCANEVIF_[A-Z0-9_]*[A-Z0-9]\b/gu));
  assert.deepEqual([...read].filter(name => !name.startsWith('CANEVIF_AI')).toSorted(), knownSettings.toSorted());
});
