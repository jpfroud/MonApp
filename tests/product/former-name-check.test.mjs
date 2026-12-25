import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { rename } from '../../scripts/renommage/renommer.mjs';
import { variables } from '../../scripts/renommage/table.mjs';

const tool = fileURLToPath(new URL('../../scripts/renommage/renommer.mjs', import.meta.url));
function repository(t, files) {
  const folder = mkdtempSync(join(tmpdir(), 'canevif-renommage-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  execFileSync('git', ['init', '-q', folder]);
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(folder, path)), { recursive: true }); writeFileSync(join(folder, path), text); }
  execFileSync('git', ['-C', folder, 'add', '.']);
  return { folder, run: (...options) => spawnSync(process.execPath, [tool, '--dossier', folder, ...options], { encoding: 'utf8' }) };
}

test('chaque famille devient Canevif, et le nom du dépôt reste', () => {
  const cases = { 'MONAPP_DB=1': 'CANEVIF_DB=1', '`MONAPP_AI_${name}`': '`CANEVIF_AI_${name}`', 'X-MonApp-Account x-monapp-visit': 'X-Canevif-Account x-canevif-visit',
    'createMonAppServer()': 'createCanevifServer()', 'deployment/monapp monapp-postgres /var/lib/monapp': 'deployment/canevif canevif-postgres /var/lib/canevif',
    '.monapp-canvas__editor': '.canevif-canvas__editor', 'https://github.com/jpfroud/MonApp/pull/5': 'https://github.com/jpfroud/MonApp/pull/5',
    '/jpfroud\\/MonApp\\/x/': '/jpfroud\\/MonApp\\/x/', '/jpfroud\\\\/MonApp/': '/jpfroud\\\\/MonApp/', '${MONAPP_DB+MONAPP_DB }': '${MONAPP_DB+MONAPP_DB }' };
  for (const [from, to] of Object.entries(cases)) assert.deepEqual([rename(from).text, rename(from).unknown], [to, []]);
  for (const name of variables) assert.equal(rename(`MONAPP_${name}`).text, `CANEVIF_${name}`);
});

test('un nom inconnu arrête tout, sans montrer le texte autour', t => {
  const { folder, run } = repository(t, { 'a.txt': 'MONAPP_DB\n', 'b.txt': 'secret-voisin MONAPP_INCONNUE\n' });
  const { status, stdout } = run('--appliquer');
  assert.equal(status, 1);
  assert.match(stdout, /b\.txt:1/u);
  assert.doesNotMatch(stdout, /secret-voisin/u);
  assert.equal(readFileSync(join(folder, 'a.txt'), 'utf8'), 'MONAPP_DB\n');
});

test('une couture oubliée arrête l’écriture', t => {
  const cases = { 'server/pod-relay.mjs': "name.startsWith('x-canevif-') // monapp", 'server/visitor-link-key.mjs': '`monapp:visitor-link:v1\\0${linkId}`',
    'src/board-outbox.ts': "const databaseName = 'monapp-drafts';", 'scripts/windows/canevif.ps1': '$lus.services.monapp' };
  for (const [path, text] of Object.entries(cases)) {
    const { folder, run } = repository(t, { [path]: text });
    assert.equal(run('--appliquer').status, 1, path);
    assert.equal(readFileSync(join(folder, path), 'utf8'), text);
  }
});

test('le passage se rejoue, puis le contrôle refuse un retour de l’ancien nom hors des exceptions', t => {
  const { folder, run } = repository(t, { 'icones/monapp.txt': 'monapp\n', 'server/former-name.mjs': 'monapp\n', 'sans-rapport.env': 'x\n' });
  writeFileSync(join(folder, 'non-suivi.env'), 'monapp\n');
  assert.equal(run('--controler').status, 1);
  assert.equal(run('--appliquer').status, 0);
  assert.equal(readFileSync(join(folder, 'icones/canevif.txt'), 'utf8'), 'canevif\n');
  assert.equal(readFileSync(join(folder, 'non-suivi.env'), 'utf8'), 'monapp\n', 'un fichier non suivi n’est ni lu ni écrit');
  assert.equal(run('--appliquer').status, 0);
  assert.equal(run('--controler').status, 0);
  writeFileSync(join(folder, 'sans-rapport.env'), 'MonApp\n');
  assert.equal(run('--controler').status, 1);
});
