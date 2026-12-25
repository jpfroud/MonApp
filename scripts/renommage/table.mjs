/**
 * Lot 80 : table de correspondance entre l’ancien nom et Canevif. Rien ne se remplace hors de cette table : un nom qu’elle ne connaît pas
 * arrête l’outil (renommer.mjs), qui dit où il se trouve.
 */

/** Variables d’environnement connues. Une variable née depuis (lots 77 et 79) s’ajoute ici après avoir décidé de son sort. */
export const variables = `ACTION_TIMEOUT ACTIVITY_AUDIENCE AI_BASE_URL AI_CA_FILE AI_CONCURRENT AI_CONTEXT_TOKENS AI_EXTRA_BODY AI_HEADERS_FILE AI_KEY_FILE
AI AI_LABEL AI_MODEL AI_MODELS_FILE AI_OUTPUT_TOKENS AI_PERSONAL_BOARDS AI_PERSON_PER_HOUR AI_PLAIN_HTTP_HOSTS AI_SECRETS_DIR AI_SPACE_PER_HOUR
AI_THINKING AI_TIMEOUT_SECONDS AI_TOTAL_PER_HOUR AI_UNSUPPORTED ALL_BROWSERS AREA_TABLE AUDIENCE_QUIZ_RANKING BOARD_CALLS BOARD_DESKS
BOARD_GROUP_CALLS BOARD_NOTE_API BOARD_RECORDING BOARD_TAGS_PREVIOUS BROWSER BROWSER_SHARD CALL_TURN_SECRET CALL_TURN_URLS CANVAS_BOUNDS_PREVIOUS
CANVAS_WRITE_BATCHING CELL_LINKS_PREVIOUS_SERVER CELL_LISTS_PREVIOUS_SERVER COMMENT_PLACES_PREVIOUS CONNECTION_LABEL_PREVIOUS_SERVER
CONNECTION_STYLE_PREVIOUS DB DEFAULT_LANGUAGE EMBED_BROWSER_CERTS FRAME_APPEARANCE_PREVIOUS_VALIDATION FRAME_VEIL_PREVIOUS_SERVER
FREE_TEXT_STYLE_PREVIOUS_55 FREE_TEXT_STYLE_PREVIOUS_B101 GENERAL_ACCESS_ACCOUNTS HIGHLIGHT_PREVIOUS_SERVER HTTPS HTTPS_CERT_FILE HTTPS_KEY_FILE
IMAGE_CROP_PREVIOUS_SERVER KEYS LABEL_ROTATION_PREVIOUS LIVE_BOARD_EMBEDS MCP_BOARD_ID MCP_ORIGIN MCP_READ_TOKEN MCP_TEXT
MIND_MAP_BRANCH_PREVIOUS_DIST MIND_MAP_BRANCH_PREVIOUS_SERVER MIND_MAP_BRANCH_STYLES MIND_MAP_STYLE_PREVIOUS_2C MIND_MAP_STYLE_PREVIOUS_55
MIND_MAP_STYLE_PREVIOUS_B101 NODE_IMAGE OBJECT_ACTIVITY_PREVIOUS OBJECT_CONVERSION_PREVIOUS OBJECT_EDITOR_PREVIOUS OBJECT_RICH_FONT_PREVIOUS OIDC
OIDC_AUTO_LOGIN OIDC_BROWSER_CERTS OIDC_CLIENT_ID OIDC_CLIENT_SECRET OIDC_CLIENT_SECRET_FILE OIDC_ISSUER ORGANIZATION_SSO_RUNTIME
OUTLINE_FRAMES_PREVIOUS_SERVER OUTLINE_INSTRUCTIONS_PREVIOUS_SERVER OUTLINE_PARAGRAPHS_PREVIOUS_SERVER OUTLINE_TITLES_PREVIOUS_SERVER
PARAGRAPH_FOCUS_PREVIOUS_DIST PASSWORD_REGISTRATION PICTOGRAM_PREVIOUS_SERVER PLANNER_PREVIOUS PODS_MAX PODS_TRIAL POD_IP POD_NAME POD_PORT
POSTGRES_ACCOUNT POSTGRES_OWNER PREVIOUS_STATIC PUBLIC_ORIGIN RELAY_RECOVERY RELAY_STANDBY_ON_STALE_VOLUME ROLLING RUNTIME_IMAGE
SCIM_BIND_OIDC_SUBJECT SCIM_DIRECTORY_ID SCIM_ENROLL_MEMBERS SCIM_ORGANIZATION_ID SCIM_TOKEN_EXPIRES_AT SCIM_TOKEN_SHA256 SECURE_COOKIES
SHAPE_ROTATION_PREVIOUS SHOTS SLOW_HTTP SLOW_LIVE STICKY_APPEARANCE_PREVIOUS_SERVER STICKY_FILL_PREVIOUS_SERVER STICKY_REACTIONS_PREVIOUS
STICKY_REACTION_NAMES STICKY_RICH_FONT_PREVIOUS STICKY_STYLE_PREVIOUS STICKY_TAGS_PREVIOUS_B101 STICKY_TAGS_PREVIOUS_FE4
STICKY_TEXT_SIZE_PREVIOUS_SERVER STICKY_TYPOGRAPHY_PREVIOUS_SERVER T008_PREVIOUS_ARCHIVE_SERVER T008_PREVIOUS_SERVER T213_T212_SERVER
T247_T246_SUPPORT TABLE_COPY_PREVIOUS_STORE TABLE_VIEW_PREVIOUS TEST_CALL_TURN_SECRET TEST_CALL_TURN_URL TEST_FOLDER TEST_PORT TEST_PRESENCE_COMMITS
TEXTS TEXT_BACKGROUND_PREVIOUS TRANSCRIPTION_CONFIG TRUSTED_PROXY_IPS VERSION_EMBEDS VISITOR_COLOR_PREVIOUS_SERVER VISITOR_CONTRIBUTION
VISITOR_HISTORY_V13_STYLES VISITOR_LINKS VISITOR_PEN_PREVIOUS_SERVER WORKSHOP_DUPLICATE_PREVIOUS WORKSHOP_PASTE_PREVIOUS WORKSHOP_SHAPES_PREVIOUS
WORKSHOP_SHAPE_BATCH_PREVIOUS WORKSHOP_SHAPE_MIXED_PREVIOUS WORKSHOP_TOOLS_PREVIOUS`.split(/\s+/u);

/**
 * Coutures : ces noms servent à relire ce qui existe déjà. Les remplacer partout perdrait des données ; ils passent d’abord, à la main, dans le
 * fichier unique des anciens noms. Tant qu’il en reste ailleurs, `--appliquer` refuse. Fiche : specs/018-experience-mural/lots/80-ancien-nom.md.
 */
export const seams = [
  { name: 'empreintes et clés dérivées', why: 'un lien visiteur, une invitation, un code intégré ou un rattachement SSO déjà donné ne serait plus reconnu',
    in: /^(server|src|tests|scripts)\//u,
    match: /monapp:(?:visitor-link:v1|process-key:v1|visitor:|invitation-id:|organization-invite:|activity-audience:|connector-step:v1|board-space-move:receipt:v1|\$\{domain\}:action:v1)|monapp\.organization-sso\.(?:subject|profile)\.v1|monapp-(?:version-embed(?:-frame)?|live-board-embed)(?=\\0|\0)/u },
  { name: 'contenu enregistré', why: 'les tableaux, graphiques et documents déjà enregistrés ou exportés portent ce préfixe',
    in: /^(server|src)\/(?!templates\/)/u, match: /monapp-(?:table|chart|document)(?=\/|\\\/|\$)|`monapp-\$\{name\}\//u },
  { name: 'jetons de connecteur', why: 'des programmes gardent ces jetons ; le serveur n’en a que l’empreinte', in: /^server\//u, match: /monapp_(?:note|read)_/u },
  { name: 'refus levés par la base', why: 'les étapes gelées lèvent ces codes et ne se réécrivent pas',
    in: /^(server|scripts)\/(?!postgres\/schema\/)/u, match: /monapp_(?:facilitator_lock(?:_target|_immutable)?|account_suspended|visitor_ceiling|visitor_history_v13|member_suspended|guest_administrator)/u },
  { name: 'témoins du navigateur', why: 'un visiteur ou un participant garderait son identité', in: /^server\//u, match: /__Host-monapp_(?:visitor|activity)/u },
  { name: 'stockage du navigateur', why: 'texte non enregistré, dernière vue et préférences', in: /^src\//u,
    match: /monapp-(?:drafts|typing|table-views?|table-fields|table-formulas|table-relations|sso(?:-formulas|-relations)?)(?=[':])|(?<=[`'])monapp[:.][a-z-]+(?=[.:'$])/u },
  { name: 'étapes de connexion du navigateur', why: 'une vérification, une invitation ou une activité commencée avant le passage', in: /^src\//u,
    match: /monapp-(?:audience-session|oidc-(?:verification|invitation)|(?:activity|board|invitation|replay)-sign-in)/u },
  { name: 'relais entre pods', why: 'il retire tout en-tête x-canevif-* : une fois renommés, le compte affiché et le bail SSO disparaîtraient en silence. Ne retirer que x-canevif-relay',
    in: /^server\/pod-relay\.mjs$/u, match: /startsWith\('x-canevif-'\)/u },
  { name: 'scripts Windows', why: 'ils lisent les réglages et les conteneurs de l’ancienne version : une inscription fermée se rouvrirait', in: /^scripts\/windows\//u, match: /monapp/iu },
  { name: 'presse-papiers', why: 'une sélection copiée depuis un onglet resté ouvert', in: /^src\//u, match: /application\/x-monapp-(?:selection|tags)|MonApp\/1(?=\\[nr])|monapp-linked-copy\//u },
];

/**
 * Renommés exprès, sans couture, car ils ne vivent que quelques minutes : aperçus de déplacement et de regroupement, retour de connexion
 * (oidc-flow), identifiant TURN. Au pire, une action à refaire.
 *
 * Dans l’ordre : la première famille qui reconnaît un nom le garde. `keep` : le nom reste, pour la raison donnée. */
export const families = [
  { name: 'dépôt GitHub', keep: 'nom du dépôt, qui appartient au propriétaire', match: /jpfroud(?:\\{0,2}\/|%2F)monapp\b/iu },
  { name: 'ancienne branche', keep: 'branche du dépôt', match: /codex\/monapp-apercu/u },
  { name: 'témoin des anciens réglages', keep: 'Compose ne transmet que les variables nommées : ce témoin dit au serveur qu’un ancien nom reste dans .env', match: /\$\{(MONAPP_[A-Z0-9_]+)\+\1 ?\}/u },
  { name: 'dossier du poste', keep: 'chemin réel relevé à l’installation du poste, en juillet', match: /MonAppBootstrap/u },
  { name: 'variables', match: new RegExp(`\\bMONAPP_(?:${[...variables].sort((a, b) => b.length - a.length).join('|')})(?![A-Z0-9_])`, 'u'), to: name => name.replace('MONAPP', 'CANEVIF') },
  { name: 'préfixe de variables', match: /\bMONAPP_(?=(?:AI_|OIDC_)?(?![A-Z0-9]))/u, to: 'CANEVIF_' },
  { name: 'en-têtes', match: /x-monapp-(?=[a-z])/iu, to: name => name[0] === 'X' ? 'X-Canevif-' : 'x-canevif-' },
  { name: 'contenu enregistré', match: /monapp-(?:table|chart|document)\\?\/1/u, to: name => name.replace(/monapp-(\w+)(\\?\/)1/u, 'canevif$2$1') },
  { name: 'interface', match: /monapp-(?=canvas|minimap|rich-text|text-links|text-caret)/u, to: 'canevif-' },
  { name: 'fonctions', match: /(?<=create|start|has|Test)MonApp(?=[A-Z]|\b)|MonApp(?=DocumentSans)/u, to: 'Canevif' },
  { name: 'nom écrit', match: /MonApp(?![A-Za-z])/u, to: 'Canevif' },
  { name: 'ressources, chemins et clés', match: /(?<![A-Za-z])monapp(?![A-Za-z])/u, to: 'canevif' },
  { name: 'noms d’essai', match: /monapp(?=introuvable|EmbedRecipeFetches|BrowserLoad|TestCopyFetches|Cert|Run|Browser|Node)/u, to: 'canevif' },
  { name: 'nom écrit en capitales', match: /\bMONAPP\b/u, to: 'CANEVIF' },
];

/** Fichiers où l’ancien nom reste, et pourquoi. C’est toute la liste : le contrôle de la CI échoue ailleurs. */
export const exceptions = [
  { match: /^server\/postgres\/schema\/(?:0001-socle|application-administration|facilitator-lock-v3|visitor-history-v13|workspace-administration)\.(?:sql|sqlite\.json)$/u, why: 'étapes de schéma livrées, gelées' },
  { match: /^server\/postgres\/schema\/0005-places\.sql$/u, why: 'étape de schéma livrée, gelée' },
  { match: /^server\/former-name\.mjs$/u, why: 'fichier unique des anciens noms' },
  { match: /^scripts\/windows\/ancien-nom\.ps1$/u, why: 'les mêmes anciens noms pour PowerShell, qui ne lit pas un module JavaScript ; un essai compare les deux' },
  { match: /^scripts\/passage-ancien-nom\.sh$/u, why: 'passage des installations Docker et Kubernetes' },
  { match: /^scripts\/renommage\//u, why: 'cet outil, retiré avec le fichier des anciens noms' },
  { match: /^tests\/product\/former-name(?:-check)?\.test\.mjs$/u, why: 'essais du passage' },
  { match: /^docs\/operations\/passage-ancien-nom\.md$/u, why: 'marche à suivre du passage' },
  { match: /^specs\/018-experience-mural\/lots\/80-ancien-nom\.md$/u, why: 'fiche du lot' },
];

export const renamedPath = path => path.replace(/monapp/gu, 'canevif');
