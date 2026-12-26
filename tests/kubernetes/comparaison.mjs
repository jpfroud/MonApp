import { readFileSync } from 'node:fs';
import { install } from './rendu.mjs';

const image = { canevif: ['registre.example.test/canevif/canevif', 'a'] };
const block = { target: { kind: 'PersistentVolumeClaim' }, patch: [{ op: 'add', path: '/spec/storageClassName', value: 'bloc' }] };
const base = { images: image, patches: [block], components: ['adresse'] };
const calls = { ...image, 'canevif-relais': ['registre.example.test/canevif/relais', 'c'] };

/** Chaque mode que les anciens rendus savaient produire, et l’installation Kustomize qui le remplace. */
export const modes = {
  openshift: base,
  sso: { ...base, components: ['sso', 'adresse'], settings: { CANEVIF_OIDC_ISSUER: 'https://idp.example.test/realms/canevif', CANEVIF_OIDC_CLIENT_ID: 'canevif' } },
  ia: { ...base, components: ['ia', 'ia-autorite', 'sortie-fermee', 'adresse'],
    settings: { CANEVIF_AI_BASE_URL: 'https://llm.example.test/v1', CANEVIF_AI_MODEL: 'modele' },
    patches: [block, { target: { kind: 'NetworkPolicy', name: 'canevif-egress' },
      patch: [{ op: 'add', path: '/spec/egress/-', value: { to: [{ ipBlock: { cidr: '10.0.0.8/32' } }], ports: [{ protocol: 'TCP', port: 443 }] } }] }] },
  appels: { ...base, images: calls, components: ['appels', 'adresse'] },
  'appels-reprise': { ...base, images: calls, components: ['appels-reprise', 'adresse'] },
  'base-fournie': { ...base, components: ['base-fournie', 'adresse'],
    patches: [block, { target: { kind: 'Deployment', name: 'canevif' }, patch: [
      { op: 'replace', path: '/spec/template/spec/initContainers/0/env/0/value', value: 'postgres://canevif_proprietaire@pg.example.test:5432/canevif?passwordFile=/run/secrets/canevif-schema/owner-password&ca=/run/config/canevif-postgres/ca.crt' },
      { op: 'replace', path: '/spec/template/spec/containers/0/env/0/value', value: 'postgres://canevif@pg.example.test:5432/canevif?passwordFile=/run/secrets/canevif-postgres/service-password&ca=/run/config/canevif-postgres/ca.crt&files=/var/lib/canevif' },
    ] }] },
  'plusieurs-pods': { ...base, from: 'overlays/openshift-plusieurs-pods', components: ['version-precedente', 'adresse'],
    images: { ...image, 'canevif-precedent': ['registre.example.test/canevif/canevif', 'b'] } },
  kubernetes: { ...base, from: 'base', components: ['ingress', 'adresse'], settings: { CANEVIF_PUBLIC_ORIGIN: 'https://canevif.example.test', CANEVIF_VISITOR_LINKS: '1', CANEVIF_VISITOR_CONTRIBUTION: '1' } },
};

const old = mode => { const list = JSON.parse(readFileSync(new URL(`avant/${mode}.json`, import.meta.url), 'utf8')); return list.items ?? list.objects; };

/** Un objet à plat, ses listes nommées par leurs éléments : l’ordre des clés ne compte pas, celui des conteneurs d’initialisation si. */
function flatten(value, path, out) {
  if (Array.isArray(value)) {
    const named = value.length > 0 && value.every(item => item?.name);
    if (named && path.endsWith('initContainers')) out[`${path}#ordre`] = value.map(item => item.name).join(' ');
    if (named || path.endsWith('volumeMounts')) for (const item of value) flatten(item, `${path}[${item.mountPath ?? item.name}]`, out);
    else if (value.length > 0 && typeof value[0] === 'object') value.forEach((item, index) => flatten(item, `${path}[${index}]`, out));
    else out[path] = value;
  } else if (value && typeof value === 'object') {
    if (Object.keys(value).length === 0) out[path] = value;
    for (const [key, item] of Object.entries(value)) flatten(item, `${path}.${key}`, out);
  } else out[path] = value;
  return out;
}

function flat(objects) {
  const settings = objects.find(object => object.kind === 'ConfigMap' && /^canevif-[2456789bcdfghkmt]{10}$/u.test(object.metadata.name))?.data ?? {};
  const out = {};
  for (const object of structuredClone(objects)) {
    const name = object.metadata.name.replace(/-[2456789bcdfghkmt]{10}$/u, '');
    if (object.kind === 'ConfigMap' && name === 'canevif') continue;
    object.metadata.name = name;
    const pod = (object.spec?.jobTemplate?.spec ?? object.spec)?.template?.spec;
    for (const container of pod?.containers ?? []) {
      if (!container.envFrom) continue;
      delete container.envFrom;
      container.env = [...Object.entries(settings).map(([key, value]) => ({ name: key, value })), ...container.env];
    }
    for (const volume of pod?.volumes ?? []) if (volume.configMap) volume.configMap.name = volume.configMap.name.replace(/-[2456789bcdfghkmt]{10}$/u, '');
    flatten(object, `${object.kind}/${name}`, out);
  }
  return out;
}

export function compare(mode) {
  const before = flat(old(mode)), after = flat(install(modes[mode]));
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()
    .filter(path => JSON.stringify(before[path]) !== JSON.stringify(after[path])).map(path => [path, before[path], after[path]]);
}
