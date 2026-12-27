/** scripts/passage-ancien-nom.sh effacer : ce qui part, et tout ce qui l’empêche. Le cluster est imité par un kubectl qui note ses ordres. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { sealedName as old } from '../../server/former-name.mjs';

const script = readFileSync(new URL('../../scripts/passage-ancien-nom.sh', import.meta.url), 'utf8');
const functions = script.slice(0, script.lastIndexOf('\ncase ${1:-} in'));
const item = (name, label, spec = {}) => ({ metadata: { name, labels: { 'app.kubernetes.io/name': label } }, spec, status: { readyReplicas: spec.replicas ?? 0 } });
const pod = more => ({ template: { spec: more } });
const cards = ['canevif-aaaaaaaaaa', `${old}-postgres-bbbbbbbbbb`], keys = 'canevif-cles-script';

function erase({ answer = 'EFFACER\n', step = 'passe', oldSize = 0, users = 3, stopped = 100, stuck = '', env = '', copied = 0, backup = 0, pods = [], jobs = [], after = '' } = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'canevif-effacer-'));
  const objects = {
    deployment: [item(old, old, { replicas: 0, ...pod({ containers: [{ envFrom: [{ configMapRef: { name: cards[0] } }] }] }) }), item('canevif', 'canevif', { replicas: 1, ...pod({ containers: [{ envFrom: [{ configMapRef: { name: 'canevif-cccccccccc' } }] }] }) })],
    statefulset: [item(`${old}-postgres`, `${old}-postgres`, { replicas: oldSize, ...pod({ volumes: [{ configMap: { name: cards[1] } }] }) })],
    cronjob: [item(`${old}-postgres-sauvegarde`, `${old}-postgres-sauvegarde`)], job: jobs, networkpolicy: [item(old, old)], poddisruptionbudget: [],
    // Mêmes étiquettes, autres noms : ils sont à quelqu’un d’autre.
    persistentvolumeclaim: [item(`${old}-data`, old), item(`${old}-postgres`, `${old}-postgres`), item(`${old}-archives`, old), item('a-nous', old)],
    configmap: [...cards, keys, 'canevif-cccccccccc', 'canevif-aaaaaaaaaa-a-nous'].map(name => item(name, 'canevif')), pod: pods,
  };
  writeFileSync(join(folder, 'objets.json'), JSON.stringify(objects));
  const cluster = `
declare -A NOTE=([etape]=${step} [base]=oui)
espace= ESPACE=essai fichier=${folder}/objets.json journal=${folder}/journal
viser() { :; } ; fini() { return ${backup}; } ; sql() { echo '${users} compte(s), 5 tableau(x)'; }
noter() { NOTE[$1]=$2; echo "note $1=$2" >> "$journal"; } ; etat() { echo "\${NOTE[$1]:-}"; }
a() { case "$*" in 'configmap canevif-passage' | 'cronjob canevif-postgres-sauvegarde') return 0 ;; esac; jq -e --arg g "$1" --arg n "$2" '.[$g] | any(.metadata.name == $n)' "$fichier" > /dev/null; }
taille_de() { jq -r --arg g "$1" --arg n "$2" '.[$g][] | select(.metadata.name == $n) | .spec.replicas' "$fichier"; }
arret_de_lancienne() { echo '${stopped}'; }
k() {
  local genres=\${2:-}
  case "$*" in
    'delete job -l app.kubernetes.io/name=canevif-copie'*) echo "$*" >> "$journal"; jq '.job |= map(select(.metadata.labels["app.kubernetes.io/name"] != "canevif-copie"))' "$fichier" > "$fichier.neuf"; mv "$fichier.neuf" "$fichier" ;;
    delete*) echo "$*" >> "$journal"
      if [ '${stuck}' != oui ]; then for un in "$@"; do case $un in */*) jq --arg g "\${un%%/*}" --arg n "\${un#*/}" 'if .[$g] then .[$g] |= map(select(.metadata.name != $n)) else . end' "$fichier" > "$fichier.neuf"; mv "$fichier.neuf" "$fichier" ;; esac; done; fi ;;
    'auth can-i'* | create*) ;;
    *'+%s'*) echo 200 ;;
    exec*) return ${copied} ;;
    *claimName*) echo canevif-postgres ;;
    'get deployment canevif -o json') jq '.deployment[] | select(.metadata.name == "canevif")' "$fichier" ;;
    'get secret'*) echo secret/${old}-postgres-tls ;;
    'get pods -l'*) ;;
    get*) jq --arg g "\${genres/pods/pod}" --arg l "\${*}" '{items: ([.[$g | split(",")[]][]] | if ($l | test("in \\\\(")) then map(select(.metadata.labels["app.kubernetes.io/name"] | startswith("${old}"))) else . end)}' "$fichier" ;;
  esac
}
${after}
${env} effacer`;
  const { status, stdout, stderr } = spawnSync('bash', ['-c', functions + cluster], { encoding: 'utf8', input: answer });
  let orders = '';
  try { orders = readFileSync(join(folder, 'journal'), 'utf8'); } catch { /* Aucun ordre. */ }
  rmSync(folder, { recursive: true });
  return { status, said: stdout + stderr, orders };
}

test('the written word erases the former installation, by name, and nothing else', () => {
  const { status, said, orders } = erase();
  assert.equal(status, 0, said);
  const gone = /^delete (deployment\/.*) --ignore-not-found/mu.exec(orders)[1].split(/\s+/u).sort();
  assert.deepEqual(gone, [`configmap/${cards[0]}`, `configmap/${keys}`, `configmap/${cards[1]}`, `cronjob/${old}-postgres-sauvegarde`, `deployment/${old}`, `networkpolicy/${old}`,
    `persistentvolumeclaim/${old}-data`, `persistentvolumeclaim/${old}-postgres`, `secret/${old}-postgres-tls`, `statefulset/${old}-postgres`]);
  for (const one of gone) assert.ok(said.includes(one), `annoncé avant : ${one}`);
  assert.ok(orders.indexOf('note etape=efface') < orders.indexOf('delete deployment/'), 'noté avant d’effacer');
});

test('the former program of the keys stays while a Job still reads it', () => {
  const { status, said, orders } = erase({ jobs: [item('canevif-cles', 'canevif-cles', pod({ volumes: [{ configMap: { name: keys } }] }))] });
  assert.equal(status, 0, said);
  assert.doesNotMatch(orders, new RegExp(keys, 'u'));
});

test('a volume that stays is named, and the installation is not declared erased', () => {
  const { status, said, orders } = erase({ stuck: 'oui' });
  assert.equal(status, 1, said);
  assert.match(said, /est encore là/u);
  assert.doesNotMatch(orders, /delete configmap canevif-passage/u);
});

test('what a failed check left behind does not pass for another program', () => {
  const reads = item('controle-ancien', 'canevif-copie', pod({ volumes: [{ persistentVolumeClaim: { claimName: `${old}-postgres` } }] }));
  const { status, said } = erase({ jobs: [reads] });
  assert.equal(status, 0, said);
  // Pendant un passage, une copie en cours n’est pas un reste.
  assert.doesNotMatch(erase({ jobs: [reads], step: 'ouverture' }).orders, /canevif-copie/u);
});

test('a former database that ran after the copy goes only once someone looked at it', () => assert.match(erase({ stopped: 300, env: 'ANCIENNE_VUE=1' }).orders, /etape=efface/u));

for (const [label, given, reason] of [
  ['no answer', { answer: '' }, /rien n’a été effacé/u],
  ['another word', { answer: 'effacer\n' }, /rien n’a été effacé/u],
  ['an unfinished passage or return', { step: 'ouverture' }, /n’est pas terminé/u],
  ['a passage undone', { step: 'revenu' }, /n’est pas terminé/u],
  ['the former database still up', { oldSize: 1 }, /ancienne base n’est pas arrêtée/u],
  ['an empty database', { users: 0 }, /n’a aucun compte/u],
  ['an incomplete copy', { copied: 1 }, /copie terminée/u],
  ['a failed backup', { backup: 1 }, /sauvegarde a échoué/u],
  ['someone else reading a former volume', { pods: [item('lecteur', 'lecteur', { volumes: [{ persistentVolumeClaim: { claimName: `${old}-postgres` } }] })] }, /autre programme/u],
  ['a former database that ran after the copy', { stopped: 300 }, /a tourné après la copie/u],
  ['a former database that cannot be read', { stopped: '' }, /n’a pas pu être contrôlée/u],
  ['a cluster that stops answering', { after: 'a_effacer() { return 1; }' }, /ne répond pas/u],
]) test(`${label}: nothing is erased`, () => {
  const { status, said, orders } = erase(given);
  assert.equal(status, 1, said);
  assert.match(said, reason);
  assert.doesNotMatch(orders, new RegExp(`etape=efface|persistentvolumeclaim|/${old}`, 'u'));
});

test('two keys that are both empty or unreadable are not the same key', t => {
  const windows = readFileSync(new URL('../../scripts/windows/ancien-nom.ps1', import.meta.url), 'utf8');
  const compare = windows.split("$comparaisonDeVolumes = @'")[1].split("\n'@")[0];
  const folder = mkdtempSync(join(tmpdir(), 'canevif-volumes-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const [from, to] = ['de', 'vers'].map(name => { mkdirSync(join(folder, name)); return join(folder, name); });
  const answer = (before, now) => {
    writeFileSync(join(from, 'visitor-link-key'), before);
    writeFileSync(join(to, 'visitor-link-key'), now);
    return spawnSync('bash', ['-c', compare.replaceAll('/vers', to).replaceAll('find /de', `find ${from}`)], { encoding: 'utf8' });
  };
  assert.equal(answer('a', 'a').status, 0);
  assert.match(answer('a', 'b').stderr, /different/u);
  assert.match(answer('', '').stderr, /vide/u);
});
