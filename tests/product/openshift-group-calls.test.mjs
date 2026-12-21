import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { relayConfigForPod } from '../../openshift/group-call-init.mjs';
import { renderGroupCalls } from '../../openshift/render-group-calls.mjs';

const template = readFileSync(new URL('../../openshift/monapp-template.json', import.meta.url), 'utf8');
const cli = fileURLToPath(new URL('../../openshift/render-group-calls.mjs', import.meta.url));
const appImage = 'registry.invalid/recette/monapp@sha256:' + 'a'.repeat(64);
const options = Object.freeze({
  relayImage: 'registry.invalid/recette/relais@sha256:' + 'b'.repeat(64),
  appSecret: 'monapp-regie-app', relaySecret: 'monapp-regie-livekit',
  appUid: 12021, appGid: 12001, relayUid: 12020, sharedGid: 12000,
});
const commonFlags = [
  '--relay-image', options.relayImage, '--relay-secret', options.relaySecret,
  '--app-uid', String(options.appUid), '--app-gid', String(options.appGid), '--relay-uid', String(options.relayUid),
  '--shared-gid', String(options.sharedGid),
];
const flags = [...commonFlags, '--app-secret', options.appSecret];
const recoveryOptions = { ...options, appSecret: undefined, relayRecovery: true };

function base(visitorLinks = '0', visitorContribution = '0') {
  const [IMAGE_REPOSITORY, IMAGE_SHA256] = appImage.split('@sha256:');
  const parameters = { IMAGE_REPOSITORY, IMAGE_SHA256, ROUTE_HOST: 'monapp.example.test',
    STORAGE_CLASS: 'qualification-local', TRUSTED_PROXY_IPS: '', DATA_SIZE: '10Gi',
    MONAPP_VISITOR_LINKS: visitorLinks, MONAPP_VISITOR_CONTRIBUTION: visitorContribution, MONAPP_VISITOR_HISTORY_V13_STYLES: '0', MONAPP_MIND_MAP_BRANCH_STYLES: '0' };
  const { objects } = JSON.parse(template.replace(/\$\{([A-Z_0-9]+)\}/gu, (_, name) => {
    assert(Object.hasOwn(parameters, name));
    return parameters[name];
  }));
  return { apiVersion: 'v1', kind: 'List', items: objects };
}

const resource = (input, kind) => input.items.find(item => item.kind === kind);
const pod = input => resource(input, 'Deployment').spec.template.spec;

test('the group-call renderer preserves both visitor opt-ins and accepts legacy rendered templates', () => {
  const links = 'MONAPP_VISITOR_LINKS';
  const contribution = 'MONAPP_VISITOR_CONTRIBUTION';
  for (const [linkValue, contributionValue] of [['0', '0'], ['1', '0'], ['1', '1']]) {
    const env = pod(renderGroupCalls(base(linkValue, contributionValue), options)).containers[0].env;
    assert.deepEqual(env.filter(entry => [links, contribution].includes(entry.name)), [
      { name: links, value: linkValue }, { name: contribution, value: contributionValue },
    ]);
  }
  const styleFlags = ['MONAPP_VISITOR_HISTORY_V13_STYLES', 'MONAPP_MIND_MAP_BRANCH_STYLES'];
  for (const styles of styleFlags) {
    const activated = base('1', '1');
    const entry = pod(activated).containers[0].env.find(entry => entry.name === styles);
    assert.equal(entry.value, '0');
    entry.value = '1';
    assert.equal(pod(renderGroupCalls(activated, options)).containers[0].env.find(entry => entry.name === styles).value, '1');
    entry.value = 'enabled';
    assert.throws(() => renderGroupCalls(activated, options), /Configuration MonApp/u);
  }
  for (const absent of [[contribution], [links, contribution, ...styleFlags]]) {
    const legacy = base('1');
    const app = pod(legacy).containers[0];
    app.env = app.env.filter(entry => !absent.includes(entry.name));
    const env = pod(renderGroupCalls(legacy, options)).containers[0].env;
    assert.deepEqual(env.filter(entry => [links, contribution].includes(entry.name)),
      absent.includes(links) ? [] : [{ name: links, value: '1' }]);
  }
});

test('the group-call renderer rejects malformed visitor values and contribution without enabled links', () => {
  assert.throws(() => renderGroupCalls(base('enabled'), options), /Configuration MonApp/u);
  assert.throws(() => renderGroupCalls(base('1', 'enabled'), options), /Configuration MonApp/u);
  assert.throws(() => renderGroupCalls(base('0', '1'), options), /MONAPP_VISITOR_CONTRIBUTION=1 exige MONAPP_VISITOR_LINKS=1/u);
  const missing = base('1', '1');
  const app = pod(missing).containers[0];
  app.env = app.env.filter(entry => entry.name !== 'MONAPP_VISITOR_LINKS');
  assert.throws(() => renderGroupCalls(missing, options), /MONAPP_VISITOR_CONTRIBUTION=1 exige MONAPP_VISITOR_LINKS=1/u);
});

test('the opt-in preserves app routing and storage and renders a private group-call pod', () => {
  const original = base();
  const rendered = renderGroupCalls(original, options);
  assert.deepEqual(original, base());
  for (const kind of ['PersistentVolumeClaim', 'Service', 'Route']) {
    assert.deepEqual(resource(rendered, kind), resource(original, kind));
  }
  const deployment = resource(rendered, 'Deployment').spec;
  assert.equal(deployment.replicas, 1);
  assert.deepEqual(deployment.strategy, { type: 'Recreate' });
  const spec = pod(rendered);
  assert.deepEqual(spec.hostAliases, [{ ip: '127.0.0.1', hostnames: ['media'] }]);
  assert.deepEqual(spec.nodeSelector, { 'kubernetes.io/os': 'linux', 'kubernetes.io/arch': 'amd64' });
  assert.equal(spec.securityContext.fsGroup, options.sharedGid);
  assert.equal(spec.securityContext.runAsNonRoot, true);
  assert.equal(spec.automountServiceAccountToken, false);
  assert.equal(spec.hostNetwork, undefined);
  const [app] = spec.containers;
  assert.equal(app.command, undefined);
  assert.equal(app.args, undefined);
  assert.equal(app.image, appImage);
  assert.deepEqual(app.ports, pod(original).containers[0].ports);
  assert.deepEqual(app.readinessProbe, pod(original).containers[0].readinessProbe);
  assert.deepEqual(app.env.slice(-2), [
    { name: 'MONAPP_BOARD_CALLS', value: '1' }, { name: 'MONAPP_BOARD_GROUP_CALLS', value: '1' },
  ]);
  assert.deepEqual(app.volumeMounts.slice(0, 2), pod(original).containers[0].volumeMounts);
  assert.deepEqual(app.volumeMounts.slice(2), [
    { name: 'call-socket', mountPath: '/run/monapp-call-control', subPath: 'endpoint', readOnly: true },
    { name: 'call-app-secrets', mountPath: '/run/secrets/monapp-call-group', readOnly: true },
  ]);
  const [init, relay, wait] = spec.initContainers;
  assert.deepEqual(spec.initContainers.map(container => container.name), ['call-socket-init', 'call-relay', 'call-wait']);
  assert.equal(init.image, appImage);
  assert.deepEqual(init.volumeMounts, [
    { name: 'call-socket', mountPath: '/socket-volume' },
    { name: 'call-relay-secret', mountPath: '/relay-config-source', readOnly: true },
    { name: 'call-relay-prepared', mountPath: '/relay-config-ready' },
  ]);
  assert.match(init.args[2], /chmodSync\(endpoint, 0o750\)/u);
  assert.match(init.args[2], /chmodSync\(staging, 0o440\)/u);
  assert.equal(relay.image, options.relayImage);
  assert.equal(relay.env, undefined);
  assert.equal(relay.restartPolicy, 'Always');
  assert.equal(relay.command, undefined);
  assert.equal(relay.args, undefined);
  assert.equal(relay.readinessProbe, undefined);
  assert.equal(relay.startupProbe, undefined);
  assert.equal(relay.ports, undefined);
  assert.deepEqual(relay.volumeMounts, [
    { name: 'call-socket', mountPath: '/run/monapp-call-control', subPath: 'endpoint' },
    { name: 'call-relay-prepared', mountPath: '/run/livekit.yaml', subPath: 'livekit.yaml', readOnly: true },
    { name: 'call-relay-tmp', mountPath: '/tmp' },
  ]);
  assert.equal(wait.image, appImage);
  assert.deepEqual(wait.volumeMounts, app.volumeMounts.slice(2));
  assert.match(wait.args[2], /supervisor\.instance\(\)/u);
  assert.match(wait.args[2], /control\.inspectRoom\(/u);
  assert.match(wait.args[2], /const budgetMs = 3_000;/u);
  assert.match(wait.args[2], /AbortSignal\.timeout\(budgetMs\)/u);
  assert.doesNotMatch(wait.args[2], /supervisor\.(?:lease|stop)\(/u);
  assert.ok(init.args[2].endsWith(`)(${relayConfigForPod.toString()})`));
  assert.ok(wait.args[2].endsWith(')()'));
  for (const [container, uid, gid] of [
    [init, options.relayUid, options.sharedGid], [relay, options.relayUid, options.sharedGid],
    [app, options.appUid, options.appGid], [wait, options.appUid, options.appGid],
  ]) {
    assert.deepEqual(container.securityContext, {
      privileged: false, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] },
      runAsNonRoot: true, runAsUser: uid, runAsGroup: gid, seccompProfile: { type: 'RuntimeDefault' },
    });
  }
  assert.deepEqual(spec.volumes.filter(volume => volume.secret).map(volume => [
    volume.name, volume.secret.secretName, volume.secret.defaultMode, volume.secret.optional, volume.secret.items.map(item => item.path),
  ]), [
    ['call-app-secrets', options.appSecret, 0o440, true, ['api-key', 'api-secret']],
    ['call-relay-secret', options.relaySecret, 0o440, true, ['livekit.yaml']],
  ]);
  assert.deepEqual(spec.volumes.find(volume => volume.name === 'call-relay-tmp'),
    { name: 'call-relay-tmp', emptyDir: { sizeLimit: '64Mi' } });
  for (const container of [init, wait]) {
    const check = spawnSync(process.execPath, ['--check', '--input-type=module'], { input: container.args[2], encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr);
  }
});

test('relay recovery shares only the private in-memory credential subdirectory and keeps the model boundaries', () => {
  const original = base();
  const rendered = renderGroupCalls(original, recoveryOptions);
  assert.deepEqual(original, base());
  for (const kind of ['PersistentVolumeClaim', 'Service', 'Route']) {
    assert.deepEqual(resource(rendered, kind), resource(original, kind));
  }
  const normal = pod(renderGroupCalls(base(), options));
  const spec = pod(rendered);
  const [app] = spec.containers;
  const [init, relay, wait] = spec.initContainers;
  assert.deepEqual(spec.initContainers.map(container => container.name), ['call-socket-init', 'call-relay', 'call-wait']);
  assert.deepEqual(init.volumeMounts, [...normal.initContainers[0].volumeMounts,
    { name: 'call-relay-credentials', mountPath: '/relay-credentials-volume' }]);
  const projection = { name: 'call-relay-credentials', mountPath: '/run/secrets/monapp-call-group', subPath: 'credentials' };
  assert.deepEqual(relay.volumeMounts, [...normal.initContainers[1].volumeMounts, projection]);
  assert.deepEqual(app.volumeMounts, [...normal.containers[0].volumeMounts.slice(0, -1), { ...projection, readOnly: true }]);
  assert.deepEqual(wait.volumeMounts, app.volumeMounts.slice(2));
  assert.deepEqual(app.env, normal.containers[0].env);
  assert.equal(init.env, undefined);
  assert.equal(wait.env, undefined);
  assert.deepEqual(relay.env, [
    { name: 'MONAPP_RELAY_RECOVERY', value: '1' },
    { name: 'MONAPP_RELAY_STANDBY_ON_STALE_VOLUME', value: '1' },
  ]);
  assert.deepEqual(spec.volumes, normal.volumes.map(volume => {
    if (volume.name === 'call-app-secrets') return { name: 'call-relay-credentials', emptyDir: { medium: 'Memory', sizeLimit: '1Mi' } };
    if (volume.name === 'call-relay-tmp') return { name: 'call-relay-tmp', emptyDir: { medium: 'Memory', sizeLimit: '64Mi' } };
    return volume;
  }));
  assert.ok(init.args[2].endsWith(`)(${relayConfigForPod.toString()}, { relayRecovery: true })`));
  assert.ok(wait.args[2].endsWith(')({ relayRecovery: true })'));
  for (const [container, expected] of [[app, normal.containers[0]], [init, normal.initContainers[0]],
    [relay, normal.initContainers[1]], [wait, normal.initContainers[2]]]) {
    assert.deepEqual(container.securityContext, expected.securityContext);
  }
  for (const container of [init, wait]) {
    const check = spawnSync(process.execPath, ['--check', '--input-type=module'], { input: container.args[2], encoding: 'utf8' });
    assert.equal(check.status, 0, check.stderr);
  }
});

test('only a loopback, single-instance JSON config can reach LiveKit', () => {
  const config = { port: 7880, bind_addresses: ['127.0.0.1'], rtc: { tcp_port: 0 }, keys: { fixture: 'f'.repeat(32) } };
  const prepared = relayConfigForPod(JSON.stringify(config));
  assert.deepEqual(JSON.parse(prepared), { ...config, room: { auto_create: false } });
  const invalid = [
    undefined, 'port: 7880\nbind_addresses: [127.0.0.1]', JSON.stringify({ ...config, port: 7881 }),
    ...[undefined, [], ['0.0.0.0'], ['127.0.0.1', '0.0.0.0']].map(bind => JSON.stringify({ ...config, bind_addresses: bind })),
    JSON.stringify({ ...config, redis: { address: 'synthetic.test:6379' } }),
    JSON.stringify({ ...config, room: { auto_create: true } }),
  ];
  for (const value of invalid) {
    assert.equal(relayConfigForPod(value), '{"bind_addresses": [\n');
  }
});

test('the opt-in rejects a modified base with conflicting resources or wider exposure', () => {
  const invalid = [
    input => { input.items[0] = input.items[1]; },
    input => { input.items[0].metadata.namespace = 'autre-projet'; },
    input => { resource(input, 'Deployment').spec.replicas = 2; },
    input => { resource(input, 'Service').spec.type = 'LoadBalancer'; },
    input => { resource(input, 'Service').spec.ports.push({ port: 7880 }); },
    input => { resource(input, 'Route').spec.port.targetPort = 'room-service'; },
    input => { pod(input).hostNetwork = true; },
    input => { pod(input).initContainers = [{ name: 'autre-init' }]; },
    input => { pod(input).hostAliases = [{ ip: '10.0.0.1', hostnames: ['media'] }]; },
    input => { pod(input).securityContext.fsGroup = 12002; },
    input => { pod(input).containers[0].securityContext.privileged = true; },
    input => { pod(input).containers[0].env[0] = { name: 'MONAPP_SECURE_COOKIES', value: '0' }; },
  ];
  for (const mutate of invalid) {
    const resources = base();
    mutate(resources);
    assert.throws(() => renderGroupCalls(resources, options), { name: 'Error' });
  }
});

test('the opt-in validates references, distinct identities and explicit user namespaces', () => {
  const optionsByFailure = [
    [{ relayImage: 'registry.invalid/recette/relais:latest' }, /digest/u],
    [{ relaySecret: options.appSecret }, /Secrets distincts/u],
    [{ appSecret: '../api' }, /Secrets distincts/u],
    [{ appUid: 0 }, /UID/u],
    [{ relayUid: options.appUid }, /UID/u],
    [{ appGid: options.sharedGid }, /GID/u],
    [{ userNamespace: true, appUid: 1_000_000_000 }, /UID/u],
  ];
  for (const [patch, error] of optionsByFailure) {
    assert.throws(() => renderGroupCalls(base(), { ...options, ...patch }), error);
  }
  assert.deepEqual(renderGroupCalls(base(), { ...options, relayRecovery: false }), renderGroupCalls(base(), options));
  assert.throws(() => renderGroupCalls(base(), { ...options, relayRecovery: 'true' }), /reprise/u);
  assert.throws(() => renderGroupCalls(base(), { ...options, relayRecovery: true }), /app-secret/u);
  assert.throws(() => renderGroupCalls(base(), { ...recoveryOptions, relaySecret: undefined }), /relay-secret/u);
  assert.equal(pod(renderGroupCalls(base(), { ...options, userNamespace: true })).hostUsers, false);
});

test('the CLI accepts the processed JSON and refuses duplicate parameters without exporting a partial manifest', () => {
  const run = (input, args = flags) => spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8' });
  const success = run(JSON.stringify(base()));
  assert.equal(success.status, 0, success.stderr);
  assert.deepEqual(JSON.parse(success.stdout), renderGroupCalls(base(), options));
  const recoveryFlags = [...commonFlags, '--relay-recovery'];
  const recovery = run(JSON.stringify(base()), recoveryFlags);
  assert.equal(recovery.status, 0, recovery.stderr);
  assert.deepEqual(JSON.parse(recovery.stdout), renderGroupCalls(base(), recoveryOptions));
  const failures = [
    run(JSON.stringify(base()), [...flags, '--relay-image', options.relayImage]),
    run(JSON.stringify(base()), [...flags, '--relay-recovery']),
    run(JSON.stringify(base()), [...recoveryFlags, '--relay-recovery']),
    run('commentaire-factice-confidentiel'),
  ];
  for (const failure of failures) {
    assert.equal(failure.status, 1);
    assert.equal(failure.stdout, '');
    assert.match(failure.stderr, /Rendu OpenShift refusé/u);
    assert.doesNotMatch(failure.stderr, /commentaire-factice-confidentiel/u);
  }
});
