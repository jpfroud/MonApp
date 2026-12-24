import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import template from '../../openshift/monapp-template.json' with { type: 'json' };
import { renderAi } from '../../openshift/render-ai.mjs';
import { renderGroupCalls } from '../../openshift/render-group-calls.mjs';
import { renderOidc } from '../../openshift/render-oidc.mjs';
import { renderRolling } from '../../openshift/render-rolling.mjs';

const cli = fileURLToPath(new URL('../../openshift/render-ai.mjs', import.meta.url));
const ai = { baseUrl: 'https://llm.example.test/v1', model: 'mistral-small' };
const oidc = { issuer: 'https://id.example.test/realms/atelier', clientId: 'canevif', secretName: 'canevif-oidc' };
const pod = input => input.items.find(({ kind }) => kind === 'Deployment').spec.template.spec;
const env = input => Object.fromEntries(pod(input).containers[0].env.map(({ name, value }) => [name, value]));

function base() {
  const values = { IMAGE_REPOSITORY: 'registry.invalid/recette/canevif', IMAGE_SHA256: 'a'.repeat(64), ROUTE_HOST: 'canevif.example.test', STORAGE_CLASS: 'qualification-local',
    DATA_SIZE: '10Gi', TRUSTED_PROXY_IPS: '', MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1', MONAPP_VISITOR_HISTORY_V13_STYLES: '0', MONAPP_MIND_MAP_BRANCH_STYLES: '0' };
  const { objects } = JSON.parse(JSON.stringify(template), (_, value) => typeof value === 'string' ? value.replace(/\$\{([A-Z_0-9]+)\}/gu, (_, name) => values[name]) : value);
  return { apiVersion: 'v1', kind: 'List', metadata: {}, items: objects };
}

test('le rendu ajoute le réglage, le Secret et l’autorité au seul conteneur Canevif, après le SSO et le mode roulant', () => {
  const input = renderRolling(renderOidc(base(), oidc), { phase: 'bootstrap', node: 'worker-1.example.test' });
  const original = structuredClone(input);
  const result = renderAi(input, { ...ai, secretName: 'canevif-ai', headers: true, authorityConfigMap: 'autorite', contextTokens: '16384' });
  assert.deepEqual(input, original);
  assert.equal(result.items.length, input.items.length);
  const added = Object.fromEntries(Object.entries(env(result)).filter(([name]) => name.startsWith('MONAPP_AI_')));
  assert.deepEqual(added, { MONAPP_AI_BASE_URL: ai.baseUrl, MONAPP_AI_MODEL: ai.model, MONAPP_AI_CONTEXT_TOKENS: '16384', MONAPP_AI_KEY_FILE: '/run/secrets/canevif-ai/api-key',
    MONAPP_AI_HEADERS_FILE: '/run/secrets/canevif-ai/headers.json', MONAPP_AI_CA_FILE: '/run/config/canevif-ai/ca.crt' });
  assert.deepEqual(pod(result).volumes.slice(-2).map(({ secret, configMap }) => secret?.secretName ?? configMap.name), ['canevif-ai', 'autorite']);
  assert.ok(pod(result).containers[0].volumeMounts.slice(-2).every(({ readOnly }) => readOnly));
});

test('la règle de sortie n’ouvre que le DNS et les destinations nommées, sans couper la connexion ni les appels', () => {
  const policy = renderAi(base(), { ...ai, egressTo: ['10.0.0.5/32:8000', 'llm:8443'] }).items.at(-1);
  assert.equal(policy.kind, 'NetworkPolicy');
  assert.deepEqual(policy.spec.podSelector, { matchLabels: base().items.find(({ kind }) => kind === 'Deployment').spec.template.metadata.labels });
  assert.deepEqual(policy.spec.egress.slice(1), [
    { to: [{ ipBlock: { cidr: '10.0.0.5/32' } }], ports: [{ protocol: 'TCP', port: 8000 }] },
    { to: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'llm' } } }], ports: [{ protocol: 'TCP', port: 8443 }] }]);
  assert.throws(() => renderAi(renderOidc(base(), oidc), { ...ai, egressTo: ['llm:8443'] }), /fournisseur d’identité/u);
  const calls = renderGroupCalls(base(), { relayImage: `registry.invalid/recette/relais@sha256:${'b'.repeat(64)}`, appSecret: 'call-app', relaySecret: 'call-relay',
    appUid: 12021, appGid: 12001, relayUid: 12020, sharedGid: 12000 });
  assert.throws(() => renderAi(calls, { ...ai, egressTo: ['llm:8443'] }), /appels/u);
  for (const wrong of ['0.0.0.0/0:443', '10.0.0.5:8000', 'llm', 'llm:0', '10.0.0.5/33:80']) assert.throws(() => renderAi(base(), { ...ai, egressTo: [wrong] }), /egress-to/u);
});

test('plusieurs modèles : la description vient d’une ConfigMap, chaque clé du Secret', () => {
  const result = renderAi(base(), { modelsConfigMap: 'modeles', secretName: 'canevif-ai', totalPerHour: '500', personalBoards: '0' });
  assert.deepEqual(Object.fromEntries(Object.entries(env(result)).filter(([name]) => name.startsWith('MONAPP_AI_'))),
    { MONAPP_AI_TOTAL_PER_HOUR: '500', MONAPP_AI_PERSONAL_BOARDS: '0', MONAPP_AI_MODELS_FILE: '/run/config/canevif-ai-models/models.json' });
  assert.equal(pod(result).volumes.find(({ name }) => name === 'canevif-ai').secret.items, undefined);
  assert.throws(() => renderAi(base(), { ...ai, modelsConfigMap: 'modeles' }), /models.json/u);
  assert.throws(() => renderAi(base(), { modelsConfigMap: 'modeles', concurrent: '0' }), /CONCURRENT/u);
});

test('un réglage que le serveur refuserait est refusé au rendu, sans répéter les valeurs', () => {
  for (const wrong of [{ model: undefined }, { baseUrl: 'http://llm.example.test/v1' }, { baseUrl: 'https://cle:secret@llm.example.test/v1' }, { extraBody: '{"tools":[]}' },
    { headers: true }, { model: '$(MONAPP_DB)' }]) assert.throws(() => renderAi(base(), { ...ai, ...wrong }), error => !/secret@|MONAPP_DB/u.test(error.message));
  assert.throws(() => renderAi(renderAi(base(), ai), ai), /déjà/u);
  assert.throws(() => renderAi(renderOidc(base(), oidc), { ...ai, secretName: oidc.secretName }), /distinct/u);
  const run = args => spawnSync(process.execPath, [cli, ...args], { input: JSON.stringify(base()), encoding: 'utf8' });
  const rendered = run(['--base-url', 'http://llm.llm.svc:8000/v1', '--plain-http-hosts', 'llm.llm.svc', '--model', 'qwen', '--egress-to', 'llm:8000']);
  assert.equal(rendered.status, 0, rendered.stderr);
  assert.equal(env(JSON.parse(rendered.stdout)).MONAPP_AI_MODEL, 'qwen');
  assert.equal(run(['--model', 'a', '--model', 'b']).status, 1);
});
