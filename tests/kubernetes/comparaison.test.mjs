import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, modes } from './comparaison.mjs';

// Le rendu d’avant Kustomize (scripts retirés, sorties gelées dans avant/) contre celui d’aujourd’hui. Toute différence est voulue, et écrite ici.
const pod = 'Deployment/canevif.spec.template.spec';
const wanted = [
  ['Les mots de passe et le certificat se fabriquent dans le cluster', /^(?:Job|Role|RoleBinding|ServiceAccount|NetworkPolicy|ConfigMap)\/canevif-cles(?:-script)?[.]/u],
  ['Les textes montés sont rangés à part et étiquetés autrement', /^ConfigMap\/canevif-postgres(?:-sauvegarde)?[.](?:metadata[.]labels|apiVersion|kind|metadata[.]name|data[.](?:sauvegarder[.]sh|canevif[.]conf))/u],
  ['La base ne démarre pas sur une copie inachevée du passage au nouveau nom', /^StatefulSet\/canevif-postgres[.]spec[.]template[.]spec[.]containers\[postgres\][.]command$/u],
  ['PostgreSQL 16.16, corrigé : l’éditeur ne le donne que sur CentOS 10', /^(?:StatefulSet|CronJob)\/canevif-postgres(?:-sauvegarde)?[.].*[.]containers\[(?:postgres|sauvegarde)\][.]image$/u],
  ['La nouvelle image note la version de ses règles de tri ; le reste du texte est comparé plus bas', /^ConfigMap\/canevif-postgres[.]data[.]comptes[.]sh$/u],
  ['Une sauvegarde demandée à la main porte l’étiquette du service', /^CronJob\/canevif-postgres-sauvegarde[.]spec[.]jobTemplate[.]metadata[.]labels/u],
  ['Un nom par contenu remplace l’empreinte écrite sur le pod', /^StatefulSet\/canevif-postgres.*annotations[.]canevif\/reglages$/u],
  ['Un volume déjà au bon groupe n’est pas relu à chaque démarrage', new RegExp(`^${pod}[.]securityContext[.]fsGroupChangePolicy$`, 'u')],
  ['Les noms du cluster se demandent là où Kubernetes ou OpenShift les tient', /^NetworkPolicy\/(?:canevif-postgres-sauvegarde|canevif-egress|canevif-schema)[.]spec[.]egress\[0\]/u],
  ['Valeur par défaut du serveur, inutile à écrire', /env\[CANEVIF_OIDC_AUTO_LOGIN\]/u, ['sso']],
  ['Le Secret ne contient que la clé : le monter entier sert aussi aux en-têtes', new RegExp(`^${pod}[.]volumes\\[canevif-ai\\][.]secret[.]items`, 'u'), ['ia']],
  ['La sortie vers l’IA s’ajoute après la base ; le port des pods est ouvert d’avance entre eux', /^NetworkPolicy\/canevif-egress[.]spec[.]egress\[[123]\]/u, ['ia']],
  ['Le programme des appels est un fichier monté, plus un texte recopié dans le manifeste', /^ConfigMap\/canevif-appels[.]|initContainers\[call-(?:socket-init|wait)\][.](?:args|command|volumeMounts\[\/run\/canevif-appels\]|env\[CANEVIF_RELAY_RECOVERY\])|volumes\[call-init\]/u, ['appels', 'appels-reprise']],
  ['Une variable de plus, sans effet quand la base est ailleurs', /env\[CANEVIF_PROJET\]/u, ['base-fournie']],
  ['Le Job de schéma a un nom fixe', /^Job\/canevif-schema(?:-[a-f0-9]{12})?[.]/u, ['plusieurs-pods']],
  ['Plusieurs pods sont éprouvés : plus d’avertissement sur le pod (étape D8)', /annotations[.]canevif\/plusieurs-pods$/u, ['plusieurs-pods']],
  ['Sans zone sur les nœuds, cette règle est la seule qui sépare les pods', new RegExp(`^${pod}[.]affinity[.]podAntiAffinity[.]preferredDuringSchedulingIgnoredDuringExecution`, 'u'), ['plusieurs-pods']],
  ['Éteint, un pod seul refuse encore le temps que le Service l’oublie ; à plusieurs, preStop s’en charge', new RegExp(`^${pod}[.]containers\\[canevif\\][.](?:env\\[CANEVIF_DEPARTURE_MS\\][.](?:name|value)|readinessProbe[.](?:failureThreshold|periodSeconds))$`, 'u')],
  ['Une seconde entre deux sondes de démarrage : à un pod, chaque seconde d’attente est une seconde sans service', new RegExp(`^${pod}[.]containers\\[canevif\\][.]startupProbe[.](?:failureThreshold|periodSeconds)$`, 'u')],
  ['Sans OpenShift, l’autorité de la base est dans le même Secret que son certificat', /volumes\[canevif-postgres-ca\][.](?:configMap|secret)[.]/u, ['kubernetes']],
];

const used = new Set();
for (const mode of Object.keys(modes)) {
  test(`${mode} : rien ne change sans raison écrite`, () => {
    const unexpected = compare(mode).filter(([path]) => {
      const found = wanted.find(([, pattern, only]) => pattern.test(path) && (!only || only.includes(mode)));
      if (found) used.add(found[0]);
      return !found;
    });
    assert.deepEqual(unexpected, []);
  });
}
test('chaque raison sert encore', () => assert.deepEqual(wanted.map(([reason]) => reason).filter(reason => !used.has(reason)), []));

test('comptes, mots de passe et droits de la base n’ont pas changé : seule la fin du texte est neuve', () => {
  const difference = compare('kubernetes').find(([path]) => path === 'ConfigMap/canevif-postgres.data.comptes.sh');
  const [before, now] = difference.slice(1).toSorted((a, b) => a.length - b.length);
  const start = now.indexOf('# La base note la version des règles de tri');
  assert.equal(now.slice(0, start), before);
  const added = now.slice(start).split('\n').filter(line => line && !line.startsWith('#'));
  assert.equal(added.filter(line => /REFRESH(?: COLLATION)? VERSION/u.test(line)).length, 2);
  assert.doesNotMatch(added.join('\n'), /ROLE|GRANT|REVOKE|PASSWORD|OWNER|DROP/u);
});
