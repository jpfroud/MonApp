import { isIP } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { organizationSsoProfileFingerprint } from '../server/organization-sso-proof.mjs';
import { renderGroupCalls } from './render-group-calls.mjs';
import template from './monapp-template.json' with { type: 'json' };

const mountPath = '/run/secrets/canevif-oidc';
const volumeName = 'canevif-oidc';
const dnsName = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u;
const imageRef = /^(?=.{1,512}$)([a-z0-9][a-z0-9.-]*(?::[0-9]{1,5})?(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)+)@sha256:([a-f0-9]{64})$/u;
const podOf = items => items.find(item => item.kind === 'Deployment').spec.template.spec;

class InvalidRender extends Error {}

function requireShape(ok, message) {
  if (!ok) throw new InvalidRender(message);
}

function callOptions(pod) {
  const relay = pod.initContainers.find(container => container.name === 'call-relay');
  const app = pod.containers[0].securityContext;
  const secret = name => pod.volumes.find(volume => volume.name === name)?.secret?.secretName;
  return {
    relayImage: relay.image, relayUid: relay.securityContext.runAsUser, sharedGid: pod.securityContext.fsGroup,
    appUid: app.runAsUser, appGid: app.runAsGroup, userNamespace: pod.hostUsers === false,
    appSecret: secret('call-app-secrets'), relaySecret: secret('call-relay-secret'),
    relayRecovery: pod.volumes.some(volume => volume.name === 'call-relay-credentials'),
  };
}

// Compare against the shipped template and call renderer before granting access to the Secret.
function validateResources(resources, secretName) {
  const { items, metadata } = resources;
  const pod = podOf(items);
  const [app] = pod.containers;
  const host = items.find(item => item.kind === 'Route').spec.host;
  const claim = items.find(item => item.kind === 'PersistentVolumeClaim').spec;
  const image = typeof app.image === 'string' && imageRef.exec(app.image);
  const env = name => app.env.find(entry => entry.name === name)?.value;
  const params = {
    IMAGE_REPOSITORY: image?.[1], IMAGE_SHA256: image?.[2], ROUTE_HOST: host,
    STORAGE_CLASS: claim.storageClassName, DATA_SIZE: claim.resources.requests.storage,
    TRUSTED_PROXY_IPS: env('MONAPP_TRUSTED_PROXY_IPS'),
    MONAPP_VISITOR_LINKS: env('MONAPP_VISITOR_LINKS'), MONAPP_VISITOR_CONTRIBUTION: env('MONAPP_VISITOR_CONTRIBUTION'),
    MONAPP_VISITOR_HISTORY_V13_STYLES: env('MONAPP_VISITOR_HISTORY_V13_STYLES'),
    MONAPP_MIND_MAP_BRANCH_STYLES: env('MONAPP_MIND_MAP_BRANCH_STYLES'),
  };
  requireShape(Object.values(params).every(value => typeof value === 'string') && dnsName.test(host)
    && dnsName.test(params.STORAGE_CLASS) && params.DATA_SIZE.trim() && !params.DATA_SIZE.includes('$')
    && (!params.TRUSTED_PROXY_IPS || params.TRUSTED_PROXY_IPS.split(',').every(ip => !ip.includes('%') && isIP(ip.trim())))
    && ['0', '1'].includes(params.MONAPP_VISITOR_LINKS) && ['0', '1'].includes(params.MONAPP_VISITOR_CONTRIBUTION)
    && ['0', '1'].includes(params.MONAPP_VISITOR_HISTORY_V13_STYLES)
    && ['0', '1'].includes(params.MONAPP_MIND_MAP_BRANCH_STYLES)
    && (params.MONAPP_VISITOR_CONTRIBUTION !== '1' || params.MONAPP_VISITOR_LINKS === '1'),
    'Paramètres du modèle OpenShift invalides.');
  const objects = JSON.parse(JSON.stringify(template.objects), (_, value) => typeof value === 'string'
    ? value.replace(/\$\{([A-Z_0-9]+)\}/gu, (_, name) => params[name]) : value);
  const namespace = items[0].metadata.namespace;
  if (namespace !== undefined) {
    requireShape(typeof namespace === 'string' && dnsName.test(namespace), 'Projet OpenShift invalide.');
    for (const object of objects) object.metadata.namespace = namespace;
  }
  let expected = { apiVersion: 'v1', kind: 'List', items: objects };
  if (metadata !== undefined) expected.metadata = {};
  if (pod.initContainers) {
    const calls = callOptions(pod);
    requireShape(![calls.appSecret, calls.relaySecret].includes(secretName), 'Un Secret OIDC distinct des appels est requis.');
    expected = renderGroupCalls(expected, calls);
    // Function.toString() in the call renderer retains the source checkout's line endings.
    for (const [index, init] of podOf(expected.items).initContainers.entries()) {
      if (!init.args) continue;
      const newline = pod.initContainers[index].args[2].includes('\r\n') ? '\r\n' : '\n';
      init.args[2] = init.args[2].replace(/\r?\n/gu, newline);
    }
  }
  requireShape(isDeepStrictEqual(resources, expected),
    'Utiliser le modèle OpenShift de cette version, éventuellement rendu avec les appels, sans surcharge.');
  return { pod, app, publicOrigin: env('MONAPP_PUBLIC_ORIGIN') };
}

export function renderOidc(resources, { issuer, clientId, secretName, autoLogin = false, requireOrganizationSso = false, closeRegistration = false } = {}) {
  requireShape(typeof secretName === 'string' && dnsName.test(secretName), 'Un nom de Secret OIDC local est requis.');
  requireShape(typeof autoLogin === 'boolean', 'La connexion automatique doit être un booléen.');
  requireShape(typeof requireOrganizationSso === 'boolean', 'Le mode obligatoire doit être un booléen.');
  requireShape(typeof closeRegistration === 'boolean', 'La fermeture de l’inscription doit être un booléen.');
  const rendered = structuredClone(resources);
  const { pod, app, publicOrigin } = validateResources(rendered, secretName);
  requireShape(organizationSsoProfileFingerprint({ publicOrigin, issuer, clientId })
    && !new URL(issuer).pathname.includes('/.well-known/') && !/\$[($]/u.test(issuer) && !/\$[($]/u.test(clientId),
    'Origine HTTPS, émetteur OIDC ou identifiant client invalide.');
  pod.volumes.push({
    name: volumeName,
    secret: { secretName, optional: false, defaultMode: 0o440, items: [{ key: 'client-secret', path: 'client-secret' }] },
  });
  app.volumeMounts.push({ name: volumeName, mountPath, readOnly: true });
  app.env.push(
    { name: 'MONAPP_OIDC_ISSUER', value: issuer },
    { name: 'MONAPP_OIDC_CLIENT_ID', value: clientId },
    { name: 'MONAPP_OIDC_CLIENT_SECRET_FILE', value: mountPath + '/client-secret' },
    { name: 'MONAPP_OIDC_AUTO_LOGIN', value: autoLogin ? '1' : '0' },
  );
  if (closeRegistration) app.env.push({ name: 'MONAPP_PASSWORD_REGISTRATION', value: '0' });
  // The server checks the active registry and its profile against the mounted database on startup.
  if (requireOrganizationSso) app.env.push({ name: 'MONAPP_ORGANIZATION_SSO_RUNTIME', value: '1' });
  return rendered;
}

async function main() {
  const options = {
    issuer: { type: 'string' }, 'client-id': { type: 'string' }, 'secret-name': { type: 'string' },
    'auto-login': { type: 'boolean' }, 'require-organization-sso': { type: 'boolean' }, 'close-registration': { type: 'boolean' },
  };
  const { values, tokens } = parseArgs({ options, tokens: true });
  requireShape(new Set(tokens.map(token => token.name)).size === tokens.length, 'Les options doivent être uniques.');
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    requireShape(length <= 256 * 1024, 'Le manifeste d’entrée est trop volumineux.');
    chunks.push(chunk);
  }
  const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  const rendered = renderOidc(input, {
    issuer: values.issuer, clientId: values['client-id'], secretName: values['secret-name'],
    autoLogin: values['auto-login'], requireOrganizationSso: values['require-organization-sso'],
    closeRegistration: values['close-registration'],
  });
  process.stdout.write(JSON.stringify(rendered, null, 2) + '\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    const message = error instanceof InvalidRender ? error.message : 'Options ou manifeste invalides.';
    console.error('Rendu OpenShift refusé. ' + message);
    process.exitCode = 1;
  });
}
