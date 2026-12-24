import { AiFailure } from './provider.mjs';
import { firstJson } from './text.mjs';

const causes = {
  dns: 'Le nom du serveur est introuvable. Vérifiez l’adresse de base et le DNS vu par Canevif.',
  unreachable: 'Le serveur ne répond pas à cette adresse. Vérifiez le port, qu’il tourne, et la règle réseau de sortie.',
  tls: 'Le certificat du serveur n’est pas reconnu. Donnez l’autorité interne au réglage de l’autorité (CA_FILE ou caFile), et vérifiez le nom et la date du certificat.',
  not_internal: 'Ce nom déclaré sans TLS mène à une adresse hors du réseau interne. Utilisez HTTPS.',
  redirected: 'Le serveur redirige vers une autre adresse. Canevif ne suit aucune redirection : indiquez l’adresse finale.',
  key_file: 'Le fichier de la clé ou des en-têtes est illisible ou vide.',
  key_refused: 'Le serveur refuse la clé, ou la clé manque. Vérifiez le Secret et les droits de cette clé sur le modèle.',
  model_unknown: 'Le serveur ne connaît pas ce modèle. Vérifiez le nom du modèle.',
  path_unknown: 'L’adresse ne mène pas à une API compatible OpenAI. Elle finit d’ordinaire par /v1.',
  timeout: 'Le serveur n’a pas répondu dans le délai réglé.',
  provider_busy: 'Le serveur est saturé ou limite le nombre de demandes.',
  provider_down: 'Le serveur a rendu une erreur interne. Consultez son journal.',
  too_long: 'Le serveur juge la demande trop longue. Son contexte est très petit : vérifiez son réglage et le contexte donné à Canevif.',
  cut: 'Le modèle a été coupé avant de répondre. S’il réfléchit avant de répondre, coupez sa réflexion par les champs libres (EXTRA_BODY ou extraBody) ou allongez la réponse (OUTPUT_TOKENS ou outputTokens).',
  empty: 'Le modèle a rendu une réponse vide.',
  unreadable: 'La réponse n’est pas celle d’une API compatible OpenAI.',
  oversized: 'La réponse est démesurée.',
  refused: 'Le serveur refuse la demande. Consultez son journal.',
};
const named = { stream: 'diffusion au fil de l’eau', json_schema: 'réponse selon un schéma', json_object: 'réponse en JSON', temperature: 'température', system: 'consigne système', max_tokens: 'max_tokens (remplacé par max_completion_tokens)' };

/**
 * Vérifie chaque modèle branché, du réglage à une vraie réponse, et dit en clair ce qui manque et ce que son serveur sait faire. Aucun contenu
 * de tableau n’est envoyé, aucune clé n’est montrée. Chaque ligne : `state` vaut `ok`, `warning` ou `error`.
 */
export async function diagnoseAi({ config, providers }, signal) {
  if (!config.configured) return { state: 'off', steps: [{ state: 'warning', label: 'Réglage', detail: 'Aucun réglage : l’IA est absente de l’interface. Commencez par MONAPP_AI_BASE_URL et MONAPP_AI_MODEL, ou par MONAPP_AI_MODELS_FILE.' }] };
  if (!providers) return { state: 'error', steps: config.problems.map(detail => ({ state: 'error', label: 'Réglage', detail })) };
  const { models, first, chosen } = config.settings;
  const steps = [{ state: 'ok', label: 'Réglage', detail: models.size > 1 ? `Complet : ${models.size} modèles, « ${first} » par défaut.` : 'Complet.' }];
  // Les modèles se vérifient ensemble : un serveur lent n’allonge pas l’attente des autres.
  const checked = await Promise.all(Array.from(models.values(), async settings => {
    const found = await diagnoseModel(settings, providers.get(settings.name), signal);
    if (models.size === 1) return found;
    const uses = Object.entries(chosen).filter(([, name]) => name === settings.name).map(([feature]) => feature);
    const role = [settings.name === first && 'par défaut', uses.length && `pour ${uses.join(', ')}`].filter(Boolean).join(', ');
    return found.map(step => ({ ...step, label: `${settings.label ?? settings.name}${role ? ` (${role})` : ''} · ${step.label}` }));
  }));
  steps.push(...checked.flat());
  return { state: steps.some(({ state }) => state === 'error') ? 'error' : 'ok', steps };
}

async function diagnoseModel({ model, contextTokens, thinkless }, provider, signal) {
  const steps = [];
  const attempt = async (label, work) => {
    try { steps.push({ label, ...await work() }); return true; } catch (error) {
      if (!(error instanceof AiFailure)) throw error;
      steps.push({ state: 'error', label, detail: `${causes[error.reason] ?? causes.refused}${error.status ? ` (code ${error.status})` : ''}` });
      return false;
    }
  };
  provider.forget();
  let announced;
  const reached = await attempt('Connexion', async () => {
    const models = await provider.models(signal);
    if (!models) return { state: 'ok', detail: 'Le serveur répond. Il n’annonce pas ses modèles.' };
    announced = models.find(({ id }) => id === model);
    if (announced) return { state: 'ok', detail: `Le serveur répond et annonce le modèle ${model}.` };
    const others = models.slice(0, 10).map(({ id }) => id.slice(0, 80));
    return { state: 'warning', detail: `Le serveur répond, mais n’annonce pas le modèle ${model}.${others.length ? ` Il annonce : ${others.join(', ')}${models.length > 10 ? '…' : ''}.` : ''}` };
  });
  if (!reached) return steps;
  if (announced?.context) {
    steps.push(announced.context < contextTokens
      ? { state: 'error', label: 'Contexte', detail: `Le serveur annonce ${announced.context} jetons, Canevif est réglé sur ${contextTokens} : baissez ce réglage.` }
      : { state: 'ok', label: 'Contexte', detail: `Le serveur annonce ${announced.context} jetons ; Canevif en emploie ${contextTokens}.` });
  }
  const started = Date.now();
  const answered = await attempt('Réponse', async () => {
    await provider.complete({ messages: [{ role: 'system', content: 'Tu réponds en un mot.' }, { role: 'user', content: 'Réponds « prêt ».' }], maxTokens: provider.outputTokens }, signal);
    return { state: 'ok', detail: `Le modèle répond en ${((Date.now() - started) / 1000).toFixed(1).replace('.', ',')} s, ${provider.traits().streamed ? 'au fil de l’eau' : 'd’un seul bloc'}.` };
  });
  if (!answered) return steps;
  await attempt('Réponse structurée', async () => {
    const schema = { type: 'object', additionalProperties: false, required: ['n'], properties: { n: { type: 'array', items: { type: 'integer' } } } };
    const { text } = await provider.complete({ schema, maxTokens: provider.outputTokens, messages: [{ role: 'system', content: 'Tu réponds en JSON.' },
      { role: 'user', content: 'Range les nombres 3, 1 et 2 dans l’ordre. Réponds seulement par un objet JSON de cette forme : {"n":[…]}' }] }, signal);
    return Array.isArray(firstJson(text)?.n) ? { state: 'ok', detail: 'Le modèle rend le JSON demandé.' }
      : { state: 'warning', detail: 'Le modèle ne rend pas le JSON demandé : regrouper échouera souvent. Choisissez un modèle plus grand.' };
  });
  const { without, thinks } = provider.traits();
  if (thinks) steps.push({ state: 'ok', label: 'Réflexion', detail: 'Le modèle réfléchit avant de répondre. Canevif ne montre jamais cette réflexion, mais elle prend du temps et de la place dans la réponse : les champs libres peuvent la couper.' });
  else if (!thinkless) steps.push({ state: 'ok', label: 'Affichage', detail: 'Une réponse se montre une fois complète, car Canevif ignore si ce modèle réfléchit parfois avant de répondre. S’il ne le fait jamais, réglez THINKING (ou thinking) sur none : le texte s’affichera au fil de l’eau.' });
  if (without.length) steps.push({ state: 'ok', label: 'Options', detail: `Canevif se passe de : ${without.map(name => named[name]).join(', ')}.` });
  const images = await provider.acceptsImages(signal).catch(error => { if (error instanceof AiFailure) return undefined; throw error; });
  steps.push({ state: 'ok', label: 'Images', detail: `${images === undefined ? 'Non vérifié' : images ? 'Le serveur en accepte' : 'Le serveur les refuse'}. Aucune fonction n’en envoie.` });
  return steps;
}
