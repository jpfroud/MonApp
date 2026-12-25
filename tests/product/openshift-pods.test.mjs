import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderAi } from '../../openshift/render-ai.mjs';
import { renderGroupCalls } from '../../openshift/render-group-calls.mjs';
import { renderKubernetes } from '../../openshift/render-kubernetes.mjs';
import { renderOidc } from '../../openshift/render-oidc.mjs';
import { part, podConnections, podPort, renderPods } from '../../openshift/render-pods.mjs';
import { renderPostgres } from '../../openshift/render-postgres.mjs';
import { renderTemplate } from '../../openshift/render-template.mjs';
import { forcedExit } from '../../server/index.mjs';
import { postgresLocation } from '../../server/postgres/location.mjs';

const image = letter => `registry.invalid/recette/canevif@sha256:${letter.repeat(64)}`;
const settings = { IMAGE_REPOSITORY: 'registry.invalid/recette/canevif', IMAGE_SHA256: 'a'.repeat(64), ROUTE_HOST: 'canevif.example.test', STORAGE_CLASS: 'bloc-local' };
const own = { secretName: 'canevif-base', storageClass: 'bloc-local' };
const several = { notYet: true, keysSecret: 'canevif-cles', previousImage: image('b') };
const ingress = { ingressClass: 'nginx', tlsSecret: 'canevif-tls', keepsPages: true };
const groupCalls = { relayImage: image('c'), appSecret: 'appels', relaySecret: 'relais', appUid: 12021, appGid: 12001, relayUid: 12020, sharedGid: 12000 };
const ai = { baseUrl: 'https://llm.example.test/v1', model: 'mistral-small' };
const single = () => renderPostgres(renderTemplate(settings), own);
const find = (input, kind, name = 'monapp') => input.items.find(item => item.kind === kind && item.metadata.name === name);
const podOf = input => find(input, 'Deployment').spec.template.spec;
const appOf = input => podOf(input).containers[0];
const setting = (container, name) => container.env.find(entry => entry.name === name);
const templates = input => input.items.map(({ kind, spec }) => kind === 'CronJob' ? spec.jobTemplate.spec.template : spec?.template).filter(Boolean);

test('par défaut, un seul pod, remplacé et jamais doublé, et trois sondes distinctes', () => {
  const { spec } = find(single(), 'Deployment');
  // Un second Canevif refuse la base tant que le premier la sert : une mise à jour roulante attendrait sans fin.
  assert.deepEqual([spec.replicas, spec.strategy], [1, { type: 'Recreate' }]);
  const app = appOf(single());
  assert.deepEqual([app.startupProbe, app.readinessProbe, app.livenessProbe].map(({ httpGet }) => httpGet.path), ['/api/health', '/api/ready', '/api/health']);
  assert.ok(app.livenessProbe.periodSeconds * app.livenessProbe.failureThreshold > 90, 'une base muette 90 s ne fait pas tuer le service');
  assert.ok(!setting(app, 'MONAPP_POD_PORT'));
  assert.deepEqual(single().items.filter(({ kind }) => ['HorizontalPodAutoscaler', 'PodDisruptionBudget', 'Job'].includes(kind)), []);
});

test('plusieurs pods ne se rendent que sur demande écrite, après la base, sans appels de groupe', () => {
  assert.throws(() => renderPods(single(), { ...several, notYet: undefined }), /pas-encore/u);
  assert.throws(() => renderPods(renderTemplate(settings), several), /render-postgres/u);
  assert.throws(() => renderPods(renderPods(single(), several), several), /déjà/u);
  for (const [wrong, message] of [[{ keysSecret: undefined }, /keys-secret/u], [{ keysSecret: 'canevif-base' }, /distinct/u], [{ min: '1' }, /deux pods/u], [{ min: 4, max: 3 }, /--max/u],
    [{ previousImage: 'registry.invalid/canevif:latest' }, /empreinte/u], [{ previousImage: image('a') }, /différer/u], [{ max: '10', connections: '100' }, /connexions : 0 pods/u], [{ max: '11', connections: '265' }, /connexions : 10 pods/u], [{ max: '12', connections: '900' }, /11 pods/u], [{ max: 'x' }, /nombre/u]]) {
    assert.throws(() => renderPods(single(), { ...several, ...wrong }), message);
  }
  const wide = renderPods(single(), { ...several, max: '11', connections: '266' });
  assert.deepEqual(find(wide, 'StatefulSet', 'monapp-postgres').spec.template.spec.containers[0].env, [{ name: 'POSTGRESQL_MAX_CONNECTIONS', value: '266' }]);
  const calls = renderGroupCalls(renderTemplate(settings), groupCalls);
  assert.throws(() => renderPods(renderPostgres(calls, own), several), /D6/u);
});

test('la mise à jour ne retire jamais un pod avant d’en avoir un de plus, et l’arrêt tient dans son délai', () => {
  const input = single();
  const original = structuredClone(input);
  const result = renderPods(input, several);
  assert.deepEqual(input, original);
  const { spec } = find(result, 'Deployment');
  assert.deepEqual(spec.strategy, { type: 'RollingUpdate', rollingUpdate: { maxUnavailable: 0, maxSurge: 1 } });
  assert.equal('replicas' in spec, false, 'le nombre de pods appartient à l’autoscaler');
  assert.equal(spec.template.metadata.annotations['canevif/plusieurs-pods'], 'pas-encore');
  const pause = Number(/(\d+)\)$/u.exec(appOf(result).lifecycle.preStop.exec.command.at(-1))[1]) / 1000;
  assert.ok(pause >= 5 && podOf(result).terminationGracePeriodSeconds >= pause + forcedExit / 1000 + 10);
  assert.ok(spec.minReadySeconds * 2 > podOf(result).terminationGracePeriodSeconds, 'pas plus de deux pods qui finissent à la fois : le compte des connexions et des baux en dépend');
  assert.deepEqual(podOf(result).topologySpreadConstraints.map(({ topologyKey, whenUnsatisfiable }) => [topologyKey, whenUnsatisfiable]),
    [['kubernetes.io/hostname', 'ScheduleAnyway'], ['topology.kubernetes.io/zone', 'ScheduleAnyway']]);
  assert.deepEqual(find(result, 'PodDisruptionBudget').spec, { maxUnavailable: 1, unhealthyPodEvictionPolicy: 'AlwaysAllow', selector: spec.selector });
  const scaler = find(result, 'HorizontalPodAutoscaler').spec;
  assert.deepEqual([scaler.scaleTargetRef.name, scaler.minReplicas, scaler.maxReplicas, scaler.metrics.map(({ resource }) => [resource.name, resource.target])],
    ['monapp', 2, 10, [['cpu', { type: 'AverageValue', averageValue: '400m' }]]]);
  assert.ok(scaler.behavior.scaleDown.stabilizationWindowSeconds > scaler.behavior.scaleUp.stabilizationWindowSeconds);
});

test('aucun volume n’est partagé entre les pods de l’application, et leurs clés viennent d’un Secret', () => {
  const result = renderPods(single(), several);
  const pod = podOf(result);
  assert.deepEqual(pod.volumes.filter(({ persistentVolumeClaim }) => persistentVolumeClaim), []);
  assert.equal(find(result, 'PersistentVolumeClaim', 'monapp-data'), undefined);
  const app = appOf(result);
  const names = new Set(pod.volumes.map(({ name }) => name));
  for (const container of [app, ...pod.initContainers]) for (const { name } of container.volumeMounts) assert.ok(names.has(name), name);
  assert.equal(postgresLocation(setting(app, 'MONAPP_DB').value.replace('$(CANEVIF_PROJET)', 'projet')).files, undefined);
  assert.equal(setting(app, 'MONAPP_KEYS').value, app.volumeMounts.find(({ name }) => name === 'canevif-cles').mountPath);
  assert.deepEqual(pod.volumes.find(({ name }) => name === 'canevif-cles').secret, { secretName: 'canevif-cles', optional: false, defaultMode: 0o440 });
  assert.deepEqual(['MONAPP_POD_NAME', 'MONAPP_POD_IP'].map(name => setting(app, name).valueFrom.fieldRef.fieldPath), ['metadata.name', 'status.podIP']);

  const [copy] = pod.initContainers;
  const target = setting(app, 'MONAPP_PREVIOUS_STATIC').value;
  assert.equal(copy.image, several.previousImage);
  assert.ok(copy.command.at(-1).includes(`'${target}/assets'`) && copy.volumeMounts[0].mountPath === target);
  assert.equal(app.volumeMounts.find(({ mountPath }) => mountPath === target).readOnly, true);
  assert.equal(podOf(renderPods(single(), { ...several, previousImage: undefined })).initContainers, undefined);
});

test('le port des pods n’est ouvert qu’à eux', () => {
  const result = renderPods(renderPostgres(renderAi(renderTemplate(settings), { ...ai, egressTo: ['llm:8443'] }), own), several);
  assert.equal(setting(appOf(result), 'MONAPP_POD_PORT').value, String(podPort));
  assert.deepEqual(find(result, 'Service').spec.ports.map(({ port, targetPort }) => [port, targetPort]), [[4173, 'http']]);
  assert.equal(find(result, 'Route').spec.port.targetPort, 'http');
  const peers = [{ podSelector: { matchLabels: { 'app.kubernetes.io/name': 'monapp' } } }];
  assert.deepEqual(find(result, 'NetworkPolicy', 'monapp-pods').spec, { podSelector: peers[0].podSelector, policyTypes: ['Ingress'],
    ingress: [{ ports: [{ protocol: 'TCP', port: 4173 }] }, { from: peers, ports: [{ protocol: 'TCP', port: podPort }] }] });
  assert.deepEqual(find(result, 'NetworkPolicy', 'monapp-egress').spec.egress.at(-1), { to: peers, ports: [{ protocol: 'TCP', port: podPort }] });
});

test('le schéma change avant la mise à jour, par un Job, et le pod de Canevif ne lit plus le mot de passe du propriétaire', () => {
  const result = renderPods(single(), several);
  assert.ok(!podOf(result).initContainers.some(({ name }) => name === 'schema'));
  assert.ok(!JSON.stringify(podOf(result)).includes('owner-password'));
  const job = result.items.find(({ kind }) => kind === 'Job');
  assert.match(job.metadata.name, /^monapp-schema-[0-9a-f]{12}$/u);
  assert.notEqual(renderPods(renderPostgres(renderTemplate(settings), { ...own, secretName: 'autre' }), several).items.find(({ kind }) => kind === 'Job').metadata.name, job.metadata.name);
  const { spec, metadata } = job.spec.template;
  const [schema] = spec.containers;
  assert.deepEqual([schema.image, schema.command.slice(1)], [image('a'), ['server/postgres/manage.mjs', 'migrate']]);
  // Un pod de Job porte « prêt » sans rien servir : sous l’étiquette de Canevif, le Service lui enverrait des pages.
  assert.notDeepEqual(metadata.labels, find(result, 'Service').spec.selector);
  assert.ok(spec.volumes.every(volume => volume?.name) && schema.volumeMounts.every(({ name }) => spec.volumes.some(volume => volume.name === name)));
  assert.deepEqual(find(result, 'NetworkPolicy', 'monapp-postgres').spec.ingress[0].from.map(({ podSelector }) => podSelector.matchLabels['app.kubernetes.io/name']),
    ['monapp', 'monapp-postgres-sauvegarde', metadata.labels['app.kubernetes.io/name']]);
  const [before, after] = ['schema', 'service'].map(wanted => part(result, wanted).items);
  assert.equal(before.length + after.length, result.items.length);
  assert.ok(before.includes(job) && !before.some(({ kind }) => ['Deployment', 'Route'].includes(kind)));
  assert.throws(() => part(result, 'autre'), /--part/u);
  // Une base de l’organisation : ni règle de sortie devinée, ni PostgreSQL.
  const outside = renderPods(renderPostgres(renderTemplate(settings), { secretName: 'canevif-base', host: 'pg.example.test', authorityConfigMap: 'autorite-base' }), several);
  assert.deepEqual(outside.items.filter(({ kind }) => kind === 'NetworkPolicy').map(({ metadata: { name } }) => name), ['monapp-pods']);
});

test('chaque pod rendu tourne sans privilège, sans jeton du cluster et sur une image figée', () => {
  for (const input of [single(), renderPods(renderPostgres(renderOidc(renderTemplate(settings), { issuer: 'https://id.example.test/realms/atelier', clientId: 'canevif', secretName: 'canevif-oidc' }), own), several)]) {
    for (const { spec } of templates(input)) {
      assert.deepEqual([spec.automountServiceAccountToken, spec.securityContext.runAsNonRoot, spec.securityContext.seccompProfile.type], [false, true, 'RuntimeDefault']);
      for (const container of [...spec.initContainers ?? [], ...spec.containers]) {
        assert.match(container.image, /@sha256:[a-f0-9]{64}$/u);
        const { privileged, allowPrivilegeEscalation, readOnlyRootFilesystem, capabilities } = container.securityContext;
        assert.deepEqual([privileged, allowPrivilegeEscalation, readOnlyRootFilesystem, capabilities.drop], [false, false, true, ['ALL']], container.name);
        assert.ok(container.resources.requests && container.resources.limits.memory, container.name);
      }
    }
  }
});

test('sans OpenShift : un Ingress, des comptes numériques, et rien qui attende un service du cluster absent', () => {
  for (const input of [single(), renderPods(single(), several)]) {
    const result = renderKubernetes(input, { ...ingress, annotations: { 'example.test/affinity': 'cookie' } });
    assert.doesNotMatch(JSON.stringify(result), /openshift/u);
    assert.equal(find(result, 'Route'), undefined);
    assert.equal(find(result, 'ConfigMap', 'monapp-postgres-ca'), undefined);
    const { metadata, spec } = find(result, 'Ingress');
    assert.deepEqual(metadata.annotations, { 'example.test/affinity': 'cookie' });
    assert.deepEqual([spec.rules[0].host, spec.rules[0].http.paths[0].backend.service, spec.tls], ['canevif.example.test', { name: 'monapp', port: { name: 'http' } }, [{ hosts: ['canevif.example.test'], secretName: 'canevif-tls' }]]);
    for (const { metadata: { labels }, spec: { securityContext } } of templates(result)) {
      const database = labels['app.kubernetes.io/name'].startsWith('monapp-postgres');
      assert.deepEqual([securityContext.runAsUser, securityContext.runAsNonRoot, securityContext.fsGroup], database ? [26, true, 26] : [1000, true, 1000]);
    }
  }
  assert.throws(() => renderKubernetes(single(), { tlsSecret: 'canevif-tls' }), /ingress-class/u);
  assert.throws(() => renderKubernetes(single(), { ingressClass: 'nginx' }), /tls-secret/u);
  assert.throws(() => renderKubernetes(renderPods(single(), several), { ...ingress, keepsPages: undefined }), /affinite/u);
  const calls = renderKubernetes(renderPostgres(renderGroupCalls(renderTemplate(settings), groupCalls), own), ingress);
  assert.equal(podOf(calls).securityContext.fsGroup, 12000, 'le relais exige son groupe partagé');
  assert.throws(() => renderAi(renderPods(single(), several), ai), /avant/u);
  assert.ok(renderKubernetes(part(renderPods(single(), several), 'schema')).items.some(({ kind }) => kind === 'Job'));
});

test('les commandes s’enchaînent, et un refus n’écrit rien', () => {
  const run = (name, args, input = '') => spawnSync(process.execPath, [fileURLToPath(new URL(`../../openshift/${name}.mjs`, import.meta.url)), ...args], { input, encoding: 'utf8' });
  const base = run('render-template', Object.entries(settings).flatMap(([name, value]) => ['-p', `${name}=${value}`]));
  assert.equal(base.status, 0, base.stderr);
  const postgres = run('render-postgres', ['--secret-name', 'canevif-base', '--storage-class', 'bloc-local', '--without-backup'], base.stdout);
  assert.equal(find(JSON.parse(postgres.stdout), 'CronJob', 'monapp-postgres-sauvegarde'), undefined);
  const pods = run('render-pods', ['--pas-encore', '--keys-secret', 'canevif-cles', '--max', '4', '--part', 'service'], postgres.stdout);
  assert.equal(find(JSON.parse(pods.stdout), 'HorizontalPodAutoscaler').spec.maxReplicas, 4);
  const kubernetes = run('render-kubernetes', ['--ingress-class', 'nginx', '--tls-secret', 'canevif-tls', '--annotation', 'a.test/b=c=d', '--affinite-reglee'], pods.stdout);
  assert.deepEqual(find(JSON.parse(kubernetes.stdout), 'Ingress').metadata.annotations, { 'a.test/b': 'c=d' });
  for (const [name, args, message] of [['render-template', ['-p', 'ROUTE_HOST=x'], /requis/u], ['render-template', ['-p', 'AUTRE=x'], /inconnu/u], ['render-template', Object.entries({ ...settings, IMAGE_SHA256: 'abc' }).flatMap(([key, value]) => ['-p', `${key}=${value}`]), /64/u], ['render-pods', ['--keys-secret', 'canevif-cles'], /pas-encore/u]]) {
    const refused = run(name, args, postgres.stdout);
    assert.deepEqual([refused.status, refused.stdout], [1, '']);
    assert.match(refused.stderr, message);
  }
});

test('chaque module qui ouvre une connexion à la base est compté dans celles d’un pod', async () => {
  const folder = new URL('../../server/', import.meta.url);
  const opening = [];
  for (const file of await readdir(folder)) {
    if (file.endsWith('.mjs') && /(?:openDatabase|createStore)\(/u.test((await readFile(new URL(file, folder), 'utf8')).replace(/function \w+\(/gu, ''))) opening.push(file);
  }
  // Un nouveau nom ici demande une part de plus dans podConnections. manage-accounts est un outil, hors du service ; store et index sont la même connexion.
  assert.deepEqual(opening.sort(), ['board-version-capture-worker.mjs', 'desk-worker.mjs', 'index.mjs', 'manage-accounts.mjs', 'organization-discovery-worker.mjs',
    'presentation-quiz-rank-worker.mjs', 'store.mjs']);
  assert.equal(podConnections.classification, Number(/maximumWorkers = (\d)/u.exec(await readFile(new URL('organization-discovery-worker.mjs', folder), 'utf8'))[1]));
  assert.equal(setting(appOf(renderPods(single(), several)), 'MONAPP_BOARD_DESKS').value, String(podConnections.postes));
});
