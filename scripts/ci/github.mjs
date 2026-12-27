// Lectures et écritures GitHub des scripts de surveillance et de fusion, par gh, sans rien exécuter de ce qui est lu.
import { spawnSync } from 'node:child_process';

export const repository = process.env.GITHUB_REPOSITORY || 'jpfroud/canevif';
/** GITHUB_TOKEN signe ses contrôles par cette application : une autre ne peut pas écrire « CI Success » à sa place. */
export const actionsApp = 15368;
export const gateName = 'CI Success';

/** Réponse de l’API. `missing` remplace une réponse 404, `denied` une réponse 403 ; toute autre erreur arrête le script. */
export function api(path, { method = 'GET', body, missing, denied } = {}) {
  const result = spawnSync('gh', ['api', `repos/${repository}${path && `/${path}`}`, '--method', method, ...(body ? ['--input', '-'] : [])], { encoding: 'utf8', maxBuffer: 1 << 28, input: body ? JSON.stringify(body) : undefined, timeout: 60_000 });
  if (result.status !== 0) {
    if (missing !== undefined && /HTTP 404/u.test(result.stderr)) return missing;
    if (denied !== undefined && /HTTP 403/u.test(result.stderr)) return denied;
    throw new Error(`GitHub a refusé ${method} ${path} : ${(result.error?.message ?? result.stderr).trim().split('\n').at(-1)}`);
  }
  return result.stdout.trim() ? JSON.parse(result.stdout) : null;
}
/** Toutes les pages, sans dépasser dix : au-delà, mieux vaut échouer que conclure sur une partie. */
export function pages(path, list = answer => answer, read = api) {
  const all = [];
  for (let page = 1; page <= 10; page += 1) {
    const answer = read(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`), batch = list(answer);
    if (!Array.isArray(batch)) throw new Error(`Réponse inattendue pour ${path}`);
    all.push(...batch);
    if (batch.length < 100) {
      if (Number.isInteger(answer.total_count) && all.length !== answer.total_count) throw new Error(`Réponse incomplète pour ${path}`);
      return all;
    }
  }
  throw new Error(`Trop de réponses pour ${path}`);
}
export const branchPath = name => name.split('/').map(encodeURIComponent).join('/');

/** Vrai si une règle active exige « CI Success », écrit par GitHub Actions, sur une branche à jour. */
export function protectedByGate(rules) {
  return Array.isArray(rules) && rules.some(({ type, parameters }) => type === 'required_status_checks' && parameters?.strict_required_status_checks_policy === true
    && parameters.required_status_checks?.some(({ context, integration_id: app }) => context === gateName && app === actionsApp));
}
