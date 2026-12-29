# Brancher une IA

Canevif parle à un serveur de modèles **compatible OpenAI** : vLLM, Ollama, LiteLLM ou une passerelle d’entreprise. Il n’appelle que `GET /models` et `POST /chat/completions`. Sans réglage, l’interface ne montre aucune trace d’IA.

Seul le serveur de Canevif appelle le modèle. La clé n’atteint ni le navigateur, ni les journaux, ni un message d’erreur. L’adresse se règle ici et nulle part ailleurs ; aucune redirection n’est suivie.

## Un modèle

| Variable | Rôle |
|---|---|
| `CANEVIF_AI_BASE_URL` | Adresse de base, par exemple `https://llm.exemple.fr/v1`. **Obligatoire.** |
| `CANEVIF_AI_MODEL` | Nom du modèle, tel que le serveur le connaît. **Obligatoire.** |
| `CANEVIF_AI_LABEL` | Nom montré aux personnes avant le premier envoi, 60 caractères au plus. |
| `CANEVIF_AI_KEY_FILE` | Fichier de la clé, sur une ligne. Relu à chaque demande : remplacer le Secret suffit. |
| `CANEVIF_AI_CA_FILE` | Autorité de certification interne, en PEM. Elle s’ajoute à celles du système. |
| `CANEVIF_AI_HEADERS_FILE` | Fichier d’en-têtes de plus, en objet JSON, par exemple `{"X-Projet":"canevif"}`. Relu à chaque demande. |
| `CANEVIF_AI_PLAIN_HTTP_HOSTS` | Noms joints sans TLS, séparés par des virgules. Ils doivent mener à une adresse interne. Ailleurs, HTTPS est exigé. |
| `CANEVIF_AI_TIMEOUT_SECONDS` | Délai d’une demande, de 5 à 900. 120 par défaut. |
| `CANEVIF_AI_CONTEXT_TOKENS` | Contexte du modèle, en jetons. 8192 par défaut. |
| `CANEVIF_AI_OUTPUT_TOKENS` | Longueur d’une réponse. Un quart du contexte par défaut, 2048 au plus. |
| `CANEVIF_AI_UNSUPPORTED` | Ce que le serveur ne connaît pas : `stream`, `json_schema`, `json_object`, `temperature`, `system`, `max_tokens`. Canevif le découvre aussi seul, par un essai sans contenu de tableau. |
| `CANEVIF_AI_EXTRA_BODY` | Champs libres ajoutés à chaque demande, en objet JSON. Ils servent surtout à couper la réflexion d’un modèle. |
| `CANEVIF_AI_THINKING` | `none` pour un modèle qui ne réfléchit **jamais** avant de répondre : son texte s’affiche alors au fil de l’eau. Sans ce réglage, une réponse se montre une fois complète. |

## Plusieurs modèles

Donner `CANEVIF_AI_MODELS_FILE`, le chemin d’un fichier JSON, **à la place** des variables ci-dessus :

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
- **Aucune clé dans ce fichier**, seulement le chemin du fichier qui la contient. Ce fichier et celui des en-têtes se trouvent dans `/run/secrets/canevif-ai`, ou dans le dossier que donne `CANEVIF_AI_SECRETS_DIR`.
- Une seule erreur retire l’IA entière : la vérification la nomme.

## Limites

| Variable | Rôle | Défaut |
|---|---|---|
| `CANEVIF_AI_PERSON_PER_HOUR` | Demandes par personne et par heure | 60 |
| `CANEVIF_AI_SPACE_PER_HOUR` | Par espace | 600 |
| `CANEVIF_AI_TOTAL_PER_HOUR` | Pour toute l’installation, reprises comprises ; la moitié au plus hors des espaces | 3000 |
| `CANEVIF_AI_CONCURRENT` | En même temps ; les tableaux hors d’un espace en prennent la moitié au plus | 4 |
| `CANEVIF_AI_PERSONAL_BOARDS` | `0` refuse l’IA hors des espaces autorisés ; conseillé si chacun peut créer un compte | `1` |
| `CANEVIF_AI_SPACES` | Identifiants des espaces autorisés, séparés par des virgules. Un espace absent de la liste suit la règle des tableaux personnels | vide |

**Avec `CANEVIF_AI_PERSONAL_BOARDS=0`, nommer les espaces dans `CANEVIF_AI_SPACES`.** Chacun peut créer un espace : sans liste, aucun n’a l’IA. L’identifiant d’un espace se lit dans l’adresse de sa page d’administration, après `administration=`. Depuis la 1.0.6 ; avant, tout espace gardait l’IA.

Un tableau plus grand que le contexte du modèle se lit en huit parties au plus, puis une dernière demande les réunit. Chacune compte dans les trois limites : un grand tableau prend jusqu’à neuf demandes à la personne. L’ensemble s’arrête après trois fois le délai d’une demande. Ce qui n’a pas été lu est annoncé. Une reprise après une réponse inutilisable compte pour l’espace et l’installation, pas pour la personne.

Quand un serveur de modèles refuse une option, la même demande repart sans elle : ce renvoi n’est pas compté.

À plusieurs pods, les trois limites par heure valent pour tous ensemble. `CANEVIF_AI_CONCURRENT` vaut **pour chaque pod**, et une personne peut avoir une demande en cours sur chacun : le diviser selon le nombre de pods si le serveur de modèles en souffre.

Un réglage incomplet n’empêche pas Canevif de démarrer : l’IA reste absente et la vérification dit pourquoi.

## Vérifier

Dans le conteneur, avec les mêmes variables que Canevif :

```bash
oc -n "$OPENSHIFT_PROJECT" exec deployment/canevif -- node server/ai/check.mjs
docker compose -f compose.yaml -f compose.ai.yaml exec canevif node server/ai/check.mjs
```

La commande essaie chaque modèle : liste annoncée, contexte s’il est donné, vraie réponse, diffusion au fil de l’eau, réponse structurée, réflexion, options refusées, images. Elle sort avec le code 0 si l’IA est utilisable. Le même contrôle se trouve dans **Administration générale → Connexion et annuaire → IA**. Aucun contenu de tableau n’est envoyé.

## Selon le serveur

- **Ollama** : l’adresse finit par `/v1`. Il coupe en silence ce qui dépasse son contexte. Régler `OLLAMA_CONTEXT_LENGTH` chez lui, puis la même valeur dans `CANEVIF_AI_CONTEXT_TOKENS`.
- **vLLM** : `CANEVIF_AI_CONTEXT_TOKENS` reprend `--max-model-len`.
- **Modèle qui réfléchit avant de répondre** : Canevif écarte sa réflexion, dans un champ à part ou entre balises. Une réflexion sans balise ni champ à part ne se distingue pas d’une réponse. Une réflexion compte aussi dans la longueur de la réponse et allonge l’attente. Deux champs libres la coupent, selon le serveur :
  - `{"chat_template_kwargs":{"enable_thinking":false}}` avec [vLLM](https://docs.vllm.ai/en/latest/features/reasoning_outputs.html) et les modèles [Qwen](https://qwen.readthedocs.io/en/latest/deployment/vllm.html) ; d’autres modèles nomment ce réglage `thinking` ;
  - `{"reasoning_effort":"none"}` avec [Ollama](https://docs.ollama.com/api/openai-compatibility) et vLLM.
- **LiteLLM ou passerelle** : créer une clé limitée au seul modèle et à un budget. Vérifier ce que la passerelle garde des demandes : Canevif ne le voit pas.

**Taille du modèle.** Résumer passe avec un petit modèle. Regrouper par thème demande davantage : un modèle de 1,5 milliard de paramètres rend un tri au bon format, mais range mal une partie des post-it. Essayer avec de faux contenus avant d’ouvrir l’IA aux ateliers.

## OpenShift et Kubernetes

Créer dans le projet, hors du dépôt, le Secret `canevif-ai` avec la clé `api-key` ; au besoin `headers.json` à côté, et la ConfigMap `autorite-ia` avec `ca.crt`. Puis, dans [votre copie de `kubernetes/exemple/`](../../kubernetes/README.md#openshift) :

```yaml
components:
  - ../components/ia
  - ../components/ia-autorite   # seulement avec une autorité interne
  - ../components/adresse
configMapGenerator:
  - name: canevif
    behavior: merge
    literals:
      - CANEVIF_PUBLIC_ORIGIN=https://canevif.exemple.fr
      - CANEVIF_AI_BASE_URL=https://llm.exemple.fr/v1
      - CANEVIF_AI_MODEL=mistral-small
      - CANEVIF_AI_CONTEXT_TOKENS=32768
      # - CANEVIF_AI_HEADERS_FILE=/run/secrets/canevif-ai/headers.json
```

Les autres réglages et les limites se donnent de même, sous les noms des tableaux ci-dessus. Un réglage faux ne se voit pas au rendu, et Canevif démarre alors sans IA : lancer `check.mjs`, qui dit lequel.

**Plusieurs modèles.** Mettre `models.json` dans la ConfigMap `modeles-ia`, chaque clé dans le Secret `canevif-ai`, et prendre `ia-modeles` à la place de `ia`, sans `CANEVIF_AI_BASE_URL` ni `CANEVIF_AI_MODEL`. Les clés se lisent sous `/run/secrets/canevif-ai/`, l’autorité sous `/run/config/canevif-ai/ca.crt`.

**Règle réseau de sortie.** La pièce `sortie-fermee` n’ouvre que les noms du cluster et la base ; **tout le reste se ferme**. Y ajouter le serveur de modèles, le fournisseur d’identité et tout autre service que Canevif joint : [exemple](../../kubernetes/README.md#options). Elle ne va pas avec les appels de groupe, qu’elle couperait. Si le projet a déjà ses règles, n’ajouter que la destination du modèle à celles-ci.

## Compose

Écrire la clé dans un fichier hors du dépôt, lisible par l’UID 1000 ou le groupe 0, puis :

```bash
export CANEVIF_AI_KEY_PATH=/chemin/absolu/cle CANEVIF_AI_BASE_URL=https://llm.exemple.fr/v1 CANEVIF_AI_MODEL=mistral-small
docker compose -f compose.yaml -f compose.ai.yaml up -d --wait
```

Depuis le ZIP, charger d’abord l’image (`docker load -i canevif-linux-amd64.tar`) et ajouter `CANEVIF_IMAGE=canevif:<version>` aux variables : rien ne se construit.

Pour plusieurs modèles, ne pas employer `compose.ai.yaml` : dans une surcharge à soi, monter `models.json` et le dossier des clés en lecture seule, puis donner `CANEVIF_AI_MODELS_FILE` et, au besoin, `CANEVIF_AI_SECRETS_DIR`.

## Ce qui part, et qui peut demander

- Part : le texte des objets que la personne a choisis, leur nature et un numéro. Ni l’auteur, ni les personnes d’une colonne « Personne », ni un commentaire, une image ou le nom du tableau. Un nom écrit à la main dans un texte part avec lui.
- Pour une création depuis la barre de gauche, seule la demande écrite part. Pour prolonger une branche : ce nœud, ceux qui mènent à lui et ses sous-nœuds.
- Pour un compte rendu ou une question : le texte de tout le tableau que cette personne voit, le nom et les totaux des trois derniers votes terminés, et la question posée. Un avis à part le dit avant le premier envoi. Si l’animateur efface un de ces votes pendant la lecture, la demande s’arrête.
- Ne part jamais : le contenu d’un mode privé, d’une étape masquée à cette personne, ou d’une carte liée venue d’un autre tableau.
- Peuvent demander : les membres qui modifient le tableau. Ni les visiteurs, ni les invités d’un espace, ni les lecteurs.
- Le propriétaire d’un espace coupe l’IA, entièrement ou pour certains niveaux, dans **Administration → Données et classification → IA**. Une copie faite hors de l’espace échappe à ce réglage : pour un niveau sensible, réserver aussi la copie, ou régler `CANEVIF_AI_PERSONAL_BOARDS` à `0` et nommer les espaces autorisés dans `CANEVIF_AI_SPACES`.

Chaque demande écrit une ligne `ai.request` dans le journal du serveur : date, identifiants de la personne et du tableau, fonction, modèle, nombre d’objets, nombre de demandes au modèle, tailles, durée et issue. Aucun contenu n’y figure.

## Couper

Retirer les variables `CANEVIF_AI_…`, puis redémarrer. Ce que l’IA a aidé à poser reste sur les tableaux comme n’importe quel objet.
