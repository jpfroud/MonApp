// Les commandes « oc » des guides, collées telles quelles dans Bash avec un oc imité : quand l’une échoue, rien de ce qui la suit ne se fait.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const root = mkdtempSync(join(tmpdir(), 'canevif-guides-')), repository = new URL('../../', import.meta.url);
after(() => rmSync(root, { recursive: true, force: true }));
const block = (file, part) => {
  const found = [...readFileSync(new URL(file, repository), 'utf8').replaceAll('\r', '').matchAll(/```bash\n([^]*?)```/gu)].map(([, text]) => text).filter(text => text.includes(part));
  assert.equal(found.length, 1, `${file} : ${part}`);
  return found[0];
};
/** Joue un bloc ; l’appel de rang `failing` échoue. Rend les appels faits, sans le texte reçu en entrée. */
function paste(text, failing, dump = 'archive') {
  const journal = join(root, 'journal');
  writeFileSync(journal, '');
  writeFileSync(join(root, 'canevif.dump'), dump);
  const fake = `oc() { local n; echo "$*" | tr '\\n' ' ' >> '${journal}'; echo >> '${journal}'; n=$(wc -l < '${journal}'); [ -t 0 ] || case " $* " in *' -i '*) cat > /dev/null ;; esac; [ "$n" != '${failing}' ]; }\n`;
  const done = spawnSync('bash', ['-c', `${fake}cd '${root}'; mkdir -p kubernetes/base/postgres; cp '${new URL('kubernetes/base/postgres/restaurer.sh', repository).pathname}' kubernetes/base/postgres/\n${text}`], { encoding: 'utf8', input: '' });
  return { calls: readFileSync(journal, 'utf8').trim().split('\n').filter(Boolean), output: done.stdout + done.stderr };
}

for (const [label, file, part, first, from = 1] of [
  ['mettre à jour à plusieurs pods', 'docs/operations/plusieurs-pods.md', 'rollout status deployment/canevif', 'create job'],
  ['sauvegarder avant une mise à jour', 'docs/operations/installation.md', 'create job --from=cronjob/canevif-postgres-sauvegarde', 'create job'],
  // Sa première commande ne fait que lire la date de la dernière archive.
  ['sauvegarder', 'docs/operations/postgresql.md', 'create job --from=cronjob/canevif-postgres-sauvegarde', 'get cronjob', 2],
  ['restaurer', 'docs/operations/postgresql.md', 'echo "Restored.', 'scale deployment/canevif --replicas=0'],
  ['refaire le schéma après une restauration', 'docs/operations/postgresql.md', 'scale deployment/canevif --replicas=2', 'delete job/canevif-schema'],
]) test(`${label} : un échec arrête tout le reste`, () => {
  const text = block(file, part), whole = paste(text, 0);
  assert.ok(whole.calls.length > 2 && whole.calls[0].startsWith(first), whole.output);
  for (let rank = from; rank < whole.calls.length; rank += 1) {
    const cut = paste(text, rank);
    assert.equal(cut.calls.length, rank, `après « ${whole.calls[rank - 1]} » : ${cut.calls.slice(rank)}`);
    assert.doesNotMatch(cut.output, /Restored/u);
  }
  assert.ok(!whole.calls.some(call => /delete (?:pvc|persistentvolumeclaim|secret|namespace|project)|\bdropdb\b/u.test(call)));
});

test('restaurer une archive vide ne commence même pas ; l’échange vient en dernier', () => {
  const text = block('docs/operations/postgresql.md', 'echo "Restored.');
  assert.deepEqual(paste(text, 0, '').calls, []);
  // « rollout status » répond avant que les pods soient partis : leurs liaisons feraient échouer l’échange des noms.
  assert.match(paste(text, 0).calls[1], /^wait --for=delete pod -l app[.]kubernetes[.]io\/name=canevif /u);
  assert.match(paste(text, 0).calls.at(-1), /--single-transaction -v avant=canevif_avant_\d{8}_\d{6} -f - postgres/u);
});
