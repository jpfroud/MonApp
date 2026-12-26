// Rassemble les relevés de la surveillance dans UN ticket : ouvert, mis à jour, puis fermé quand tout est réglé.
//   node scripts/ci/ticket.mjs <dossier des relevés> [--a-blanc]
// Le dépôt est public. Une faille d’un composant du commerce est nommée, comme dans les bases publiques ; un défaut du code
// de Canevif ou un secret n’est ni nommé ni compté. Les relevés sont relus ici champ par champ : aucun texte libre ne passe.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, branchPath, pages, repository } from './github.mjs';
import { settings } from './reglages.mjs';

export const controls = {
  dependances: 'Dépendances du code', secrets: 'Secrets dans l’historique', statique: 'Analyse du code', image: 'Image reconstruite aujourd’hui',
  publiee: 'Dernière version publiée', appels: 'Relais d’appels, facultatif', postgresql: 'Base de données', outils: 'Outils de la CI',
};
const marker = '<!-- canevif:surveillance -->', title = 'Surveillance : des points demandent une action';
const hidden = ['secrets', 'statique'];
const clean = (value, limit = 60) => String(value ?? '').replace(/[^\p{L}\p{N} .,:+~/@=()-]/gu, '').replaceAll('@', '@\u200b').slice(0, limit);
const code = value => (clean(value) ? `\`${clean(value)}\`` : '–');

export function readings(folder, day) {
  return Object.keys(controls).map(name => {
    const path = join(folder, `${name}.json`);
    try {
      const reading = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
      if (reading?.controle === name && Array.isArray(reading.alertes) && reading.jour === day) return { name, reading };
    } catch { /* Un relevé illisible vaut un contrôle non joué. */ }
    return { name, reading: null };
  });
}

/** État de la passe complète : la dernière terminée, et si le dernier commit de la branche en a une. */
export function passState(runs, tip) {
  const [last] = runs.filter(({ status }) => status === 'completed').sort((a, b) => b.id - a.id);
  if (!last) return 'absente';
  if (last.conclusion !== 'success') return 'rouge';
  return runs.some(({ head_sha: sha }) => sha === tip) ? 'verte' : 'ancienne';
}

/** Le contenu du ticket, et la liste de ses points : c’est elle qui dit s’il y a du nouveau. */
export function report(list, { complete, todo, run, site = `https://github.com/${repository}` }) {
  const points = [], parts = [];
  for (const { name, reading } of list) {
    if (!reading) { points.push(`${name}:non-joue`); parts.push(`### ${controls[name]}\n\n**Contrôle non joué** : rien ne prouve que tout va bien. La passe donne la raison.`); continue; }
    const rows = [], { alertes, entretien = [] } = reading;
    if (hidden.includes(name) && alertes.length) {
      if (!points.includes('interne')) { points.push('interne'); parts.push('### Contrôle interne\n\nUn contrôle interne demande une lecture par la personne qui maintient Canevif. Ce ticket est public : il n’en dit pas plus.'); }
      continue;
    } else if (alertes.length) {
      points.push(...alertes.map(({ id, composant }) => `${name}:${clean(id)}:${clean(composant)}`));
      const table = list => ['| Faille | Gravité | Composant | Corrigée dans |\n|---|---|---|---|', ...list.slice(0, 60).map(({ id, gravite, composant, version, corrige }) =>
        `| ${/^[A-Z]{3,5}-[\w-]{4,30}$/u.test(id) ? id : 'voir la passe'} | ${gravite === 'CRITICAL' ? '**critique**' : 'haute'} | ${code(`${composant} ${version ?? ''}`.trim())} | ${corrige ? code(corrige) : 'pas encore'} |`), ...(list.length > 60 ? [`\nEt ${list.length - 60} autres, dans le relevé de la passe.`] : [])];
      const fresh = alertes.filter(({ etudiee }) => etudiee !== true), studied = alertes.filter(({ etudiee }) => etudiee === true);
      if (fresh.length) rows.push(...table(fresh));
      // Étudiée ne veut pas dire acceptée : le ticket reste ouvert.
      if (studied.length) rows.push(`${fresh.length ? '\n' : ''}**${studied.length} déjà étudiées par un agent**, sans chemin trouvé à travers Canevif. Aucun accord ne les couvre ici : elles restent ici jusqu’à une image corrigée ou un accord écrit.\n`, ...table(studied));
    }
    const open = entretien.filter(({ ouvre }) => ouvre);
    points.push(...open.map(({ composant, propose }) => `${name}:retard:${clean(composant)}:${clean(propose)}`));
    if (alertes.length || open.length) {
      if (entretien.length) rows.push(`${rows.length ? '\n' : ''}${entretien.map(({ composant, version, propose, ecarte }) => (ecarte ? `- ${clean(composant)} : mises à jour écartées dans dependabot.yml, à réexaminer depuis le ${clean(propose)}` : `- ${clean(composant)} : ${code(version)}, ${code(propose)} est paru`)).join('\n')}`);
      parts.push(`### ${controls[name]}${reading.objet ? ` · ${clean(reading.objet)}` : ''}\n\n${rows.join('\n')}`);
    }
  }
  if (complete !== 'verte') {
    points.push(`passe-complete:${complete}`);
    parts.push(`### Passe complète de la branche de référence\n\n${{ rouge: 'La dernière n’est pas verte : quelque chose s’est cassé.', absente: 'Aucune passe terminée pour le moment. Elle se joue le samedi et après chaque fusion.', ancienne: 'Le dernier état de la branche n’a pas été contrôlé.' }[complete]} [Voir les passes](${site}/actions/workflows/product.yml).`);
  }
  if (todo.length) {
    points.push(...todo.map(({ nom }) => `reglage:${nom}`));
    parts.push(`### Réglages GitHub à faire\n\n${todo.map(({ nom, lien }) => `- [${nom}](${lien})`).join('\n')}\n\nPas à pas : [réglages GitHub](${site}/blob/HEAD/docs/operations/reglages-github.md).`);
  }
  const body = `${marker}\n<!-- points:${Buffer.from(JSON.stringify(points.sort())).toString('base64')} -->\nCe ticket s’écrit seul chaque jour et se ferme quand tout est réglé. Seules les failles hautes et critiques y sont.\n\n${parts.join('\n\n')}\n\n---\n[Passe du jour](${site}/actions/runs/${Number(run)}) · [Règles](${site}/blob/HEAD/docs/operations/mises-a-jour.md)\n`;
  return { points, body };
}
export const pointsOf = body => {
  try { return JSON.parse(Buffer.from(body.match(/<!-- points:([A-Za-z0-9+/=]+) -->/u)[1], 'base64').toString()); } catch { return []; }
};

/** Ouvre, met à jour, commente ou ferme. Un commentaire prévient ; une simple mise à jour, non. */
export function settle({ points, body }, call = api, list = pages) {
  // Une PR est aussi un « issue » pour l’API. Le marqueur seul ne suffit pas : n’importe qui peut l’écrire.
  const ours = list('issues?state=open&creator=github-actions%5Bbot%5D', answer => answer, call)
    .filter(issue => !issue.pull_request && issue.user?.login === 'github-actions[bot]' && issue.body?.includes(marker)).sort((a, b) => a.number - b.number);
  const [issue] = ours;
  // Personne d’autre n’y écrit : un commentaire pourrait donner de fausses consignes à qui traite le ticket.
  const lock = number => call(`issues/${number}/lock`, { method: 'PUT', body: { lock_reason: 'resolved' } });
  if (!points.length) {
    for (const { number } of ours) {
      call(`issues/${number}/comments`, { method: 'POST', body: { body: 'Tout est réglé : les contrôles du jour ont tous été joués et ne trouvent plus rien. Les réglages de sécurité de GitHub, que ce contrôle ne peut pas lire, sont à regarder à part.' } });
      call(`issues/${number}`, { method: 'PATCH', body: { state: 'closed', state_reason: 'completed' } });
    }
    return issue ? 'fermé' : 'rien à signaler';
  }
  if (!issue) {
    const opened = call('issues', { method: 'POST', body: { title, body } });
    lock(opened.number);
    return 'ouvert';
  }
  if (issue.locked !== true) lock(issue.number);
  const known = new Set(pointsOf(issue.body)), added = points.filter(point => !known.has(point));
  if (body !== issue.body) call(`issues/${issue.number}`, { method: 'PATCH', body: { title, body } });
  if (added.length) call(`issues/${issue.number}/comments`, { method: 'POST', body: { body: `${added.length} point(s) nouveau(x) aujourd’hui. La liste ci-dessus est à jour.` } });
  return added.length ? 'complété' : 'mis à jour';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , folder, dry] = process.argv;
  const day = (process.env.SURVEILLANCE_JOUR ? new Date(process.env.SURVEILLANCE_JOUR) : new Date()).toISOString().slice(0, 10);
  const branch = api('').default_branch;
  // Un seul type d’événement par demande : une PR venue d’ailleurs, sur une branche du même nom, ne peut pas remplir la réponse.
  const runs = ['schedule', 'push', 'workflow_dispatch'].flatMap(event => api(`actions/workflows/product.yml/runs?branch=${branchPath(branch)}&event=${event}&per_page=10`).workflow_runs);
  const complete = passState(runs, api(`git/ref/heads/${branchPath(branch)}`).object.sha);
  const result = report(readings(folder, day), { complete, todo: settings().filter(({ etat }) => etat === 'à faire'), run: process.env.GITHUB_RUN_ID ?? 0 });
  console.log(dry === '--a-blanc' ? (result.points.length ? result.body : 'Rien à signaler.') : `Ticket : ${settle(result)}, ${result.points.length} point(s).`);
}
