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
const iconNotices = Object.fromEntries(await Promise.all(['lucide-react-1.83.0.txt', 'tabler-icons-3.52.0.txt', 'emojibase-data-18.0.0.txt', 'iconify-twemoji-1.2.5.txt'].map(async file =>
  [file, await readFile(new URL('../../public/licenses/' + file, import.meta.url), 'utf8')])));
const expression = '(Apache-2.0 AND BSD-3-Clause)';

async function buildRecord(t, { name = '@bufbuild/protobuf', version = '1.10.1', license = expression, notice, icons = iconNotices, container = true } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'monapp-build-record-'));
  assert.match(relative(tmpdir(), directory), /^monapp-build-record-[a-zA-Z0-9]+$/u);
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = [
    'dist/index.html', 'server/index.mjs', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
    'scripts/backup.mjs', 'scripts/check-classification-rollback.mjs', 'scripts/managed-release-preflight.mjs',
    'scripts/prepare-facilitator-lock-return.mjs', 'scripts/container-healthcheck.mjs', 'scripts/container-storage.mjs',
    'scripts/prepare-organization-sso.mjs', 'scripts/migrate-account-color-palette.mjs', 'scripts/migrate-facilitator-lock-v3.mjs', 'scripts/migrate-visitor-history-v13.mjs', 'scripts/migrate-workspace-administration.mjs',
  ];
  for (const file of files) {
    await mkdir(dirname(join(directory, file)), { recursive: true });
    await writeFile(join(directory, file), 'fixture\n');
  }
  await mkdir(join(directory, 'dist/licenses'));
  if (notice !== undefined) await writeFile(join(directory, packagedNotice), notice);
  for (const [file, text] of Object.entries(icons)) await writeFile(join(directory, 'dist/licenses', file), text);
  const path = join(directory, 'dependency');
  await mkdir(path);
  await writeFile(join(path, 'package.json'), JSON.stringify({ name, version, license }));
  const input = JSON.stringify([{ name: 'monapp', version: '0.1.0', dependencies: { [name]: { path, version } } }]);
  const result = spawnSync(process.execPath, [script, ...(container ? ['--container'] : [])], { cwd: directory, input, encoding: 'utf8' });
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

test('build record lists the copied icon drawings, whatever Lucide is installed, and requires both notices', async (t) => {
  const icons = Object.fromEntries(Object.entries(iconNotices).map(([file, text]) => [file, text.replaceAll('\n', '\r\n')]));
  const { directory, result } = await buildRecord(t, { name: 'lucide-react', version: '9.0.0', license: 'ISC', icons });
  assert.equal(result.status, 0, result.stderr);
  const bom = JSON.parse(await readFile(join(directory, '.local/build-record/sbom.json'), 'utf8'));
  assert.deepEqual(bom.components.map(({ purl, licenses }) => [purl, licenses]), [
    ['pkg:npm/%40iconify-json/twemoji@1.2.5', [{ license: { id: 'CC-BY-4.0' } }]],
    ['pkg:npm/%40tabler/icons@3.52.0', [{ license: { id: 'MIT' } }]],
    ['pkg:npm/emojibase-data@18.0.0', [{ license: { id: 'MIT' } }, { license: { id: 'Unicode-3.0' } }]],
    ['pkg:npm/lucide-react@1.83.0', [{ license: { id: 'ISC' } }, { license: { id: 'MIT' } }]],
    ['pkg:npm/lucide-react@9.0.0', [{ license: { id: 'ISC' } }]],
  ]);
  assert.deepEqual(bom.components.flatMap(({ name, properties }) => properties?.map(({ value }) => [name, value]) ?? []),
    [['@iconify-json/twemoji', 'server/emojis'], ['@tabler/icons', 'server/icons'], ['emojibase-data', 'src/emoji'], ['lucide-react', 'server/icons']]);
  for (const [file, component] of [['lucide-react-1.83.0.txt', 'lucide-react@1.83.0'], ['tabler-icons-3.52.0.txt', '@tabler/icons@3.52.0'],
    ['emojibase-data-18.0.0.txt', 'emojibase-data@18.0.0'], ['iconify-twemoji-1.2.5.txt', '@iconify-json/twemoji@1.2.5']]) {
    const { [file]: text, ...others } = iconNotices;
    for (const icons of [others, { ...iconNotices, [file]: text.replace(/copyright/iu, 'autre') }]) {
      const refused = await buildRecord(t, { name: 'exemple', version: '1.0.0', license: 'MIT', icons });
      assert.equal(refused.result.status, 1);
      assert.ok(refused.result.stderr.includes('Notice de licence absente ou différente : ' + component));
    }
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
  const component = bom.components.find(({ name }) => name === 'dompurify');
  assert.deepEqual(component.licenses, [{ license: { id: 'Apache-2.0' } }]);
  assert.deepEqual(component.properties, [{ name: 'monapp:license:declared', value: declared }]);
});

test('the hosted build ships and checks every file of the release inventory', async t => {
  const { directory, result } = await buildRecord(t, { name: 'exemple', version: '1.0.0', license: 'MIT', container: false });
  assert.equal(result.status, 0, result.stderr);
  const inventory = (await readFile(join(directory, '.local/build-record/sha256.txt'), 'utf8')).trim().split('\n').map(line => line.slice(66));
  const workflow = await readFile(new URL('../../.github/workflows/product.yml', import.meta.url), 'utf8');
  const shipped = workflow.match(/name: monapp-production\r?\n(?:.*\r?\n)*? +path: \|\r?\n((?: {12}\S+\r?\n)+)/u)[1].trim().split(/\s+/u);
  const checked = workflow.match(/for file in (.+?); do/u)[1].split(' ');
  for (const file of inventory) {
    assert.ok(shipped.some(path => path.endsWith('/') ? file.startsWith(path) : path === file), `${file} manque à l’artefact`);
    if (!/^(?:dist|server)\//u.test(file)) assert.ok(checked.includes(file), `${file} n’est pas exigé à la livraison`);
  }
});
