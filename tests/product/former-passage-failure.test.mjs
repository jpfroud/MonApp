/** scripts/passage-ancien-nom.sh : la nouvelle version ne répond pas. Ce qu’elle a pu recevoir décide du retour. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const script = readFileSync(new URL('../../scripts/passage-ancien-nom.sh', import.meta.url), 'utf8');
const functions = script.slice(0, script.lastIndexOf('\ncase $(action_de'));

/** Le vrai « passer », « revenir » et leurs secours ; le cluster est imité par quelques fonctions. */
function pass({ after, dump = 'true' }) {
  const cluster = `
declare -A NOTE=()
objets='[]' espace=essai surcouche=. base=oui ATTENTE=1
suivre() { printf '%s\\n' "$*" >&2; }
verifier() { :; } ; viser() { :; } ; sleep() { :; } ; fini() { :; } ; sans_pod() { :; } ; poser() { cat > /dev/null; } ; volumes() { :; } ; ranger() { :; }
objets_de() { :; } ; anciens_objets() { echo '[]'; } ; retirer_objets_de() { :; } ; reglages() { exit 9; }
rendu_de() { echo '[{"spec":{"template":{"spec":{"containers":[{"image":"i"}],"initContainers":[{}]}}}}]'; }
a() { case "$*" in 'deployment canevif' | 'deployment monapp' | 'configmap canevif-passage') return 0 ;; *) return 1 ;; esac; }
noter() { NOTE[$1]=$2; suivre "note $1=$2"; } ; etat() { case $1 in base) echo oui ;; pods) echo 1 ;; *) echo "\${NOTE[$1]:-}" ;; esac; }
servi() { [ "$1" = monapp ]; }
sql() { case "$*" in *cv_meta*) if [ "$1" = monapp-postgres ]; then echo 40; else ${after === '' ? 'return 1' : `echo ${after}`}; fi ;; *string_agg*) echo egal ;; esac; }
k() { case "$*" in *' -' | */dev/stdin) cat > /dev/null ;; esac; case "$*" in *pg_dump*) ${dump} ;; *pg_restore*) cat > /dev/null; ${dump} ;; *readyReplicas*) echo 1 ;; 'get persistentvolumeclaim'*) echo x/monapp-postgres ;; scale*) suivre "$*" ;; esac; }
passer`;
  const { status, stdout, stderr } = spawnSync('bash', ['-c', functions + cluster], { encoding: 'utf8', input: '' });
  return { status, said: stdout + stderr };
}

test('nobody wrote: the former version serves again on its own volumes', () => {
  const { status, said } = pass({ after: 40 });
  assert.equal(status, 1, said);
  assert.match(said, /note etape=abandonne/u, said);
  assert.doesNotMatch(said, /given back to the former database/u);
});

test('something was written: it goes back with the former version, and the script says so', () => {
  const { status, said } = pass({ after: 45 });
  assert.equal(status, 1, said);
  for (const line of [/its database changed since the copy/u, /given back to the former database/u, /note etape=rendu\n[^]*note etape=revenu/u]) assert.match(said, line, said);
});

test('a silent new database: nothing goes back without a choice', () => {
  const { status, said } = pass({ after: '' });
  assert.equal(status, 1, said);
  assert.match(said, /nor does its database: someone may have written in it/u, said);
  assert.doesNotMatch(said, /note etape=(?:abandonne|revenu|ouverture$)/u);
});

test('the return itself fails: the version that did not answer stays stopped, and the script says nothing serves', () => {
  const { status, said } = pass({ after: 45, dump: 'return 1' });
  assert.notEqual(status, 0, said);
  assert.match(said, /nothing is running: run "rollback" again/u, said);
  assert.doesNotMatch(said, /la nouvelle version reprend|scale deployment\/canevif --replicas=[1-9]|note etape=(?:rendu|revenu)/u, said);
});
