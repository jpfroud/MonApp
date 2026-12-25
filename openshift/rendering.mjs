/** Ce que partagent les rendus : un manifeste reçu sur l’entrée, un refus clair, et rien d’écrit en cas d’erreur. */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export class InvalidRender extends Error {}
export const requireShape = (ok, message) => { if (!ok) throw new InvalidRender(message); };
export const dnsName = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u;
export const pinnedImage = /^[a-z0-9][a-z0-9./:_-]+@sha256:[a-f0-9]{64}$/u;
export const named = name => ({ 'app.kubernetes.io/name': name });
/** Les pods qui portent ce nom, dans le projet. */
export const podsOf = name => ({ podSelector: { matchLabels: named(name) } });
/** Le service de noms du cluster, à nommer dans toute règle qui ferme les sorties. */
export const clusterNames = { to: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'openshift-dns' } } }],
  ports: [53, 5353].flatMap(port => ['UDP', 'TCP'].map(protocol => ({ protocol, port }))) };

export function requireList(resources) {
  requireShape(resources?.kind === 'List' && Array.isArray(resources.items), 'Liste issue du modèle OpenShift Canevif requise.');
  return structuredClone(resources);
}
export function deploymentOf(rendered) {
  const deployments = rendered.items.filter(({ kind }) => kind === 'Deployment');
  requireShape(deployments.length === 1 && deployments[0].metadata?.name === 'monapp', 'Le modèle doit fournir le seul Deployment monapp.');
  const pod = deployments[0].spec.template.spec;
  const app = pod.containers?.find(({ name }) => name === 'monapp');
  requireShape(app && Array.isArray(app.env) && Array.isArray(pod.volumes), 'Le conteneur monapp du modèle est requis.');
  return { deployment: deployments[0], pod, app };
}

export async function readList() {
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    requireShape(length <= 256 * 1024, 'Le manifeste d’entrée est trop volumineux.');
    chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

/** Lance `work(values)` si ce module est la commande appelée, et écrit la liste qu’il rend. */
export function command(url, options, work) {
  if (!process.argv[1] || resolve(process.argv[1]) !== fileURLToPath(url)) return;
  (async () => {
    const { values, tokens } = parseArgs({ tokens: true, options });
    const once = tokens.filter(({ name }) => !options[name].multiple);
    requireShape(new Set(once.map(({ name }) => name)).size === once.length, 'Les options doivent être uniques.');
    process.stdout.write(JSON.stringify(await work(values), null, 2) + '\n');
  })().catch(error => {
    console.error('Rendu refusé. ' + (error instanceof InvalidRender ? error.message : 'Options ou manifeste invalides.'));
    process.exitCode = 1;
  });
}
