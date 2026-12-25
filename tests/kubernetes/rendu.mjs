import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

export const kubernetes = join(dirname(fileURLToPath(import.meta.url)), '../../kubernetes');
const kubectl = process.env.KUBECTL ?? 'kubectl';

function run(command, args, input) {
  const { status, stdout, stderr, error } = spawnSync(command, args, { input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (error) throw error;
  if (status !== 0) throw new Error(`${command} ${args.join(' ')}: ${stderr}`);
  return stdout;
}

/** Les objets que « kubectl apply -k » poserait. */
export const render = directory => JSON.parse(run('python3', ['-I', '-c',
  'import json, sys, yaml; json.dump([d for d in yaml.safe_load_all(sys.stdin) if d], sys.stdout)'], run(kubectl, ['kustomize', directory])));

/** Comme une installation : un petit dossier qui part d’une surcouche et y ajoute ses options. */
export function install({ from = 'overlays/openshift', components = [], settings = {}, images = {}, patches = [], namespace }) {
  const directory = mkdtempSync(join(tmpdir(), 'canevif-kustomize-'));
  try {
    const path = name => relative(directory, join(kubernetes, name));
    writeFileSync(join(directory, 'kustomization.yaml'), JSON.stringify({
      apiVersion: 'kustomize.config.k8s.io/v1beta1', kind: 'Kustomization', namespace,
      resources: [path(from)], components: components.map(name => path(`components/${name}`)),
      images: Object.entries(images).map(([name, [newName, digest]]) => ({ name, newName, digest: `sha256:${digest.repeat(64)}` })),
      configMapGenerator: [{ name: 'canevif', behavior: 'merge', literals: Object.entries(settings).map(([name, value]) => `${name}=${value}`) }],
      patches: patches.map(patch => typeof patch.patch === 'string' ? patch : { ...patch, patch: JSON.stringify(patch.patch) }),
    }));
    return render(directory);
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

export const one = (objects, kind, name) => {
  const found = objects.filter(object => object.kind === kind && object.metadata.name.replace(/-[2456789bcdfghkmt]{10}$/u, '') === name);
  if (found.length !== 1) throw new Error(`${kind} ${name}: ${found.length}`);
  return found[0];
};
