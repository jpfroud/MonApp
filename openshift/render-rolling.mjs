import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const dnsName = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u;
const imageRef = /^(?=.{1,512}$)[a-z0-9][a-z0-9.-]*(?::[0-9]{1,5})?(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)+@sha256:[a-f0-9]{64}$/u;
const resourceTypes = {
  Deployment: ['apps/v1', 'monapp'],
  PersistentVolumeClaim: ['v1', 'monapp-data'],
  Service: ['v1', 'monapp'],
  Route: ['route.openshift.io/v1', 'monapp'],
};

class InvalidRender extends Error {}

function requireShape(ok, message) {
  if (!ok) throw new InvalidRender(message);
}

function isDnsName(value) {
  return typeof value === 'string' && value === value.trim() && dnsName.test(value);
}

export function renderRolling(resources, { phase, node } = {}) {
  requireShape(phase === 'bootstrap' || phase === 'update', 'Choisir --phase bootstrap ou --phase update.');
  requireShape(isDnsName(node), 'Le nom du nœud Kubernetes est requis avec --node.');
  requireShape(resources?.kind === 'List' && resources.apiVersion === 'v1'
    && Array.isArray(resources.items) && resources.items.length === 4,
    'Liste issue du modèle OpenShift Canevif requise.');

  const rendered = structuredClone(resources);
  const byKind = new Map(rendered.items.map(item => [item?.kind, item]));
  for (const [kind, [apiVersion, name]] of Object.entries(resourceTypes)) {
    const item = byKind.get(kind);
    requireShape(item?.apiVersion === apiVersion && item.metadata?.name === name,
      'Le modèle doit fournir un seul exemplaire de chaque ressource Canevif.');
  }
  requireShape(new Set(rendered.items.map(item => item.metadata.namespace)).size === 1,
    'Toutes les ressources doivent viser le même projet.');

  const claim = byKind.get('PersistentVolumeClaim').spec;
  requireShape(Array.isArray(claim?.accessModes) && claim.accessModes.length === 1
    && claim.accessModes[0] === 'ReadWriteOnce' && claim.volumeMode === 'Filesystem',
    'Un PVC ReadWriteOnce en mode Filesystem est requis.');
  const service = byKind.get('Service').spec;
  const route = byKind.get('Route').spec;
  const selectorMatches = selector => selector?.['app.kubernetes.io/name'] === 'monapp' && Object.keys(selector).length === 1;
  requireShape(service?.type === 'ClusterIP' && !service.publishNotReadyAddresses
    && selectorMatches(service.selector) && service.ports?.some(port => port.name === 'http' && port.targetPort === 'http')
    && route?.to?.kind === 'Service' && route.to.name === 'monapp' && !route.alternateBackends?.length
    && route.port?.targetPort === 'http' && route.tls?.termination === 'edge'
    && route.tls.insecureEdgeTerminationPolicy === 'Redirect' && isDnsName(route.host),
    'Service de Pods prêts et Route HTTPS canonique du modèle requis.');

  const deployment = byKind.get('Deployment').spec;
  const pod = deployment?.template?.spec;
  const app = pod?.containers?.[0];
  requireShape(!pod?.initContainers?.length && !app?.env?.some(entry => entry?.name === 'MONAPP_BOARD_GROUP_CALLS'),
    'La mise à jour roulante exclut le relais des appels de groupe et les conteneurs init.');
  requireShape(deployment?.replicas === 1 && deployment.strategy?.type === 'Recreate' && !deployment.strategy.rollingUpdate
    && !deployment.paused && selectorMatches(deployment.selector?.matchLabels) && !deployment.selector?.matchExpressions?.length
    && deployment.template?.metadata?.labels?.['app.kubernetes.io/name'] === 'monapp'
    && Array.isArray(pod?.containers) && pod.containers.length === 1 && !pod.ephemeralContainers?.length
    && !pod.nodeName && !pod.affinity && (pod.nodeSelector?.['kubernetes.io/os'] ?? 'linux') === 'linux',
    'Utiliser le modèle Recreate à un réplica sans affinité existante.');
  requireShape(app?.name === 'monapp' && typeof app.image === 'string' && imageRef.test(app.image)
    && !app.command && !app.args && !app.envFrom?.length
    && app.ports?.some(port => port.name === 'http' && port.containerPort === 4173)
    && app.ports.every(port => !port.hostPort && !port.hostIP)
    && !pod.hostNetwork && !pod.hostPID && !pod.hostIPC && pod.hostUsers !== false,
    'Conteneur Canevif épinglé par digest et isolé, sans port hôte ni espace utilisateur distinct, requis.');
  requireShape(pod.automountServiceAccountToken === false && pod.securityContext?.runAsNonRoot === true
    && pod.securityContext.seccompProfile?.type === 'RuntimeDefault' && app.securityContext?.privileged === false
    && app.securityContext.allowPrivilegeEscalation === false && app.securityContext.readOnlyRootFilesystem === true
    && app.securityContext.capabilities?.drop?.includes('ALL') && !app.securityContext.capabilities.add?.length,
    'Protections de sécurité du modèle requises.');

  const volume = pod.volumes?.find(entry => entry.name === 'data')?.persistentVolumeClaim;
  const mount = app.volumeMounts?.find(entry => entry.name === 'data');
  requireShape(volume?.claimName === 'monapp-data' && !volume.readOnly
    && mount?.mountPath === '/var/lib/monapp' && !mount.readOnly && !mount.subPath && !mount.subPathExpr,
    'Montage en écriture du PVC Canevif requis.');
  const env = new Map(app.env?.map(entry => [entry.name, entry.value]));
  requireShape(Array.isArray(app.env) && env.size === app.env.length && !env.has('MONAPP_ROLLING')
    && env.get('MONAPP_DB') === '/var/lib/monapp/monapp.sqlite' && env.get('MONAPP_PUBLIC_ORIGIN') === 'https://' + route.host
    && env.get('MONAPP_SECURE_COOKIES') === '1' && env.get('PORT') === '4173' && env.get('HOST') === '0.0.0.0'
    && (!env.has('MONAPP_VISITOR_HISTORY_V13_STYLES') || ['0', '1'].includes(env.get('MONAPP_VISITOR_HISTORY_V13_STYLES')))
    && (!env.has('MONAPP_MIND_MAP_BRANCH_STYLES') || ['0', '1'].includes(env.get('MONAPP_MIND_MAP_BRANCH_STYLES'))),
    'Configuration Canevif de base, éventuellement rendue avec OIDC, requise.');

  const readiness = app.readinessProbe;
  for (const probe of [app.startupProbe, readiness, app.livenessProbe]) {
    const get = probe?.httpGet;
    requireShape(get?.path === '/api/health' && get.port === 'http' && get.scheme === 'HTTP' && !get.host
      && get.httpHeaders?.length === 1 && get.httpHeaders[0]?.name?.toLowerCase() === 'host'
      && get.httpHeaders[0].value === route.host, 'Sondes HTTP avec le Host canonique du modèle requises.');
  }
  const grace = pod.terminationGracePeriodSeconds ?? 45;
  requireShape(Number.isSafeInteger(grace) && grace >= 0, 'Délai de terminaison invalide.');

  // Keep the scheduler in control of volume binding and node admission.
  pod.nodeSelector = { ...pod.nodeSelector, 'kubernetes.io/os': 'linux' };
  pod.affinity = {
    nodeAffinity: {
      requiredDuringSchedulingIgnoredDuringExecution: {
        nodeSelectorTerms: [{ matchFields: [{ key: 'metadata.name', operator: 'In', values: [node] }] }],
      },
    },
  };
  pod.terminationGracePeriodSeconds = Math.max(grace, 45);
  // A compatible volume root lets kubelet preserve the rolling directory's private mode.
  pod.securityContext.fsGroupChangePolicy = 'OnRootMismatch';
  app.env.push({ name: 'MONAPP_ROLLING', value: '1' });
  readiness.httpGet.path = '/api/ready';
  readiness.periodSeconds = 5;
  readiness.timeoutSeconds = 5;
  readiness.failureThreshold = 5;
  // An HTTP probe on the outgoing relay would measure the successor's health.
  const { httpGet, ...liveness } = app.livenessProbe;
  app.livenessProbe = { ...liveness, tcpSocket: { port: httpGet.port } };
  if (phase === 'update') {
    deployment.strategy = { type: 'RollingUpdate', rollingUpdate: { maxSurge: 1, maxUnavailable: 0 } };
  }
  return rendered;
}

async function main() {
  const options = { phase: { type: 'string' }, node: { type: 'string' } };
  const { values, tokens } = parseArgs({ options, tokens: true });
  requireShape(new Set(tokens.map(token => token.name)).size === tokens.length, 'Les options doivent être uniques.');
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    requireShape(length <= 256 * 1024, 'Le manifeste d’entrée est trop volumineux.');
    chunks.push(chunk);
  }
  const resources = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  process.stdout.write(JSON.stringify(renderRolling(resources, values), null, 2) + '\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    const message = error instanceof InvalidRender ? error.message : 'Options ou manifeste invalides.';
    console.error('Rendu OpenShift refusé. ' + message);
    process.exitCode = 1;
  });
}
