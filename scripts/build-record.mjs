import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const permittedLicenses = new Set(['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD']);
const reviewedExpressions = new Map([
  ['@bufbuild/protobuf@1.10.1', {
    declared: '(Apache-2.0 AND BSD-3-Clause)',
    notice: { path: 'dist/licenses/bufbuild-protobuf-1.10.1.txt', sha256: '213e301d64475410222988a1da2318341a087e4eaa9b1e86efedccd706b16aa5' },
  }],
  ['dompurify@3.5.0', { declared: '(MPL-2.0 OR Apache-2.0)', selected: 'Apache-2.0' }],
  ['pako@2.2.0', { declared: '(MIT AND Zlib)' }],
  ['rgbcolor@1.0.1', { declared: 'MIT OR SEE LICENSE IN FEEL-FREE.md', selected: 'MIT' }],
]);
// Dessins recopiés dans server/icons par scripts/generate-icon-library.mjs : leur version ne suit pas celle des paquets installés.
const vendoredComponents = [{
  name: 'lucide-react', version: '1.83.0', directory: 'server/icons', licenses: ['ISC', 'MIT'],
  notice: { path: 'dist/licenses/lucide-react-1.83.0.txt', sha256: 'b495047bd93a9b06913511076f504daba17d5bbeb3e0650f3bb53a4220329c57' },
}, {
  name: '@tabler/icons', version: '3.52.0', directory: 'server/icons', licenses: ['MIT'],
  notice: { path: 'dist/licenses/tabler-icons-3.52.0.txt', sha256: 'b740a1d46122672da62833e97f7e7c8a13fa85cbc7445b584b297cc00dde93db' },
}, {
  // Noms des émojis recopiés dans src/emoji par scripts/generate-emoji-list.mjs.
  name: 'emojibase-data', version: '18.0.0', directory: 'src/emoji', licenses: ['MIT', 'Unicode-3.0'],
  notice: { path: 'dist/licenses/emojibase-data-18.0.0.txt', sha256: 'ed4ce308e36222a8fef17fe4a2bd0cd22d5571dd14f602a483e0a7be1b9de645' },
}, {
  // Dessins des émojis recopiés dans server/emojis par scripts/generate-emoji-drawings.mjs.
  name: '@iconify-json/twemoji', version: '1.2.5', directory: 'server/emojis', licenses: ['CC-BY-4.0'],
  notice: { path: 'dist/licenses/iconify-twemoji-1.2.5.txt', sha256: '930f5b1a7d7ef29faa0f81f485f15e1258f7df21dcece3aeb62dad9c9ea96edb' },
}];
const [root] = JSON.parse(readFileSync(0, 'utf8'));
const components = new Map();
const packageUrl = (name, version) => `pkg:npm/${name.replace('@', '%40')}@${version}`;
function checkNotice(name, version, notice) {
  if (!existsSync(notice.path) || createHash('sha256')
    .update(readFileSync(notice.path, 'utf8').replaceAll('\r\n', '\n')).digest('hex') !== notice.sha256) {
    throw new Error(`Notice de licence absente ou différente : ${name}@${version}`);
  }
}
function inventory(dependencies = {}) {
  for (const [name, packageRecord] of Object.entries(dependencies)) {
    const { version, path } = packageRecord;
    if (!path || !version) throw new Error(`Dépendance non résolue : ${name}`);
    const reference = packageUrl(name, version);
    if (!components.has(reference)) {
      const { license } = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'));
      const reviewed = reviewedExpressions.get(`${name}@${version}`);
      const single = permittedLicenses.has(license);
      if (reviewed ? reviewed.declared !== license : !single) throw new Error(`Licence à examiner : ${name}@${version} (${license ?? 'absente'})`);
      if (reviewed?.notice) checkNotice(name, version, reviewed.notice);
      components.set(reference, {
        type: 'library', name, version, purl: reference, 'bom-ref': reference,
        licenses: [single || reviewed?.selected ? { license: { id: reviewed?.selected ?? license } } : { expression: license }],
        ...(reviewed?.selected && { properties: [{ name: 'monapp:license:declared', value: license }] }),
      });
    }
    inventory(packageRecord.dependencies);
  }
}

function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`;
    return entry.isDirectory() ? files(path) : [path];
  });
}

inventory(root.dependencies);
for (const { name, version, directory, licenses, notice } of vendoredComponents) {
  const reference = packageUrl(name, version);
  checkNotice(name, version, notice);
  components.set(reference, {
    type: 'library', name, version, purl: reference, 'bom-ref': reference, licenses: licenses.map(id => ({ license: { id } })),
    properties: [{ name: 'monapp:vendored', value: directory }],
  });
}
const destination = '.local/build-record';
mkdirSync(destination, { recursive: true });
const bom = {
  bomFormat: 'CycloneDX', specVersion: '1.5', version: 1,
  metadata: {
    timestamp: new Date().toISOString(), component: { type: 'application', name: root.name, version: root.version },
  },
  components: [...components.values()].sort((left, right) => left.purl.localeCompare(right.purl)),
};
const bomPath = `${destination}/sbom.json`;
writeFileSync(bomPath, JSON.stringify(bom, null, 2) + '\n');
const buildPath = `${destination}/build.json`;
const containerFiles = process.argv.includes('--container') ? [
  'scripts/container-healthcheck.mjs', 'scripts/container-storage.mjs', 'scripts/prepare-organization-sso.mjs',
] : [];
const releaseFiles = [
  ...files('dist'), ...files('server'), 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml',
  'scripts/backup.mjs', 'scripts/migrate-account-color-palette.mjs', 'scripts/migrate-facilitator-lock-v3.mjs', 'scripts/migrate-visitor-history-v13.mjs', 'scripts/migrate-workspace-administration.mjs', 'scripts/check-classification-rollback.mjs', 'scripts/managed-release-preflight.mjs',
  'scripts/prepare-facilitator-lock-return.mjs', bomPath, buildPath,
  ...containerFiles,
].sort();
writeFileSync(buildPath, JSON.stringify({ revision: process.env.GITHUB_SHA ?? null, node: process.version, files: releaseFiles.length }, null, 2) + '\n');
const checksums = releaseFiles.map((path) => {
  const digest = createHash('sha256').update(readFileSync(path)).digest('hex');
  return `${digest}  ${path}`;
});
writeFileSync(`${destination}/sha256.txt`, checksums.join('\n') + '\n');
console.log(`${components.size} dépendances d’exécution inventoriées, ${checksums.length} empreintes SHA-256.`);
