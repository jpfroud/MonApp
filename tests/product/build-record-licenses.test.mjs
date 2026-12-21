import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../scripts/build-record.mjs', import.meta.url));
const noticeName = 'licenses/bufbuild-protobuf-1.10.1.txt';
const packagedNotice = `dist/${noticeName}`;
const upstreamNotice = new URL(`../../public/${noticeName}`, import.meta.url);
const expression = '(Apache-2.0 AND BSD-3-Clause)';

async function buildRecord(t, { name = '@bufbuild/protobuf', version = '1.10.1', license = expression, notice } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'monapp-build-record-'));
  assert.match(relative(tmpdir(), directory), /^monapp-build-record-[a-zA-Z0-9]+$/u);
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = [
    'dist/index.html', 'server/index.mjs', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
    'scripts/backup.mjs', 'scripts/check-classification-rollback.mjs', 'scripts/managed-release-preflight.mjs',
    'scripts/prepare-facilitator-lock-return.mjs', 'scripts/container-healthcheck.mjs', 'scripts/container-storage.mjs',
    'scripts/prepare-organization-sso.mjs', 'scripts/migrate-account-color-palette.mjs', 'scripts/migrate-facilitator-lock-v3.mjs', 'scripts/migrate-visitor-history-v13.mjs',
  ];
  for (const file of files) {
    await mkdir(dirname(join(directory, file)), { recursive: true });
    await writeFile(join(directory, file), 'fixture\n');
  }
  if (notice !== undefined) {
    await mkdir(dirname(join(directory, packagedNotice)), { recursive: true });
    await writeFile(join(directory, packagedNotice), notice);
  }
  const path = join(directory, 'dependency');
  await mkdir(path);
  await writeFile(join(path, 'package.json'), JSON.stringify({ name, version, license }));
  const input = JSON.stringify([{ name: 'monapp', version: '0.1.0', dependencies: { [name]: { path, version } } }]);
  const result = spawnSync(process.execPath, [script, '--container'], { cwd: directory, input, encoding: 'utf8' });
  return { directory, result };
}

test('build record preserves the exact Buf conjunction and seals its packaged notice', async (t) => {
  const notice = await readFile(upstreamNotice);
  const { directory, result } = await buildRecord(t, { notice });
  assert.equal(result.status, 0, result.stderr);
  const bom = JSON.parse(await readFile(join(directory, '.local/build-record/sbom.json'), 'utf8'));
  assert.equal(bom.components[0].purl, 'pkg:npm/%40bufbuild/protobuf@1.10.1');
  assert.deepEqual(bom.components[0].licenses, [{ expression }]);
  const sha = createHash('sha256').update(notice).digest('hex');
  const checksums = await readFile(join(directory, '.local/build-record/sha256.txt'), 'utf8');
  assert.ok(checksums.split('\n').includes(`${sha}  ${packagedNotice}`));
});

test('build record refuses an absent or altered notice for the reviewed Buf release', async (t) => {
  for (const notice of [undefined, 'incomplete notice\n']) {
    const { result } = await buildRecord(t, { notice });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Notice de licence absente ou différente/u);
  }
});

test('build record leaves other versions, packages and expressions subject to review', async (t) => {
  for (const change of [{ version: '1.10.2' }, { name: '@example/protobuf' }, { license: '(Apache-2.0 OR BSD-3-Clause)' }, { license: 'MIT' }]) {
    const { result } = await buildRecord(t, change);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Licence à examiner/u);
  }
});

test('build record keeps the prior Apache selection for the reviewed DOMPurify alternative', async (t) => {
  const declared = '(MPL-2.0 OR Apache-2.0)';
  const { directory, result } = await buildRecord(t, { name: 'dompurify', version: '3.5.0', license: declared });
  assert.equal(result.status, 0, result.stderr);
  const bom = JSON.parse(await readFile(join(directory, '.local/build-record/sbom.json'), 'utf8'));
  assert.deepEqual(bom.components[0].licenses, [{ license: { id: 'Apache-2.0' } }]);
  assert.deepEqual(bom.components[0].properties, [{ name: 'monapp:license:declared', value: declared }]);
});
