import { phrase, spoken } from '../phrase.mjs';
import { AiFailure } from './provider.mjs';
import { firstJson } from './text.mjs';

const causes = {
  dns: phrase('Le nom du serveur est introuvable. Vérifiez l’adresse de base et le DNS vu par Canevif.'),
  unreachable: phrase('Le serveur ne répond pas à cette adresse. Vérifiez le port, qu’il tourne, et la règle réseau de sortie.'),
  tls: phrase('Le certificat du serveur n’est pas reconnu. Donnez l’autorité interne au réglage de l’autorité (CA_FILE ou caFile), et vérifiez le nom et la date du certificat.'),
  not_internal: phrase('Ce nom déclaré sans TLS mène à une adresse hors du réseau interne. Utilisez HTTPS.'),
  redirected: phrase('Le serveur redirige vers une autre adresse. Canevif ne suit aucune redirection : indiquez l’adresse finale.'),
  key_file: phrase('Le fichier de la clé ou des en-têtes est illisible ou vide.'),
  key_refused: phrase('Le serveur refuse la clé, ou la clé manque. Vérifiez le Secret et les droits de cette clé sur le modèle.'),
  model_unknown: phrase('Le serveur ne connaît pas ce modèle. Vérifiez le nom du modèle.'),
  path_unknown: phrase('L’adresse ne mène pas à une API compatible OpenAI. Elle finit d’ordinaire par /v1.'),
  timeout: phrase('Le serveur n’a pas répondu dans le délai réglé.'),
  provider_busy: phrase('Le serveur est saturé ou limite le nombre de demandes.'),
  provider_down: phrase('Le serveur a rendu une erreur interne. Consultez son journal.'),
  too_long: phrase('Le serveur juge la demande trop longue. Son contexte est très petit : vérifiez son réglage et le contexte donné à Canevif.'),
  cut: phrase('Le modèle a été coupé avant de répondre. S’il réfléchit avant de répondre, coupez sa réflexion par les champs libres (EXTRA_BODY ou extraBody) ou allongez la réponse (OUTPUT_TOKENS ou outputTokens).'),
  empty: phrase('Le modèle a rendu une réponse vide.'),
  unreadable: phrase('La réponse n’est pas celle d’une API compatible OpenAI.'),
  oversized: phrase('La réponse est démesurée.'),
  refused: phrase('Le serveur refuse la demande. Consultez son journal.'),
};
const abilities = {
  stream: phrase('diffusion au fil de l’eau'), json_schema: phrase('réponse selon un schéma'), json_object: phrase('réponse en JSON'), temperature: phrase('température'),
  system: phrase('consigne système'), max_tokens: phrase('max_tokens (remplacé par max_completion_tokens)'),
};

/**
 * Vérifie chaque modèle branché, du réglage à une vraie réponse, et dit en clair ce qui manque et ce que son serveur sait faire. Aucun contenu
 * de tableau n’est envoyé, aucune clé n’est montrée. Chaque ligne : `state` vaut `ok`, `warning` ou `error`.
 */
export async function diagnoseAi(assistant, signal) {
  const { state, steps } = await examine(assistant, signal);
  return { state, steps: steps.map(step => {
    const [label, detail] = [spoken(step.label), spoken(step.detail)];
    return { state: step.state, label: label.message, detail: detail.message, labelPhrase: label.phrase, detailPhrase: detail.phrase };
  }) };
}

async function examine({ config, providers }, signal) {
  if (!config.configured) return { state: 'off', steps: [{ state: 'warning', label: phrase('Réglage'), detail: phrase('Aucun réglage : l’IA est absente de l’interface. Commencez par CANEVIF_AI_BASE_URL et CANEVIF_AI_MODEL, ou par CANEVIF_AI_MODELS_FILE.') }] };
  if (!providers) return { state: 'error', steps: config.problems.map(detail => ({ state: 'error', label: phrase('Réglage'), detail })) };
  const { models, first, chosen } = config.settings;
  const steps = [{ state: 'ok', label: phrase('Réglage'), detail: models.size > 1 ? phrase('Complet : {count} modèles, « {name} » par défaut.', { count: models.size, name: first }) : phrase('Complet.') }];
  // Les modèles se vérifient ensemble : un serveur lent n’allonge pas l’attente des autres.
  const checked = await Promise.all(Array.from(models.values(), async settings => {
    const found = await diagnoseModel(settings, providers.get(settings.name), signal);
    if (models.size === 1) return found;
    const uses = Object.entries(chosen).filter(([, name]) => name === settings.name).map(([feature]) => feature);
    const name = settings.label ?? settings.name;
    const functions = uses.join(', ');
    const placed = step => settings.name !== first ? uses.length ? phrase('{name} (pour {functions}) · {step}', { name, functions, step }) : phrase('{name} · {step}', { name, step })
      : uses.length ? phrase('{name} (par défaut, pour {functions}) · {step}', { name, functions, step }) : phrase('{name} (par défaut) · {step}', { name, step });
    return found.map(step => ({ ...step, label: placed(step.label) }));
  }));
  steps.push(...checked.flat());
  return { state: steps.some(({ state }) => state === 'error') ? 'error' : 'ok', steps };
}

async function diagnoseModel({ model, contextTokens, thinkless }, provider, signal) {
  const steps = [];
  const attempt = async (label, work) => {
    try { steps.push({ label, ...await work() }); return true; } catch (error) {
      if (!(error instanceof AiFailure)) throw error;
      steps.push({ state: 'error', label, detail: error.status ? phrase('{reason} (code {status})', { reason: causes[error.reason] ?? causes.refused, status: error.status }) : causes[error.reason] ?? causes.refused });
      return false;
    }
  };
  provider.forget();
  let announced;
  const reached = await attempt(phrase('Connexion'), async () => {
    const models = await provider.models(signal);
    if (!models) return { state: 'ok', detail: phrase('Le serveur répond. Il n’annonce pas ses modèles.') };
    announced = models.find(({ id }) => id === model);
    if (announced) return { state: 'ok', detail: phrase('Le serveur répond et annonce le modèle {model}.', { model }) };
    const others = models.slice(0, 10).map(({ id }) => id.slice(0, 80));
    return { state: 'warning', detail: others.length
      ? phrase('Le serveur répond, mais n’annonce pas le modèle {model}. Il annonce : {models}.', { model, models: `${others.join(', ')}${models.length > 10 ? '…' : ''}` })
      : phrase('Le serveur répond, mais n’annonce pas le modèle {model}.', { model }) };
  });
  if (!reached) return steps;
  if (announced?.context) {
    steps.push(announced.context < contextTokens
      ? { state: 'error', label: phrase('Contexte'), detail: phrase('Le serveur annonce {announced} jetons, Canevif est réglé sur {used} : baissez ce réglage.', { announced: announced.context, used: contextTokens }) }
      : { state: 'ok', label: phrase('Contexte'), detail: phrase('Le serveur annonce {announced} jetons ; Canevif en emploie {used}.', { announced: announced.context, used: contextTokens }) });
  }
  const started = Date.now();
  const answered = await attempt(phrase('Réponse'), async () => {
    await provider.complete({ messages: [{ role: 'system', content: 'Tu réponds en un mot.' }, { role: 'user', content: 'Réponds « prêt ».' }], maxTokens: provider.outputTokens }, signal);
    const [whole, tenth] = ((Date.now() - started) / 1000).toFixed(1).split('.');
    return { state: 'ok', detail: provider.traits().streamed ? phrase('Le modèle répond en {whole},{tenth} s, au fil de l’eau.', { whole, tenth })
      : phrase('Le modèle répond en {whole},{tenth} s, d’un seul bloc.', { whole, tenth }) };
  });
  if (!answered) return steps;
  await attempt(phrase('Réponse structurée'), async () => {
    const schema = { type: 'object', additionalProperties: false, required: ['n'], properties: { n: { type: 'array', items: { type: 'integer' } } } };
    const { text } = await provider.complete({ schema, maxTokens: provider.outputTokens, messages: [{ role: 'system', content: 'Tu réponds en JSON.' },
      { role: 'user', content: 'Range les nombres 3, 1 et 2 dans l’ordre. Réponds seulement par un objet JSON de cette forme : {"n":[…]}' }] }, signal);
    return Array.isArray(firstJson(text)?.n) ? { state: 'ok', detail: phrase('Le modèle rend le JSON demandé.') }
      : { state: 'warning', detail: phrase('Le modèle ne rend pas le JSON demandé : regrouper échouera souvent. Choisissez un modèle plus grand.') };
  });
  const { without, thinks } = provider.traits();
  if (thinks) steps.push({ state: 'ok', label: phrase('Réflexion'), detail: phrase('Le modèle réfléchit avant de répondre. Canevif ne montre jamais cette réflexion, mais elle prend du temps et de la place dans la réponse : les champs libres peuvent la couper.') });
  else if (!thinkless) steps.push({ state: 'ok', label: phrase('Affichage'), detail: phrase('Une réponse se montre une fois complète, car Canevif ignore si ce modèle réfléchit parfois avant de répondre. S’il ne le fait jamais, réglez THINKING (ou thinking) sur none : le texte s’affichera au fil de l’eau.') });
  if (without.length) steps.push({ state: 'ok', label: phrase('Options'), detail: phrase('Canevif se passe de : {abilities}.', { abilities: without.map(name => abilities[name]).reduce((list, item) => phrase('{list}, {item}', { list, item })) }) });
  const images = await provider.acceptsImages(signal).catch(error => { if (error instanceof AiFailure) return undefined; throw error; });
  steps.push({ state: 'ok', label: phrase('Images'), detail: images === undefined ? phrase('Non vérifié. Aucune fonction n’en envoie.')
    : images ? phrase('Le serveur en accepte. Aucune fonction n’en envoie.') : phrase('Le serveur les refuse. Aucune fonction n’en envoie.') });
  return steps;
}
