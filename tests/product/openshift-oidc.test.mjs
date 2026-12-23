import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderGroupCalls } from '../../openshift/render-group-calls.mjs';
import { renderOidc } from '../../openshift/render-oidc.mjs';

const cli = fileURLToPath(new URL('../../openshift/render-oidc.mjs', import.meta.url));
const template = readFileSync(new URL('../../openshift/monapp-template.json', import.meta.url), 'utf8');
const oidc = { issuer: 'https://id.example.test/realms/atelier', clientId: 'canevif', secretName: 'canevif.oidc' };
const calls = {
  relayImage: 'registry.invalid/recette/relais@sha256:' + 'b'.repeat(64),
  appSecret: 'call-app', relaySecret: 'call-relay',
  appUid: 12021, appGid: 12001, relayUid: 12020, sharedGid: 12000,
};
const resource = (input, kind) => input.items.find(item => item.kind === kind);
const pod = input => resource(input, 'Deployment').spec.template.spec;
const app = input => pod(input).containers[0];

function base() {
  const values = {
    IMAGE_REPOSITORY: 'registry.invalid/recette/canevif', IMAGE_SHA256: 'a'.repeat(64),
    ROUTE_HOST: 'canevif.example.test', STORAGE_CLASS: 'qualification-local', DATA_SIZE: '10Gi',
    TRUSTED_PROXY_IPS: '', MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1', MONAPP_VISITOR_HISTORY_V13_STYLES: '0', MONAPP_MIND_MAP_BRANCH_STYLES: '0',
  };
  const { objects } = JSON.parse(template.replace(/\$\{([A-Z_0-9]+)\}/gu, (_, name) => values[name]));
  return { apiVersion: 'v1', kind: 'List', metadata: {}, items: objects };
}

test('OIDC adds one mandatory, read-only key exclusively to monapp and preserves both call modes and identities', () => {
  for (const input of [
    base(), renderGroupCalls(base(), calls),
    renderGroupCalls(base(), { ...calls, relayRecovery: true, appSecret: undefined, userNamespace: true }),
  ]) {
    const original = structuredClone(input);
    const result = renderOidc(input, oidc);
    assert.deepEqual(input, original);
    assert.deepEqual(app(result).env.splice(-4), [
      { name: 'MONAPP_OIDC_ISSUER', value: oidc.issuer },
      { name: 'MONAPP_OIDC_CLIENT_ID', value: oidc.clientId },
      { name: 'MONAPP_OIDC_CLIENT_SECRET_FILE', value: '/run/secrets/canevif-oidc/client-secret' },
      { name: 'MONAPP_OIDC_AUTO_LOGIN', value: '0' },
    ]);
    const mount = app(result).volumeMounts.pop();
    assert.deepEqual(mount, { name: 'canevif-oidc', mountPath: '/run/secrets/canevif-oidc', readOnly: true });
    assert.deepEqual(pod(result).volumes.pop(), {
      name: mount.name,
      secret: { secretName: oidc.secretName, optional: false, defaultMode: 0o440, items: [{ key: 'client-secret', path: 'client-secret' }] },
    });
    assert.deepEqual(result, original);
  }
});

test('preserves namespaced manifests, proxies and call scripts rendered on another platform', () => {
  const input = base();
  for (const item of input.items) item.metadata.namespace = 'recette';
  app(input).env.find(entry => entry.name === 'MONAPP_TRUSTED_PROXY_IPS').value = '192.0.2.1, 2001:db8::1';
  const group = renderGroupCalls(input, calls);
  const scripts = pod(group).initContainers;
  for (const index of [0, 2]) {
    const code = scripts[index].args[2];
    scripts[index].args[2] = code.includes('\r\n') ? code.replaceAll('\r\n', '\n') : code.replaceAll('\n', '\r\n');
  }
  const result = renderOidc(group, oidc);
  assert.deepEqual(pod(result).initContainers, scripts);
  assert.deepEqual(app(result).env.slice(0, -4), app(group).env);
});

test('rejects invalid provider profiles, Kubernetes substitutions and ambiguous policy or Secret options', () => {
  for (const patch of [
    ...[undefined, 'http://id.test', 'https://user@id.test', 'https://id.test?a', 'https://id.test#x',
      'https://id.test/.well-known/openid-configuration', 'https://id.test/$(HOST)'].map(issuer => ({ issuer })),
    ...[undefined, '', '  ', 'a\nb', 'x'.repeat(513), '$(HOST)', 'a$$b'].map(clientId => ({ clientId })),
    ...[undefined, '', '../x', 'project/name', 'a..b', 'Name', 'a'.repeat(254)].map(secretName => ({ secretName })),
    { requireOrganizationSso: 'true' }, { closeRegistration: 'true' }, { autoLogin: 'false' }, { autoLogin: 1 }, { autoLogin: null },
  ]) assert.throws(() => renderOidc(base(), { ...oidc, ...patch }));
  assert.throws(() => renderOidc(renderOidc(base(), oidc), oidc));
});

test('rejects conflicts and changes to HTTPS, ingress, probes, storage, isolation and call identities', () => {
  for (const change of [
    input => input.items.push({ kind: 'Secret' }),
    input => { resource(input, 'Route').spec.tls.termination = 'passthrough'; },
    input => { resource(input, 'Route').spec.path = '/other'; },
    input => { resource(input, 'Service').spec.type = 'NodePort'; },
    input => { resource(input, 'Deployment').spec.replicas = 2; },
    input => { resource(input, 'PersistentVolumeClaim').spec.accessModes = ['ReadWriteMany']; },
    input => { pod(input).automountServiceAccountToken = true; },
    input => { pod(input).shareProcessNamespace = true; },
    input => { app(input).image = 'registry.invalid/app:latest'; },
    input => { app(input).securityContext.readOnlyRootFilesystem = false; },
    input => { delete app(input).readinessProbe; },
    input => { app(input).env.find(entry => entry.name === 'MONAPP_PUBLIC_ORIGIN').value = 'https://other.example.test'; },
    input => { app(input).env.find(entry => entry.name === 'MONAPP_SECURE_COOKIES').value = '0'; },
    input => { app(input).env.find(entry => entry.name === 'MONAPP_TRUSTED_PROXY_IPS').value = '$(HOST)'; },
    input => { app(input).envFrom = [{ secretRef: { name: 'other' } }]; },
    input => app(input).env.push({ name: 'MONAPP_ORGANIZATION_SSO_RUNTIME', value: '1' }),
    input => app(input).env.push({ name: 'MONAPP_OIDC_AUTO_LOGIN', value: '1' }),
    input => app(input).env.push({ name: 'MONAPP_OIDC_CLIENT_SECRET', value: '' }),
    input => app(input).volumeMounts.push({ name: 'tmp', mountPath: '/run/secrets/canevif-oidc' }),
    input => pod(input).volumes.push({ name: 'canevif-oidc', emptyDir: {} }),
  ]) {
    const input = base();
    change(input);
    assert.throws(() => renderOidc(input, oidc));
  }
  const input = renderGroupCalls(base(), calls);
  for (const secretName of [calls.appSecret, calls.relaySecret]) {
    assert.throws(() => renderOidc(input, { ...oidc, secretName }));
  }
  for (const change of [
    spec => { spec.initContainers[1].securityContext.runAsUser = calls.appUid; },
    spec => spec.initContainers[2].volumeMounts.push({ name: 'canevif-oidc', mountPath: '/other' }),
    spec => { spec.initContainers[0].args = ['--version']; },
  ]) {
    const modified = structuredClone(input);
    change(pod(modified));
    assert.throws(() => renderOidc(modified, oidc));
  }
});

test('CLI opts into automatic login and required organization SSO independently and never echoes rejected input', () => {
  const flags = ['--issuer', oidc.issuer, '--client-id', oidc.clientId, '--secret-name', oidc.secretName];
  const run = (input, args = flags) => spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8' });
  const input = renderGroupCalls(base(), calls);
  const text = JSON.stringify(input);
  const success = run('\uFEFF' + text, [...flags, '--require-organization-sso']);
  assert.equal(success.status, 0, success.stderr);
  const result = JSON.parse(success.stdout);
  assert.deepEqual(app(result).env.pop(), { name: 'MONAPP_ORGANIZATION_SSO_RUNTIME', value: '1' });
  assert.deepEqual(result, renderOidc(input, oidc));
  assert.deepEqual(JSON.parse(run(text).stdout), result);
  const automatic = renderOidc(input, { ...oidc, autoLogin: true });
  const expected = structuredClone(result);
  app(expected).env.find(entry => entry.name === 'MONAPP_OIDC_AUTO_LOGIN').value = '1';
  assert.deepEqual(automatic, expected);
  assert.deepEqual(JSON.parse(run(text, [...flags, '--auto-login']).stdout), automatic);
  const both = JSON.parse(run(text, [...flags, '--auto-login', '--require-organization-sso']).stdout);
  assert.deepEqual(app(both).env.pop(), { name: 'MONAPP_ORGANIZATION_SSO_RUNTIME', value: '1' });
  assert.deepEqual(both, automatic);
  const closed = JSON.parse(run(text, [...flags, '--auto-login', '--close-registration']).stdout);
  assert.deepEqual(app(closed).env.pop(), { name: 'MONAPP_PASSWORD_REGISTRATION', value: '0' });
  assert.deepEqual(closed, automatic);
  const marker = 'diagnostic-synthetique';
  for (const failure of [
    run(text, flags.slice(0, -2)), run(text, [...flags, '--issuer', marker]),
    run(text, [...flags, '--client-secret', marker]), run(text, [...flags, '--require-organization-sso=false']),
    run(text, [...flags, '--auto-login=false']), run(text, [...flags, '--auto-login', '--auto-login']),
    run(marker), run(text.padEnd(256 * 1024 + 1)), run(JSON.stringify({ ...input, stringData: { marker } })),
  ]) {
    assert.equal(failure.status, 1);
    assert.equal(failure.stdout, '');
    assert.match(failure.stderr, /Rendu OpenShift refusé/u);
    assert.doesNotMatch(failure.stderr, new RegExp(marker, 'u'));
  }
});
