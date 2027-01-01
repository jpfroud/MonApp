# Connect an AI

Canevif talks to an **OpenAI-compatible** model server: vLLM, Ollama, LiteLLM or an enterprise gateway. It calls only `GET /models` and `POST /chat/completions`. Without this setting, the interface shows no trace of AI.

Only the Canevif server calls the model. The key reaches neither the browser, nor the logs, nor an error message. The address is set here and nowhere else; no redirect is followed.

## One model

| Variable | Role |
|---|---|
| `CANEVIF_AI_BASE_URL` | Base address, for example `https://llm.exemple.fr/v1`. **Required.** |
| `CANEVIF_AI_MODEL` | Name of the model, as the server knows it. **Required.** |
| `CANEVIF_AI_LABEL` | Name shown to people before the first send, 60 characters at most. |
| `CANEVIF_AI_KEY_FILE` | Key file, on one line. Read again for each request: replacing the Secret is enough. |
| `CANEVIF_AI_CA_FILE` | Internal certificate authority, in PEM. It is added to the system’s own. |
| `CANEVIF_AI_HEADERS_FILE` | File of extra headers, as a JSON object, for example `{"X-Projet":"canevif"}`. Read again for each request. |
| `CANEVIF_AI_PLAIN_HTTP_HOSTS` | Names reached without TLS, separated by commas. They must lead to an internal address. Elsewhere, HTTPS is required. |
| `CANEVIF_AI_TIMEOUT_SECONDS` | Time limit for a request, from 5 to 900. 120 by default. |
| `CANEVIF_AI_CONTEXT_TOKENS` | Model context, in tokens. 8192 by default. |
| `CANEVIF_AI_OUTPUT_TOKENS` | Length of a response. A quarter of the context by default, 2048 at most. |
| `CANEVIF_AI_UNSUPPORTED` | What the server does not support: `stream`, `json_schema`, `json_object`, `temperature`, `system`, `max_tokens`. Canevif also finds this out on its own, with a test that contains no board content. |
| `CANEVIF_AI_EXTRA_BODY` | Free-form fields added to each request, as a JSON object. They are mainly used to turn off a model’s reasoning. |
| `CANEVIF_AI_THINKING` | `none` for a model that **never** reasons before answering: its text is then displayed as it arrives. Without this setting, a response is shown once complete. |

## Several models

Give `CANEVIF_AI_MODELS_FILE`, the path of a JSON file, **instead of** the variables above:

```json
{
  "default": "rapide",
  "functions": { "themes": "grand", "tone": "grand" },
  "models": [
    { "name": "rapide", "label": "Fast assistant", "baseUrl": "https://llm.exemple.fr/v1", "model": "modele-a", "keyFile": "/run/secrets/canevif-ai/rapide" },
    { "name": "grand", "label": "Summary assistant", "baseUrl": "https://autre.exemple.fr/v1", "model": "modele-b",
      "keyFile": "/run/secrets/canevif-ai/grand", "contextTokens": 65536, "timeoutSeconds": 300,
      "extraBody": { "chat_template_kwargs": { "enable_thinking": false } } }
  ]
}
```

- `name`: short name, in lowercase. `label`: name shown to people before their first send to this model. Required from two models on.
- Other fields, same as the variables: `baseUrl`, `model`, `keyFile`, `caFile`, `headersFile`, `plainHttpHosts`, `timeoutSeconds`, `contextTokens`, `outputTokens`, `unsupported`, `extraBody`, `thinking`.
- `functions` gives another model to a function: `summary` (summarize), `themes` (by theme), `tone` (by tone), `title` (title), `correct`, `rewrite`, `shorten` and `translate` (correct, rewrite, shorten, translate), then `ideas`, `mindmap`, `diagram`, `grid` and `branch` (create sticky notes, a mind map, a diagram or flowchart, a table, extend a branch), and finally `report` and `question` (report and questions on the whole board). Give these last two a model with a large context. The others use `default`.
- **No key in this file**, only the path of the file that contains it. This file and the headers file are located in `/run/secrets/canevif-ai`, or in the folder given by `CANEVIF_AI_SECRETS_DIR`.
- A single error removes the whole AI: the check names it.

## Limits

| Variable | Role | Default |
|---|---|---|
| `CANEVIF_AI_PERSON_PER_HOUR` | Requests per person and per hour | 60 |
| `CANEVIF_AI_SPACE_PER_HOUR` | Per workspace | 600 |
| `CANEVIF_AI_TOTAL_PER_HOUR` | For the whole installation, retries included; half at most outside workspaces | 3000 |
| `CANEVIF_AI_CONCURRENT` | At the same time; boards outside a workspace take up half of them at most | 4 |
| `CANEVIF_AI_PERSONAL_BOARDS` | `0` refuses AI outside the allowed workspaces; recommended if anyone can create an account | `1` |
| `CANEVIF_AI_SPACES` | Identifiers of the allowed workspaces, separated by commas. A workspace not in the list follows the rule for personal boards | empty |

**With `CANEVIF_AI_PERSONAL_BOARDS=0`, name the workspaces in `CANEVIF_AI_SPACES`.** Anyone can create a workspace: without a list, none has AI. A workspace’s identifier can be read in the address of its administration page, after `administration=`. Since 1.0.6; before, every workspace kept AI.

A board larger than the model’s context is read in eight parts at most, then a last request brings them together. Each counts toward the three limits: a large board takes up to nine of the person’s requests. The whole stops after three times the time limit for a request. What was not read is announced. A retry after an unusable response counts for the workspace and the installation, not for the person.

When a model server refuses an option, the same request is sent again without it: this resend is not counted.

On several pods, the three hourly limits apply to all of them together. `CANEVIF_AI_CONCURRENT` applies **to each pod**, and a person can have one request in progress on each: divide it by the number of pods if the model server suffers from it.

An incomplete setting does not prevent Canevif from starting: the AI stays absent and the check says why.

## Check

In the container, with the same variables as Canevif:

```bash
oc -n "$OPENSHIFT_PROJECT" exec deployment/canevif -- node server/ai/check.mjs
docker compose -f compose.yaml -f compose.ai.yaml exec canevif node server/ai/check.mjs
```

The command tries each model: advertised list, context if given, real response, streaming, structured response, reasoning, refused options, images. It exits with code 0 if the AI is usable. The same check is found in **General administration → Sign-in and directory → AI**. No board content is sent.

## Depending on the server

- **Ollama**: the address ends with `/v1`. It silently cuts off whatever exceeds its context. Set `OLLAMA_CONTEXT_LENGTH` on its side, then the same value in `CANEVIF_AI_CONTEXT_TOKENS`.
- **vLLM**: `CANEVIF_AI_CONTEXT_TOKENS` takes the value of `--max-model-len`.
- **Model that reasons before answering**: Canevif discards its reasoning, whether in a separate field or between tags. Reasoning with neither tags nor a separate field cannot be told apart from an answer. Reasoning also counts toward the length of the response and lengthens the wait. Two free-form fields turn it off, depending on the server:
  - `{"chat_template_kwargs":{"enable_thinking":false}}` with [vLLM](https://docs.vllm.ai/en/latest/features/reasoning_outputs.html) and [Qwen](https://qwen.readthedocs.io/en/latest/deployment/vllm.html) models; other models call this setting `thinking`;
  - `{"reasoning_effort":"none"}` with [Ollama](https://docs.ollama.com/api/openai-compatibility) and vLLM.
- **LiteLLM or gateway**: create a key limited to the one model and to a budget. Check what the gateway keeps of the requests: Canevif cannot see it.

**Model size.** Summarizing works with a small model. Grouping by theme demands more: a model with 1.5 billion parameters returns a sort in the right format, but misplaces some of the sticky notes. Try with fake content before opening the AI to workshops.

## OpenShift and Kubernetes

In the project, outside the repository, create the Secret `canevif-ai` with the key `api-key`; if needed, `headers.json` next to it, and the ConfigMap `autorite-ia` with `ca.crt`. Then, in [your copy of `kubernetes/exemple/`](../../kubernetes/README.md#openshift):

```yaml
components:
  - ../components/ia
  - ../components/ia-autorite   # only with an internal authority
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

The other settings and the limits are given the same way, under the names in the tables above. A wrong setting does not show in the rendered output, and Canevif then starts without AI: run `check.mjs`, which says which one.

**Several models.** Put `models.json` in the ConfigMap `modeles-ia`, each key in the Secret `canevif-ai`, and use `ia-modeles` instead of `ia`, without `CANEVIF_AI_BASE_URL` or `CANEVIF_AI_MODEL`. The keys are read under `/run/secrets/canevif-ai/`, the authority under `/run/config/canevif-ai/ca.crt`.

**Outbound network rule.** The `sortie-fermee` component opens only the cluster’s names and the database; **everything else is closed**. Add to it the model server, the identity provider and any other service that Canevif reaches: [example](../../kubernetes/README.md#options). It does not go with group calls, which it would cut off. If the project already has its own rules, add only the model’s destination to them.

## Compose

Write the key in a file outside the repository, readable by UID 1000 or group 0, then:

```bash
export CANEVIF_AI_KEY_PATH=/chemin/absolu/cle CANEVIF_AI_BASE_URL=https://llm.exemple.fr/v1 CANEVIF_AI_MODEL=mistral-small
docker compose -f compose.yaml -f compose.ai.yaml up -d --wait
```

From the ZIP, first load the image (`docker load -i canevif-linux-amd64.tar`) and add `CANEVIF_IMAGE=canevif:<version>` to the variables: nothing is built.

For several models, do not use `compose.ai.yaml`: in an override of your own, mount `models.json` and the key folder read-only, then give `CANEVIF_AI_MODELS_FILE` and, if needed, `CANEVIF_AI_SECRETS_DIR`.

## What is sent, and who can ask

- Sent: the text of the objects the person has selected, their type and a number. Not the author, nor the people in a “Person” column, nor a comment, an image or the board’s name. A name written by hand in a text is sent with it.
- For a creation from the left toolbar, only the written request is sent. To extend a branch: this node, those leading to it and its child nodes.
- For a report or a question: the text of the whole board that this person sees, the name and totals of the last three ended voting sessions, and the question asked. A separate notice says so before the first send. If the facilitator erases one of these voting sessions during the reading, the request stops.
- Never sent: the content of a private mode, of a step hidden from this person, or of a linked card from another board.
- Can ask: members who can edit the board. Not visitors, nor guests of a workspace, nor viewers.
- The owner of a workspace turns AI off, entirely or for some levels, in **Administration → Data and classification → AI**. A copy made outside the workspace escapes this setting: for a sensitive level, also restrict copying, or set `CANEVIF_AI_PERSONAL_BOARDS` to `0` and name the allowed workspaces in `CANEVIF_AI_SPACES`.

Each request writes an `ai.request` line in the server log: date, identifiers of the person and the board, function, model, number of objects, number of requests to the model, sizes, duration and outcome. No content appears in it.

## Turn it off

Remove the `CANEVIF_AI_…` variables, then restart. What the AI helped to add stays on the boards like any other object.
