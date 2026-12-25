/**
 * PAS ENCORE. Rendu à plusieurs pods, après render-postgres.mjs : tout est prêt sauf Canevif lui-même, qui refuse encore de démarrer à deux sur une
 * base (étapes D3 à D6 du lot 44). D’où --pas-encore, à écrire en toutes lettres : rien ici ne sert un vrai service aujourd’hui.
 * Guide : docs/operations/plusieurs-pods.md.
 */
import { createHash } from 'node:crypto';
import { clusterNames, command, deploymentOf, dnsName, InvalidRender, named, pinnedImage, podsOf, readList, requireList, requireShape } from './rendering.mjs';

/** Port des pods entre eux : ni dans le Service, ni dans la Route. */
export const podPort = 4174;
/** Postes d’un pod : écrits dans le rendu, pour que le compte des connexions tienne. */
const desks = 4;
/** Connexions d’un pod à PostgreSQL, au plus. Un essai relève les modules qui en ouvrent. */
export const podConnections = { service: 1, postes: desks, versions: 1, classification: 3, quiz: 2, canal: 1, limites: 4 };
const connectionsPerPod = Object.values(podConnections).reduce((sum, each) => sum + each);
/** Gardées pour la sauvegarde, l’étape de schéma et l’exploitation. */
const connectionsKept = 10;
/** Pods en plus pendant une mise à jour : un neuf, deux anciens qui finissent, un neuf abandonné par un retour arrière, un retiré par un nœud qu’on vide. */
const podsPassing = 5;
/** Bail des tableaux (server/pods.mjs) : pods en même temps, ceux qui passent compris. */
const podsTogether = 16;
const keysPath = '/run/canevif-cles';
const previousPath = '/run/canevif-avant';
const schemaName = 'monapp-schema';
const hardened = { privileged: false, allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] } };
/** Une minute au plus, puis le Job échoue et recommence. */
const waitForDatabase = `const { hostname: host, port } = new URL(process.env.MONAPP_POSTGRES_OWNER);
const until = Date.now() + 60000;
(function reach() {
  const socket = require('node:net').connect({ host, port: port || 5432, timeout: 2000 }, () => process.exit(0));
  const again = () => { socket.destroy(); if (Date.now() > until) process.exit(1); setTimeout(reach, 1000); };
  socket.once('error', again).once('timeout', again);
})();`;
const count = (value, name) => {
  requireShape(/^[1-9]\d?$/u.test(String(value)), `--${name} attend un nombre entre 1 et 99.`);
  return Number(value);
};

export function renderPods(resources, { notYet, keysSecret, previousImage, min = 2, max = 10, connections = 250 } = {}) {
  requireShape(notYet === true, 'Canevif ne sert pas encore une base à plusieurs pods : les pods refusent de démarrer. Pour préparer ou éprouver ces descripteurs, ajoutez --pas-encore.');
  const rendered = requireList(resources);
  const { deployment, pod, app } = deploymentOf(rendered);
  const { spec } = deployment;
  requireShape(!app.env.some(({ name }) => name === 'MONAPP_POD_PORT'), 'Plusieurs pods sont déjà rendus dans ce manifeste.');
  const [least, most] = [count(min, 'min'), count(max, 'max')];
  requireShape(least >= 2 && most >= least, 'Il faut au moins deux pods, et --max au moins égal à --min.');
  requireShape(/^[1-9]\d{1,3}$/u.test(String(connections)), '--connections attend un nombre entre 10 et 9999 : le max_connections de PostgreSQL.');
  requireShape(most <= podsTogether - podsPassing, `${podsTogether - podsPassing} pods au plus : ${podsTogether} tournent ensemble pendant une mise à jour.`);
  const allowed = Math.floor((Number(connections) - connectionsKept) / connectionsPerPod) - podsPassing;
  requireShape(most <= allowed, `PostgreSQL accepte ${connections} connexions : ${Math.max(allowed, 0)} pods au plus. Augmenter --connections, et max_connections si la base est fournie.`);
  requireShape(typeof keysSecret === 'string' && dnsName.test(keysSecret), 'Indiquez --keys-secret : le Secret des clés communes aux pods (current).');
  requireShape(!pod.volumes.some(({ secret }) => secret?.secretName === keysSecret), 'Le Secret des clés communes doit être distinct des autres.');
  requireShape(previousImage === undefined || pinnedImage.test(previousImage) && previousImage !== app.image, 'L’image précédente doit être figée par son empreinte, et différer de la nouvelle.');
  requireShape(!app.env.some(({ name }) => name === 'MONAPP_BOARD_GROUP_CALLS'), 'Les appels de groupe vivent dans un seul pod jusqu’à l’étape D6.');
  const address = app.env.find(({ name }) => name === 'MONAPP_DB');
  const schema = pod.initContainers?.find(({ name }) => name === 'schema');
  requireShape(schema && address?.value.startsWith('postgres://'), 'Appliquez d’abord render-postgres.mjs.');

  // Le mot de passe du propriétaire du schéma quitte le pod de Canevif : restent le Job et la sauvegarde de nuit.
  const ownerPassword = pod.volumes.find(({ name }) => name === 'canevif-schema');
  // Rien ne se partage par un volume : la clé des liens visiteurs vient du Secret, et chaque pod garde sa copie des anciens fichiers.
  address.value = address.value.replace(/&files=[^&]*/u, '');
  pod.volumes = pod.volumes.filter(({ name }) => !['data', 'canevif-schema'].includes(name));
  app.volumeMounts = app.volumeMounts.filter(({ name }) => name !== 'data');
  rendered.items = rendered.items.filter(({ kind, metadata }) => !(kind === 'PersistentVolumeClaim' && metadata.name === 'monapp-data'));
  pod.volumes.push({ name: 'canevif-cles', secret: { secretName: keysSecret, optional: false, defaultMode: 0o440 } });
  app.volumeMounts.push({ name: 'canevif-cles', mountPath: keysPath, readOnly: true });
  app.env.push({ name: 'MONAPP_KEYS', value: keysPath },
    { name: 'MONAPP_POD_NAME', valueFrom: { fieldRef: { fieldPath: 'metadata.name' } } },
    { name: 'MONAPP_POD_IP', valueFrom: { fieldRef: { fieldPath: 'status.podIP' } } },
    { name: 'MONAPP_POD_PORT', value: String(podPort) });
  requireShape(!app.env.some(({ name }) => name === 'MONAPP_BOARD_DESKS'), 'MONAPP_BOARD_DESKS est fixé par ce rendu : le compte des connexions en dépend.');
  app.env.push({ name: 'MONAPP_BOARD_DESKS', value: String(desks) });
  app.ports.push({ name: 'pods', containerPort: podPort, protocol: 'TCP' });

  pod.initContainers = pod.initContainers.filter(container => container !== schema);
  if (previousImage) {
    pod.volumes.push({ name: 'version-precedente', emptyDir: { sizeLimit: '128Mi' } });
    pod.initContainers.push({
      name: 'version-precedente', image: previousImage, imagePullPolicy: 'IfNotPresent',
      command: ['node', '-e', `require('node:fs').cpSync('dist/assets', '${previousPath}/assets', { recursive: true })`],
      securityContext: hardened, resources: { requests: { cpu: '50m', memory: '64Mi' }, limits: { cpu: '500m', memory: '256Mi' } },
      volumeMounts: [{ name: 'version-precedente', mountPath: previousPath }],
    });
    app.volumeMounts.push({ name: 'version-precedente', mountPath: previousPath, readOnly: true });
    app.env.push({ name: 'MONAPP_PREVIOUS_STATIC', value: previousPath });
  }
  if (!pod.initContainers.length) delete pod.initContainers;

  delete spec.replicas; // Le nombre de pods appartient à l’autoscaler : l’écrire ici le remettrait à cette valeur à chaque application.
  spec.strategy = { type: 'RollingUpdate', rollingUpdate: { maxUnavailable: 0, maxSurge: 1 } };
  spec.minReadySeconds = 31; // Deux attentes dépassent le délai de grâce de 60 s : jamais trois anciens pods qui finissent ensemble.
  spec.progressDeadlineSeconds = 900;
  spec.template.metadata.annotations = { ...spec.template.metadata.annotations, 'canevif/plusieurs-pods': 'pas-encore' };
  // 10 s pour que la Route et le Service cessent d’envoyer ici, puis 28 s d’arrêt propre (server/index.mjs), et de la marge.
  pod.terminationGracePeriodSeconds = 60;
  app.lifecycle = { preStop: { exec: { command: ['node', '-e', 'setTimeout(() => {}, 10000)'] } } };
  app.resources.requests = { cpu: '500m', memory: '1Gi' }; // 0,53 cœur et 384 Mio mesurés à 750 personnes, 900 Mio en relisant de grands tableaux.
  // Préférés, pas exigés : sur un petit cluster, deux pods sur un nœud valent mieux qu’une mise à jour bloquée. Chaque version se répartit à part.
  pod.topologySpreadConstraints = ['kubernetes.io/hostname', 'topology.kubernetes.io/zone'].map(topologyKey => ({
    maxSkew: 1, topologyKey, whenUnsatisfiable: 'ScheduleAnyway', nodeTaintsPolicy: 'Honor', labelSelector: { matchLabels: named('monapp') }, matchLabelKeys: ['pod-template-hash'],
  }));

  const { namespace } = deployment.metadata;
  const item = (apiVersion, kind, name, body, label = 'monapp') => ({ apiVersion, kind, metadata: { name, ...(namespace && { namespace }), labels: named(label) }, spec: body });
  const own = rendered.items.find(({ kind, metadata }) => kind === 'NetworkPolicy' && metadata.name === 'monapp-postgres');
  const work = {
    backoffLimit: 4, activeDeadlineSeconds: 1800, ttlSecondsAfterFinished: 604_800,
    template: { metadata: { labels: named(schemaName) }, spec: {
      automountServiceAccountToken: false, enableServiceLinks: false, restartPolicy: 'Never', securityContext: pod.securityContext,
      // La règle réseau n’admet un pod neuf qu’après quelques secondes, et chaque nouvel essai du Job est un pod neuf.
      initContainers: [{ name: 'attente', image: app.image, imagePullPolicy: 'IfNotPresent', command: ['node', '-e', waitForDatabase], securityContext: hardened,
        env: schema.env.filter(({ name }) => ['CANEVIF_PROJET', 'MONAPP_POSTGRES_OWNER'].includes(name)),
        resources: { requests: { cpu: '50m', memory: '64Mi' }, limits: { cpu: '500m', memory: '128Mi' } } }],
      containers: [schema],
      volumes: [ownerPassword, pod.volumes.find(({ name }) => name === 'canevif-postgres-ca')],
    } },
  };
  // Un Job ne se modifie pas : un nom par contenu. Le rejouer ne change rien.
  const job = item('batch/v1', 'Job', `${schemaName}-${createHash('sha256').update(JSON.stringify(work)).digest('hex').slice(0, 12)}`, work, schemaName);
  if (own) {
    const database = rendered.items.find(({ kind, metadata }) => kind === 'StatefulSet' && metadata.name === 'monapp-postgres');
    (database.spec.template.spec.containers[0].env ??= []).push({ name: 'POSTGRESQL_MAX_CONNECTIONS', value: String(connections) });
    own.spec.ingress[0].from.push(podsOf(schemaName));
    rendered.items.push(item('networking.k8s.io/v1', 'NetworkPolicy', schemaName, { ...podsOf(schemaName), policyTypes: ['Ingress', 'Egress'], ingress: [],
      egress: [clusterNames, { to: [podsOf('monapp-postgres')], ports: [{ protocol: 'TCP', port: 5432 }] }] }, schemaName));
  }
  // Le port public reste ouvert à qui l’atteint aujourd’hui ; celui des pods, à eux seuls. Tout autre port se ferme.
  rendered.items.push(item('networking.k8s.io/v1', 'NetworkPolicy', 'monapp-pods', { ...podsOf('monapp'), policyTypes: ['Ingress'], ingress: [
    { ports: [{ protocol: 'TCP', port: 4173 }] },
    { from: [podsOf('monapp')], ports: [{ protocol: 'TCP', port: podPort }] }] }));
  const closed = rendered.items.filter(({ kind, metadata, spec: policy }) => kind === 'NetworkPolicy' && policy.policyTypes?.includes('Egress')
    && policy.podSelector?.matchLabels?.['app.kubernetes.io/name'] === 'monapp' && metadata.name !== 'monapp-pods');
  for (const { spec: policy } of closed) policy.egress.push({ to: [podsOf('monapp')], ports: [{ protocol: 'TCP', port: podPort }] });

  rendered.items.push(
    item('policy/v1', 'PodDisruptionBudget', 'monapp', { maxUnavailable: 1, unhealthyPodEvictionPolicy: 'AlwaysAllow', selector: { matchLabels: named('monapp') } }),
    item('autoscaling/v2', 'HorizontalPodAutoscaler', 'monapp', {
      scaleTargetRef: { apiVersion: 'apps/v1', kind: 'Deployment', name: 'monapp' }, minReplicas: least, maxReplicas: most,
      // Une valeur, pas une part : un pod débordé attend sa base et plafonne vers 0,6 cœur. Au-dessus, ce seuil ne se déclencherait jamais.
      // Mesures et recalage : docs/operations/plusieurs-pods.md. Pas la mémoire : Node la garde, et aucun pod ne se retirerait.
      metrics: [{ type: 'Resource', resource: { name: 'cpu', target: { type: 'AverageValue', averageValue: '400m' } } }],
      behavior: {
        scaleUp: { stabilizationWindowSeconds: 60, policies: [{ type: 'Pods', value: 2, periodSeconds: 60 }] },
        // Retirer un pod déplace ses tableaux : un seul à la fois, et après un quart d’heure calme.
        scaleDown: { stabilizationWindowSeconds: 900, policies: [{ type: 'Pods', value: 1, periodSeconds: 300 }] },
      },
    }),
    job);
  return rendered;
}

/** Ce qui s’applique avant la mise à jour, et le reste. `oc apply` n’attend pas la fin d’un Job. */
export function part(rendered, wanted) {
  if (wanted === undefined) return rendered;
  if (!['schema', 'service'].includes(wanted)) throw new InvalidRender('--part attend schema ou service.');
  const before = ({ kind, metadata }) => kind === 'Job' || metadata.name.startsWith('monapp-postgres') || metadata.name === schemaName;
  return { ...rendered, items: rendered.items.filter(resource => before(resource) === (wanted === 'schema')) };
}

command(import.meta.url, { 'pas-encore': { type: 'boolean' }, 'keys-secret': { type: 'string' }, 'previous-image': { type: 'string' },
  min: { type: 'string' }, max: { type: 'string' }, connections: { type: 'string' }, part: { type: 'string' } }, async values =>
  part(renderPods(await readList(), { notYet: values['pas-encore'], keysSecret: values['keys-secret'], previousImage: values['previous-image'],
    min: values.min, max: values.max, connections: values.connections }), values.part));
