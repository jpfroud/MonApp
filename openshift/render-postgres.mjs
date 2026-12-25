import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { postgresLocation } from '../server/postgres/location.mjs';
import { destination } from './render-ai.mjs';
import { clusterNames, named, podsOf } from './rendering.mjs';

// Après le rendu de l’IA, et le seul obligatoire : le modèle attend ici l’adresse de sa base PostgreSQL. Par défaut la base vit dans son propre pod et
// son propre volume, joignable par Canevif seul ; avec --host, c’est une base que l’organisation fournit déjà. Guide : docs/operations/postgresql.md.
const image = 'quay.io/sclorg/postgresql-16-c9s@sha256:25837922bc9dd86c3d77214079a6c9aaffea63443ad9a649f1bf2151c740d457';
const name = 'monapp-postgres';
const labels = named(name);
const backup = 'monapp-postgres-sauvegarde';
const dnsName = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u;
const account = /^[a-z_][a-z0-9_-]{0,62}$/u;
const quantity = /^[1-9]\d{0,5}(?:Mi|Gi|Ti)$/u;
const file = path => readFileSync(new URL(`./postgres/${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

class InvalidRender extends Error {}
const requireShape = (ok, message) => { if (!ok) throw new InvalidRender(message); };
const hardened = { privileged: false, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] } };
const secret = (volume, secretName, keys) => ({ name: volume, secret: { secretName, optional: false, defaultMode: 0o440, items: keys.map(key => ({ key, path: key })) } });

export function renderPostgres(resources, { secretName, storageClass, dataSize = '20Gi', memory = '2Gi', postgresImage = image,
  backup: backups = true, backupSize = '20Gi', backupSchedule = '17 2 * * *', backupDays = '14', host, port = '5432', database = 'canevif', serviceUser = 'canevif', ownerUser = 'canevif_proprietaire', authorityConfigMap, egressTo } = {}) {
  requireShape(resources?.kind === 'List' && Array.isArray(resources.items), 'Liste issue du modèle OpenShift Canevif requise.');
  const rendered = structuredClone(resources);
  const deployments = rendered.items.filter(({ kind }) => kind === 'Deployment');
  requireShape(deployments.length === 1 && deployments[0].metadata?.name === 'monapp', 'Le modèle doit fournir le seul Deployment monapp.');
  const { namespace } = deployments[0].metadata;
  const pod = deployments[0].spec.template.spec;
  const app = pod.containers?.find(container => container.name === 'monapp');
  const setting = app?.env?.find(entry => entry.name === 'MONAPP_DB');
  requireShape(setting && Array.isArray(pod.volumes), 'Le conteneur monapp du modèle est requis.');
  requireShape(setting.value === 'rendre-avec-render-postgres', 'PostgreSQL est déjà rendu dans ce manifeste.');
  requireShape(typeof secretName === 'string' && dnsName.test(secretName), 'Indiquez --secret-name : le Secret qui contient owner-password et service-password.');
  requireShape(!pod.volumes.some(volume => volume.secret?.secretName === secretName), 'Un Secret distinct de ceux du SSO, des appels et de l’IA est requis.');
  requireShape(account.test(serviceUser) && account.test(ownerUser) && account.test(database) && serviceUser !== ownerUser, 'Noms de base et de comptes invalides, ou les deux comptes sont le même.');

  const own = host === undefined;
  if (own) {
    requireShape(typeof storageClass === 'string' && dnsName.test(storageClass), 'Indiquez --storage-class, ou --host pour une base existante.');
    requireShape(quantity.test(dataSize) && quantity.test(memory), 'Tailles attendues sous la forme 20Gi.');
    requireShape(quantity.test(backupSize) && /^[1-9]\d{0,2}$/u.test(backupDays) && /^[\d*,/-]+(?: [\d*,/-]+){4}$/u.test(backupSchedule), 'Sauvegarde : --backup-size 20Gi, --backup-days 14 et --backup-schedule "17 2 * * *".');
    requireShape(/^[a-z0-9][a-z0-9./:_-]+@sha256:[a-f0-9]{64}$/u.test(postgresImage), 'L’image de PostgreSQL doit être figée par son empreinte.');
    requireShape(!authorityConfigMap && egressTo === undefined && port === '5432' && database === 'canevif' && serviceUser === 'canevif' && ownerUser === 'canevif_proprietaire',
      'Le port, la base, les comptes, l’autorité et la règle de sortie ne se choisissent qu’avec --host.');
  } else {
    requireShape(dnsName.test(host) && /^\d{1,5}$/u.test(port) && Number(port) >= 1 && Number(port) <= 65_535, 'Hôte ou port de la base invalide.');
    requireShape(typeof authorityConfigMap === 'string' && dnsName.test(authorityConfigMap), 'Indiquez --ca-config-map : la ConfigMap dont ca.crt signe le certificat de la base.');
    requireShape(storageClass === undefined, '--storage-class ne sert pas avec une base existante.');
  }

  // Le certificat que le cluster donne au Service porte le nom du projet, que chaque pod connaît : Kubernetes remplace $(CANEVIF_PROJET).
  const project = own ? [{ name: 'CANEVIF_PROJET', valueFrom: { fieldRef: { fieldPath: 'metadata.namespace' } } }] : [];
  const address = (user, key, files = '') => {
    const value = `postgres://${user}@${own ? `${name}.$(CANEVIF_PROJET).svc` : host}:${port}/${database}?passwordFile=/run/secrets/${key === 'owner-password' ? 'canevif-schema' : 'canevif-postgres'}/${key}&ca=/run/config/canevif-postgres/ca.crt${files}`;
    postgresLocation(value.replace('$(CANEVIF_PROJET)', 'projet')); // Même lecture que le serveur, avant le déploiement.
    return value;
  };
  const authority = { name: 'canevif-postgres-ca', configMap: { name: own ? `${name}-ca` : authorityConfigMap, optional: false, defaultMode: 0o444, items: [{ key: own ? 'service-ca.crt' : 'ca.crt', path: 'ca.crt' }] } };
  const authorityMount = { name: authority.name, mountPath: '/run/config/canevif-postgres', readOnly: true };
  // Une base muette arrête le service 90 s au plus, 45 pour les postes puis 45 pour sa propre liaison (server/postgres/line.mjs) : le tuer avant
  // n’arrangerait rien et retarderait la reprise.
  if (app.livenessProbe) app.livenessProbe.failureThreshold = Math.ceil(120 / (app.livenessProbe.periodSeconds ?? 10));
  setting.value = address(serviceUser, 'service-password', '&files=/var/lib/monapp');
  app.env.splice(app.env.indexOf(setting), 0, ...project);
  // Chaque conteneur ne monte que son mot de passe : celui du propriétaire du schéma n’est jamais lisible par le service.
  pod.volumes.push(secret('canevif-postgres', secretName, ['service-password']), secret('canevif-schema', secretName, ['owner-password']), authority);
  app.volumeMounts.push({ name: 'canevif-postgres', mountPath: '/run/secrets/canevif-postgres', readOnly: true }, authorityMount);
  pod.initContainers = [{
    name: 'schema', image: app.image, imagePullPolicy: 'IfNotPresent', command: ['node', 'server/postgres/manage.mjs', 'migrate'],
    env: [...project, { name: 'MONAPP_POSTGRES_OWNER', value: address(ownerUser, 'owner-password') }, { name: 'MONAPP_POSTGRES_ACCOUNT', value: serviceUser }],
    securityContext: hardened, resources: { requests: { cpu: '100m', memory: '128Mi' }, limits: { cpu: '1', memory: '512Mi' } },
    volumeMounts: [{ name: 'canevif-schema', mountPath: '/run/secrets/canevif-schema', readOnly: true }, authorityMount],
  }, ...pod.initContainers ?? []];

  // Une règle de sortie déjà posée ferme tout ce qu’elle ne nomme pas : la base doit y entrer.
  const closed = rendered.items.filter(({ kind, spec }) => kind === 'NetworkPolicy' && spec.policyTypes?.includes('Egress'));
  requireShape(own || !closed.length || egressTo, 'La règle de sortie du manifeste couperait la base : ajoutez --egress-to, par exemple 10.0.0.8/32:5432.');
  requireShape(own || closed.length || !egressTo, '--egress-to complète une règle de sortie ; ce manifeste n’en a pas.');
  for (const { spec } of closed) spec.egress.push(own ? { to: [{ podSelector: { matchLabels: labels } }], ports: [{ protocol: 'TCP', port: 5432 }] } : destination(egressTo));
  const added = own ? ownDatabase({ secretName, storageClass, dataSize, memory, postgresImage, backups }) : [];
  if (own && backups) added.push(...dailyBackup({ secretName, storageClass, backupSize, backupSchedule, backupDays, postgresImage }));
  rendered.items.push(...added.map(item => ({ ...item, metadata: { labels, ...item.metadata, ...(namespace && { namespace }) } })));
  return rendered;
}

/** Une archive par nuit, relue avant d’être annoncée, dans son propre volume. Elle reste dans le cluster : la copier ailleurs revient à l’exploitation. */
function dailyBackup({ secretName, storageClass, backupSize, backupSchedule, backupDays, postgresImage }) {
  const metadata = { name: backup, labels: named(backup) };
  return [
    { apiVersion: 'v1', kind: 'ConfigMap', metadata, data: { 'sauvegarder.sh': file('sauvegarder.sh') } },
    { apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata,
      spec: { accessModes: ['ReadWriteOnce'], volumeMode: 'Filesystem', storageClassName: storageClass, resources: { requests: { storage: backupSize } } } },
    // Ce pod lit toute la base : personne n’y entre, et il ne joint qu’elle.
    { apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy', metadata, spec: { ...podsOf(backup), policyTypes: ['Ingress', 'Egress'], ingress: [],
      egress: [clusterNames, { to: [podsOf(name)], ports: [{ protocol: 'TCP', port: 5432 }] }] } },
    { apiVersion: 'batch/v1', kind: 'CronJob', metadata, spec: {
      schedule: backupSchedule, timeZone: 'Etc/UTC', concurrencyPolicy: 'Forbid', startingDeadlineSeconds: 3600, successfulJobsHistoryLimit: 3, failedJobsHistoryLimit: 3,
      jobTemplate: { spec: { backoffLimit: 2, activeDeadlineSeconds: 7200, template: { metadata: { labels: named(backup) }, spec: {
        automountServiceAccountToken: false, enableServiceLinks: false, restartPolicy: 'Never',
        securityContext: { runAsNonRoot: true, seccompProfile: { type: 'RuntimeDefault' }, fsGroupChangePolicy: 'OnRootMismatch' },
        containers: [{
          name: 'sauvegarde', image: postgresImage, imagePullPolicy: 'IfNotPresent',
          // La règle réseau n’admet un pod neuf qu’après quelques secondes : sans attente, chaque nouvel essai repartirait d’un pod neuf, refusé de même.
          command: ['bash', '-c', 'for _ in {1..30}; do pg_isready -q && break; sleep 2; done; PGPASSWORD=$(cat /run/secrets/canevif-sauvegarde/backup-password) exec bash /outils/sauvegarder.sh'],
          env: [{ name: 'CANEVIF_PROJET', valueFrom: { fieldRef: { fieldPath: 'metadata.namespace' } } }, { name: 'PGHOST', value: `${name}.$(CANEVIF_PROJET).svc` },
            { name: 'PGUSER', value: 'canevif_sauvegarde' }, { name: 'PGSSLMODE', value: 'verify-full' }, { name: 'PGSSLROOTCERT', value: '/run/config/canevif-postgres/ca.crt' },
            { name: 'CANEVIF_SAUVEGARDES_JOURS', value: backupDays }],
          securityContext: hardened, resources: { requests: { cpu: '100m', memory: '128Mi' }, limits: { cpu: '1', memory: '512Mi' } },
          volumeMounts: [{ name: 'sauvegardes', mountPath: '/sauvegardes' }, { name: 'tmp', mountPath: '/tmp' }, { name: 'outils', mountPath: '/outils', readOnly: true },
            { name: 'canevif-sauvegarde', mountPath: '/run/secrets/canevif-sauvegarde', readOnly: true }, { name: 'canevif-postgres-ca', mountPath: '/run/config/canevif-postgres', readOnly: true }],
        }],
        volumes: [{ name: 'sauvegardes', persistentVolumeClaim: { claimName: backup } }, { name: 'tmp', emptyDir: { sizeLimit: '64Mi' } },
          { name: 'outils', configMap: { name: backup, defaultMode: 0o444 } }, secret('canevif-sauvegarde', secretName, ['backup-password']),
          { name: 'canevif-postgres-ca', configMap: { name: `${name}-ca`, optional: false, defaultMode: 0o444, items: [{ key: 'service-ca.crt', path: 'ca.crt' }] } }],
      } } } },
    } },
  ];
}

function ownDatabase({ secretName, storageClass, dataSize, memory, postgresImage, backups }) {
  const data = { 'canevif.conf': file('canevif.conf'), 'canevif.hba': file('canevif.hba'), 'comptes.sh': file('comptes.sh') };
  const ready = ['pg_isready', '-q', '-h', '127.0.0.1', '-U', 'canevif', '-d', 'canevif'];
  const source = '/opt/app-root/src';
  return [
    { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name }, data },
    // Remplie par le cluster avec l’autorité qui signe le certificat du Service ci-dessous.
    { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: `${name}-ca`, annotations: { 'service.beta.openshift.io/inject-cabundle': 'true' } } },
    { apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata: { name },
      spec: { accessModes: ['ReadWriteOnce'], volumeMode: 'Filesystem', storageClassName: storageClass, resources: { requests: { storage: dataSize } } } },
    { apiVersion: 'v1', kind: 'Service', metadata: { name, annotations: { 'service.beta.openshift.io/serving-cert-secret-name': `${name}-tls` } },
      spec: { type: 'ClusterIP', selector: labels, ports: [{ name: 'postgres', port: 5432, targetPort: 'postgres', protocol: 'TCP' }] } },
    // Canevif et la sauvegarde entrent ; la base n’appelle personne.
    { apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy', metadata: { name },
      spec: { podSelector: { matchLabels: labels }, policyTypes: ['Ingress', 'Egress'], egress: [],
        ingress: [{ from: [podsOf('monapp'), ...(backups ? [podsOf(backup)] : [])], ports: [{ protocol: 'TCP', port: 5432 }] }] } },
    // Un StatefulSet ne lance jamais deux pods à la fois : deux PostgreSQL sur un même volume l’abîmeraient.
    { apiVersion: 'apps/v1', kind: 'StatefulSet', metadata: { name }, spec: { replicas: 1, serviceName: name, selector: { matchLabels: labels }, template: {
      metadata: { labels, annotations: { 'canevif/reglages': createHash('sha256').update(JSON.stringify(data)).digest('hex') } },
      spec: {
        automountServiceAccountToken: false, enableServiceLinks: false, terminationGracePeriodSeconds: 90,
        securityContext: { runAsNonRoot: true, seccompProfile: { type: 'RuntimeDefault' }, fsGroupChangePolicy: 'OnRootMismatch' },
        containers: [{
          name: 'postgres', image: postgresImage, imagePullPolicy: 'IfNotPresent',
          // L’image exige un mot de passe d’administration : un tirage oublié aussitôt, puisque ce compte n’entre que de l’intérieur du pod.
          command: ['container-entrypoint', 'bash', '-c', 'POSTGRESQL_ADMIN_PASSWORD=$(openssl rand -hex 32) exec run-postgresql'],
          ports: [{ name: 'postgres', containerPort: 5432, protocol: 'TCP' }],
          securityContext: hardened,
          resources: { requests: { cpu: '500m', memory }, limits: { cpu: '2', memory } },
          // Sans lui, PostgreSQL attendrait à l’arrêt que Canevif se déconnecte.
          lifecycle: { preStop: { exec: { command: ['pg_ctl', 'stop', '-D', '/var/lib/pgsql/data/userdata', '-m', 'fast', '-t', '75'] } } },
          // Une reprise après coupure brutale peut durer : dix minutes avant d’abandonner. La sonde de vie ne juge que l’écoute, pas la charge.
          startupProbe: { exec: { command: ready }, periodSeconds: 5, timeoutSeconds: 5, failureThreshold: 120 },
          readinessProbe: { exec: { command: ready }, periodSeconds: 5, timeoutSeconds: 5, failureThreshold: 3 },
          livenessProbe: { tcpSocket: { port: 'postgres' }, periodSeconds: 10, timeoutSeconds: 5, failureThreshold: 6 },
          volumeMounts: [
            { name: 'home', mountPath: '/var/lib/pgsql' }, { name: 'data', mountPath: '/var/lib/pgsql/data' }, { name: 'run', mountPath: '/run/postgresql' },
            { name: 'tmp', mountPath: '/tmp' }, { name: 'shm', mountPath: '/dev/shm' },
            { name: 'accounts', mountPath: '/run/canevif-postgres/accounts', readOnly: true }, { name: 'tls', mountPath: '/run/canevif-postgres/tls', readOnly: true },
            { name: 'config', mountPath: `${source}/postgresql-cfg`, readOnly: true }, { name: 'start', mountPath: `${source}/postgresql-start`, readOnly: true },
          ],
        }],
        volumes: [
          { name: 'data', persistentVolumeClaim: { claimName: name } }, ...['home', 'run', 'tmp'].map(volume => ({ name: volume, emptyDir: { sizeLimit: '64Mi' } })),
          { name: 'shm', emptyDir: { medium: 'Memory', sizeLimit: '256Mi' } },
          secret('accounts', secretName, ['owner-password', 'service-password', ...(backups ? ['backup-password'] : [])]), secret('tls', `${name}-tls`, ['tls.crt', 'tls.key']),
          { name: 'config', configMap: { name, defaultMode: 0o444, items: ['canevif.conf', 'canevif.hba'].map(key => ({ key, path: key })) } },
          { name: 'start', configMap: { name, defaultMode: 0o444, items: [{ key: 'comptes.sh', path: 'canevif.sh' }] } },
        ],
      },
    } } },
  ];
}

const options = { 'secret-name': 'secretName', 'storage-class': 'storageClass', 'data-size': 'dataSize', memory: 'memory', image: 'postgresImage', host: 'host', port: 'port',
  database: 'database', 'service-user': 'serviceUser', 'owner-user': 'ownerUser', 'ca-config-map': 'authorityConfigMap', 'egress-to': 'egressTo',
  'backup-size': 'backupSize', 'backup-schedule': 'backupSchedule', 'backup-days': 'backupDays' };

async function main() {
  const { values, tokens } = parseArgs({ tokens: true, options: { ...Object.fromEntries(Object.keys(options).map(option => [option, { type: 'string' }])), 'without-backup': { type: 'boolean' } } });
  requireShape(new Set(tokens.map(token => token.name)).size === tokens.length, 'Les options doivent être uniques.');
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    requireShape(length <= 256 * 1024, 'Le manifeste d’entrée est trop volumineux.');
    chunks.push(chunk);
  }
  const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  process.stdout.write(JSON.stringify(renderPostgres(input, { ...Object.fromEntries(Object.entries(values).filter(([option]) => options[option]).map(([option, value]) => [options[option], value])), backup: !values['without-backup'] }), null, 2) + '\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error('Rendu OpenShift refusé. ' + (error instanceof InvalidRender || /^(?:MONAPP_DB|Une destination)/u.test(error.message) ? error.message : 'Options ou manifeste invalides.'));
    process.exitCode = 1;
  });
}
