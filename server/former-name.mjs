/**
 * L’ancien nom de Canevif, au seul endroit du produit où il reste (lot 80). La onzième préversion n’écrit que « canevif » ; elle lit encore ce
 * que la neuvième et la dixième ont laissé. Chaque partie dit quand la retirer. PowerShell a le même fichier : scripts/windows/ancien-nom.ps1.
 * Ce fichier sert aussi au navigateur : aucun module de Node ici.
 */

/**
 * À ne jamais changer ni retirer. Ce mot entre dans des empreintes, des clés dérivées et des textes scellés, dont le serveur n’a pas
 * l’original : le changer rendrait inutilisables les liens visiteurs, invitations, codes intégrés, rattachements SSO et brouillons existants.
 * Il est aussi dans les refus levés par les étapes de schéma livrées, qui ne se réécrivent pas. Il ne s’affiche nulle part.
 */
export const sealedName = 'monapp';

/** Ne jamais retirer : des tableaux enregistrés et des fichiers exportés commencent ainsi. */
const former = name => `monapp-${name}/1\n`;
const next = name => `canevif/${name}\n`;

/** Le début d’un tableau, d’un graphique ou d’un document tel que cette version l’écrit. */
export const writtenPrefix = next;

/** Le début que porte ce texte, ancien ou nouveau ; undefined pour un texte ordinaire. */
export function prefixOf(name, text) {
  if (typeof text !== 'string') return undefined;
  return [next(name), former(name)].find(prefix => text.startsWith(prefix));
}

/** Un jeton de connecteur donné avant la onzième sert jusqu’à son terme. À retirer quand le dernier a expiré. */
export const eitherName = '(?:monapp|canevif)';

/** Les refus levés par la base, dits au nouveau nom. */
export const renamedRefusal = message => message.replace(/^monapp_/u, 'canevif_');

/** À retirer à la treizième, comme tout ce qui suit. Une nouvelle installation ne se pose pas à côté de l’ancienne (former-installation.mjs). */
export const formerServices = ['monapp', 'monapp-postgres'];

/** Les réglages renommés par la onzième préversion : ignorer l’ancien nom rouvrirait en silence un accès fermé. */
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
 * Le message d’arrêt si un réglage porte encore son ancien nom, sinon undefined. Il ne cite que des noms, jamais une valeur.
 * Docker Compose ne transmet que les réglages qu’il connaît : ses fichiers rangent dans CANEVIF_ANCIENS* le nom des anciens.
 */
export function formerSettingRefusal(environment) {
  const unread = Object.entries(environment).flatMap(([name, value]) => /^CANEVIF_ANCIENS/u.test(name) ? value.split(/\s+/u) : []);
  const found = renamedSettings().filter(name => Object.hasOwn(environment, `MONAPP_${name}`) || unread.includes(`MONAPP_${name}`));
  if (!found.length) return undefined;
  return ['Canevif ne démarre pas : ces réglages portent leur ancien nom. Leur donner le nouveau, avec la même valeur :',
    ...found.map(name => `  MONAPP_${name} → CANEVIF_${name}`)].join('\n');
}

/**
 * Un onglet d’avant la onzième nomme son compte dans un en-tête que ce serveur ne lit plus : après un changement de compte, il agirait au nom
 * d’un autre. Il doit se recharger.
 */
export const isFormerPage = headers => Object.keys(headers).some(name => name.startsWith('x-monapp-'));

/** Un navigateur n’ajoute pas d’en-tête à une liaison en direct : une page y donne son onglet et, depuis la onzième, son nom. Une ancienne abîmerait un tableau qu’elle ne sait pas lire. */
export const isFormerLivePage = search => search.has('tab') && !search.has('page');

const cookiesOf = header => (header ?? '').split(';').map(part => part.trim()).filter(Boolean);
/** Un visiteur ou un participant n’a pas de compte pour se reconnecter : son témoin change de nom. Le serveur garde la vraie échéance. */
const carriedCookies = [['__Host-monapp_visitor', '__Host-canevif_visitor', 7 * 24 * 3600], ['__Host-monapp_activity', '__Host-canevif_activity', 3600]];
/** On se reconnecte une fois : ces témoins-là s’effacent. */
const droppedCookies = { monapp_session: '; HttpOnly; SameSite=Strict', '__Host-monapp-oidc': '; HttpOnly; Secure; SameSite=Lax' };

/**
 * Les anciens témoins d’une demande : `cookie`, l’en-tête à lire à la place du sien, et `answers`, les Set-Cookie à joindre à la réponse.
 * undefined quand il n’y en a pas. Un ancien témoin en double, mal formé, ou à côté du nouveau, s’efface sans rien donner.
 */
export function formerCookies(header) {
  const parts = cookiesOf(header);
  const named = name => parts.filter(part => part.startsWith(`${name}=`));
  const answers = [], added = [];
  for (const [old, name, lifetime] of carriedCookies) {
    const found = named(old);
    if (!found.length) continue;
    const token = found[0].slice(old.length + 1);
    if (found.length === 1 && !named(name).length && /^[A-Za-z0-9._-]{43,50}$/u.test(token)) {
      added.push(`${name}=${token}`);
      answers.push(`${name}=${token}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${lifetime}`);
    }
    answers.push(`${old}=; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=0`);
  }
  for (const [old, attributes] of Object.entries(droppedCookies)) if (named(old).length) answers.push(`${old}=; Path=/${attributes}; Max-Age=0`);
  return answers.length ? { cookie: [...parts, ...added].join('; '), answers } : undefined;
}

/** Ce que l’ancienne version a laissé dans le navigateur (src/former-storage.ts). */
export const formerStorage = {
  key: /^monapp(?=[-.:])/u,
  drafts: 'monapp-drafts', draftScope: /^\0monapp-/u, tableViews: 'monapp-table-views', typing: 'monapp-typing', caches: /^monapp-static-/u,
};
/** Une sélection copiée depuis un onglet ou un fichier d’avant. */
export const formerClipboard = { selection: 'application/x-monapp-selection', tags: 'application/x-monapp-tags', prefix: 'MonApp/1', link: 'monapp-linked-copy/v1' };

/** À l’entrée de chaque programme, avant de lire un réglage. */
export function stopOnFormerSettings() {
  const refusal = formerSettingRefusal(process.env);
  if (!refusal) return;
  console.error(refusal);
  process.exit(1);
}
