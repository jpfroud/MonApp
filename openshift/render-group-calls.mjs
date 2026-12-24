import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { initializeCallSocket, relayConfigForPod, waitForCallRelay } from './group-call-init.mjs';

const socket = '/run/monapp-call-control';
const appSecrets = '/run/secrets/monapp-call-group';
const secretName = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u;
const imageRef = /^(?=.{1,512}$)[a-z0-9][a-z0-9.-]*(?::[0-9]{1,5})?(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)+@sha256:[a-f0-9]{64}$/u;
const baseKinds = { PersistentVolumeClaim: 'v1', Service: 'v1', Deployment: 'apps/v1', Route: 'route.openshift.io/v1' };
const baseEnv = {
  NODE_ENV: 'production', HOST: '0.0.0.0', PORT: '4173', MONAPP_DB: 'rendre-avec-render-postgres', MONAPP_SECURE_COOKIES: '1',
};

class InvalidRender extends Error {}

function requireShape(ok, message) {
  if (!ok) throw new InvalidRender(message);
}

function hasOnePort(ports, test) {
  return Array.isArray(ports) && ports.length === 1 && test(ports[0]);
}

function validateBase(resources) {
  requireShape(resources?.apiVersion === 'v1' && resources.kind === 'List' && resources.items?.length === 4
    && Array.isArray(resources.items), 'Liste issue du modèle OpenShift MonApp requise.');
  const byKind = new Map(resources.items.map(item => [item?.kind, item]));
  for (const [kind, api] of Object.entries(baseKinds)) {
    const item = byKind.get(kind);
    requireShape(item?.apiVersion === api && item.metadata?.name === (kind === 'PersistentVolumeClaim' ? 'monapp-data' : 'monapp'),
      'Le modèle doit fournir un seul exemplaire de chaque ressource MonApp.');
  }
  requireShape(new Set(resources.items.map(item => item.metadata.namespace)).size === 1,
    'Toutes les ressources doivent viser le même projet.');
  const database = byKind.get('PersistentVolumeClaim').spec;
  requireShape(database?.accessModes?.length === 1 && database.accessModes[0] === 'ReadWriteOnce'
    && database.volumeMode === 'Filesystem', 'Volume de fichiers ReadWriteOnce requis.');
  const service = byKind.get('Service').spec;
  const monappSelector = selector => selector?.['app.kubernetes.io/name'] === 'monapp' && Object.keys(selector).length === 1;
  requireShape(service?.type === 'ClusterIP' && service.clusterIP !== 'None' && monappSelector(service.selector)
    && !service.externalName && !service.externalIPs?.length
    && hasOnePort(service.ports, port => port?.name === 'http' && port.port === 4173 && port.targetPort === 'http'
      && port.protocol === 'TCP' && port.nodePort === undefined), 'Service HTTP interne du modèle requis.');
  const route = byKind.get('Route').spec;
  requireShape(route?.to?.kind === 'Service' && route.to.name === 'monapp' && !route.alternateBackends?.length
    && route.port?.targetPort === 'http' && route.tls?.termination === 'edge'
    && route.tls.insecureEdgeTerminationPolicy === 'Redirect' && typeof route.host === 'string'
    && secretName.test(route.host), 'Route HTTPS canonique du modèle requise.');
  const deployment = byKind.get('Deployment').spec;
  const pod = deployment?.template?.spec;
  requireShape(deployment?.replicas === 1 && deployment.strategy?.type === 'Recreate'
    && monappSelector(deployment.selector?.matchLabels) && !deployment.selector?.matchExpressions?.length
    && deployment.template?.metadata?.labels?.['app.kubernetes.io/name'] === 'monapp'
    && Array.isArray(pod?.containers) && pod.containers.length === 1
    && !pod.initContainers?.length && !pod.ephemeralContainers?.length && !pod.hostAliases?.length
    && pod.automountServiceAccountToken === false && pod.enableServiceLinks === false
    && !pod.hostNetwork && !pod.hostPID && !pod.hostIPC && !pod.shareProcessNamespace
    && (pod.restartPolicy === undefined || pod.restartPolicy === 'Always'), 'Pod de base MonApp isolé et à une seule réplique requis.');
  const app = pod.containers[0];
  const podSecurity = pod.securityContext;
  const appSecurity = app?.securityContext;
  requireShape(app?.name === 'monapp' && typeof app.image === 'string' && imageRef.test(app.image)
    && !app.command && !app.args && !app.envFrom?.length && !app.volumeDevices?.length
    && hasOnePort(app.ports, port => port?.name === 'http' && port.containerPort === 4173 && port.protocol === 'TCP'
      && port.hostPort === undefined && port.hostIP === undefined)
    && podSecurity?.runAsNonRoot === true && podSecurity.seccompProfile?.type === 'RuntimeDefault'
    && appSecurity?.allowPrivilegeEscalation === false && appSecurity.readOnlyRootFilesystem === true
    && !appSecurity.privileged && appSecurity.capabilities?.drop?.length === 1 && appSecurity.capabilities.drop[0] === 'ALL'
    && !appSecurity.capabilities.add?.length && appSecurity.seLinuxOptions === undefined
    && !Object.hasOwn(appSecurity, 'runAsUser') && !Object.hasOwn(appSecurity, 'runAsGroup'),
    'Conteneur MonApp épinglé et protections du modèle requises.');
  const visitorLinks = Array.isArray(app.env) && app.env.find(entry => entry?.name === 'MONAPP_VISITOR_LINKS');
  const visitorContribution = Array.isArray(app.env) && app.env.find(entry => entry?.name === 'MONAPP_VISITOR_CONTRIBUTION');
  const visitorStyles = Array.isArray(app.env) && app.env.find(entry => entry?.name === 'MONAPP_VISITOR_HISTORY_V13_STYLES');
  const mindMapStyles = Array.isArray(app.env) && app.env.find(entry => entry?.name === 'MONAPP_MIND_MAP_BRANCH_STYLES');
  const expectedEnv = {
    ...baseEnv, MONAPP_PUBLIC_ORIGIN: 'https://' + route.host, MONAPP_TRUSTED_PROXY_IPS: undefined,
    ...(visitorLinks && { MONAPP_VISITOR_LINKS: undefined }),
    ...(visitorContribution && { MONAPP_VISITOR_CONTRIBUTION: undefined }),
    ...(visitorStyles && { MONAPP_VISITOR_HISTORY_V13_STYLES: undefined }),
    ...(mindMapStyles && { MONAPP_MIND_MAP_BRANCH_STYLES: undefined }),
  };
  requireShape(Array.isArray(app.env) && app.env.length === Object.keys(expectedEnv).length
    && (!visitorLinks || ['0', '1'].includes(visitorLinks.value))
    && (!visitorContribution || ['0', '1'].includes(visitorContribution.value))
    && (!visitorStyles || ['0', '1'].includes(visitorStyles.value))
    && (!mindMapStyles || ['0', '1'].includes(mindMapStyles.value))
    && new Set(app.env.map(entry => entry?.name)).size === app.env.length
    && app.env.every(entry => entry && Object.hasOwn(expectedEnv, entry.name) && typeof entry.value === 'string'
      && entry.valueFrom === undefined && (expectedEnv[entry.name] === undefined || entry.value === expectedEnv[entry.name])),
    'Configuration MonApp de base requise sans variables d’appel existantes.');
  requireShape(visitorContribution?.value !== '1' || visitorLinks?.value === '1',
    'MONAPP_VISITOR_CONTRIBUTION=1 exige MONAPP_VISITOR_LINKS=1.');
  requireShape(Array.isArray(pod.volumes) && pod.volumes.length === 2
    && pod.volumes.some(volume => volume?.name === 'data' && volume.persistentVolumeClaim?.claimName === 'monapp-data')
    && pod.volumes.some(volume => volume?.name === 'tmp' && volume.emptyDir)
    && Array.isArray(app.volumeMounts) && app.volumeMounts.length === 2
    && app.volumeMounts.every(mount => mount && !mount.subPath && !mount.subPathExpr && !mount.mountPropagation)
    && app.volumeMounts.some(mount => mount?.name === 'data' && mount.mountPath === '/var/lib/monapp' && !mount.readOnly)
    && app.volumeMounts.some(mount => mount?.name === 'tmp' && mount.mountPath === '/tmp' && !mount.readOnly),
    'Montages de données et de répertoire temporaire du modèle requis.');
  return { pod, app };
}

export function renderGroupCalls(resources, {
  relayImage, appSecret, relaySecret, appUid, appGid, relayUid, sharedGid, userNamespace = false, relayRecovery = false,
} = {}) {
  requireShape(typeof relayImage === 'string' && imageRef.test(relayImage), 'La référence Linux amd64 du relais doit être épinglée à un digest.');
  requireShape(typeof relayRecovery === 'boolean', 'Le mode de reprise du relais doit être un booléen.');
  if (relayRecovery) {
    requireShape(appSecret === undefined, 'Le mode de reprise du relais exclut --app-secret.');
    requireShape(typeof relaySecret === 'string' && secretName.test(relaySecret), 'Un nom --relay-secret valide est requis.');
  } else {
    requireShape(typeof appSecret === 'string' && typeof relaySecret === 'string' && secretName.test(appSecret)
      && secretName.test(relaySecret) && appSecret !== relaySecret, 'Deux noms de Secrets distincts sont requis.');
  }
  const validId = value => Number.isSafeInteger(value) && value > 0 && value <= (userNamespace ? 65_535 : 2_147_483_647);
  requireShape(typeof userNamespace === 'boolean' && [appUid, appGid, relayUid, sharedGid].every(validId)
    && appUid !== relayUid && appGid !== sharedGid, 'Deux UID et deux GID distincts non privilégiés sont requis.');
  const rendered = structuredClone(resources);
  const { pod, app } = validateBase(rendered);
  requireShape((pod.securityContext.fsGroup === undefined || pod.securityContext.fsGroup === sharedGid)
    && pod.securityContext.runAsUser === undefined && pod.securityContext.runAsGroup === undefined
    && !pod.securityContext.supplementalGroups?.length && pod.securityContext.seLinuxOptions === undefined
    && (pod.hostUsers === undefined || pod.hostUsers === !userNamespace)
    && (pod.nodeSelector?.['kubernetes.io/os'] === undefined || pod.nodeSelector['kubernetes.io/os'] === 'linux')
    && (pod.nodeSelector?.['kubernetes.io/arch'] === undefined || pod.nodeSelector['kubernetes.io/arch'] === 'amd64'),
    'Identités ou plateforme du Pod incompatibles avec ce montage.');
  pod.nodeSelector = { ...pod.nodeSelector, 'kubernetes.io/os': 'linux', 'kubernetes.io/arch': 'amd64' };
  pod.hostAliases = [{ ip: '127.0.0.1', hostnames: ['media'] }];
  if (userNamespace) pod.hostUsers = false;
  pod.securityContext.fsGroup = sharedGid;
  const security = (uid, gid) => ({
    ...app.securityContext, runAsNonRoot: true, runAsUser: uid, runAsGroup: gid,
    seccompProfile: { type: 'RuntimeDefault' },
  });
  const credentialsVolume = 'call-relay-credentials';
  const credentialsMount = { name: credentialsVolume, mountPath: appSecrets, subPath: 'credentials' };
  const appMounts = [
    { name: 'call-socket', mountPath: socket, subPath: 'endpoint', readOnly: true },
    relayRecovery ? { ...credentialsMount, readOnly: true } : { name: 'call-app-secrets', mountPath: appSecrets, readOnly: true },
  ];
  const initCommand = code => ({ command: ['/usr/local/bin/node'], args: ['--input-type=module', '-e', code] });
  const recoveryOptions = relayRecovery ? '{ relayRecovery: true }' : '';
  const prepareArguments = relayConfigForPod.toString() + (relayRecovery ? ', ' + recoveryOptions : '');
  pod.initContainers = [
    {
      name: 'call-socket-init', image: app.image, imagePullPolicy: 'IfNotPresent',
      securityContext: security(relayUid, sharedGid),
      ...initCommand('await (' + initializeCallSocket.toString() + ')(' + prepareArguments + ')'),
      volumeMounts: [
        { name: 'call-socket', mountPath: '/socket-volume' },
        { name: 'call-relay-secret', mountPath: '/relay-config-source', readOnly: true },
        { name: 'call-relay-prepared', mountPath: '/relay-config-ready' },
        ...(relayRecovery ? [{ name: credentialsVolume, mountPath: '/relay-credentials-volume' }] : []),
      ],
    },
    {
      name: 'call-relay', image: relayImage, imagePullPolicy: 'IfNotPresent', restartPolicy: 'Always',
      securityContext: security(relayUid, sharedGid),
      ...(relayRecovery ? { env: [
        { name: 'MONAPP_RELAY_RECOVERY', value: '1' },
        { name: 'MONAPP_RELAY_STANDBY_ON_STALE_VOLUME', value: '1' },
      ] } : {}),
      volumeMounts: [
        { name: 'call-socket', mountPath: socket, subPath: 'endpoint' },
        { name: 'call-relay-prepared', mountPath: '/run/livekit.yaml', subPath: 'livekit.yaml', readOnly: true },
        { name: 'call-relay-tmp', mountPath: '/tmp' },
        ...(relayRecovery ? [credentialsMount] : []),
      ],
    },
    {
      name: 'call-wait', image: app.image, imagePullPolicy: 'IfNotPresent', workingDir: '/opt/monapp',
      securityContext: security(appUid, appGid), ...initCommand('await (' + waitForCallRelay.toString() + ')(' + recoveryOptions + ')'),
      volumeMounts: structuredClone(appMounts),
    },
  ];
  app.securityContext = security(appUid, appGid);
  app.env.push({ name: 'MONAPP_BOARD_CALLS', value: '1' }, { name: 'MONAPP_BOARD_GROUP_CALLS', value: '1' });
  app.volumeMounts.push(...appMounts);
  const secretVolume = (name, secret, keys) => ({
    name, secret: { secretName: secret, optional: true, defaultMode: 0o440, items: keys.map(key => ({ key, path: key })) },
  });
  pod.volumes.push(
    { name: 'call-socket', emptyDir: {} },
    relayRecovery ? { name: credentialsVolume, emptyDir: { medium: 'Memory', sizeLimit: '1Mi' } }
      : secretVolume('call-app-secrets', appSecret, ['api-key', 'api-secret']),
    secretVolume('call-relay-secret', relaySecret, ['livekit.yaml']),
    { name: 'call-relay-prepared', emptyDir: { medium: 'Memory', sizeLimit: '1Mi' } },
    { name: 'call-relay-tmp', emptyDir: relayRecovery ? { medium: 'Memory', sizeLimit: '64Mi' } : { sizeLimit: '64Mi' } },
  );
  return rendered;
}

async function main() {
  const flags = {
    'relay-image': { type: 'string' }, 'app-secret': { type: 'string' }, 'relay-secret': { type: 'string' },
    'app-uid': { type: 'string' }, 'app-gid': { type: 'string' }, 'relay-uid': { type: 'string' }, 'shared-gid': { type: 'string' },
    'user-namespace': { type: 'boolean' }, 'relay-recovery': { type: 'boolean' },
  };
  const { values, tokens } = parseArgs({ options: flags, tokens: true });
  requireShape(new Set(tokens.map(token => token.name)).size === tokens.length, 'Les options du rendu doivent être uniques.');
  const numeric = key => /^[1-9][0-9]*$/u.test(values[key] ?? '') ? Number(values[key]) : NaN;
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    requireShape(length <= 256 * 1024, 'Le manifeste d’entrée est trop volumineux.');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/u, '');
  const rendered = renderGroupCalls(JSON.parse(text), {
    relayImage: values['relay-image'], appSecret: values['app-secret'], relaySecret: values['relay-secret'],
    appUid: numeric('app-uid'), appGid: numeric('app-gid'), relayUid: numeric('relay-uid'), sharedGid: numeric('shared-gid'),
    userNamespace: values['user-namespace'] === true, relayRecovery: values['relay-recovery'] === true,
  });
  process.stdout.write(JSON.stringify(rendered, null, 2) + '\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    const message = error instanceof InvalidRender ? error.message : error instanceof SyntaxError ? 'Entrée JSON invalide.' : 'Options ou manifeste invalides.';
    console.error('Rendu OpenShift refusé. ' + message);
    process.exitCode = 1;
  });
}
