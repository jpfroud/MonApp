/**
 * Tout dernier rendu, pour un Kubernetes sans OpenShift. La Route devient un Ingress, chaque pod reçoit l’identité que le projet OpenShift attribue,
 * et le certificat de la base, que personne ne fabrique plus, doit exister d’avance. Guide : docs/operations/plusieurs-pods.md.
 */
import { command, dnsName, named, readList, requireList, requireShape } from './rendering.mjs';

/** Comptes des deux images : ceux de leur Dockerfile et de compose.yaml. */
const application = { runAsUser: 1000, runAsGroup: 0, fsGroup: 1000 };
const database = { runAsUser: 26, runAsGroup: 0, fsGroup: 26 };
const openshift = /^(?:service\.beta\.openshift\.io|haproxy\.router\.openshift\.io)\//u;

const podOf = ({ kind, spec }) => kind === 'CronJob' ? spec.jobTemplate.spec.template : ['Deployment', 'StatefulSet', 'Job'].includes(kind) ? spec.template : undefined;

export function renderKubernetes(resources, { ingressClass, tlsSecret, annotations = {}, keepsPages } = {}) {
  const rendered = requireList(resources);
  const routes = rendered.items.filter(({ kind }) => kind === 'Route');
  // Aucune dans la part « schema » de render-pods.mjs, qui s’applique avant le reste.
  requireShape(routes.length === 1 || !routes.length && !rendered.items.some(({ kind }) => kind === 'Deployment'), 'Le modèle doit fournir une seule Route.');
  requireShape(!routes.length || typeof ingressClass === 'string' && dnsName.test(ingressClass), 'Indiquez --ingress-class.');
  requireShape(!routes.length || typeof tlsSecret === 'string' && dnsName.test(tlsSecret), 'Indiquez --tls-secret : le Secret du certificat de l’adresse publique.');
  // La Route d’OpenShift pose ce cookie d’office ; aucun réglage d’Ingress ne vaut pour tous les contrôleurs.
  const several = rendered.items.some(({ kind, spec: body }) => kind === 'Deployment' && body.template.spec.containers[0].env.some(({ name }) => name === 'MONAPP_POD_PORT'));
  requireShape(!routes.length || !several || keepsPages === true,
    'À plusieurs pods, l’Ingress doit garder chaque navigateur sur le même pod par un cookie, sinon une page s’ouvre vide pendant une mise à jour. Le régler, puis ajouter --affinite-reglee.');
  // L’autorité du certificat était remplie par OpenShift : une ConfigMap vide empêcherait Canevif de joindre sa base.
  rendered.items = rendered.items.filter(({ kind, metadata: { annotations: own } }) => kind !== 'Route'
    && !(kind === 'ConfigMap' && own?.['service.beta.openshift.io/inject-cabundle']));
  for (const resource of rendered.items) {
    const kept = Object.entries(resource.metadata.annotations ?? {}).filter(([name]) => !openshift.test(name));
    if (kept.length) resource.metadata.annotations = Object.fromEntries(kept); else delete resource.metadata.annotations;
    const template = podOf(resource);
    if (template) {
      const own = template.metadata.labels['app.kubernetes.io/name'].startsWith('monapp-postgres') ? database : application;
      template.spec.securityContext = { ...own, ...template.spec.securityContext }; // Les appels de groupe ont déjà choisi leur groupe partagé.
    }
    if (resource.kind !== 'NetworkPolicy') continue;
    for (const { to = [] } of resource.spec.egress ?? []) for (const { namespaceSelector } of to) {
      if (namespaceSelector?.matchLabels?.['kubernetes.io/metadata.name'] === 'openshift-dns') namespaceSelector.matchLabels['kubernetes.io/metadata.name'] = 'kube-system';
    }
  }
  for (const { metadata, spec } of routes) rendered.items.push({ apiVersion: 'networking.k8s.io/v1', kind: 'Ingress',
    metadata: { name: 'monapp', ...(metadata.namespace && { namespace: metadata.namespace }), labels: named('monapp'), ...(Object.keys(annotations).length && { annotations }) },
    spec: { ingressClassName: ingressClass, tls: [{ hosts: [spec.host], secretName: tlsSecret }],
      rules: [{ host: spec.host, http: { paths: [{ path: '/', pathType: 'Prefix', backend: { service: { name: 'monapp', port: { name: 'http' } } } }] } }] } });
  return rendered;
}

command(import.meta.url, { 'ingress-class': { type: 'string' }, 'tls-secret': { type: 'string' }, annotation: { type: 'string', multiple: true, default: [] }, 'affinite-reglee': { type: 'boolean' } }, async values => {
  const entries = values.annotation.map(entry => /^([A-Za-z0-9./_-]+)=(.*)$/su.exec(entry)?.slice(1));
  requireShape(entries.every(Boolean), 'Une annotation s’écrit nom=valeur.');
  return renderKubernetes(await readList(), { ingressClass: values['ingress-class'], tlsSecret: values['tls-secret'], annotations: Object.fromEntries(entries), keepsPages: values['affinite-reglee'] });
});
