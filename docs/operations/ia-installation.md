# Brancher une IA

Canevif parle à un serveur de modèles **compatible OpenAI** : vLLM, Ollama, LiteLLM ou une passerelle d’entreprise. Il n’appelle que `GET /models` et `POST /chat/completions`. Sans réglage, l’interface ne montre aucune trace d’IA.

Seul le serveur de Canevif appelle le modèle. La clé n’atteint ni le navigateur, ni les journaux, ni un message d’erreur. L’adresse se règle ici et nulle part ailleurs ; aucune redirection n’est suivie.

## Un modèle

| Variable | Rôle |
|---|---|
| `MONAPP_AI_BASE_URL` | Adresse de base, par exemple `https://llm.exemple.fr/v1`. **Obligatoire.** |
| `MONAPP_AI_MODEL` | Nom du modèle, tel que le serveur le connaît. **Obligatoire.** |
| `MONAPP_AI_LABEL` | Nom montré aux personnes avant le premier envoi, 60 caractères au plus. |
| `MONAPP_AI_KEY_FILE` | Fichier de la clé, sur une ligne. Relu à chaque demande : remplacer le Secret suffit. |
| `MONAPP_AI_CA_FILE` | Autorité de certification interne, en PEM. Elle s’ajoute à celles du système. |
| `MONAPP_AI_HEADERS_FILE` | Fichier d’en-têtes de plus, en objet JSON, par exemple `{"X-Projet":"canevif"}`. Relu à chaque demande. |
| `MONAPP_AI_PLAIN_HTTP_HOSTS` | Noms joints sans TLS, séparés par des virgules. Ils doivent mener à une adresse interne. Ailleurs, HTTPS est exigé. |
| `MONAPP_AI_TIMEOUT_SECONDS` | Délai d’une demande, de 5 à 900. 120 par défaut. |
| `MONAPP_AI_CONTEXT_TOKENS` | Contexte du modèle, en jetons. 8192 par défaut. |
| `MONAPP_AI_OUTPUT_TOKENS` | Longueur d’une réponse. Un quart du contexte par défaut, 2048 au plus. |
| `MONAPP_AI_UNSUPPORTED` | Ce que le serveur ne connaît pas : `stream`, `json_schema`, `json_object`, `temperature`, `system`, `max_tokens`. Canevif le découvre aussi seul, par un essai sans contenu de tableau. |
| `MONAPP_AI_EXTRA_BODY` | Champs libres ajoutés à chaque demande, en objet JSON. Ils servent surtout à couper la réflexion d’un modèle. |
| `MONAPP_AI_THINKING` | `none` pour un modèle qui ne réfléchit **jamais** avant de répondre : son texte s’affiche alors au fil de l’eau. Sans ce réglage, une réponse se montre une fois complète. |

## Plusieurs modèles

Donner `MONAPP_AI_MODELS_FILE`, le chemin d’un fichier JSON, **à la place** des variables ci-dessus :

```json
{
  "default": "rapide",
  "functions": { "themes": "grand", "tone": "grand" },
  "models": [
    { "name": "rapide", "label": "Assistant rapide", "baseUrl": "https://llm.exemple.fr/v1", "model": "modele-a", "keyFile": "/run/secrets/canevif-ai/rapide" },
    { "name": "grand", "label": "Assistant de synthèse", "baseUrl": "https://autre.exemple.fr/v1", "model": "modele-b",
      "keyFile": "/run/secrets/canevif-ai/grand", "contextTokens": 65536, "timeoutSeconds": 300,
      "extraBody": { "chat_template_kwargs": { "enable_thinking": false } } }
  ]
}
```

- `name` : nom court, en minuscules. `label` : nom montré aux personnes avant leur premier envoi vers ce modèle. Obligatoire dès deux modèles.
- Autres champs, comme les variables : `baseUrl`, `model`, `keyFile`, `caFile`, `headersFile`, `plainHttpHosts`, `timeoutSeconds`, `contextTokens`, `outputTokens`, `unsupported`, `extraBody`, `thinking`.
- `functions` donne un autre modèle à une fonction : `summary` (résumer), `themes` (par thème), `tone` (par ton), `title` (titre), `correct`, `rewrite`, `shorten` et `translate` (corriger, réécrire, raccourcir, traduire), puis `ideas`, `mindmap`, `diagram`, `grid` et `branch` (créer des post-it, une carte mentale, un schéma ou un organigramme, un tableau, prolonger une branche), enfin `report` et `question` (compte rendu et questions sur tout le tableau). Donner à ces deux dernières un modèle au grand contexte. Les autres prennent `default`.
- **Aucune clé dans ce fichier**, seulement le chemin du fichier qui la contient. Ce fichier et celui des en-têtes se trouvent dans `/run/secrets/canevif-ai`, ou dans le dossier que donne `MONAPP_AI_SECRETS_DIR`.
- Une seule erreur retire l’IA entière : la vérification la nomme.

## Limites

| Variable | Rôle | Défaut |
|---|---|---|
| `MONAPP_AI_PERSON_PER_HOUR` | Demandes par personne et par heure | 60 |
| `MONAPP_AI_SPACE_PER_HOUR` | Par espace | 600 |
| `MONAPP_AI_TOTAL_PER_HOUR` | Pour toute l’installation, reprises comprises ; la moitié au plus hors des espaces | 3000 |
| `MONAPP_AI_CONCURRENT` | En même temps ; les tableaux hors d’un espace en prennent la moitié au plus | 4 |
| `MONAPP_AI_PERSONAL_BOARDS` | `0` refuse l’IA hors d’un espace ; conseillé si chacun peut créer un compte | `1` |

Un tableau plus grand que le contexte du modèle se lit en huit parties au plus, puis une dernière demande les réunit. Chacune compte dans les trois limites : un grand tableau prend jusqu’à neuf demandes à la personne. L’ensemble s’arrête après trois fois le délai d’une demande. Ce qui n’a pas été lu est annoncé. Une reprise après une réponse inutilisable compte pour l’espace et l’installation, pas pour la personne.

Un réglage incomplet n’empêche pas Canevif de démarrer : l’IA reste absente et la vérification dit pourquoi.

## Vérifier

Dans le conteneur, avec les mêmes variables que Canevif :

```bash
oc -n "$OPENSHIFT_PROJECT" exec deployment/monapp -- node server/ai/check.mjs
docker compose -f compose.yaml -f compose.ai.yaml exec monapp node server/ai/check.mjs
```

La commande essaie chaque modèle : liste annoncée, contexte s’il est donné, vraie réponse, diffusion au fil de l’eau, réponse structurée, réflexion, options refusées, images. Elle sort avec le code 0 si l’IA est utilisable. Le même contrôle se trouve dans **Administration générale → Connexion et annuaire → IA**. Aucun contenu de tableau n’est envoyé.

## Selon le serveur

- **Ollama** : l’adresse finit par `/v1`. Il coupe en silence ce qui dépasse son contexte. Régler `OLLAMA_CONTEXT_LENGTH` chez lui, puis la même valeur dans `MONAPP_AI_CONTEXT_TOKENS`.
- **vLLM** : `MONAPP_AI_CONTEXT_TOKENS` reprend `--max-model-len`.
- **Modèle qui réfléchit avant de répondre** : Canevif écarte sa réflexion, dans un champ à part ou entre balises. Une réflexion sans balise ni champ à part ne se distingue pas d’une réponse. Une réflexion compte aussi dans la longueur de la réponse et allonge l’attente. Deux champs libres la coupent, selon le serveur :
  - `{"chat_template_kwargs":{"enable_thinking":false}}` avec [vLLM](https://docs.vllm.ai/en/latest/features/reasoning_outputs.html) et les modèles [Qwen](https://qwen.readthedocs.io/en/latest/deployment/vllm.html) ; d’autres modèles nomment ce réglage `thinking` ;
  - `{"reasoning_effort":"none"}` avec [Ollama](https://docs.ollama.com/api/openai-compatibility) et vLLM.
- **LiteLLM ou passerelle** : créer une clé limitée au seul modèle et à un budget. Vérifier ce que la passerelle garde des demandes : Canevif ne le voit pas.

**Taille du modèle.** Résumer passe avec un petit modèle. Regrouper par thème demande davantage : un modèle de 1,5 milliard de paramètres rend un tri au bon format, mais range mal une partie des post-it. Essayer avec de faux contenus avant d’ouvrir l’IA aux ateliers.

## OpenShift

Créer le Secret et, au besoin, la ConfigMap de l’autorité dans le projet, hors du dépôt. La clé du Secret se nomme `api-key` ; avec `--headers`, il porte aussi `headers.json`. L’autorité se nomme `ca.crt`. Le rendu de l’IA vient **en dernier**, après les appels, le SSO et le mode roulant.

```bash
node openshift/render-ai.mjs --base-url https://llm.exemple.fr/v1 --model "$MODELE" --label "Assistant interne" \
  --secret-name canevif-ai --ca-config-map autorite-interne --context-tokens 32768 \
  < "$BASE" > canevif-ia.json
oc -n "$OPENSHIFT_PROJECT" apply --dry-run=server -f canevif-ia.json
```

**Plusieurs modèles.** Mettre `models.json` dans une ConfigMap et chaque clé dans le même Secret, puis remplacer les options d’un seul modèle par `--models-config-map canevif-ai-modeles --secret-name canevif-ai`. Les clés se lisent sous `/run/secrets/canevif-ai/`, l’autorité sous `/run/config/canevif-ai/ca.crt`. Ouvrir la sortie vers chaque serveur.

Les limites se règlent par `--person-per-hour`, `--space-per-hour`, `--total-per-hour`, `--concurrent` et `--personal-boards`.

**Règle réseau de sortie.** `--egress-to` ajoute une NetworkPolicy. Elle n’ouvre que le DNS du cluster et les destinations nommées ; **tout le reste se ferme**. Nommer aussi le fournisseur d’identité et tout autre service que Canevif joint :

```bash
  --egress-to 10.20.0.15/32:443 --egress-to 10.20.0.8/32:443   # LLM, puis fournisseur d’identité
  --egress-to llm:8000                                         # LLM dans le projet « llm » du même cluster
```

Le rendu refuse cette règle avec le relais des appels de groupe, qu’elle couperait. Si le projet a déjà ses règles, n’ajouter que la destination du LLM à celles-ci.

## Compose

Écrire la clé dans un fichier hors du dépôt, lisible par l’UID 1000 ou le groupe 0, puis :

```bash
export CANEVIF_AI_KEY_PATH=/chemin/absolu/cle MONAPP_AI_BASE_URL=https://llm.exemple.fr/v1 MONAPP_AI_MODEL=mistral-small
docker compose -f compose.yaml -f compose.ai.yaml up -d --wait
```

Pour plusieurs modèles, ne pas employer `compose.ai.yaml` : dans une surcharge à soi, monter `models.json` et le dossier des clés en lecture seule, puis donner `MONAPP_AI_MODELS_FILE` et, au besoin, `MONAPP_AI_SECRETS_DIR`.

## Ce qui part, et qui peut demander

- Part : le texte des objets que la personne a choisis, leur nature et un numéro. Ni l’auteur, ni les personnes d’une colonne « Personne », ni un commentaire, une image ou le nom du tableau. Un nom écrit à la main dans un texte part avec lui.
- Pour une création depuis la barre de gauche, seule la demande écrite part. Pour prolonger une branche : ce nœud, ceux qui mènent à lui et ses sous-nœuds.
- Pour un compte rendu ou une question : le texte de tout le tableau que cette personne voit, le nom et les totaux des trois derniers votes terminés, et la question posée. Un avis à part le dit avant le premier envoi. Si l’animateur efface un de ces votes pendant la lecture, la demande s’arrête.
- Ne part jamais : le contenu d’un mode privé, d’une étape masquée à cette personne, ou d’une carte liée venue d’un autre tableau.
- Peuvent demander : les membres qui modifient le tableau. Ni les visiteurs, ni les invités d’un espace, ni les lecteurs.
- Le propriétaire d’un espace coupe l’IA, entièrement ou pour certains niveaux, dans **Administration → Données et classification → IA**. Une copie faite hors de l’espace échappe à ce réglage : pour un niveau sensible, réserver aussi la copie, ou régler `MONAPP_AI_PERSONAL_BOARDS` à `0`.

Chaque demande écrit une ligne `ai.request` dans le journal du serveur : date, identifiants de la personne et du tableau, fonction, modèle, nombre d’objets, nombre de demandes au modèle, tailles, durée et issue. Aucun contenu n’y figure.

## Couper

Retirer les variables `MONAPP_AI_…`, puis redémarrer. Ce que l’IA a aidé à poser reste sur les tableaux comme n’importe quel objet.
