import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
const releases = new Map();
after(() => Promise.all([...releases.values()].map(async directory => rm(await directory, { recursive: true, force: true }))));

/** Les deux préversions publiées auxquelles une installation peut revenir. */
export const publishedReleases = ['63cd2828', 'e45dd7c'];

/** Motif pour ignorer un essai dont le commit manque à l’historique, sinon `false`. */
export function missingRelease(commit) {
  try { git('cat-file', '-e', `${commit}^{commit}`); return false; } catch { return `Historique Git sans ${commit}`; }
}

/** Dossier d’une version publiée, prise dans l’historique et exécutée telle quelle. */
function releaseDirectory(commit) {
  if (!releases.has(commit)) releases.set(commit, (async () => {
    const directory = await mkdtemp(join(tmpdir(), `monapp-${commit}-`));
    await writeFile(join(directory, 'release.tar'), git('archive', commit, 'server', 'src', 'package.json'));
    execFileSync('tar', ['-xf', 'release.tar'], { cwd: directory });
    await symlink(join(root, 'node_modules'), join(directory, 'node_modules'));
    return directory;
  })());
  return releases.get(commit);
}

export async function releaseModule(commit, name) {
  return import(pathToFileURL(join(await releaseDirectory(commit), 'server', name)).href);
}

/** Son processus de bascule : à lancer à part, il passe le relais par la même socket privée que l’image publiée. */
export async function releaseRollingWorker(commit) {
  const directory = join(await releaseDirectory(commit), 'tests', 'support');
  await mkdir(directory, { recursive: true });
  const worker = join(directory, 'rolling-release-worker.mjs');
  await writeFile(worker, git('show', `${commit}:tests/support/rolling-release-worker.mjs`));
  return worker;
}

export async function startRelease(commit, dbPath, options = {}) {
  const { createMonAppServer } = await releaseModule(commit, 'index.mjs');
  const app = createMonAppServer({ dbPath, authRateLimit: false, ...options });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
}
