// Dit si les réglages GitHub attendus sont en place. Ne change rien. Marche à suivre : docs/operations/reglages-github.md.
//   node scripts/ci/reglages.mjs            avec un compte gh du propriétaire, tout est lisible
// Le jeton d’une passe GitHub ne lit que les quatre premiers : les autres sont alors « illisibles », jamais supposés bons.
import { fileURLToPath } from 'node:url';
import { api, branchPath, protectedByGate, repository } from './github.mjs';

const site = `https://github.com/${repository}`;
export function settings(read = api) {
  const repo = read(''), rules = read(`rules/branches/${branchPath(repo.default_branch)}`, { missing: null, denied: null });
  const has = type => Array.isArray(rules) && rules.some(rule => rule.type === type);
  const security = repo.security_and_analysis;
  const state = name => (security?.[name] ? security[name].status === 'enabled' : null);
  const alerts = security ? { true: true, false: false }[read('vulnerability-alerts', { missing: false, denied: 'inconnu' }) ?? true] ?? null : null;
  return [
    ['La branche de référence est main', repo.default_branch === 'main', `${site}/branches`],
    ['« CI Success » est exigé, sur une branche à jour', rules && protectedByGate(rules), `${site}/settings/rules`],
    ['La branche de référence ne peut être ni effacée ni réécrite', rules && has('deletion') && has('non_fast_forward'), `${site}/settings/rules`],
    ['Signalement privé d’une faille', read('private-vulnerability-reporting', { missing: null, denied: null })?.enabled ?? null, `${site}/settings/security_analysis`],
    ['Alertes sur les dépendances', alerts, `${site}/settings/security_analysis`],
    ['Correctifs de sécurité automatiques', state('dependabot_security_updates'), `${site}/settings/security_analysis`],
    ['Détection de secrets', state('secret_scanning'), `${site}/settings/security_analysis`],
    ['Blocage d’un secret avant son envoi', state('secret_scanning_push_protection'), `${site}/settings/security_analysis`],
  ].map(([nom, ok, lien]) => ({ nom, etat: ok === null ? 'illisible' : ok ? 'en place' : 'à faire', lien }));
}
export const settingsTable = list => ['| Réglage GitHub | État |', '|---|---|', ...list.map(({ nom, etat, lien }) => `| [${nom}](${lien}) | ${etat} |`)].join('\n');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = settings();
  console.log(settingsTable(list));
  if (list.some(({ etat }) => etat === 'à faire')) process.exitCode = 1;
}
