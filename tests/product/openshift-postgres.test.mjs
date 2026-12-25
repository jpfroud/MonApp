import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import template from '../../openshift/monapp-template.json' with { type: 'json' };
import { renderAi } from '../../openshift/render-ai.mjs';
import { renderOidc } from '../../openshift/render-oidc.mjs';
import { renderPostgres } from '../../openshift/render-postgres.mjs';
import { postgresLocation } from '../../server/postgres/location.mjs';

const own = { secretName: 'canevif-base', storageClass: 'bloc-local' };
const outside = { secretName: 'canevif-base', host: 'pg.example.test', port: '5433', database: 'atelier', serviceUser: 'app_canevif', ownerUser: 'schema_canevif', authorityConfigMap: 'autorite-base' };
const oidc = { issuer: 'https://id.example.test/realms/atelier', clientId: 'canevif', secretName: 'canevif-oidc' };
const ai = { baseUrl: 'https://llm.example.test/v1', model: 'mistral-small' };
const find = (input, kind, name = 'monapp') => input.items.find(item => item.kind === kind && item.metadata.name === name);
const pod = input => find(input, 'Deployment').spec.template.spec;
/** Kubernetes ne remplace $(NOM) que par une variable déclarée plus haut dans la même liste. */
const address = (container, name) => {
  const at = container.env.findIndex(entry => entry.name === name);
  return postgresLocation(container.env[at].value.replace(/\$\((\w+)\)/gu, (_, wanted) => container.env.slice(0, at).find(entry => entry.name === wanted).valueFrom.fieldRef.fieldPath));
};
const mounted = (container, spec) => container.volumeMounts.flatMap(({ name }) => spec.volumes.find(volume => volume.name === name).secret?.items.map(({ key }) => key) ?? []);

function base() {
  const values = { IMAGE_REPOSITORY: 'registry.invalid/recette/canevif', IMAGE_SHA256: 'a'.repeat(64), ROUTE_HOST: 'canevif.example.test', STORAGE_CLASS: 'bloc-local',
    DATA_SIZE: '10Gi', TRUSTED_PROXY_IPS: '', MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1', MONAPP_VISITOR_HISTORY_V13_STYLES: '0', MONAPP_MIND_MAP_BRANCH_STYLES: '0' };
  const { objects } = JSON.parse(JSON.stringify(template), (_, value) => typeof value === 'string' ? value.replace(/\$\{([A-Z_0-9]+)\}/gu, (_, name) => values[name]) : value);
  return { apiVersion: 'v1', kind: 'List', metadata: {}, items: objects };
}

test('PostgreSQL vit dans son propre pod, joignable par Canevif seul, et chaque conteneur ne lit que son mot de passe', () => {
  const input = renderAi(renderOidc(base(), oidc), ai);
  const original = structuredClone(input);
  const result = renderPostgres(input, own);
  assert.deepEqual(input, original);
  const app = pod(result);
  assert.deepEqual(mounted(app.containers[0], app).filter(key => key.endsWith('-password')), ['service-password']);
  assert.deepEqual(mounted(app.initContainers[0], app), ['owner-password']);
  const service = address(app.containers[0], 'MONAPP_DB');
  assert.deepEqual([service.user, service.host, service.encrypted, service.files], ['canevif', 'monapp-postgres.metadata.namespace.svc', true, '/var/lib/monapp']);
  assert.equal(address(app.initContainers[0], 'MONAPP_POSTGRES_OWNER').user, 'canevif_proprietaire');
  assert.equal(app.initContainers[0].image, app.containers[0].image);
  const { failureThreshold, periodSeconds = 10 } = app.containers[0].livenessProbe;
  assert.ok(failureThreshold * periodSeconds >= 120, 'une base muette tient le service jusqu’à 90 s sans qu’il soit tué');

  const { spec } = find(result, 'StatefulSet', 'monapp-postgres');
  const [postgres] = spec.template.spec.containers;
  assert.match(postgres.image, /@sha256:[a-f0-9]{64}$/u);
  assert.ok(postgres.image === /image: (\S+)/u.exec(readFileSync(new URL('../../compose.yaml', import.meta.url), 'utf8'))[1], 'Compose et OpenShift éprouvent la même image.');
  assert.deepEqual([spec.replicas, spec.template.spec.securityContext.runAsUser, postgres.securityContext.readOnlyRootFilesystem], [1, undefined, true]);
  assert.equal(postgres.resources.requests.memory, postgres.resources.limits.memory);
  assert.ok(postgres.startupProbe && postgres.readinessProbe && postgres.livenessProbe && postgres.lifecycle.preStop);
  assert.notEqual(find(result, 'PersistentVolumeClaim', 'monapp-postgres'), undefined);
  assert.deepEqual(find(result, 'NetworkPolicy', 'monapp-postgres').spec, { podSelector: { matchLabels: spec.template.metadata.labels }, policyTypes: ['Ingress', 'Egress'], egress: [],
    ingress: [{ from: ['monapp', 'monapp-postgres-sauvegarde'].map(name => ({ podSelector: { matchLabels: { 'app.kubernetes.io/name': name } } })), ports: [{ protocol: 'TCP', port: 5432 }] }] });
});

test('une sauvegarde chaque nuit, dans son propre volume, par un pod où personne n’entre', () => {
  const name = 'monapp-postgres-sauvegarde';
  const result = renderPostgres(base(), { ...own, backupSize: '40Gi', backupDays: '30' });
  const { schedule, concurrencyPolicy, jobTemplate } = find(result, 'CronJob', name).spec;
  assert.deepEqual([schedule, concurrencyPolicy], ['17 2 * * *', 'Forbid']);
  const { metadata, spec } = jobTemplate.spec.template;
  const [container] = spec.containers;
  assert.deepEqual(metadata.labels, { 'app.kubernetes.io/name': name });
  assert.equal(container.image, find(result, 'StatefulSet', 'monapp-postgres').spec.template.spec.containers[0].image);
  // Un compte qui lit tout et n’écrit rien, pas celui du propriétaire du schéma.
  assert.deepEqual(mounted(container, spec), ['backup-password']);
  assert.equal(container.env.find(({ name }) => name === 'PGUSER').value, 'canevif_sauvegarde');
  assert.ok(!JSON.stringify(container.env).includes('PASSWORD'), 'le mot de passe se lit dans son fichier');
  assert.equal(container.env.find(entry => entry.name === 'PGSSLMODE').value, 'verify-full');
  assert.equal(container.env.find(entry => entry.name === 'CANEVIF_SAUVEGARDES_JOURS').value, '30');
  assert.equal(spec.volumes.find(({ persistentVolumeClaim }) => persistentVolumeClaim).persistentVolumeClaim.claimName, name);
  assert.equal(find(result, 'PersistentVolumeClaim', name).spec.resources.requests.storage, '40Gi');
  assert.match(find(result, 'ConfigMap', name).data['sauvegarder.sh'], /pg_restore --file=\/dev\/null/u);
  const policy = find(result, 'NetworkPolicy', name).spec;
  assert.deepEqual([policy.podSelector.matchLabels, policy.policyTypes, policy.ingress], [metadata.labels, ['Ingress', 'Egress'], []]);
  assert.deepEqual(policy.egress.at(-1), { to: [{ podSelector: { matchLabels: { 'app.kubernetes.io/name': 'monapp-postgres' } } }], ports: [{ protocol: 'TCP', port: 5432 }] });

  const without = renderPostgres(base(), { ...own, backup: false });
  assert.deepEqual(without.items.filter(item => item.metadata.name === name), []);
  assert.equal(find(without, 'NetworkPolicy', 'monapp-postgres').spec.ingress[0].from.length, 1);
  for (const wrong of [{ backupSize: '20' }, { backupDays: '0' }, { backupSchedule: '@daily' }]) assert.throws(() => renderPostgres(base(), { ...own, ...wrong }), /Sauvegarde/u);
});

test('une base de l’organisation : aucun PostgreSQL déployé, ses noms et son autorité repris', () => {
  const result = renderPostgres(base(), outside);
  assert.equal(result.items.length, base().items.length);
  const service = address(pod(result).containers[0], 'MONAPP_DB');
  assert.deepEqual([service.user, service.host, service.port, service.database, service.encrypted], ['app_canevif', 'pg.example.test', 5433, 'atelier', true]);
  assert.equal(pod(result).volumes.find(({ configMap }) => configMap).configMap.name, 'autorite-base');
  assert.throws(() => renderPostgres(base(), { ...outside, authorityConfigMap: undefined }), /ca-config-map/u);
});

test('une règle de sortie déjà posée laisse passer la base', () => {
  const closed = renderAi(base(), { ...ai, egressTo: ['llm:8443'] });
  assert.deepEqual(find(renderPostgres(closed, own), 'NetworkPolicy', 'monapp-egress').spec.egress.at(-1),
    { to: [{ podSelector: { matchLabels: { 'app.kubernetes.io/name': 'monapp-postgres' } } }], ports: [{ protocol: 'TCP', port: 5432 }] });
  assert.throws(() => renderPostgres(closed, outside), /egress-to/u);
  assert.deepEqual(find(renderPostgres(closed, { ...outside, egressTo: '10.0.0.8/32:5433' }), 'NetworkPolicy', 'monapp-egress').spec.egress.at(-1),
    { to: [{ ipBlock: { cidr: '10.0.0.8/32' } }], ports: [{ protocol: 'TCP', port: 5433 }] });
});

test('un rendu qui ne pourrait pas servir est refusé', () => {
  for (const [wrong, message] of [[{ storageClass: undefined }, /storage-class/u], [{ secretName: undefined }, /secret-name/u], [{ postgresImage: 'quay.io/sclorg/postgresql-16-c9s:latest' }, /empreinte/u],
    [{ dataSize: '20' }, /20Gi/u], [{ database: 'autre' }, /--host/u]]) assert.throws(() => renderPostgres(base(), { ...own, ...wrong }), message);
  assert.throws(() => renderPostgres(renderPostgres(base(), own), own), /déjà/u);
  const run = args => spawnSync(process.execPath, [fileURLToPath(new URL('../../openshift/render-postgres.mjs', import.meta.url)), ...args], { input: JSON.stringify(base()), encoding: 'utf8' });
  const rendered = run(['--secret-name', 'canevif-base', '--storage-class', 'bloc-local', '--data-size', '50Gi']);
  assert.equal(rendered.status, 0, rendered.stderr);
  assert.equal(find(JSON.parse(rendered.stdout), 'PersistentVolumeClaim', 'monapp-postgres').spec.resources.requests.storage, '50Gi');
  assert.match(run(['--host', 'pg.example.test']).stderr, /secret-name/u);
});
