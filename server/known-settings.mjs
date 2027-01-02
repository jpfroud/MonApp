/** Tous les réglages que lit cette version. Un essai compare cette liste au code : un réglage neuf s’y ajoute. */
export const knownSettings = [
  'CANEVIF_ACCESS_GRANTS_PER_DAY', 'CANEVIF_ACTIVITY_AUDIENCE', 'CANEVIF_ACTIVITY_SEATS_PER_OWNER', 'CANEVIF_ANCIENS',
  'CANEVIF_AUDIENCE_QUIZ_RANKING', 'CANEVIF_BOARD_CALLS', 'CANEVIF_BOARD_DESKS', 'CANEVIF_BOARD_GROUP_CALLS', 'CANEVIF_BOARD_NOTE_API',
  'CANEVIF_BOARD_RECORDING', 'CANEVIF_CALL_TURN_SECRET', 'CANEVIF_CALL_TURN_URLS', 'CANEVIF_CANVAS_WRITE_BATCHING', 'CANEVIF_CERTIFICAT',
  'CANEVIF_DB', 'CANEVIF_DEFAULT_LANGUAGE', 'CANEVIF_DEPARTURE_MS', 'CANEVIF_FILES_MAX_MIB', 'CANEVIF_GENERAL_ACCESS_ACCOUNTS',
  'CANEVIF_HSTS_SECONDS', 'CANEVIF_HTTPS', 'CANEVIF_HTTPS_CERT_FILE', 'CANEVIF_HTTPS_KEY_FILE', 'CANEVIF_HTTPS_NOM', 'CANEVIF_KEYS',
  'CANEVIF_LIVE_BOARD_EMBEDS', 'CANEVIF_MIND_MAP_BRANCH_STYLES', 'CANEVIF_OIDC_AUTO_LOGIN', 'CANEVIF_OIDC_CLIENT_ID', 'CANEVIF_OIDC_CLIENT_SECRET',
  'CANEVIF_OIDC_CLIENT_SECRET_FILE', 'CANEVIF_OIDC_ISSUER', 'CANEVIF_OIDC_SECRET_PATH', 'CANEVIF_ORGANIZATION_SSO_RUNTIME',
  'CANEVIF_PASSWORD_REGISTRATION', 'CANEVIF_PODS_MAX', 'CANEVIF_POD_IP', 'CANEVIF_POD_NAME', 'CANEVIF_POD_PORT', 'CANEVIF_POSTGRES_ACCOUNT',
  'CANEVIF_POSTGRES_OWNER', 'CANEVIF_PREVIOUS_STATIC', 'CANEVIF_PROJET', 'CANEVIF_PUBLIC_ORIGIN', 'CANEVIF_REGISTRATIONS_PER_NETWORK',
  'CANEVIF_SCIM_BIND_OIDC_SUBJECT', 'CANEVIF_SCIM_DIRECTORY_ID', 'CANEVIF_SCIM_ENROLL_MEMBERS', 'CANEVIF_SCIM_ORGANIZATION_ID',
  'CANEVIF_SCIM_TOKEN_EXPIRES_AT', 'CANEVIF_SCIM_TOKEN_SHA256', 'CANEVIF_SECURE_COOKIES', 'CANEVIF_STICKY_REACTION_NAMES',
  'CANEVIF_TRANSCRIPTION_CONFIG', 'CANEVIF_TRUSTED_PROXY_IPS', 'CANEVIF_VERSIONS_MAX_MIB', 'CANEVIF_VERSION_EMBEDS', 'CANEVIF_VISITOR_CONTRIBUTION',
  'CANEVIF_VISITOR_HISTORY_V13_STYLES', 'CANEVIF_VISITOR_LINKS',
];

/** Ceux de l’IA se vérifient à part ; ceux des essais ne règlent rien ; Kubernetes en ajoute d’autres, du nom du Service. */
const elsewhere = /^CANEVIF_(?:AI_|TEST_)|_SERVICE_(?:HOST|PORT)|_PORT(?:_\d+_(?:TCP|UDP)(?:_\w+)?)?$/u;

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}

/** Un nom mal écrit laisserait le réglage d’origine, sans rien dire. La valeur n’est jamais recopiée : ce peut être un secret. */
export function unknownSettings(env) {
  return Object.keys(env).filter(name => name.startsWith('CANEVIF_') && env[name] && !knownSettings.includes(name) && !elsewhere.test(name)).map(name => {
    const [closest] = knownSettings.map(known => ({ known, far: distance(name, known) })).filter(({ far }) => far <= 3).toSorted((a, b) => a.far - b.far);
    return `Canevif: ${name} is not a setting of this version and has no effect.${closest ? ` Did you mean ${closest.known}?` : ''}`;
  });
}
