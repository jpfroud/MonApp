import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import template from '../../openshift/monapp-template.json' with { type: 'json' };
import { renderGroupCalls } from '../../openshift/render-group-calls.mjs';
import { renderOidc } from '../../openshift/render-oidc.mjs';
import { renderRolling } from '../../openshift/render-rolling.mjs';

const cli = fileURLToPath(new URL('../../openshift/render-rolling.mjs', import.meta.url));
const node = 'worker-1.example.test';
const routeHost = 'canevif.example.test';
const oidc = { issuer: 'https://id.example.test/realms/atelier', clientId: 'canevif', secretName: 'canevif-oidc' };
const resource = (input, kind) => input.items.find(item => item.kind === kind);
const deployment = input => resource(input, 'Deployment').spec;
const pod = input => deployment(input).template.spec;
const app = input => pod(input).containers[0];

function base() {
  const values = {
    IMAGE_REPOSITORY: 'registry.invalid/recette/canevif', IMAGE_SHA256: 'a'.repeat(64),
    ROUTE_HOST: routeHost, STORAGE_CLASS: 'qualification-local', DATA_SIZE: '10Gi',
    TRUSTED_PROXY_IPS: '', MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1', MONAPP_VISITOR_HISTORY_V13_STYLES: '0', MONAPP_MIND_MAP_BRANCH_STYLES: '0',
  };
  const { objects } = JSON.parse(JSON.stringify(template), (_, value) => typeof value === 'string'
    ? value.replace(/\$\{([A-Z_0-9]+)\}/gu, (_, name) => values[name]) : value);
  return { apiVersion: 'v1', kind: 'List', metadata: {}, items: objects };
}

test('appearance activation survives OIDC and rolling renderers', () => {
  for (const flag of ['MONAPP_VISITOR_HISTORY_V13_STYLES', 'MONAPP_MIND_MAP_BRANCH_STYLES']) {
    const input = base();
    const entry = app(input).env.find(entry => entry.name === flag);
    assert.equal(entry.value, '0');
    entry.value = '1';
    const withOidc = renderOidc(input, oidc);
    const output = renderRolling(withOidc, { node, phase: 'bootstrap' });
    assert.equal(app(output).env.find(entry => entry.name === flag).value, '1');
    entry.value = 'invalid';
    assert.throws(() => renderOidc(input, oidc));
    assert.throws(() => renderRolling(input, { node, phase: 'bootstrap' }));
  }
});

test('bootstrap pins one replica and enables rolling readiness under Recreate', () => {
  const input = base();
  const original = structuredClone(input);
  const output = renderRolling(input, { node, phase: 'bootstrap' });
  assert.deepEqual(input, original);
  assert.equal(deployment(output).replicas, 1);
  assert.deepEqual(deployment(output).strategy, { type: 'Recreate' });
  assert.equal(pod(output).nodeName, undefined);
  assert.deepEqual(pod(output).nodeSelector, { 'kubernetes.io/os': 'linux' });
  assert.deepEqual(pod(output).affinity, {
    nodeAffinity: {
      requiredDuringSchedulingIgnoredDuringExecution: {
        nodeSelectorTerms: [{ matchFields: [{ key: 'metadata.name', operator: 'In', values: [node] }] }],
      },
    },
  });
  assert.equal(pod(output).terminationGracePeriodSeconds, 45);
  assert.equal(pod(output).securityContext.fsGroupChangePolicy, 'OnRootMismatch');
  assert.deepEqual(app(output).env.pop(), { name: 'MONAPP_ROLLING', value: '1' });
  assert.deepEqual(app(output).readinessProbe, {
    httpGet: { path: '/api/ready', port: 'http', scheme: 'HTTP', httpHeaders: [{ name: 'Host', value: routeHost }] },
    periodSeconds: 5, timeoutSeconds: 5, failureThreshold: 5,
  });
  assert.deepEqual(app(output).livenessProbe, {
    tcpSocket: { port: 'http' }, periodSeconds: 10, timeoutSeconds: 2, failureThreshold: 3,
  });
  app(output).readinessProbe = app(original).readinessProbe;
  app(output).livenessProbe = app(original).livenessProbe;
  delete pod(output).affinity;
  delete pod(output).nodeSelector;
  delete pod(output).securityContext.fsGroupChangePolicy;
  assert.deepEqual(output, original);
});

test('update only changes the strategy compared with bootstrap and retains external OIDC and longer grace', () => {
  const input = base();
  for (const item of input.items) item.metadata.namespace = 'recette';
  const withOidc = renderOidc(input, { ...oidc, requireOrganizationSso: true });
  const original = structuredClone(withOidc);
  pod(withOidc).terminationGracePeriodSeconds = 60;
  const bootstrap = renderRolling(withOidc, { node, phase: 'bootstrap' });
  const update = renderRolling(withOidc, { node, phase: 'update' });
  assert.deepEqual(deployment(update).strategy, { type: 'RollingUpdate', rollingUpdate: { maxSurge: 1, maxUnavailable: 0 } });
  assert.equal(pod(update).terminationGracePeriodSeconds, 60);
  assert.deepEqual(pod(update).volumes, pod(original).volumes);
  assert.deepEqual(app(update).volumeMounts, app(original).volumeMounts);
  assert.deepEqual(app(update).env.slice(0, -1), app(original).env);
  deployment(update).strategy = deployment(bootstrap).strategy;
  assert.deepEqual(update, bootstrap);
});

test('rejects incompatible PVCs, calls, routing and Pods', () => {
  const calls = renderGroupCalls(base(), {
    relayImage: 'registry.invalid/recette/relais@sha256:' + 'b'.repeat(64),
    appSecret: 'call-app', relaySecret: 'call-relay',
    appUid: 12021, appGid: 12001, relayUid: 12020, sharedGid: 12000,
  });
  const options = { node, phase: 'update' };
  for (const input of [calls, renderOidc(calls, oidc)]) {
    assert.throws(() => renderRolling(input, options), /appels de groupe/u);
  }
  for (const change of [
    input => { resource(input, 'PersistentVolumeClaim').spec.accessModes = ['ReadWriteOncePod']; },
    input => { resource(input, 'PersistentVolumeClaim').spec.volumeMode = 'Block'; },
    input => { resource(input, 'Service').spec.publishNotReadyAddresses = true; },
    input => { resource(input, 'Route').spec.tls.termination = 'passthrough'; },
    input => { deployment(input).replicas = 2; },
    input => { deployment(input).strategy = { type: 'RollingUpdate' }; },
    input => { pod(input).affinity = {}; },
    input => { pod(input).nodeName = 'un-autre-noeud'; },
    input => { pod(input).nodeSelector = { 'kubernetes.io/os': 'windows' }; },
    input => { pod(input).hostUsers = false; },
    input => { app(input).image = 'registry.invalid/recette/canevif:latest'; },
    input => { app(input).securityContext.readOnlyRootFilesystem = false; },
    input => { app(input).ports[0].hostPort = 4173; },
    input => { app(input).volumeMounts[0].readOnly = true; },
    input => { app(input).readinessProbe.httpGet.httpHeaders[0].value = 'other.example.test'; },
    input => { app(input).envFrom = [{ secretRef: { name: 'other' } }]; },
    input => app(input).env.push({ name: 'MONAPP_BOARD_GROUP_CALLS', value: '1' }),
    input => app(input).env.push({ name: 'MONAPP_ROLLING', value: '1' }),
  ]) {
    const input = base();
    change(input);
    assert.throws(() => renderRolling(input, options));
  }
});

test('CLI requires explicit phase and node and never echoes rejected input', () => {
  const text = JSON.stringify(base());
  const flags = ['--phase', 'bootstrap', '--node', node];
  const run = (input, args = flags) => spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8' });
  const success = run('\uFEFF' + text);
  assert.equal(success.status, 0, success.stderr);
  assert.deepEqual(JSON.parse(success.stdout), renderRolling(base(), { node, phase: 'bootstrap' }));
  const marker = 'diagnostic-synthetique';
  for (const failure of [
    run(text, flags.slice(0, -2)), run(text, flags.slice(2)), run(text, ['--phase', marker, '--node', node]),
    run(text, ['--phase', 'update', '--node', node + '\n']), run(text, [...flags, '--node', marker]),
    run(text, [...flags, '--unexpected', marker]), run(marker), run(text.padEnd(256 * 1024 + 1)),
  ]) {
    assert.equal(failure.status, 1);
    assert.equal(failure.stdout, '');
    assert.match(failure.stderr, /Rendu OpenShift refusé/u);
    assert.doesNotMatch(failure.stderr, new RegExp(marker, 'u'));
  }
});
