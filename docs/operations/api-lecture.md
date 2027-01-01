# API for reading a board

On the board, type `Ctrl+/` (`⌘/` on Mac) and open **API read tokens**; this command is also in **Board settings**, under **Access and collaboration**. Choose a name and a duration of 1 h or 24 h. Copy the secret when it is created and keep it in your script’s secret manager. The board’s list then shows the name and the expiration date. From this same list, the owner can confirm a revocation.

Use the `Authorization: Bearer <token>` header. A shared installation uses the configured HTTPS origin. With Docker, the API requires HTTPS and a public address: start with `compose.https.yaml`. Without them, tokens are grayed out and the API answers 404. Run without a container, for a trial, Canevif also opens it on `http://127.0.0.1:4173`.

| Request | Response |
| --- | --- |
| `GET /api/v1/boards` | `boards` object containing the authorized board. |
| `GET /api/v1/boards/{id}` | `board` object with the identity, the name and the current revision. The description and status fields are present when they are filled in. |
| `GET /api/v1/boards/{id}/items` | `revision` object, `items` array and `nextCursor`. |
| `GET /api/v1/boards/{id}/items/{itemId}` | `revision` object and `item` projection. |

Each page contains at most 50 objects. Send `nextCursor` back as the `cursor` parameter as long as it has a value. The cursor keeps the creation bound of the first page and remains tied to the token. Each page gives its current revision. Changes to existing objects can appear on the following pages, deleted objects disappear, and a new read starts again from the first object.

An object projection gives its identifier, its type, its position and its dimensions. The text, the rotation and the planning fields are included depending on the type. Images, videos and linked objects are represented by their canvas objects, with usable geometry. The format keeps the board’s business text fields.

An expired or revoked token receives a `401` response. A restrictive classification can produce `403`. A board identifier outside the delegation receives `404`. After `429`, use the duration in the `Retry-After` header. When the classification or the location changes, the owner checks the accesses and creates a new token if the delegation is allowed.

## Follow the changes of a board

Call `GET /api/v1/boards/{id}/changes` with the same read token. Each entry gives only `revision`, `kind` (`create`, `update` or `delete`) and `objectId`. The feed covers the durable operations of canvas objects, including workshop contributions after they are published. The text, the changed fields, the author, drafts, comments and board management events stay out of the feed. Read `items` to get the current state of the authorized objects.

To start from a current state, first read the board’s revision, then pass it as `after=<revision>`. Without a parameter, the bound is the revision when the token was issued. For a token issued before the feed was added, the bound is the revision at deployment. A request earlier than this bound receives `409 board_change_feed_reset_required`. Then reread the current state to establish a new starting point.

A page contains `afterRevision`, `throughRevision`, `changes` and `nextCursor`. The entries are in ascending order of revisions and the page contains at most 50 operations. Send `nextCursor` back in the `cursor` parameter alone until it is `null`. The cursor remains tied to the token and fixes `throughRevision` at the value of the first page. After the last page, use this bound as `after` for the next pass. Save the resume point after processing the page so that you can deduplicate by revision if a response is replayed.

The permissions, the classification, the expiration and the withdrawal of the token are checked again at each page. After restoring a backup that may have brought the board back to an old revision, reread its state and establish a new starting point.

## Resume reading an organization’s audit

The R4 candidate offers `GET /api/organizations/{orgId}/audit/changes`. Local tests cover replay, retention, permissions and resuming since T269. [Audit log verification](../interne/journal-des-essais.md#reprise-de-la-lecture-du-journal)

Use an active owner session, its single `X-Canevif-Account` header equal to the identifier of the signed-in account and, when the organization requires it, fresh SSO proof. The service checks these permissions at each opening and each page. Private responses carry `Cache-Control: no-store`.

| Request | Result |
| --- | --- |
| Without a parameter | `start` and `through`, the UUIDs of the oldest and the most recent retained events. If the log is empty, both values are null. |
| With only `after` | The `after` UUID provided and `through`, the current upper bound. |
| With `start` or `after`, then `through` | `events` in the order they were written, `through` and `nextAfter`. `start` and `through` are inclusive. `after` is exclusive. `limit` sets the size from 1 to 100 events, with 50 by default. |

Send `nextAfter` back in `after` with the same `through` until `nextAfter` is null. Keep the last UUID with the data you have confirmed and deduplicate by organization and UUID. An identical request gives the same events as long as its markers are still retained. When the final page has been processed, open another window with the last confirmed UUID.

An unavailable marker produces `409 audit_checkpoint_changed`. Keep the stopping point and report a possible gap before explicitly opening a window on the current log. For each organization, the log keeps the last 10,000 actions of each kind: administration, sharing, classification, contents. This tracked read starts where all four are complete: a first read can therefore omit older administration actions, still present on screen and in the CSV export. Since 1.0.7, `classification.lifted` accompanies `board.restriction.lifted` and, where applicable, `board.moved_out`: `restrictions` (`copy`, `ai`, `visitors`), or `automatic` when the scan had set a level that this reader cannot know; on a departure, `at` and `actorId`. The audit list filters are used on the historical route and on its CSV export. The contract covers a named read by the owner. Collection by a service and the SIEM destination belong to a later batch.

## Read a board from a local MCP client

Configure your MCP client to run `node` with the path of the `scripts/canevif-mcp.mjs` script as an argument. The script uses the `stdio` transport of the MCP protocol 2025‑11‑25. Pass the following variables in the process environment.

| Variable | Value |
| --- | --- |
| `NODE_EXTRA_CA_CERTS` | With the certificate made by Canevif, which Node does not know: the path of this certificate, exported from the browser. Without it, « La lecture Canevif a échoué ou a expiré. » (“The Canevif read failed or timed out.”) |
| `CANEVIF_MCP_ORIGIN` | The Canevif HTTPS origin without a path. For a local instance, use the HTTP loopback address `127.0.0.1` or `[::1]` with its port. |
| `CANEVIF_MCP_BOARD_ID` | The identifier of the board authorized when the token was created. |
| `CANEVIF_MCP_READ_TOKEN` | The read token injected from your secret manager. |
| `CANEVIF_MCP_TEXT` | `1` to allow text excerpts. By default, the list gives the types, the geometry and the identifiers. |

`board_read` reads the board’s name and revision. `board_list_items` reads a page and accepts `cursor`. `board_list_changes` accepts `after` or `cursor` and returns the same window as the REST feed. With the text option, the gateway returns the board’s description and up to 240 characters per label of a simple object. Grid cells and the internal representations of documents, code blocks and charts stay out of the excerpts.

Each call rereads the Canevif API with the same token. The withdrawal of the token and the classification or SSO restrictions apply to the following reads. The HTTP timeout per call is five seconds, with at most two simultaneous reads. If the client stops reading the responses, the gateway closes after being blocked for two seconds. The MCP tools read only this board and use the same cursors as the API. The client that runs the process receives the results and can pass them on according to its own configuration. Allow excerpts only for a client and a provider approved for this data.

## Creating sticky notes with a script

On a personal board, the owner can open **Sticky note creation tokens** if the installation has enabled this feature. The token allows one hour of writing on this board. The list gives the name and the expiration and allows immediate revocation. Keep the secret in the script’s secret manager.

Send `POST /api/v1/boards/{id}/sticky-notes` with `Authorization: Bearer <token>`, `Content-Type: application/json` and a distinct `Idempotency-Key` of type UUID v4 for each sticky note. The body contains `text`, `x` and `y`. The plain text can contain up to 2,000 characters. The request creates a yellow sticky note of standard size at the given position. The history attributes the publication to the owner who delegated the access.

The first `201` response contains `objectId` and `revision`. Reuse the same key and the same values after a lost response. A replay returns the original receipt with `200`. A different request under the same key returns `409`. The receipt confirms the initial write even if a member has changed or removed the sticky note since.

Each board can have four active tokens. A token can create 200 sticky notes in total and make twelve attempts per minute. After `429`, respect `Retry-After`. An active private collection suspends new creations. A transfer of ownership, archiving or placement in an organization revokes the tokens. Reading uses its own token.

### Update and remove the sticky notes of the same token

When issuing the token, choose **Add sticky notes and manage the token’s own sticky notes** to allow reading, changing the text of and deleting the sticky notes produced with this token. The **Add sticky notes** permission is offered by default. Management tokens use a distinct format. An earlier server can continue to process creation tokens already issued.

The route of each sticky note is `/api/v1/boards/{id}/sticky-notes/{objectId}`. A `GET` returns its text and a digest in the `ETag` header. To change the sticky note, send `PATCH` with a JSON body containing `text`. To put it in the board’s trash, use `DELETE`. Both methods require a distinct `Idempotency-Key` key and the sticky note’s digest in `If-Match`. A successful request returns the identifier and the durable revision. `PATCH` also returns the new digest.

If the current state of the sticky note differs from the version read, the server answers `412`. Retrieve its current state and compare the contribution before preparing a new request. A restored sticky note has a new creation identity. A management token can make up to 400 changes and deletions in total. Reads, creations and changes share the limit of attempts per minute.
