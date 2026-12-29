import { readFileSync, statSync } from 'node:fs';
import { isAbsolute, normalize } from 'node:path';
import { phrase } from '../phrase.mjs';

// Réglage de l’IA par l’exploitation, et par elle seule. Un réglage incomplet n’arrête pas Canevif : l’IA reste
// absente, et la vérification dit ce qui manque. Aucune valeur secrète ne sort de ce module dans un message.

/** Ce qu’un serveur compatible peut ne pas connaître. */
export const optionalAbilities = ['stream', 'json_schema', 'json_object', 'temperature', 'system', 'max_tokens'];
/** Réglages d’un modèle : le nom de la variable quand il n’y en a qu’un, et celui du champ dans le fichier des modèles. */
const fields = { BASE_URL: 'baseUrl', MODEL: 'model', LABEL: 'label', KEY_FILE: 'keyFile', CA_FILE: 'caFile', HEADERS_FILE: 'headersFile', PLAIN_HTTP_HOSTS: 'plainHttpHosts',
  TIMEOUT_SECONDS: 'timeoutSeconds', CONTEXT_TOKENS: 'contextTokens', OUTPUT_TOKENS: 'outputTokens', UNSUPPORTED: 'unsupported', EXTRA_BODY: 'extraBody', THINKING: 'thinking' };
const shared = ['MODELS_FILE', 'SECRETS_DIR', 'PERSON_PER_HOUR', 'SPACE_PER_HOUR', 'TOTAL_PER_HOUR', 'CONCURRENT', 'PERSONAL_BOARDS', 'SPACES'];
const spaceId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const modelLimit = 20;
const modelName = /^[a-z0-9][a-z0-9_-]{0,39}$/u;
const headerName = /^[!#$%&'*+.^_`|~0-9a-z-]+$/iu;
const headerValue = /^[\x20-\x7e]*$/u;
/** Ceux que le client écrit lui-même : les remplacer changerait le destinataire ou la forme de la demande. */
const reservedHeaders = new Set(['host', 'connection', 'content-length', 'content-type', 'transfer-encoding', 'accept', 'accept-encoding', 'upgrade', 'te', 'trailer', 'expect', 'proxy-authorization']);
/** Champs de la demande que l’exploitation ne remplace pas : ils portent le contenu, ou donneraient des outils au modèle. */
const reservedFields = new Set(['model', 'messages', 'stream', 'response_format', 'max_tokens', 'max_completion_tokens', 'tools', 'tool_choice', 'functions', 'function_call', 'n']);
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

class ConfigProblem extends Error {
  constructor(message) {
    super(message);
    this.spoken = message;
  }
}

function smallFile(path, name, limit) {
  if (!isAbsolute(path)) throw new ConfigProblem(phrase('{name} : indiquez un chemin absolu.', { name }));
  try {
    if (statSync(path).size > limit) throw new ConfigProblem(phrase('{name} : le fichier est trop gros.', { name }));
    return readFileSync(path, 'utf8').replace(/^\uFEFF/u, '');
  } catch (error) {
    if (error instanceof ConfigProblem) throw error;
    throw new ConfigProblem(phrase('{name} : le fichier est introuvable ou illisible par le compte de service.', { name }));
  }
}

/** Relus à chaque demande : remplacer le Secret suffit, sans redémarrer. */
export function readKey({ keyFile, names }) {
  if (!keyFile) return undefined;
  const name = names('KEY_FILE');
  const key = smallFile(keyFile, name, 16_384).trim();
  if (!key) throw new ConfigProblem(phrase('{name} : le fichier est vide.', { name }));
  if (!/^[\x21-\x7e]+$/u.test(key)) throw new ConfigProblem(phrase('{name} : la clé tient sur une ligne, sans espace ni accent.', { name }));
  return key;
}

export function readHeaders({ headersFile, names }) {
  if (!headersFile) return {};
  const name = names('HEADERS_FILE');
  let value;
  try { value = JSON.parse(smallFile(headersFile, name, 16_384)); }
  catch (error) {
    if (error instanceof ConfigProblem) throw error;
    throw new ConfigProblem(phrase('{name} : le fichier n’est pas un objet JSON.', { name }));
  }
  const entries = value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : undefined;
  if (!entries || entries.length > 20 || entries.some(([header, content]) => !headerName.test(header) || reservedHeaders.has(header.toLowerCase())
    || typeof content !== 'string' || !headerValue.test(content))) {
    throw new ConfigProblem(phrase('{name} : donnez un objet JSON de 20 en-têtes au plus, aux valeurs simples, sans ceux que Canevif écrit lui-même.', { name }));
  }
  return Object.fromEntries(entries);
}

/** Champs libres ajoutés à chaque demande, par exemple pour couper la réflexion d’un modèle. */
function readExtraBody(text, name) {
  let value;
  try { value = JSON.parse(text); } catch { /* Dit plus bas. */ }
  if (!value || typeof value !== 'object' || Array.isArray(value) || text.length > 4096 || Object.keys(value).some(key => reservedFields.has(key))) {
    throw new ConfigProblem(phrase('{name} : donnez un objet JSON court, sans les champs que Canevif écrit lui-même.', { name }));
  }
  return value;
}

function address(value, plainHosts, names) {
  const name = names('BASE_URL');
  let url;
  try { url = new URL(value); } catch { throw new ConfigProblem(phrase('{name} : l’adresse est invalide. Exemple : https://llm.exemple.fr/v1', { name })); }
  if (url.username || url.password || url.search || url.hash) throw new ConfigProblem(phrase('{name} : ni identifiant, ni paramètre dans l’adresse. La clé va dans {keyFile}.', { name, keyFile: names('KEY_FILE') }));
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ConfigProblem(phrase('{name} : l’adresse commence par https://.', { name }));
  if (url.protocol === 'http:' && !loopback.has(url.hostname) && !plainHosts.has(url.hostname)) {
    throw new ConfigProblem(phrase('{name} : HTTPS est exigé. Pour un serveur du réseau interne sans TLS, inscrivez son nom dans {hosts}.', { name, hosts: names('PLAIN_HTTP_HOSTS') }));
  }
  url.pathname = url.pathname.replace(/\/+$/u, '').replace(/\/chat\/completions$/u, '');
  return url;
}

const collector = problems => (work, fallback) => {
  try { return work(); } catch (error) {
    if (!(error instanceof ConfigProblem)) throw error;
    problems.push(error.spoken);
    return fallback;
  }
};

function integerIn(value, name, fallback, least, most) {
  if (value === undefined) return fallback;
  if (!/^\d{1,9}$/u.test(value) || Number(value) < least || Number(value) > most) throw new ConfigProblem(phrase('{name} : donnez un nombre entier de {least} à {most}.', { name, least, most }));
  return Number(value);
}

/** Un modèle branché. `read` donne un réglage en texte, `names` le nom sous lequel l’exploitation l’a écrit. */
function readModel(name, read, names, problems) {
  const attempt = collector(problems);
  const integer = (field, fallback, least, most) => attempt(() => integerIn(read(field), names(field), fallback, least, most), fallback);
  const list = field => (read(field) ?? '').split(',').map(item => item.trim()).filter(Boolean);
  if (!read('BASE_URL')) problems.push(phrase('{name} manque : l’adresse de base du serveur, par exemple https://llm.exemple.fr/v1', { name: names('BASE_URL') }));
  if (!read('MODEL')) problems.push(phrase('{name} manque : le nom du modèle, tel que le serveur le connaît.', { name: names('MODEL') }));
  const plainHosts = new Set(list('PLAIN_HTTP_HOSTS').map(host => host.toLowerCase()));
  const unsupported = list('UNSUPPORTED');
  if (unsupported.some(ability => !optionalAbilities.includes(ability))) problems.push(phrase('{name} : valeurs admises, {values}.', { name: names('UNSUPPORTED'), values: optionalAbilities.join(', ') }));
  const contextTokens = integer('CONTEXT_TOKENS', 8192, 2048, 2_000_000);
  const outputTokens = integer('OUTPUT_TOKENS', Math.min(2048, Math.floor(contextTokens / 4)), 256, 32_768);
  if (outputTokens > contextTokens / 2) problems.push(phrase('{name} : la réponse prend au plus la moitié de {context}.', { name: names('OUTPUT_TOKENS'), context: names('CONTEXT_TOKENS') }));
  if (![undefined, 'none'].includes(read('THINKING'))) problems.push(phrase('{name} : la seule valeur est none, pour un modèle qui ne réfléchit jamais avant de répondre.', { name: names('THINKING') }));
  const model = {
    name, names, model: read('MODEL'), label: read('LABEL')?.slice(0, 60),
    url: read('BASE_URL') && attempt(() => address(read('BASE_URL'), plainHosts, names)),
    keyFile: read('KEY_FILE'), headersFile: read('HEADERS_FILE'),
    ca: read('CA_FILE') && attempt(() => {
      const pem = smallFile(read('CA_FILE'), names('CA_FILE'), 1024 * 1024);
      if (!pem.includes('-----BEGIN CERTIFICATE-----')) throw new ConfigProblem(phrase('{name} : le fichier ne contient pas de certificat PEM.', { name: names('CA_FILE') }));
      return pem;
    }),
    extraBody: read('EXTRA_BODY') ? attempt(() => readExtraBody(read('EXTRA_BODY'), names('EXTRA_BODY')), {}) : {},
    timeoutMs: integer('TIMEOUT_SECONDS', 120, 5, 900) * 1000,
    contextTokens, outputTokens, unsupported: new Set(unsupported), thinkless: read('THINKING') === 'none',
  };
  attempt(() => { readKey(model); });
  attempt(() => { readHeaders(model); });
  return model;
}

const plainRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Plusieurs modèles : `{ "default": …, "functions": { "themes": … }, "models": [ { "name": …, "baseUrl": …, "model": … } ] }`. */
function readModelsFile(path, secrets, functions, problems) {
  const source = 'CANEVIF_AI_MODELS_FILE';
  let value;
  const text = smallFile(path, source, 256 * 1024);
  try { value = JSON.parse(text); } catch { throw new ConfigProblem(phrase('{name} : le fichier n’est pas du JSON valide.', { name: source })); }
  if (!plainRecord(value) || !Array.isArray(value.models) || !value.models.length || value.models.length > modelLimit || !value.models.every(plainRecord)
    || Object.keys(value).some(key => !['default', 'functions', 'models'].includes(key))) {
    throw new ConfigProblem(phrase('{name} : donnez "models", une liste de 1 à {max} modèles, et au besoin "default" et "functions".', { name: source, max: modelLimit }));
  }
  const known = Object.values(fields);
  const models = new Map();
  for (const [index, entry] of value.models.entries()) {
    const { name } = entry;
    if (typeof name !== 'string' || !modelName.test(name) || models.has(name)) {
      problems.push(phrase('{file}, modèle {number} : "name" est un nom court et unique, en minuscules, chiffres et tirets.', { file: source, number: index + 1 }));
      continue;
    }
    const wrong = Object.keys(entry).filter(key => key !== 'name' && !known.includes(key));
    if (wrong.length) problems.push(phrase('Modèle « {name} » : champ inconnu. Une clé s’écrit dans un fichier, jamais ici : son chemin va dans "keyFile".', { name }));
    const read = field => {
      const given = entry[fields[field]];
      if (given === undefined || given === null) return undefined;
      if (field === 'EXTRA_BODY') return JSON.stringify(given);
      return (Array.isArray(given) ? given.join(',') : String(given)).trim() || undefined;
    };
    // Qui écrit cette liste n’a pas forcément le droit de lire les secrets : il ne peut pas en désigner un autre, comme celui du SSO.
    const outside = ['keyFile', 'headersFile'].filter(key => entry[key] !== undefined && !(typeof entry[key] === 'string' && normalize(entry[key]).startsWith(`${secrets}/`)));
    if (outside.length) { problems.push(phrase('Modèle « {name} », "{field}" : le fichier se trouve dans le dossier {folder}, que règle CANEVIF_AI_SECRETS_DIR.', { name, field: outside[0], folder: secrets })); continue; }
    if (value.models.length > 1 && !String(entry.label ?? '').trim()) problems.push(phrase('Modèle « {name} », "label" manque : le nom montré aux personnes avant leur premier envoi vers ce modèle.', { name }));
    models.set(name, readModel(name, read, field => phrase('Modèle « {name} », "{field}"', { name, field: fields[field] }), problems));
  }
  const first = value.default ?? value.models[0].name;
  if (!models.has(first)) problems.push(phrase('{name} : "default" nomme un modèle de la liste.', { name: source }));
  const chosen = value.functions ?? {};
  if (!plainRecord(chosen) || Object.entries(chosen).some(([feature, name]) => functions && !functions.includes(feature) || !models.has(name))) {
    problems.push(functions
      ? phrase('{name} : "functions" associe une fonction à un modèle de la liste. Fonctions : {functions}.', { name: source, functions: functions.join(', ') })
      : phrase('{name} : "functions" associe une fonction à un modèle de la liste.', { name: source }));
  }
  return { models, first, chosen };
}

/**
 * `{ configured: false }` sans réglage ; sinon les réglages, ou les problèmes qui les rendent inutilisables. Un seul modèle tient dans des
 * variables ; plusieurs, dans un fichier. `functions` nomme les fonctions auxquelles l’exploitation peut donner un modèle.
 */
export function readAiConfig(env, functions) {
  const read = name => env[`CANEVIF_AI_${name}`]?.trim() || undefined;
  const single = Object.keys(fields).filter(read);
  if (!single.length && !shared.some(read)) return { configured: false, problems: [] };
  const problems = [];
  const attempt = collector(problems);
  const integer = (name, fallback, least, most) => attempt(() => integerIn(read(name), `CANEVIF_AI_${name}`, fallback, least, most), fallback);
  let found;
  if (read('MODELS_FILE')) {
    if (single.length) problems.push(phrase('CANEVIF_AI_MODELS_FILE décrit déjà les modèles : retirez {names}.', { names: single.map(name => `CANEVIF_AI_${name}`).join(', ') }));
    found = attempt(() => readModelsFile(read('MODELS_FILE'), normalize(read('SECRETS_DIR') ?? '/run/secrets/canevif-ai').replace(/\/+$/u, ''), functions, problems));
  } else {
    const model = readModel('principal', read, name => `CANEVIF_AI_${name}`, problems);
    found = { models: new Map([[model.name, model]]), first: model.name, chosen: {} };
  }
  const personal = read('PERSONAL_BOARDS') ?? '1';
  if (!['0', '1'].includes(personal)) problems.push(phrase('CANEVIF_AI_PERSONAL_BOARDS : 1 permet l’IA sur les tableaux hors d’un espace, 0 la refuse.'));
  const spaces = read('SPACES')?.toLowerCase().split(/[\s,]+/u).filter(Boolean) ?? null;
  if (spaces && !spaces.every(id => spaceId.test(id))) problems.push(phrase('CANEVIF_AI_SPACES : donnez les identifiants des espaces autorisés, séparés par des virgules.'));
  const limits = { person: integer('PERSON_PER_HOUR', 60, 1, 10_000), space: integer('SPACE_PER_HOUR', 600, 1, 100_000),
    total: integer('TOTAL_PER_HOUR', 3000, 1, 1_000_000), concurrent: integer('CONCURRENT', 4, 1, 100) };
  return { configured: true, problems, ...(!problems.length && { settings: { ...found, limits, personalBoards: personal === '1', spaces } }) };
}
