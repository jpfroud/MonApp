import { isIP } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readAiConfig } from '../server/ai/config.mjs';

// Dernier rendu de la chaîne : après les appels, le SSO et le mode roulant. Il ajoute le réglage de l’IA au conteneur `monapp`,
// les fichiers de son Secret et de son autorité, et au besoin la règle réseau de sortie. Il n’active rien d’autre.
const secretPath = '/run/secrets/canevif-ai';
const authorityPath = '/run/config/canevif-ai';
const modelsPath = '/run/config/canevif-ai-models';
const dnsName = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u;
const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u;
const portNumber = value => /^\d{1,5}$/u.test(value) && Number(value) >= 1 && Number(value) <= 65_535;

class InvalidRender extends Error {}

function requireShape(ok, message) {
  if (!ok) throw new InvalidRender(message);
}

/** `10.0.0.5/32:8000`, `[fd00::/8]:8000` ou `projet:8000` : un bloc d’adresses ou un projet du cluster, et un port. */
export function destination(value) {
  const [, block, port] = /^(.+):(\d{1,5})$/u.exec(value) ?? [];
  requireShape(block && portNumber(port), 'Une destination --egress-to s’écrit adresse/préfixe:port ou projet:port.');
  const ports = [{ protocol: 'TCP', port: Number(port) }];
  if (label.test(block)) return { to: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': block } } }], ports };
  const [ip, prefix, ...rest] = block.replace(/^\[(.*)\]$/u, '$1').split('/');
  const family = isIP(ip);
  requireShape(family && !ip.includes('%') && !rest.length && /^\d{1,3}$/u.test(prefix ?? '') && Number(prefix) >= 1 && Number(prefix) <= (family === 4 ? 32 : 128),
    'Une destination --egress-to désigne un bloc d’adresses précis, par exemple 10.0.0.5/32:8000.');
  return { to: [{ ipBlock: { cidr: `${ip}/${prefix}` } }], ports };
}

export function renderAi(resources, { baseUrl, model, label: shownName, secretName, headers = false, authorityConfigMap, plainHttpHosts, timeoutSeconds, contextTokens,
  outputTokens, unsupported, extraBody, thinking, modelsConfigMap, personPerHour, spacePerHour, totalPerHour, concurrent, personalBoards, egressTo = [] } = {}) {
  requireShape(resources?.kind === 'List' && Array.isArray(resources.items), 'Liste issue du modèle OpenShift Canevif requise.');
  const rendered = structuredClone(resources);
  const deployments = rendered.items.filter(({ kind }) => kind === 'Deployment');
  requireShape(deployments.length === 1 && deployments[0].metadata?.name === 'monapp', 'Le modèle doit fournir le seul Deployment monapp.');
  const pod = deployments[0].spec.template.spec;
  const app = pod.containers?.find(({ name }) => name === 'monapp');
  requireShape(app && Array.isArray(app.env) && Array.isArray(pod.volumes), 'Le conteneur monapp du modèle est requis.');
  requireShape(!app.env.some(({ name }) => name === 'MONAPP_POD_PORT'), 'L’IA se rend avant la base et les pods.');
  requireShape(!app.env.some(({ name }) => name.startsWith('MONAPP_AI_')), 'L’IA est déjà rendue dans ce manifeste.');
  requireShape(secretName === undefined || typeof secretName === 'string' && dnsName.test(secretName), 'Nom de Secret invalide.');
  requireShape(!secretName || !pod.volumes.some(volume => volume.secret?.secretName === secretName), 'Un Secret distinct de ceux du SSO et des appels est requis.');
  requireShape(authorityConfigMap === undefined || typeof authorityConfigMap === 'string' && dnsName.test(authorityConfigMap), 'Nom de ConfigMap invalide.');
  requireShape(!headers || secretName, 'Les en-têtes se lisent dans le Secret : indiquez --secret-name.');

  const values = { BASE_URL: baseUrl, MODEL: model, LABEL: shownName, PLAIN_HTTP_HOSTS: plainHttpHosts, TIMEOUT_SECONDS: timeoutSeconds, CONTEXT_TOKENS: contextTokens,
    OUTPUT_TOKENS: outputTokens, UNSUPPORTED: unsupported, EXTRA_BODY: extraBody, THINKING: thinking };
  const limits = { PERSON_PER_HOUR: personPerHour, SPACE_PER_HOUR: spacePerHour, TOTAL_PER_HOUR: totalPerHour, CONCURRENT: concurrent, PERSONAL_BOARDS: personalBoards };
  const several = modelsConfigMap !== undefined;
  requireShape(!several || typeof modelsConfigMap === 'string' && dnsName.test(modelsConfigMap), 'Nom de ConfigMap invalide.');
  requireShape(!several || !headers && Object.values(values).every(value => value === undefined), 'Avec --models-config-map, chaque modèle se décrit dans models.json : retirez les options d’un seul modèle.');
  const env = Object.entries({ ...values, ...limits }).flatMap(([name, value]) => value === undefined ? [] : [{ name: `MONAPP_AI_${name}`, value: String(value) }]);
  // Mêmes règles que le serveur, avant le déploiement ; les fichiers n’existent que dans le cluster.
  const { problems } = readAiConfig({ ...(several && { MONAPP_AI_BASE_URL: 'https://llm.invalid/v1', MONAPP_AI_MODEL: 'm' }), ...Object.fromEntries(env.map(({ name, value }) => [name, value])) });
  requireShape((env.length || several) && !problems.length, problems[0] ?? 'Indiquez --base-url et --model, ou --models-config-map.');
  if (several) {
    pod.volumes.push({ name: 'canevif-ai-models', configMap: { name: modelsConfigMap, optional: false, defaultMode: 0o444, items: [{ key: 'models.json', path: 'models.json' }] } });
    app.volumeMounts.push({ name: 'canevif-ai-models', mountPath: modelsPath, readOnly: true });
    env.push({ name: 'MONAPP_AI_MODELS_FILE', value: `${modelsPath}/models.json` });
  }
  requireShape(env.every(({ value }) => !/\$[($]/u.test(value)), 'Une valeur ne contient pas de référence $(…).');

  if (secretName) {
    const items = [{ key: 'api-key', path: 'api-key' }, ...(headers ? [{ key: 'headers.json', path: 'headers.json' }] : [])];
    pod.volumes.push({ name: 'canevif-ai', secret: { secretName, optional: false, defaultMode: 0o440, ...(!several && { items }) } });
    app.volumeMounts.push({ name: 'canevif-ai', mountPath: secretPath, readOnly: true });
    // Avec plusieurs modèles, models.json donne le chemin de chaque clé sous ce dossier.
    if (!several) env.push({ name: 'MONAPP_AI_KEY_FILE', value: `${secretPath}/api-key` });
    if (headers) env.push({ name: 'MONAPP_AI_HEADERS_FILE', value: `${secretPath}/headers.json` });
  }
  if (authorityConfigMap) {
    pod.volumes.push({ name: 'canevif-ai-ca', configMap: { name: authorityConfigMap, optional: false, defaultMode: 0o444, items: [{ key: 'ca.crt', path: 'ca.crt' }] } });
    app.volumeMounts.push({ name: 'canevif-ai-ca', mountPath: authorityPath, readOnly: true });
    if (!several) env.push({ name: 'MONAPP_AI_CA_FILE', value: `${authorityPath}/ca.crt` });
  }
  app.env.push(...env);

  if (egressTo.length) {
    // Une règle de sortie ferme tout ce qu’elle ne nomme pas : elle ne doit pas couper en silence la connexion ou les appels.
    requireShape(!pod.initContainers, 'La règle de sortie couperait le relais des appels de groupe : écrivez-la avec l’équipe réseau.');
    requireShape(!app.env.some(({ name }) => name === 'MONAPP_OIDC_ISSUER') || egressTo.length > 1,
      'La règle de sortie couperait la connexion d’organisation : ajoutez un --egress-to pour le fournisseur d’identité.');
    const { metadata } = deployments[0];
    rendered.items.push({ apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy',
      metadata: { name: 'monapp-egress', ...(metadata.namespace && { namespace: metadata.namespace }), labels: { 'app.kubernetes.io/name': 'monapp' } },
      spec: { podSelector: { matchLabels: { 'app.kubernetes.io/name': 'monapp' } }, policyTypes: ['Egress'], egress: [
        { to: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'openshift-dns' } } }],
          ports: [53, 5353].flatMap(port => ['UDP', 'TCP'].map(protocol => ({ protocol, port }))) },
        ...egressTo.map(destination)] } });
  }
  return rendered;
}

const single = ['base-url', 'model', 'label', 'secret-name', 'ca-config-map', 'plain-http-hosts', 'timeout-seconds', 'context-tokens', 'output-tokens', 'unsupported', 'extra-body', 'thinking', 'models-config-map',
  'person-per-hour', 'space-per-hour', 'total-per-hour', 'concurrent', 'personal-boards'];

async function main() {
  const { values, tokens } = parseArgs({ tokens: true, options: { ...Object.fromEntries(single.map(name => [name, { type: 'string' }])),
    headers: { type: 'boolean' }, 'egress-to': { type: 'string', multiple: true } } });
  const once = tokens.filter(({ name }) => name !== 'egress-to');
  requireShape(new Set(once.map(({ name }) => name)).size === once.length, 'Les options doivent être uniques, sauf --egress-to.');
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    requireShape(length <= 256 * 1024, 'Le manifeste d’entrée est trop volumineux.');
    chunks.push(chunk);
  }
  const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  const rendered = renderAi(input, { baseUrl: values['base-url'], model: values.model, label: values.label, secretName: values['secret-name'], headers: values.headers,
    authorityConfigMap: values['ca-config-map'], plainHttpHosts: values['plain-http-hosts'], timeoutSeconds: values['timeout-seconds'], contextTokens: values['context-tokens'],
    outputTokens: values['output-tokens'], unsupported: values.unsupported, extraBody: values['extra-body'], thinking: values.thinking,
    modelsConfigMap: values['models-config-map'], personPerHour: values['person-per-hour'], spacePerHour: values['space-per-hour'], totalPerHour: values['total-per-hour'],
    concurrent: values.concurrent, personalBoards: values['personal-boards'], egressTo: values['egress-to'] });
  process.stdout.write(JSON.stringify(rendered, null, 2) + '\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error('Rendu OpenShift refusé. ' + (error instanceof InvalidRender ? error.message : 'Options ou manifeste invalides.'));
    process.exitCode = 1;
  });
}
