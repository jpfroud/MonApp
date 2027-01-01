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
    ['The default branch is main', repo.default_branch === 'main', `${site}/branches`],
    ['"CI Success" is required, on an up-to-date branch', rules && protectedByGate(rules), `${site}/settings/rules`],
    ['The default branch can be neither deleted nor rewritten', rules && has('deletion') && has('non_fast_forward'), `${site}/settings/rules`],
    ['Private vulnerability reporting', read('private-vulnerability-reporting', { missing: null, denied: null })?.enabled ?? null, `${site}/settings/security_analysis`],
    ['Dependency alerts', alerts, `${site}/settings/security_analysis`],
    ['Automatic security fixes', state('dependabot_security_updates'), `${site}/settings/security_analysis`],
    ['Secret scanning', state('secret_scanning'), `${site}/settings/security_analysis`],
    ['Blocking a secret before it is pushed', state('secret_scanning_push_protection'), `${site}/settings/security_analysis`],
  ].map(([nom, ok, lien]) => ({ nom, etat: ok === null ? 'illisible' : ok ? 'en place' : 'à faire', lien }));
}
export const settingsTable = list => ['| GitHub setting | State |', '|---|---|', ...list.map(({ nom, etat, lien }) => `| [${nom}](${lien}) | ${etat} |`)].join('\n');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = settings();
  console.log(settingsTable(list));
  if (list.some(({ etat }) => etat === 'à faire')) process.exitCode = 1;
}
