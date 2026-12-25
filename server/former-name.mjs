/**
 * L’ancien et le nouveau nom de Canevif, au seul endroit où ils se croisent (lot 80). La onzième préversion écrira « canevif » ; celle-ci sait
 * déjà le lire, pour qu’un retour en arrière ne perde rien, et n’écrit encore que l’ancien nom.
 * Ce fichier sert aussi au navigateur : aucun module de Node ici.
 */

const former = name => `monapp-${name}/1\n`;
const next = name => `canevif/${name}\n`;

/** Le début d’un tableau, d’un graphique ou d’un document tel que cette version l’écrit. */
export const writtenPrefix = former;

/** Le début que porte ce texte, ancien ou nouveau ; undefined pour un texte ordinaire. */
export function prefixOf(name, text) {
  if (typeof text !== 'string') return undefined;
  return [former(name), next(name)].find(prefix => text.startsWith(prefix));
}

/** Les réglages que la onzième préversion renomme : ici, leur nouveau nom ne serait pas lu, et un accès fermé se rouvrirait en silence. */
const renamedSettings = () => `ACTIVITY_AUDIENCE AI_BASE_URL AI_CA_FILE AI_CONCURRENT AI_CONTEXT_TOKENS AI_EXTRA_BODY AI_HEADERS_FILE AI_KEY_FILE AI_LABEL
AI_MODEL AI_MODELS_FILE AI_OUTPUT_TOKENS AI_PERSONAL_BOARDS AI_PERSON_PER_HOUR AI_PLAIN_HTTP_HOSTS AI_SECRETS_DIR AI_SPACE_PER_HOUR AI_THINKING
AI_TIMEOUT_SECONDS AI_TOTAL_PER_HOUR AI_UNSUPPORTED AUDIENCE_QUIZ_RANKING BOARD_CALLS BOARD_DESKS BOARD_GROUP_CALLS BOARD_NOTE_API BOARD_RECORDING
CALL_TURN_SECRET CALL_TURN_URLS CANVAS_WRITE_BATCHING DB DEFAULT_LANGUAGE GENERAL_ACCESS_ACCOUNTS HTTPS HTTPS_CERT_FILE HTTPS_KEY_FILE KEYS
LIVE_BOARD_EMBEDS MCP_BOARD_ID MCP_ORIGIN MCP_READ_TOKEN MCP_TEXT MIND_MAP_BRANCH_STYLES OIDC_AUTO_LOGIN OIDC_CLIENT_ID OIDC_CLIENT_SECRET
OIDC_CLIENT_SECRET_FILE OIDC_ISSUER ORGANIZATION_SSO_RUNTIME PASSWORD_REGISTRATION PODS_MAX POD_IP POD_NAME POD_PORT POSTGRES_ACCOUNT POSTGRES_OWNER
PREVIOUS_STATIC PUBLIC_ORIGIN RELAY_RECOVERY RELAY_STANDBY_ON_STALE_VOLUME SCIM_BIND_OIDC_SUBJECT SCIM_DIRECTORY_ID SCIM_ENROLL_MEMBERS
SCIM_ORGANIZATION_ID SCIM_TOKEN_EXPIRES_AT SCIM_TOKEN_SHA256 SECURE_COOKIES STICKY_REACTION_NAMES TRANSCRIPTION_CONFIG TRUSTED_PROXY_IPS
VERSION_EMBEDS VISITOR_CONTRIBUTION VISITOR_HISTORY_V13_STYLES VISITOR_LINKS`.split(/\s+/u);

/**
 * Le message d’arrêt si un réglage porte son nouveau nom, sinon undefined. Il ne cite que des noms, jamais une valeur.
 * Docker Compose ne transmet que les réglages qu’il connaît : ses fichiers rangent dans CANEVIF_NON_LUS* le nom des autres.
 */
export function nextSettingRefusal(environment) {
  const unread = Object.entries(environment).flatMap(([name, value]) => /^CANEVIF_NON_LUS/u.test(name) ? value.split(/\s+/u) : []);
  const found = renamedSettings().filter(name => Object.hasOwn(environment, `CANEVIF_${name}`) || unread.includes(`CANEVIF_${name}`));
  if (!found.length) return undefined;
  return ['Canevif ne démarre pas : cette version ne lit pas ces réglages sous leur nouveau nom. Leur redonner le nom attendu ici :',
    ...found.map(name => `  CANEVIF_${name} → MONAPP_${name}`)].join('\n');
}

/**
 * Un onglet de la onzième préversion resté ouvert nomme son compte dans un en-tête que ce serveur ne lit pas : après un changement de compte,
 * il agirait au nom d’un autre. Il doit se recharger. Aucune page de cette version n’envoie d’en-tête x-canevif-*.
 */
export const isNextPage = headers => Object.keys(headers).some(name => name.startsWith('x-canevif-') && name !== 'x-canevif-relay');

/** À l’entrée de chaque programme, avant de lire un réglage. */
export function stopOnNextSettings() {
  const refusal = nextSettingRefusal(process.env);
  if (!refusal) return;
  console.error(refusal);
  process.exit(1);
}
