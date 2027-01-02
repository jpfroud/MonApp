import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { join } from 'node:path';
import { forcedExit } from '../../server/index.mjs';
import { postgresLocation } from '../../server/postgres/location.mjs';
import { install, kubernetes, one, render } from './rendu.mjs';

const overlays = readdirSync(join(kubernetes, 'overlays'));
const every = Object.fromEntries([['base', 'base'], ['exemple', 'exemple'], ...overlays.map(name => [name, `overlays/${name}`])].map(([name, path]) => [name, render(join(kubernetes, path))]));
const several = Object.keys(every).filter(name => name.endsWith('plusieurs-pods'));
const single = Object.keys(every).filter(name => !several.includes(name));
const templates = objects => objects.map(({ kind, spec }) => kind === 'CronJob' ? spec.jobTemplate.spec.template : spec?.template).filter(template => template?.spec?.containers);
const podOf = objects => one(objects, 'Deployment', 'canevif').spec.template.spec;
const appOf = objects => podOf(objects).containers.find(({ name }) => name === 'canevif');
const setting = (container, name) => container.env.find(entry => entry.name === name)?.value;
const settings = objects => one(objects, 'ConfigMap', 'canevif').data;

test('par défaut, un seul pod, remplacé et jamais doublé, et trois sondes distinctes', () => {
  for (const name of single) {
    const { spec } = one(every[name], 'Deployment', 'canevif');
    // Un second Canevif refuse la base tant que le premier la sert : une mise à jour roulante attendrait sans fin.
    assert.deepEqual([spec.replicas, spec.strategy], [1, { type: 'Recreate' }], name);
    const app = appOf(every[name]);
    assert.deepEqual([app.startupProbe, app.readinessProbe, app.livenessProbe].map(({ httpGet }) => httpGet.path), ['/api/health', '/api/ready', '/api/health']);
    assert.ok(app.startupProbe.periodSeconds === 1 && app.startupProbe.failureThreshold >= 120, 'prêt vu dans la seconde, et deux minutes pour démarrer');
    assert.ok(app.livenessProbe.periodSeconds * app.livenessProbe.failureThreshold > 90, 'une base muette 90 s ne fait pas tuer le service');
    // Le Service oublie le pod après ces échecs ; le pod doit vivre un peu au-delà, et bien moins que son délai de grâce.
    const forgotten = app.readinessProbe.periodSeconds * app.readinessProbe.failureThreshold * 1000, departure = Number(setting(app, 'CANEVIF_DEPARTURE_MS'));
    assert.ok(departure >= forgotten + 1000 && departure < spec.template.spec.terminationGracePeriodSeconds * 1000 / 2, name);
    assert.equal(setting(app, 'CANEVIF_POD_PORT'), undefined);
    assert.deepEqual(every[name].filter(({ kind }) => ['HorizontalPodAutoscaler', 'PodDisruptionBudget'].includes(kind)), []);
  }
});

test('chaque pod tourne sans privilège, sur une image nommée, et seul le Job des clés a un jeton du cluster', () => {
  const options = install({ components: ['ia', 'ia-autorite', 'sso', 'appels-reprise', 'adresse'], images: { canevif: ['registre.example.test/canevif', 'a'], 'canevif-relais': ['registre.example.test/relais', 'b'] } });
  for (const [name, objects] of Object.entries({ ...every, options })) {
    for (const { metadata, spec } of templates(objects)) {
      const keys = metadata.labels['app.kubernetes.io/name'] === 'canevif-cles';
      assert.deepEqual([spec.automountServiceAccountToken, spec.securityContext.runAsNonRoot, spec.securityContext.seccompProfile.type], [keys, true, 'RuntimeDefault'], name);
      assert.ok(!spec.hostNetwork && !spec.hostPID && !spec.hostIPC && !spec.volumes?.some(volume => volume.hostPath));
      for (const container of [...spec.initContainers ?? [], ...spec.containers]) {
        const { privileged, allowPrivilegeEscalation, readOnlyRootFilesystem, capabilities } = container.securityContext;
        assert.deepEqual([privileged, allowPrivilegeEscalation, readOnlyRootFilesystem, capabilities.drop], [false, false, true, ['ALL']], container.name);
        if (!container.name.startsWith('call-')) assert.ok(container.resources.requests && container.resources.limits.memory, container.name);
        // Celle de PostgreSQL est figée dans le dépôt ; celle de Canevif, par la surcouche de chaque installation.
        assert.match(container.image, container.image.startsWith('canevif') ? /^canevif(?::a-choisir)?$/u : /@sha256:[a-f0-9]{64}$/u);
      }
    }
  }
  assert.deepEqual(one(every.base, 'Role', 'canevif-cles').rules, [{ apiGroups: [''], resources: ['secrets'], verbs: ['create'] }], 'créer un Secret, jamais en lire un');
});

test('compose, Kubernetes et le passage depuis l’ancien nom ont la même image de PostgreSQL, et aucune autre d’un tiers', () => {
  const text = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const [, pinned] = /image: (quay\.io\/sclorg\/postgresql[^@\s]+@sha256:[a-f0-9]{64})/u.exec(text('compose.yaml'));
  const images = Object.values(every).flatMap(templates).flatMap(({ spec }) => [...spec.initContainers ?? [], ...spec.containers]).map(({ image }) => image).filter(image => !/(?:^|\/)canevif(?:-precedent)?(?:[:@]|$)/u.test(image));
  assert.deepEqual([...new Set(images)], [pinned]);
  assert.equal(/^postgres_image=(.+)$/mu.exec(text('scripts/passage-ancien-nom.sh'))[1], pinned);
  // Elle n’a pas openssl : le Job des clés et son service de compose prennent celle de Canevif.
  for (const [name, objects] of Object.entries(every)) for (const { spec } of objects.filter(({ kind, metadata }) => kind === 'Job' && metadata.name === 'canevif-cles')) {
    assert.equal(spec.template.spec.containers[0].image, podOf(objects).containers.find(container => container.name === 'canevif').image, name);
  }
});

test('aucun Secret, et aucune valeur secrète, dans ce qui se pose', () => {
  for (const objects of Object.values(every)) {
    assert.deepEqual(objects.filter(({ kind }) => kind === 'Secret'), []);
    for (const { spec } of templates(objects)) for (const { env = [] } of [...spec.initContainers ?? [], ...spec.containers]) {
      for (const { name, value = '' } of env) assert.ok(!/(?:PASSWORD|SECRET|_KEY|TOKEN)$/u.test(name) || value === '', name);
    }
  }
});

test('une variable citée dans une autre est écrite avant elle, sinon Kubernetes ne la remplace pas', () => {
  for (const objects of Object.values(every)) for (const { spec } of templates(objects)) for (const { name, env = [] } of [...spec.initContainers ?? [], ...spec.containers]) {
    env.forEach(({ value = '' }, index) => {
      for (const [, cited] of value.matchAll(/\$\(([A-Z_]+)\)/gu)) assert.ok(env.slice(0, index).some(entry => entry.name === cited), `${name} : ${cited}`);
    });
  }
});

test('PostgreSQL n’est joignable que par Canevif et ses outils, et chaque conteneur ne lit que son mot de passe', () => {
  for (const [name, objects] of Object.entries(every)) {
    const [rule] = one(objects, 'NetworkPolicy', 'canevif-postgres').spec.ingress;
    assert.deepEqual(rule.from.map(({ podSelector }) => podSelector.matchLabels['app.kubernetes.io/name']), ['canevif', 'canevif-postgres-sauvegarde', ...several.includes(name) ? ['canevif-schema'] : []]);
    const reads = {};
    for (const { metadata, spec } of templates(objects)) for (const container of [...spec.initContainers ?? [], ...spec.containers]) {
      const keys = container.volumeMounts?.flatMap(mount => spec.volumes.find(volume => volume.name === mount.name)?.secret).filter(secret => secret?.secretName === 'canevif-base').flatMap(({ items }) => items.map(({ key }) => key));
      if (keys?.length) reads[`${metadata.labels['app.kubernetes.io/name']}/${container.name}`] = keys;
    }
    assert.deepEqual(reads, {
      'canevif-postgres/postgres': ['owner-password', 'service-password', 'backup-password'],
      [several.includes(name) ? 'canevif-schema/schema' : 'canevif/schema']: ['owner-password'],
      'canevif/canevif': ['service-password'],
      'canevif-postgres-sauvegarde/sauvegarde': ['backup-password'],
    }, name);
    assert.equal(postgresLocation(setting(appOf(objects), 'CANEVIF_DB').replace('$(CANEVIF_PROJET)', 'projet')).host, 'canevif-postgres.projet.svc');
  }
});

test('la base ne demande rien qui soit propre à OpenShift', () => {
  for (const name of ['base', 'docker-desktop', 'docker-desktop-plusieurs-pods']) {
    // Une règle réseau peut nommer l’espace du DNS d’OpenShift : ailleurs, il n’existe pas et n’ouvre rien.
    assert.doesNotMatch(JSON.stringify(every[name]).replaceAll('"openshift-dns"', ''), /openshift/u, name);
    for (const { spec: { securityContext } } of templates(every[name])) if (securityContext.runAsUser) assert.equal(securityContext.runAsUser, securityContext.fsGroup);
  }
  for (const { spec: { securityContext } } of templates(every.openshift)) assert.deepEqual([securityContext.runAsUser, securityContext.runAsGroup, securityContext.fsGroup], [undefined, undefined, undefined]);
  assert.ok(every.base.filter(({ kind }) => kind === 'PersistentVolumeClaim').every(({ spec }) => spec.storageClassName === undefined));
});

test('l’adresse ne s’écrit qu’une fois : Route, Ingress et sondes la suivent', () => {
  for (const [from, components, kind] of [['overlays/openshift', ['adresse'], 'Route'], ['base', ['ingress', 'adresse'], 'Ingress']]) {
    const objects = install({ from, components, settings: { CANEVIF_PUBLIC_ORIGIN: 'https://atelier.example.test' } });
    const { spec } = one(objects, kind, 'canevif');
    assert.deepEqual(kind === 'Route' ? [spec.host] : [spec.rules[0].host, spec.tls[0].hosts[0]], kind === 'Route' ? ['atelier.example.test'] : ['atelier.example.test', 'atelier.example.test']);
    const app = appOf(objects);
    for (const probe of [app.startupProbe, app.readinessProbe, app.livenessProbe]) assert.deepEqual(probe.httpGet.httpHeaders, [{ name: 'Host', value: 'atelier.example.test' }]);
  }
});

test('un réglage changé redémarre Canevif, et lui seul', () => {
  const [before, after] = ['0', '1'].map(value => install({ components: ['adresse'], settings: { CANEVIF_VISITOR_CONTRIBUTION: value } }));
  assert.notEqual(appOf(before).envFrom[0].configMapRef.name, appOf(after).envFrom[0].configMapRef.name);
  assert.deepEqual(one(before, 'StatefulSet', 'canevif-postgres'), one(after, 'StatefulSet', 'canevif-postgres'));
});

test('les liens visiteurs ne sont ouverts que derrière une adresse HTTPS, et les réglages en attente restent éteints', () => {
  for (const [name, objects] of Object.entries(every)) {
    const { CANEVIF_PUBLIC_ORIGIN, CANEVIF_VISITOR_LINKS, CANEVIF_VISITOR_CONTRIBUTION, CANEVIF_SECURE_COOKIES, CANEVIF_VISITOR_HISTORY_V13_STYLES, CANEVIF_MIND_MAP_BRANCH_STYLES } = settings(objects);
    const open = CANEVIF_PUBLIC_ORIGIN.startsWith('https://') ? '1' : '0';
    assert.deepEqual([CANEVIF_VISITOR_LINKS, CANEVIF_VISITOR_CONTRIBUTION, CANEVIF_SECURE_COOKIES, CANEVIF_VISITOR_HISTORY_V13_STYLES, CANEVIF_MIND_MAP_BRANCH_STYLES], [open, open, '1', '0', '0'], name);
  }
});

test('la Route retire ce qu’un navigateur prétend de son adresse', () => {
  const { metadata, spec } = one(every.openshift, 'Route', 'canevif');
  assert.equal(metadata.annotations['haproxy.router.openshift.io/set-forwarded-headers'], 'replace');
  assert.deepEqual(spec.tls, { termination: 'edge', insecureEdgeTerminationPolicy: 'Redirect' });
  // MicroShift 4.20 a refusé la valeur null déduite d’une liste absente.
  assert.deepEqual(spec.httpHeaders.actions, { response: [], request: ['Forwarded', 'X-Real-IP'].map(name => ({ name, action: { type: 'Delete' } })) });
});

test('Docker Desktop : HTTPS par Canevif lui-même, sur ce PC, sans contrôleur Ingress', () => {
  const objects = every['docker-desktop'];
  assert.deepEqual([settings(objects).CANEVIF_HTTPS, settings(objects).CANEVIF_PUBLIC_ORIGIN], ['1', 'https://localhost:8443']);
  assert.deepEqual([one(objects, 'Service', 'canevif').spec.type, one(objects, 'Service', 'canevif').spec.ports], ['LoadBalancer', [{ name: 'http', port: 8443, protocol: 'TCP', targetPort: 'http' }]]);
  const app = appOf(objects);
  for (const probe of [app.startupProbe, app.readinessProbe, app.livenessProbe]) assert.deepEqual([probe.httpGet.scheme, probe.httpGet.httpHeaders[0].value], ['HTTPS', 'localhost:8443']);
  assert.ok(objects.every(({ kind, metadata }) => ['Namespace'].includes(kind) || metadata.namespace === 'canevif'));
});

test('plusieurs pods : jamais un pod de moins, un arrêt qui tient dans son délai', () => {
  for (const name of several) {
    const objects = every[name];
    const { spec } = one(objects, 'Deployment', 'canevif');
    const pod = podOf(objects), app = appOf(objects);
    assert.deepEqual(spec.strategy, { type: 'RollingUpdate', rollingUpdate: { maxUnavailable: 0, maxSurge: 1 } });
    assert.equal('replicas' in spec, false, 'le nombre de pods appartient à l’autoscaler');
    assert.equal(setting(app, 'CANEVIF_DEPARTURE_MS'), '0', 'preStop fait déjà attendre le pod');
    assert.ok(app.readinessProbe.periodSeconds * app.readinessProbe.failureThreshold >= 15, 'une base muette un instant ne retire pas tous les pods');
    const pause = Number(/(\d+)\)$/u.exec(app.lifecycle.preStop.exec.command.at(-1))[1]) / 1000;
    assert.ok(pause >= 5 && pod.terminationGracePeriodSeconds >= pause + forcedExit / 1000 + 10);
    assert.ok(spec.minReadySeconds * 2 > pod.terminationGracePeriodSeconds, 'pas plus de deux pods qui finissent à la fois');
    assert.deepEqual(one(objects, 'PodDisruptionBudget', 'canevif').spec, { maxUnavailable: 1, unhealthyPodEvictionPolicy: 'AlwaysAllow', selector: spec.selector });
    const { behavior } = one(objects, 'HorizontalPodAutoscaler', 'canevif').spec;
    assert.ok(behavior.scaleDown.stabilizationWindowSeconds > behavior.scaleUp.stabilizationWindowSeconds);
    assert.ok(!pod.volumes.some(volume => volume.persistentVolumeClaim), 'aucun volume partagé');
    assert.equal(postgresLocation(setting(app, 'CANEVIF_DB').replace('$(CANEVIF_PROJET)', 'projet')).files, undefined);
    // Le port des pods n’est ouvert qu’à eux.
    const peers = [{ podSelector: { matchLabels: { 'app.kubernetes.io/name': 'canevif' } } }];
    assert.deepEqual(one(objects, 'NetworkPolicy', 'canevif-pods').spec.ingress, [{ ports: [{ protocol: 'TCP', port: 4173 }] }, { from: peers, ports: [{ protocol: 'TCP', port: Number(setting(app, 'CANEVIF_POD_PORT')) }] }]);
    assert.ok(one(objects, 'Service', 'canevif').spec.ports.every(({ targetPort }) => targetPort === 'http'));
  }
});

test('les connexions de tous les pods tiennent dans celles de PostgreSQL, et chaque module qui en ouvre une est compté', () => {
  const read = name => readFileSync(new URL(`../../server/${name}`, import.meta.url), 'utf8');
  const opening = readdirSync(new URL('../../server/', import.meta.url)).filter(file => file.endsWith('.mjs') && /(?:openDatabase|createStore)\(/u.test(read(file).replace(/function \w+\(/gu, '')));
  // Un nouveau nom ici demande une part de plus ci-dessous. manage-accounts et review-tables sont des outils, hors du service, une connexion le temps d’une commande ; store et index sont la même connexion.
  assert.deepEqual(opening.sort(), ['board-version-capture-worker.mjs', 'desk-worker.mjs', 'index.mjs', 'manage-accounts.mjs', 'organization-discovery-worker.mjs', 'presentation-quiz-rank-worker.mjs', 'review-tables.mjs', 'store.mjs']);
  for (const name of several) {
    const desks = Number(setting(appOf(every[name]), 'CANEVIF_BOARD_DESKS'));
    const perPod = Object.values({ service: 1, postes: desks, versions: 1, classification: Number(/maximumWorkers = (\d)/u.exec(read('organization-discovery-worker.mjs'))[1]), quiz: 2, canal: 1, limites: 4 }).reduce((sum, each) => sum + each);
    // Pendant une mise à jour : un neuf, deux anciens qui finissent, un neuf abandonné par un retour, un retiré par un nœud qu’on vide.
    const passing = 5, kept = 10, together = 16;
    const { minReplicas, maxReplicas } = one(every[name], 'HorizontalPodAutoscaler', 'canevif').spec;
    const connections = Number(one(every[name], 'StatefulSet', 'canevif-postgres').spec.template.spec.containers[0].env.find(entry => entry.name === 'POSTGRESQL_MAX_CONNECTIONS').value);
    assert.ok(minReplicas >= 2 && maxReplicas + passing <= together, 'le bail des tableaux admet 16 pods à la fois');
    assert.ok((maxReplicas + passing) * perPod + kept <= connections);
  }
});

test('sur Docker Desktop, l’étape de schéma prépare l’administration générale, à un pod comme à plusieurs', () => {
  const alone = podOf(every['docker-desktop']).initContainers.find(({ name }) => name === 'schema');
  const [many] = one(every['docker-desktop-plusieurs-pods'], 'Job', 'canevif-schema').spec.template.spec.containers;
  for (const { command } of [alone, many]) assert.deepEqual(command.slice(-3), ['migrate', '--contract', 'application-administration']);
});

test('à plusieurs pods sur Docker Desktop, tous servent le même certificat', () => {
  const objects = every['docker-desktop-plusieurs-pods'];
  assert.equal(setting(appOf(objects), 'CANEVIF_HTTPS_CERT_FILE'), '/run/secrets/canevif-https/tls.crt');
  assert.equal(setting(one(objects, 'Job', 'canevif-cles').spec.template.spec.containers[0], 'CANEVIF_HTTPS_NOM'), 'localhost');
});

test('chaque pièce est écrite dans le guide, et chacun de ses liens existe', () => {
  const guide = readFileSync(join(kubernetes, 'README.md'), 'utf8');
  for (const name of [...overlays, ...readdirSync(join(kubernetes, 'components'))]) assert.ok(guide.includes(`\`${name}\``), name);
  const anchor = title => title.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').trim().replaceAll(' ', '-');
  for (const [, link, , target] of guide.matchAll(/\]\((?!https?:)([^)#]*)(#([^)]+))?\)/gu)) {
    const file = join(kubernetes, link || 'README.md');
    assert.ok(existsSync(file), link);
    if (target) assert.ok([...readFileSync(file, 'utf8').matchAll(/^#+ (.+)$/gmu)].some(([, title]) => anchor(title) === target), `${link}#${target}`);
  }
});

test('Windows PowerShell 5.1 lit le script en UTF-8 : sa marque de début est là', () => {
  assert.deepEqual([...readFileSync(join(kubernetes, '../scripts/windows/canevif-kubernetes.ps1')).subarray(0, 3)], [0xef, 0xbb, 0xbf]);
});
