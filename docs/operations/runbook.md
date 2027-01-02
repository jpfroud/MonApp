# Operations runbook — Canevif

Canevif is one Node process and one PostgreSQL database: [install, back up, restore](postgresql.md). The shared preproduction and the production still have to be configured.

## Local configuration

`pnpm start` serves `dist/` and the APIs. `PORT` is `4173`, `HOST` is `127.0.0.1`. `CANEVIF_DB` is the database address, and is required. On a development computer, `pnpm dev` starts a database in `.local/postgres`; `scripts/dev-database.sh` does the same and writes its address. The tests start their own databases and servers. To stop the local instance, use `Ctrl+C` in its terminal.

Images imported from the app are embedded in the board. The application refuses new remote image URLs. Only one Canevif serves the database, except with the [several pods](plusieurs-pods.md) installation. Before any shared access, define the database storage, the storage limits and the rotation of histories, check TLS and the identity policy, then turn on `CANEVIF_SECURE_COOKIES=1`. Direct sharing by address is reserved for local mode with test identities. In secure cookie mode, use single-use invitations.

By default, the server groups individual WebSocket changes to the text or position of root-level notes in rooms with at least 24 connections. It suspends grouping during a shared presentation, a private workshop or a breakout session. It checks the session, the permissions and the required SSO proof for each write. The server confirms operations after the transaction is committed, written to disk. To go back to single writes, set `CANEVIF_CANVAS_WRITE_BATCHING=0` and restart the service. Removing this variable and then restarting brings grouping back, with no migration.

The members of a board see who reacted to a sticky note. `CANEVIF_STICKY_REACTION_NAMES=0` removes these names at the next start; the reactions and their counts stay.

`CANEVIF_DEFAULT_LANGUAGE` sets the fallback language, for example `en`. It is used when the person has chosen nothing and their browser asks for no language on offer. Without this setting, it is English. A value that is not a language code stops the startup; a language missing from the installation leaves French.
 A language that is still unfinished, if set here, is shown by default, with French in it: to be avoided as long as the list says “in progress”.

## Install the delivery package

Check the SHA-256 inventory of `canevif-production`, then install its dependencies with `pnpm install --prod --frozen-lockfile --ignore-scripts`. The package contains `dist`, `server`, the pnpm files and the schema tool, `server/postgres/manage.mjs`. Install the schema with `manage.mjs migrate`, then start Canevif with `NODE_ENV=production`, `CANEVIF_DB` set to the database address, and listening on the proxy’s private interface. The `runtime-package` check in CI verifies the package from an empty folder, installs the schema of a new database and starts it.

Set `CANEVIF_PUBLIC_ORIGIN` to the canonical HTTPS origin of the installation. Include the port only if it is not 443. The proxy terminates TLS, keeps the `Host` header and forwards `Origin` and the WebSocket upgrade. The API and WebSocket check the host and the declared origin. A native client may omit `Origin` and must still use the public host. Host and scheme headers forwarded by a proxy play no part in the origin decision.

To apply the sign-in limits per client address behind the proxy, set `CANEVIF_TRUSTED_PROXY_IPS` to the exact IP addresses of the immediate peers, separated by a comma. The proxy replaces `X-Forwarded-For` with the verified client address and removes `Forwarded` and `X-Real-IP`. Without a single valid client address supplied by an authorized peer, the limits use the address of the connection to the server. Protect direct access to the server’s private interface. 

To open reading by visitor link on personal boards, set `CANEVIF_VISITOR_LINKS=1` with the canonical HTTPS origin and `CANEVIF_SECURE_COOKIES=1`. The owner can give a link for a duration or until a date, one year at most, and remove it from **Share**. On an organization’s board, the duration stays under that organization’s maximum, seven days at first. With required sign-in, an optional part must be installed first: [the three steps](administration-avancee.md#open-visitors-under-required-sign-in). Removal, expiry, transfer and archiving close the matching visitor sessions. The local check verifies cross-site refusal and the separation from the member cookie. 

The owner finds the link’s address each time they open **Share**. It is never stored: the server recomputes it with a key that it creates with the first link, in the `visitor-link-key` file of the Canevif volume, readable by its own account only. The database backup does not contain it: [copy it separately](postgresql.md#back-up-and-restore), and keep both in a safe place. With several pods, the key comes from a shared Secret: [the shared keys](postgresql.md#shared-keys). There is nothing to manage with a single one: if this file is missing, after a restore for example, the links in service keep opening and the window offers to create a new one so that it can be copied. A copy of the database handed to someone else, for a trial for example, leaves without this file. If it may have been read together with the database: remove the links in service, then `docker compose exec canevif node -e "require('fs').rmSync('/var/lib/canevif/visitor-link-key')" && docker compose restart canevif`, with the usual `-f` options. The server keeps the key in memory, and a new key does not close the links already given: both steps matter.

The standard OpenShift template has turned this option on by default since 24 December 2026. The server alone, outside the template, keeps it off. After updating the Deployment, create a link on a personal board, check reading in a window with no member session, remove the link and check that access is closed. To turn the option off for the whole project, set `CANEVIF_VISITOR_LINKS=0` and `CANEVIF_VISITOR_CONTRIBUTION=0` in the settings, then apply. Revoke the links that must be removed for good before turning it off, because links that are still valid stay stored. [OpenShift template](../../kubernetes/README.md#install)

The owner can require a passphrase of at least 12 visible characters and at most 256 UTF‑8 bytes. Send the passphrase separately. The server keeps a random salt and a scrypt digest and checks the exact passphrase, spaces included. Two derivations can run at the same time, and attempts are limited per source and per link. Removing and recreating gives a new link and closes the sessions of the old one. A package that predates the protected format serves ordinary links and refuses protected links. Go back to a compatible package to restore these visits. [Scrypt parameters](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt)

`CANEVIF_FILES_MAX_MIB` sets the space for attached files for the whole installation: a number of MiB from 64 to 1048576, 512 without the setting. They are in the database: plan for it, with its backups. A workspace that is alone, or the only one with files, has all this space; the same goes for an account that is alone. Otherwise, a workspace, or an account outside any workspace, that exceeds a quarter of this space leaves the last quarter to the others. Nothing already uploaded is removed: beyond its share, the number must be raised or files removed in order to add more. A removed file gives its space back after 15 minutes, about 800 files per minute at most.

`CANEVIF_VERSIONS_MAX_MIB` sets the space for the versions that Canevif keeps on its own, for the whole installation: a number of MiB from 64 to 1048576, 2048 without the setting. PostgreSQL compresses them, about three times in our measurements. **When this space is full, the oldest version goes, even if it is younger than 90 days**; each board keeps its latest one as long as another board can give up an older one. One version of a board with 90 sticky notes takes about 15 KiB: 2 GiB hold some 140,000 of them. Raise the number on an installation where hundreds of boards change every hour. Going back to version 1.0.12 or earlier brings the space down to 4,096 versions and 512 MiB at the first new version.

`CANEVIF_VERSION_EMBEDS=1` turns on publishing a named version of a personal board, with `CANEVIF_PUBLIC_ORIGIN` in HTTPS and `CANEVIF_SECURE_COOKIES=1`. The owner chooses the parent HTTPS origin in the version preview. The proxy preserves the `Content-Security-Policy`, `Cache-Control: no-store` and `Referrer-Policy` policy specific to `/embed/`. Keep `Authorization` headers out of the logs of `/api/embeds/`. Removal invalidates new reads, and the online viewer checks its access every eight seconds. Test the allowed and refused parent sites with the same package before turning the option on in a shared installation. [Framing policy](https://www.w3.org/TR/CSP3/#directive-frame-ancestors)

`CANEVIF_LIVE_BOARD_EMBEDS=1` separately turns on read-only embedding of the current personal board, with the same public HTTPS origin and secure cookies for management by the owner. Turn the variable on only in installations where this publication is expected. The owner chooses the HTTPS parent site and the duration from the board options. TLS and framing validation is still needed on the deployment proxy.

Preserve the headers of `/embed/live/` and `/api/embeds/live/`, including `Content-Security-Policy`, `Cache-Control`, `ETag` and `X-Canevif-View-Lease-Ms`. Remove `Authorization` from the logs. The browser keeps the token in memory after erasing the fragment from the address. The token authorizes a direct read of the projection, and the browser separately applies the parent origin restriction.

The projection limits inspection to 2,000 objects and 4 MiB, with a maximum of 128 KiB per inspected object and 2 MiB for the result. If the board exceeds the projection limits, reading is refused until a reload on a compatible board. The browser reads again every four seconds and removes the scene within eight seconds at most after the last authorization.

Turning off `CANEVIF_LIVE_BOARD_EMBEDS` or going back to an earlier package closes the live routes. Frozen versions have their own option. Turning live back on brings back the publications that are still valid. Remove the publications concerned before the switch if they must stay unreachable when it is turned on again.

Serve `/sw.js`, `/offline.html`, `/manifest.webmanifest` and the icons from the same package as the site. Let the browser revalidate the service worker and the manifest when the package changes. Fingerprinted resources in `/assets` keep their immutable public cache. 

Before a rollback to a package that predates group frame copies, let the tabs sync their grouped actions. Encrypted drafts of grouped creation and deletion use the `op-batch-create` and `op-batch-delete` messages and need a compatible package to be replayed. Copies already confirmed use the board’s object storage. [Replaying copies](../interne/journal-des-essais.md#copies-du-contenu-dun-cadre-pour-les-groupes)

## Visitor contribution by link

On a trial project, add `CANEVIF_VISITOR_CONTRIBUTION=1` to the HTTPS configuration of visitor links. In the OpenShift template, both parameters are `1` by default: `CANEVIF_VISITOR_CONTRIBUTION=0` limits links to reading. The managed rendering for group calls refuses contribution when visitor links are turned off.

In **Share**, the owner chooses **Can edit** for **Anyone else with the link**: the link is created at once. Later switching from **Can view** to **Can edit**, or the reverse, keeps the same address and takes effect immediately, without removing the visitors present: every person who received the link changes permission. Only **No access** or a new link makes the address unusable. An earlier image refuses a link whose permission has changed; it opens again when the up-to-date image returns. Visitors then work in the same shell as members: they create, edit, move, copy and delete sticky notes, texts, shapes, connectors, drawings, images, tables, areas and mind maps. Locked objects, linked copies, attached files, wireframes and dependent cards stay closed. A text that contains a link keeps its words; only its style changes, and the address is shown to members only. The tags, border and format of a sticky note already placed wait for the V13 option. Each visitor undoes and redoes their own actions. Members see each confirmed action under a pseudonym in the history. Writes are suspended during a private round. A board accepts visitors’ additions up to 14 MiB of reading, formatting included, or 9,000 objects, and a link stores at most 256 MiB; beyond that, the visitor reads why. A new link solves the link’s limit; a full board stays full until its content is reduced. Tools that the facilitator takes away from participants also disappear for visitors. **Before keeping or turning on contribution with this version, remove the contribution links opened earlier**: they too receive the permission to edit and delete any open object, broader than the one announced when they were created. On a trial installation, check in a browser without an account the convergence with a member, recovery after a Pod restart and the removal of access by the owner. The shared OpenShift verification has yet to be done. [Verification walkthrough](../../specs/015-contribution-visiteur/quickstart.md) · [Visitor batch sheet](../../specs/018-experience-mural/lots/11-visiteur.md)

In **Share**, **Advanced settings**, **Link capacity**, the owner chooses 50 or 120 visitors at creation. Ordinary links start at 50. A place is tied to the session until it expires or until **End visit**. A full link answers `visitor_session_limit`. A rate refusal uses its own codes. For a protected link, spread admission over waves that respect 20 checks per address and 60 per link each minute, with two simultaneous derivations per process. Validate the addresses observed behind the Route before measuring. [Large workshop trial](../../specs/015-contribution-visiteur/quickstart.md#t011b--ouvrir-un-atelier-de-120-invités)

The previous binary keeps the sessions already admitted and limits new ones to 50 per link. A later return to the candidate restores the choice of 120 for a link that is still valid. To close visits during a rollback, remove the link before replacing the image, then back up this state and check that the old link is refused. Reopen the **Share** dialog during a version change to read the current server’s options again.

On an organization board, open **Organization visitor links** from the organization’s management. The organization’s owner chooses **View only** or **View and contribute** for the selected published classifications. A **Closed** mode, a required SSO or a restrictive level closes sharing. To remove all of an organization’s links, save the **Closed** mode. The change revokes the current links and keeps the confirmed contributions. [Policy contract](../../specs/015-contribution-visiteur/contracts/contribution.md#politique-dorganisation)

All visitors, including read-only ones, receive simple text and geometry changes over the open WebSocket connection. On a trial installation, check an opening without an account, an update in each direction, the removal of the link and a new full read after a reconnection or a change of appearance. Moving or resizing, like a member’s plain text, must not trigger a full read; a visitor’s text, or creating, deleting, formatting or changing a connector, triggers one per page, about one per second at most. If the server returns `429`, the browser respects `Retry-After` or, without it, waits for the 60-second window. An instance accepts at most 512 visitor connections, 384 of them read-only; beyond that, the page reads the board again every ten seconds. Pages opened before this version keep their reading path. When contribution is turned off on the instance, read-only links also read the board again every ten seconds. The system checks the permission and the state of the board again when catching up. An attestation belongs to one connection. Going back to the old binary keeps the confirmed writes on the same SQLite volume. [Scenarios and results](https://github.com/jpfroud/monapp/blob/70040ccd/docs/plans/current.md#priorité-du-4-décembre--partage-sans-compte)

With a **Can edit** link, visitors and members see each other: displayed name, cursor, view of the person followed. A **Can view** link shows no one and learns nothing about those present. On a trial installation, open one visit of each kind next to a member, follow in both directions, start a private round, then remove the link: cursors are hidden during the round, and the person disappears on removal. None of this is stored; a server restart gives new identifiers.

In a contributor browser without an account, open a sticky note with a double-click, then format a selection. When a text contains a link, the server refuses to let it be rewritten, keeps the link and removes its destination from everything the page receives. Check with a member who has permission to see this destination. If the confirmation is lost, retrying the same command returns the existing receipt. The formats of the new log are discarded by the previous binary during a version rollback. The restored backup keeps the scene and the links. 

In a compatible contributor browser, the **Text** tool places a text area. Check typing, moving and formatting from a second, member browser, then reloading. When going back from a binary that handles free text to `f6a99ee`, the confirmed areas stay visible. The previous binary discards the visit’s free text actions. Test the backed-up volume with an undone creation waiting to be redone. A new sticky note write on this volume recreates a history that the up-to-date version can pick up. [Rollback check](../../specs/015-contribution-visiteur/quickstart.md)

The **Shapes** check covers a rectangle and an ellipse, moving them and resizing them by the corners. After a restart, the same session finds the confirmed receipts again. A rollback to `a4ec6c0` keeps the stored shapes and discards the redo of an undone creation. After a restore on the candidate, this redo creates a new incarnation. Check the refusal after the link is removed and that the state of the board is unchanged. 

To open the discussion to guests, the owner chooses **Can edit** for **Anyone else with the link**, then checks **Allow visitor comments** under **Advanced settings**. Check **Comment on the sticky note** on a sticky note from a context without an account, then **Guest comments** in the member menu. Choose **No access** and check that the guest’s access is closed and that the message is kept on the member side. Test the version rollback, then the restore, on a synthetic volume with a confirmed thread and a revoked link. The version that predates this option ignores the thread’s data. The candidate finds it again when restarted on the same volume. [Verification walkthrough](../../specs/015-contribution-visiteur/quickstart.md#t008c3e--commenter-un-post-it-pendant-une-visite)

With contribution, check the **Shapes and connectors** tool from a guest context, then the rendering on the member side and in a read-only view. Move one end and confirm that the arrow follows. After a restart, check the receipt from the same visit. Test the revocation and the version rollback on a synthetic database that contains one published connection and another that was undone. The published connection stays visible on the old binary, and the actions reserved for history v9 are refused there. [Verification walkthrough](../../specs/015-contribution-visiteur/quickstart.md#t008c3f--relier-deux-objets-pendant-une-visite)

To qualify the appearance, select an allowed connector as a contributor. Change the label and the line, then check the rendering for a member, another guest and a reader. Undo a change that had given an explicit value to a field that was absent at first. After a restart, check the receipt from the same visit. When going back to version v9, the confirmed styles are visible and replaying their commands is refused. The v10 restore revalidates the generations before a replay. [Verification walkthrough](../../specs/015-contribution-visiteur/quickstart.md#t008c3g--modifier-un-connecteur-pendant-une-visite)

The contributing visitor can remove a standalone sticky note. Native recovery keeps the note and its format for up to 30 minutes, depending on the applicable budgets. A member who is an editor can find the deletion in the log after closing the link. Check the revision, the content and the restored generation on the backup, then that an expired recovery is refused. [Verification walkthrough](../../specs/015-contribution-visiteur/quickstart.md#t008c3h--supprimer-un-post-it-pendant-une-visite)

The four V13 appearance settings have their own switch, `CANEVIF_VISITOR_HISTORY_V13_STYLES`, 0 by default during the transition. Suspending this switch preserves visitor contribution, viewing of confirmed styles, receipts, undo and redo. Only the initial setting of the four fields is suspended. The [consolidated V13 procedure](../../specs/015-contribution-visiteur/history-v13-transition.md) describes the qualification and the rollback to the same package.

Before an image rollback, back up the database. Then, in the version that manages them and while it still runs, remove the contributor links that must be closed for good. Check that an open visitor session loses its access and that the confirmed sticky notes are still there. Regenerate the template with `CANEVIF_VISITOR_CONTRIBUTION=0` to suspend this feature. A suspension keeps the contributor links that are still valid. Turning it on again can reopen their access, hence the prior removal of the links concerned. [Contribution contract](../../specs/015-contribution-visiteur/contracts/contribution.md)

## General access by the board’s link

In **Share**, under **Access by link**, the owner chooses who enters with their account and the board’s plain address: **Restricted** (the default), **Members of** the workspace, or **Anyone with an account**. This last level is off by default. `CANEVIF_GENERAL_ACCESS_ACCOUNTS=1` on the container turns it on for personal boards only; on Kubernetes, add it to the settings. Since sign-up is open and email addresses are not verified, turning it on makes it possible to open a board to anyone who receives its link: a decision for the owner of the installation.

Turning the setting off closes entry at once, without removing the people who have already entered or erasing the choice: turning it back on reopens the boards concerned. To close them for good, set each board back to “Restricted”. Archiving, moving or handing over a board sets it back to “Restricted”.

The choice takes a reserved row in `board_invites`, token `general:members:` or `general:accounts:` followed by the board, with no new table. The previous version does not recognize this token: after an image rollback, no one enters by this link. Moving back up to the newer version reopens entry with no action: set the boards back to “Restricted” before the rollback if it must stay closed. The row then counts among the active invitations and disappears with “Cancel pending invitations”. An organization’s log records `board.general_access.changed` and `board.general_access.joined`.

## Backup and restore

Commands and precautions: [PostgreSQL](postgresql.md#back-up-and-restore). The backup is made while in service, and the archive is read back in full. The restore fills a new database and keeps the old one alongside. The OpenShift rendering makes one per night, kept in the cluster; Compose schedules none. The frequency, duration, location and recovery objectives are up to the service’s owner.

A shared installation must also qualify the certificate and its renewal, the network configuration, access to the database and restoring outside the machine.

Qualify the fallback package with the formats that may be written in the database and in local drafts. A package that predates code blocks keeps their lines in the database, but the isolated check observed that importing them is refused, that there is no search and that there is no concurrency guard. As soon as a new format is used, make sure recovery goes through a version that understands it, and replay its full journey. Restoring to an earlier backup requires identifying the later revisions and validating their recovery before the service is reopened.

### Rollback with prototype controls

On synthetic copies, the rollback from `d94b3b0` to `1c84572` keeps the checkbox definitions in the board and the version copies. The old image accepts ordinary changes. It refuses enriched import or paste, and the restoring of a deleted checkbox. After such a refusal, resume on an image that recognizes the definition to restore the checkbox. Keep the backup and the test receipt with the two digests used. 

### Rollback with sticky notes that have more than 8 tags

A package that predates tag colors accepts 8 tags per sticky note instead of 20. Before going back to it, look for these sticky notes on a read-only copy, in the boards and then in the published areas, which keep their own copy:

```sql
SELECT board_id, count(*) AS post_it FROM board_objects
WHERE deleted = 0 AND jsonb_array_length(payload::jsonb -> 'tags') > 8 GROUP BY board_id;

SELECT e.board_id, e.version_id, s.frame_id FROM board_version_embeds e
JOIN board_version_embed_scopes s ON s.embed_id = e.id
JOIN board_versions v ON v.id = e.version_id AND v.board_id = e.board_id
WHERE e.retired_at IS NULL AND e.expires_at > extract(epoch FROM now()) * 1000 AND EXISTS (
  SELECT 1 FROM jsonb_array_elements(v.snapshot::jsonb) o WHERE jsonb_array_length(o -> 'tags') > 8);
```

With no result from either, there is nothing to do: the old package ignores the colors and leaves them intact. A published area found by the second query can become unavailable under the old package, even if the board has changed since: first publish a version where these sticky notes have 8 tags at most, or accept the interruption, limited to 7 days by the link’s expiry.

For the boards found by the first query, first reduce these tags with the current package, or warn the owners of these boards **not to delete these sticky notes**. The old package accepts the deletion, but neither undo nor “Recover” brings the sticky note back, and its recovery copy expires after 30 minutes; a version of the board or the backup is then needed. It also refuses, without erasing anything, to change the tags of these sticky notes, to duplicate them, to import their board’s archive and to show a published area that contains them. Updating again restores these features and the colors.

## Read the log when something fails

The error log quotes no text, no address and no secret: a line gives the place and a code.

| Line | Meaning | Action |
|---|---|---|
| `Canevif does not start: …` | A setting or the database prevents the startup | Fix what the sentence says, then start again |
| `a request to /api/health was refused because its Host is not …` | The health probes do not carry the name of `CANEVIF_PUBLIC_ORIGIN`: the pod restarts endlessly without ever being ready | On Kubernetes, list `components/adresse` in the overlay that sets the address, last. Elsewhere, give the probe this `Host` |
| `… is not a setting of this version and has no effect` | The name of a setting is misspelled, or belongs to another version | Use the name it suggests, or remove it |
| `… is not understood and has no effect` | A switch is set to something other than `0` or `1` | Write `1` or `0`, then start again |
| `database_link_lost` | PostgreSQL no longer answers. `/api/ready` answers 503, the pages show “Offline” | Restart PostgreSQL. Canevif reconnects by itself and picks up what the pages were keeping |
| `… is alive but does not answer on the internal port` | Several pods: the network between two pods is cut, while both still reach the database. People whose connection arrives at the first one cannot open the other’s boards; nothing is lost | Check port 4174 and the `canevif-pods` NetworkPolicy. `… answers again` says it is over |
| `PostgreSQL 53100 (disk full)` | The database volume is full. Reading continues, writes wait in the open pages | **Do not restart PostgreSQL**: without space, it would not start again, and reading would stop too. Enlarge the volume, or free space elsewhere on this disk: old images (`docker image ls canevif`), archives already taken out of the backup volume, old `canevif_avant_…` databases (`dropdb`, as long as PostgreSQL answers). Do not delete any file in the PostgreSQL folder. Once the space is back, everything resumes with no loss. People read “The server is out of space” |

### Watch the database’s space

`/api/ready` stays at 200 when the database disk is full: the probe only reads, so as not to take out of service a Canevif that still shows the boards. **The alert therefore comes from disk space, not from the probe.** Warn at 80% of the volume, act at 90%, and watch for `PostgreSQL 53100 (disk full)` in the log.

What grows most is `board_operations`, the log of changes: about 700 bytes per change, or 0.7 GB per million (measured on 27 December 2026 on code `7ae1d12c`). Nothing purges it today: undo, history, versions and the resuming of a send read it. **Do not erase anything in it by hand.** To follow its size:

```sql
SELECT pg_size_pretty(pg_total_relation_size('board_operations'));
```

### When the clock is wrong

`Canevif clock: this server is 40 days ahead of the database…` means that the machine running Canevif and the one running PostgreSQL do not give the same time, by more than five minutes. Sessions and links then expire at the wrong moment. Canevif keeps serving, but stops its background cleanup, which would erase what is still valid. Put both machines back on time (NTP): a line says when cleanup resumes, within a minute.

### Organization sign-in refused

The screen only says that the sign-in could not be confirmed, and gives six characters to pass on. The log gives the cause, without name, address or token: `Canevif sign-in, <step>: <code> (<six characters>)`. Searching for these six characters leads to the right line. A sign-in that expired, was canceled or was resumed twice has neither line nor code. **Provider unreachable or badly configured**: the step is then `provider discovery`, and neither the screen nor the line has characters; look for the line at the time of the attempt. The step is `provider discovery` (reading the provider’s configuration), `login`, `link`, `verify` or `assure`.

| Code | Probable cause |
|---|---|
| `invalid_client`, `unauthorized_client`, `OAUTH_WWW_AUTHENTICATE_CHALLENGE` | Client identifier or secret wrong or expired |
| `access_denied` | The person canceled, or the provider does not authorize them for this application |
| `invalid_grant` | Return address different from the registered one, or code already used |
| `ENOTFOUND`, `ECONNREFUSED`, `UND_ERR_CONNECT_TIMEOUT` | Canevif does not reach the provider: name, network or proxy |
| `DEPTH_ZERO_SELF_SIGNED_CERT`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE` | The provider’s certificate authority is missing, or the provider does not send its intermediate certificate |
| `CERT_HAS_EXPIRED` | The provider’s certificate has expired: to be renewed on their side |
| `oidc_issuer_or_pkce`, `OAUTH_JSON_ATTRIBUTE_COMPARISON_FAILED` | The announced issuer differs from `CANEVIF_OIDC_ISSUER`, trailing slash included, or PKCE `S256` is missing |
| `oidc_endpoint_elsewhere` | One of the provider’s endpoints is not on the issuer’s origin |
| `OAUTH_JWT_TIMESTAMP_CHECK_FAILED` | The server’s or the provider’s clock is wrong |
| `oidc_account_not_linked` | In manual mode, no Canevif account is linked to this identity |
| `oidc_link_reserved` | Account already a member of a workspace with required SSO, with no linked identity: the provider has not certified the account’s address. A person who administers the workspace allows it from **Members**, ⋮ menu, **Allow identity link**; the permission is valid for one day and works once |
| `oidc_link_suspended` | Account deactivated in a workspace with required SSO. No permission is valid there: a person who administers the workspace reactivates it first |
| `oidc_link_refused` | Identity already linked to another account, account managed by the directory, or session ended in the meantime |
| `oidc_identity_or_time` | Another person identified themselves, or the announced identification time is too old or missing |
| `oidc_token_invalid`, `oidc_answer_invalid`, `provider_error` | Unexpected answer from the provider: read its own log |

## Go back to the previous version

1. Back up the database and note the digest of the image in service.
2. Stop Canevif, then start the previous image on the same database. With several pods, nothing stops: [the rollback is done pod by pod](plusieurs-pods.md#update).
3. **If it refuses to start** because it does not know a schema step, go back to the recent version, or [restore the backup](postgresql.md#back-up-and-restore) made before the update. What has been written since is then lost: tell people beforehand.
4. Check a board, the permissions and a write before reopening access.

A version from before PostgreSQL does not read this database: it finds only its old SQLite file, as it was.

## OpenID Connect organization sign-in

The [SSO guide for Docker and OpenShift](sso-installation.md) describes mounting the secret, connecting to the provider and checking the permissions. The absolute path `CANEVIF_OIDC_CLIENT_SECRET_FILE` can replace `CANEVIF_OIDC_CLIENT_SECRET`. Only one way of supplying the secret is allowed.

Organization sign-in is turned on with `CANEVIF_SECURE_COOKIES=1`, `CANEVIF_PUBLIC_ORIGIN`, `CANEVIF_OIDC_ISSUER`, `CANEVIF_OIDC_CLIENT_ID` and `CANEVIF_OIDC_CLIENT_SECRET`. The public origin is an HTTPS URL limited to the origin, with its port if needed. The provider registers the exact return URL `<origin>/api/auth/oidc/callback`. The configured issuer is its HTTPS identifier, as it appears in its discovery document. Keep the client secret in the installation’s vault. The proxy preserves the public host and hides the query string of the return route in its logs.

The provider must announce PKCE `S256`, sign identity tokens in `RS256`, accept `client_secret_basic` and serve the authorization, token and key endpoints on the issuer’s HTTPS origin. Linking requires a reauthentication by the provider with `max_age=0` and a verifiable `auth_time`. The local account also confirms its password. Access to boards depends on Canevif roles. The provider is configured for the installation. The temporary five-minute flow ends on the instance that opened it. [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation) · [OIDC discovery](https://openid.net/specs/openid-connect-discovery-1_0.html#ProviderConfigurationValidation) · [OAuth security](https://www.rfc-editor.org/rfc/rfc9700.html#section-2.1.1)

To turn off the optional OIDC sign-in, remove all the `CANEVIF_OIDC_*` variables, then restart. Local accounts keep their sign-in method and their roles. The identity links stay in the backed-up database and can be used again with the same issuer. The account lifecycle and centralized revocation are part of qualifying the provider on the shared installation.

### Startup with a required SSO policy already prepared

By default, the server refuses a database that contains an active policy. `CANEVIF_ORGANIZATION_SSO_RUNTIME=1` opens only an existing database with a valid v1 registry and at least one active policy. The canonical HTTPS public origin, the exact issuer and the OIDC client identifier must match each active policy. Each organization concerned must have a single current owner, with an active account and a valid OIDC link for this issuer; otherwise it stays closed, see below. A fresh session of the owner is required to access the protected data. Its expiry does not prevent the restart, and requires a new check when the board is opened.

Prepare a registry and its identity links on a backed-up copy, offline, with all processes and write access stopped. On OpenShift, wait for the last Pod to end after scaling the Deployment to zero, and keep a single instance when resuming. The registry is fixed while this version is in operation. Keep the volume unreachable to other writers. The administration report stays in preview mode. The preparation creates an independent candidate file. The script ships in the sources and in the Linux image.

Before the switch, check on the target package and copy that the owner can really obtain fresh proof from the provider. Also check that protected access with a password alone is refused, recovery after expiry and the health of the proxy. The startup check verifies the identity links in the database and the declared profile. The health probe does not perform any OIDC exchange. Test TLS access to the provider and to the public return address, the secret, the account’s subject or the pairwise `sub`, and the client configuration. Leave the secret in the vault and keep the OIDC return parameters out of the logs. Before first going into service, qualify the WebSocket expiry limits and the erasure of local data with the chosen configurations. Content already retrieved by a computer before the switch stays subject to that computer’s retention policy.

In case of a startup error, `organization_sso_active_registry_required` indicates that there is no active registry, `organization_sso_runtime_config_invalid` an insufficient or invalid SSO configuration, `organization_sso_runtime_profile_mismatch` a different profile and `organization_sso_runtime_owner_unavailable` unreadable owner or identity tables. An incomplete origin or OIDC configuration can also produce a configuration diagnostic before these checks. The package’s compatibility report and the startup must succeed on the copy before writes are reopened at all. A version that predates this mode refuses an active database even if its precheck can read the v1 registry. The operator’s check must prevent any incompatible earlier package from accessing the active volume. Use a rollback package already qualified for the same policy, or the backup that precedes the policy, under the control of operations. Deleting a policy row can restore the conditions of an old token. Keep the markers and the agreed rollback proof with the package.

#### A workspace closed at startup

An owner suspended by the directory does not stop the installation. The server starts, serves the other workspaces and keeps theirs closed to all its members, administrators included, even with fresh proof of identity. It writes one line per closed workspace in its error log, with the workspace’s identifier and never its name:

| Code | Cause | To reopen |
|---|---|---|
| `organization_sso_owner_suspended` | The directory has suspended the owner | Reactivate them in the directory. If they have left for good, [assign the workspace to a member](administration-avancee.md#replace-an-owner-who-has-left-for-good) |
| `organization_sso_owner_unlinked` | Their account has no link with the issuer | Restore the link on a copy, then qualify it |
| `organization_sso_owner_missing` | The workspace has no owner | Restore a healthy backup |

The workspace reopens without a restart as soon as the cause is gone. Watch for these codes after each restart: the health probe stays green. A suspension made while the server is running does not close the workspace right away; it closes it at the next restart. An image that predates this rule still refuses to start in this case.

### Prepare the registry

The policy is written in the database, with Canevif stopped and the database backed up, after a dry run: [commands and possible refusals](sso-installation.md#6-make-sso-required-for-an-organization). The tool checks the declared profile and the current owner; it does not contact the provider. Then test real access at the provider and the refusal of a password alone, on an isolated installation.

### Local HTTPS check

The local HTTPS check can be repeated on Windows with a throwaway certificate. Node’s trust is limited to the test process. The browser uses an isolated context, with both origins kept on the loopback.

```powershell
$fixtureCertificates = Join-Path ([IO.Path]::GetTempPath()) ('canevif-oidc-' + (New-Guid).ToString('N'))
pwsh -NoProfile -NonInteractive -File tests/support/new-oidc-test-cert.ps1 -Directory $fixtureCertificates
$env:CANEVIF_OIDC_BROWSER_CERTS = $fixtureCertificates
$env:NODE_EXTRA_CA_CERTS = Join-Path $fixtureCertificates 'ca.pem'
$env:CANEVIF_ALL_BROWSERS = '1'
pnpm build
pnpm test:e2e tests/browser/identity-tls.spec.mjs
```

## SCIM Users account directory

The directory interface is turned off by default. Turn it on behind the canonical HTTPS origin with `CANEVIF_SECURE_COOKIES=1`, `CANEVIF_SCIM_DIRECTORY_ID` and the identifier of an existing organization in `CANEVIF_SCIM_ORGANIZATION_ID`. The directory identifier is a UUID that stays stable across rotations. The base address is `<origin>/scim/v2`.

Generate a random 32-byte token encoded in base64url and keep it in the directory’s vault. Set `CANEVIF_SCIM_TOKEN_SHA256` to the hexadecimal SHA-256 digest of the string presented, and `CANEVIF_SCIM_TOKEN_EXPIRES_AT` to its RFC 3339 expiry in UTC. The client sends the string in `Authorization: Bearer`. The server refuses an expired token. For a rotation, replace the digest and the expiry and restart with the same directory identifier.

The directory creates dedicated accounts with the member role. An address already in use leads to a refusal. To allow them to sign in, configure the OIDC issuer and client described above, then `CANEVIF_SCIM_BIND_OIDC_SUBJECT=1`. In this mode, creation links the exact `externalId` to the `sub` of the verified token for this issuer. Qualify this match on the chosen provider and on a test account before any real import. The directory supports discovery, creation, reading, and updating the displayed name and the `active` state of users. [SCIM schema](https://www.rfc-editor.org/rfc/rfc7643.html) · [SCIM protocol](https://www.rfc-editor.org/rfc/rfc7644.html)

The number of accounts has no limit; that of a workspace is still 200 members. By default, each account created enters the workspace of `CANEVIF_SCIM_ORGANIZATION_ID` as long as a place remains there, then the following ones are created without a workspace. Beyond 200 accounts, set `CANEVIF_SCIM_ENROLL_MEMBERS=0` before the first import: no account then enters automatically, and the workspace keeps its places for the people invited. An account without a workspace signs in, creates its boards and receives those shared with it. It enters a workspace through the usual invitation; the access of its groups applies at that moment, not before. An earlier package ignores this setting and again refuses accounts beyond 200.

**Accounts created before the import.** A person who has already signed in with SSO has an account that the directory does not create a second time: it answers 409 and therefore cannot suspend it. With `CANEVIF_SCIM_BIND_OIDC_SUBJECT=1`, the operator decides on the attachment, on the server and with the installation’s configuration:

```bash
# On a cluster: oc exec -it deployment/canevif -- node …
docker compose exec canevif node server/manage-accounts.mjs directory                            # list, without changing anything
docker compose exec canevif node server/manage-accounts.mjs directory --attach-all               # all, except those that keep a local password
docker compose exec canevif node server/manage-accounts.mjs directory --attach <identifier>      # one designated account, repeatable option
```

The account is recognized by the identity that a verified SSO token linked to it, never by its address. Back up the database and read the list first. Attachment gives no permission and does not add to any workspace. The account’s name and state then depend on the directory, its local password no longer works, and no command detaches it. **Do not attach the emergency account**; an account marked “owner of a workspace” stays out of `--attach-all` and is designated one by one: if the directory suspends it, the workspace no longer has an active owner, and the installation refuses to restart if SSO is required there. The directory log records an attachment as an account creation: note the date of the command. The directory finds these accounts by `externalId`, equal to the provider’s `sub`; then run its synchronization again. A password account never linked to SSO does not appear in the list: the person links their identity first, or the operator replaces their password without passing it on, which closes access.

Suspension closes the sessions and the visitor links issued by the account. It invalidates queued changes. The boards and their owners are kept. Reactivation allows a new sign-in and creates new write scopes. The directory log keeps the last 10,000 service identity events per directory. The database refuses to insert a session for a suspended account. The fallback package must understand suspension and the draft lifecycle. Removing the directory configuration turns off its API while keeping the managed accounts and their state.

**What the logs keep.** A workspace’s log keeps a reserve of 10,000 actions for each kind of action, including: workspace transfers, member removals, appointments and deactivations, other administration actions, board sharing, board classification, content. Repeating an action therefore pushes out only those in its own reserve. Since 1.0.7, “Restriction lifted on a board” (`board.restriction.lifted`) has its own: one line each time a level that restricted copying, closed the AI or refused visitors is replaced by a level that allows it. The line for a departure (`board.moved_out`) recalls the last one. A restriction lifted in the catalog itself leaves only “Classification catalog published”: no line per board. A 1.0.6 version shows these types without a label and writes no lifting: during a pod-by-pod update, those made on a pod still on 1.0.6 are missing. The directory’s log keeps 10,000 suspensions and reactivations on one side, 10,000 creations and name changes on the other; the groups’ log likewise separates creations and deletions from updates. Erasure goes in batches of 100. Reading by program (`/audit/changes`) answers 409 `audit_checkpoint_changed` as soon as a reserve has lost an action since the checkpoint: then start again with a CSV export and a new window. **Rollback**: an earlier package brings each log back to 10,000 actions, all reserves combined, at its first write. Export the CSV beforehand.

The same configuration turns on direct groups. `/scim/v2/Groups` accepts up to 2,000 groups and 2,000 members per group, with a body of 512 KiB at most. A page of groups that contains their members returns ten at most; follow `startIndex`. An “All staff” group that exceeds this limit is refused: do not send it, the accounts do not depend on it. Equality search covers `displayName` or `externalId`. Responses can exclude `members`. The owner finds the names, sizes and dates under **Directory groups** in their workspace.

A board owner who also owns their organization can assign a role to a group of the active directory. A board accepts 20 groups and a group can be linked to 16 boards. The sizes shown cover the directory. Actual access is reserved for current members of the organization. Turning off or replacing the directory keeps the existing assignments. To remove them, the board owner opens **Group access** and confirms each removal. A SCIM change projects the roles and the validity of drafts within the transaction.

From the first group assignment on, choose for the rollback a package that can recompute it during a SCIM change. The precheck of an earlier package requires `board_group_grants` to be empty after the assignments have been removed through the interface and the resulting access has been checked. Another way is to restore a backup that precedes the activation, counting the writes to be redone from that point. Keep a backup of the current bytes before replacing an instance.

The organization’s owner can assign up to 20 groups to a private room, under **Group access to the room**. Before going back to a package that understands board groups but predates room groups, remove the room assignments with the current package. Check actual access on the boards concerned and verify that `SELECT count(*) FROM space_group_grants` gives zero before starting the earlier package. The bench on an isolated database kept an acknowledged change, direct permissions and permissions by board group after the removal. 

## AI

Absent without a setting. Connection, check, limits and shutoff: [Connect an AI](ia-installation.md). If it fails, run `node server/ai/check.mjs` in the container; the boards do not depend on the AI.

## Tables to review after the update

Column choices, views and formatted words arrived with 1.0.6. An installation that received visitors allowed to edit before this version can check that nothing of the kind comes from one of them. The command only reads:

```bash
docker compose exec canevif node server/review-tables.mjs
kubectl exec deploy/canevif -c canevif -- node server/review-tables.mjs
```

One line per table: board, object, date, “unchanged” or “changed since”, and “with a link” if there is one. No name and no content. Zero lines: nothing to do. Otherwise, ask the owner to open the board at the address `/?board=<board>` and look at its tables: the linked words, the choices, the views and their filters. A link is removed in the open cell: choose the word, “Add a link”, then “Remove the link”; a view is deleted from its menu. Do not open a link’s address to check it: it is displayed before it opens.

With several pods, 1.0.5 may have served for a while after the database step: add `--jusqu-a` and the time when the last old pod stopped, for example `--jusqu-a 2026-12-29T18:00:00Z`.

Not found this way: a copy of the board, a saved version, and what was written after a rollback to 1.0.5.

## Board classification

The organization’s owner prepares and publishes the catalog from **Board classification**. After activation, choose a fallback package compatible with the catalog versions, the board levels and the extended audit export. A previous package can open the boards without showing the levels, and create boards without applying the default to them. After recovery, check the publication, the members’ permissions, the unpublished status of a draft and the CSV with the reasons before reopening writes. The `details=classification` parameter turns on the five additional columns of the export.

After the first setting specific to a room, the fallback package must understand `space_classification_defaults`. If an older package has removed a level still chosen as a room default, the current package refuses creation in this room as long as the setting is orphaned. The owner chooses a published level or restores inheritance from the room. The change is audited and allows creations and publications to resume.

Once a replication restriction has been published, use a fallback package that checks this policy on HTTP file reads. An earlier package ignores the stored setting, and its download permissions follow the board’s sharing. Before reopening writes, check on the fallback version the download by the owner, the refusal of another member and the transfer of permissions when the owner changes.

Scheduling is set under **Information detection**, then **Scheduled scans**. An activation makes the active boards available for the first pass. After a result, the board becomes eligible again after 45 minutes. A change to the rules or a publication of the catalog reopens the due time. An instance processes at most one background task at a time within the shared budget of three scans. The database keeps the last result, its snapshot and the work lease. On a stop, the worker closes and an unfinished lease becomes reusable when it expires. Deactivation and archiving remove their jobs and results.

If it falls behind, check the age of the oldest available due time in `board_discovery_jobs`, then check the scheduling errors and the duration of the scans. Check the capacity before promising an hourly pace for several organizations. When rolling back to a package that predates scheduling, first turn this feature off with the current package. Turning it on again after an update rebuilds the due times from the active boards. The level applied is still managed by the board classification.

After an authorized rollback, restore the version that understands automatic classification with writes closed. Publish again after a review if the organization turns this policy back on. The old exemptions are then attached to the previous policy generation. Check files and exports on an owner account and an editor account before reopening access.

## Board calls

Leave `CANEVIF_BOARD_CALLS` absent to turn calls off. The value `1` allows a loopback check with `localhost`, `127.0.0.1` or `[::1]`. A public origin uses the canonical entry `CANEVIF_PUBLIC_ORIGIN` in HTTPS and `CANEVIF_SECURE_COOKIES=1`. The visit document blocks the microphone, the camera and screen capture. The proxy relays the `Permissions-Policy` header and the WebSocket’s origin. After a configuration change, open the board again in the browser.

`CANEVIF_BOARD_RECORDING=1` turns on local screen capture independently of calls. Use the same loopback or canonical HTTPS origin conditions. The proxy preserves Canevif’s `Permissions-Policy` and `media-src` directive for the preview. Captures stay in the browser’s memory until they are downloaded or deliberately added to the board. Added videos follow the ordinary backup of attachments and stay readable by members when capture is turned off.

**Group call relay: do not open it to the Internet as it stands.** This option, off by default, adds LiveKit, which has high vulnerabilities with no fully fixed version ([list and exposure](../security/controls.md#call-relay--livekit-vulnerabilities)). Keep it on a trusted internal network.

Each board hosts one call of four accounts at most. A process can host 32 calls. The owner or editor who opened the call must stay connected with permission to edit. A restart ends the calls. With a direct connection, connection addresses may be visible to the other participants. [WebRTC](https://www.w3.org/TR/webrtc/) · [Screen capture](https://www.w3.org/TR/screen-capture/)

To relay tracks between networks, provide up to four TURN URLs separated by commas in `CANEVIF_CALL_TURN_URLS`, and a random secret value of 32 to 128 Base64URL-compatible characters in `CANEVIF_CALL_TURN_SECRET`. Enter the same value in Canevif’s vault and in the `static-auth-secret` setting of the coturn relay in `use-auth-secret` mode. Browsers receive credentials specific to each participant, renewed during the call for new connections and valid for fifteen minutes at most. The duration takes into account the expiry of the session or of the SSO proof. After permissions are removed, an authorization already issued to the relay can stay valid until it expires. If the network changes, join the call again to recreate the media connection. Check the clock, the certificates, the allocation limits and the allowed destination networks on the relay. Qualify a pair of relayed candidates and the throughput from the participating networks before opening. [coturn TURN authentication](https://github.com/coturn/coturn/blob/master/man/man1/turnserver.1)

## Transcription of attached videos

Set `CANEVIF_TRANSCRIPTION_CONFIG` to the absolute path of a local JSON manifest. The manifest contains the three entries `ffmpeg`, `whisper` and `model`. For each one, `path` is relative to the manifest’s folder and `sha256` contains the 64 hexadecimal digits of its digest. The instance checks the three digests at startup. It accepts a canonical HTTPS origin with secure cookies or a loopback check. [FFmpeg](https://ffmpeg.org/download.html) · [Whisper.cpp](https://github.com/ggml-org/whisper.cpp/releases) · [Model weights](https://huggingface.co/ggerganov/whisper.cpp)

Install the executables, their libraries and the model in a folder that is read-only for the service account. Use the instance’s private temporary folder on its protected volume, and limit the processing processes to the local network the instance requires. Temporary files are removed at the normal end, on cancellation or when the time limit is exceeded. After an abrupt stop, check the temporary folders `canevif-transcript-*` that belong to the instance. The instance handles one request at a time, with a computing time limit of 100 seconds. Configure the proxy and the read timeouts accordingly for the authorized request.

## Activities upgrade

The first Matrix and Quiz startup upgrades the activity tables in one transaction. Back up the database beforehand with the usual procedure. For a database that contains these formats, choose a fallback binary that interprets their results and their controls. Restoring the earlier archive returns to the state of the backup, and later writes follow the recovery procedure.

The Polls build rebuilds the group of activity tables while keeping foreign keys active. The migration keeps the ballots, the invitations and their sessions. After the first poll is saved, use a fallback package compatible with this format, or an earlier backup with its recovery procedure. 

## Activity invitations without an account

Turn on `CANEVIF_ACTIVITY_AUDIENCE=1` on an instance that has a canonical HTTPS origin and `CANEVIF_SECURE_COOKIES=1`. In a personal board, the owner opens an activity, then **Join without an account**. The 10-character code, the link and the QR code appear at creation. The duration is between 5 and 60 minutes. An invitation gives access to a single activity. After closing, people already admitted can view the results until expiry or removal. Removing the invitation closes the sessions and keeps the acknowledged answers in the count.

For a trial with made-up data, `CANEVIF_AUDIENCE_QUIZ_RANKING=1` turns on linking an invitation to a multi-round quiz ranking. The setting is off by default and depends on the HTTPS audience. The owner who is facilitating opens **Join without an account** in the quiz panel to create the invitation or move it on to the next round. They link the invitation during an open round and confirm the guest ranking separately at the final frame. Rounds with a bonus require proof of points from each eligible ballot at its latest version. After an image rollback, an `activity_audience_ranking_bonus_proof_missing` refusal keeps the guest ranking private. Ordinary results and the member ranking follow their own guards. [Checking the guest ranking](../../specs/008-classement-quiz-invite/quickstart.md)

After restoring a backup that predates a removal, keep this ranking turned off as long as the restored invitation could reopen access. Before turning it back on, check that it has actually expired, or apply the removals made since the backup from the operations evidence. Authorization to open the feature to real audiences and the qualification of rollback images follow the validations in the specification. [Decisions to validate](../../specs/008-classement-quiz-invite/spec.md#décisions-à-faire-approuver-avant-louverture-à-de-vraies-audiences)

Back up before turning on the guest ranking on an image that groups bonus proofs. A rollback to `1c84572` leaves frozen rankings viewable as long as the invitation stays valid. To publish a draft that already contains grouped proofs, resume on an image that can read them. If the previous binary accepted a ballot with a missing or outdated proof, a new correction must respect the permissions and the round’s deadline to produce a valid proof. After the deadline, the guest ranking stays private.

Before a rollback to a version that predates invitations without an account, use the current binary to close the open activities that have received guest answers. Then remove their invitations and check that `board_activity_audiences` no longer contains any active access. The database refuses a closing that would omit the guest ballots. The fallback binary must be able to read the activity formats in use. Back up before the rollback and check the count returned.

## Shared service on Docker or OpenShift

The production image installs the locked dependencies and compiles the interface in a separate step. The container listens on port 4173 with an unprivileged UID. PostgreSQL keeps the data in its own volume. The volume mounted on `/var/lib/canevif` contains only the visitor link key. The volume’s group must keep write access after a UID change. [OpenShift images and UIDs](https://docs.redhat.com/en/documentation/openshift_container_platform/4.20/html-single/images/images#images-create-guide-openshift_create-images)

For shared access, terminate TLS on the proxy or the OpenShift Route. Set `CANEVIF_PUBLIC_ORIGIN` to the canonical HTTPS origin and `CANEVIF_SECURE_COOKIES=1`. Proxy requests, WebSockets and readiness probes preserve the canonical `Host`. The Docker Compose configuration for local checks publishes the port on the loopback only. [Kubernetes and OpenShift](../../kubernetes/README.md)

**Without a proxy, Canevif can serve HTTPS itself.** This is off by default, and meant for a small installation, like the Windows one.

| Setting | Effect |
|---|---|
| `CANEVIF_HTTPS=1` | HTTPS on the usual port, TLS 1.2 at least. Requires `CANEVIF_PUBLIC_ORIGIN` and `CANEVIF_SECURE_COOKIES=1` |
| `CANEVIF_HTTPS_CERT_FILE` and `CANEVIF_HTTPS_KEY_FILE` | Your certificate, with its chain, and its key without a password, in PEM format. They go together |
| `CANEVIF_HSTS_SECONDS` | How long a browser refuses to go back to plain HTTP at this address: 2592000 (30 days) at first. See below |

**Staying on HTTPS.** As soon as `CANEVIF_PUBLIC_ORIGIN` gives a public name in https, behind a relay too, Canevif asks the browser to no longer open this name in plain HTTP (`Strict-Transport-Security`). This rule applies to **all ports of the same name**: another tool served in `http://` under this name would no longer open. Canevif therefore never sends it for `localhost`, an IP address, a name without a dot or a local network name (`.local`, `.lan`, `.home.arpa`, `.internal`…), nor with the certificate it makes.

To turn it off, set `CANEVIF_HSTS_SECONDS=0` and restart. Each browser forgets the rule at its next visit over HTTPS; one that does not come back keeps it until the end of the duration it received. Keep the certificate valid during this time. Without this rule, a first visit typed in `http://` can again go out in plain HTTP.

**Shares per person.** `CANEVIF_ACCESS_GRANTS_PER_DAY` (1000, from 1 to 1600) limits the access a person gives in one day in a workspace. A group counts as a single access; members received from the directory and Mural imports do not count. `CANEVIF_ACTIVITY_SEATS_PER_OWNER` (4000, from 1 to 20000) limits the places taken by the open activities of the same owner; increase it for more than two full rooms of 2,000 people at once. `CANEVIF_REGISTRATIONS_PER_NETWORK` (300, from 1 to 10000) limits the accounts created with a password from the same address in five minutes; increase it for a public administration or a large room that goes out through a single address.

- If no certificate is provided, Canevif makes one for the name in the public address. It is valid for about a year and renews itself 30 days before its end; the browser then warns again. Key and certificate are in a single file of the volume, `https.pem`, which only Canevif’s account can read. Deleting it makes Canevif create another at startup.
- A certificate that is provided is read again within six hours of its replacement. If it is not suitable, the old one continues and the log says so; at startup, Canevif stops. In its last 30 days, the log gives its end date.
- A change of the public address makes a new certificate. A copy of the volume contains the key: protect it like the database. The database backup, for its part, does not contain the certificate; if lost, it is made again.

The server keeps an idle HTTP connection for 310 seconds. The OpenShift relay keeps its own for 300 seconds, plus 5 seconds of inspection: it therefore closes first, with no risk of reusing a connection that the server is closing at the same moment and answering 502. In front of another relay, keep its idle timeout under 310 seconds. A client always has 60 seconds to send its headers. On a stop, the server finishes the requests in progress, then immediately closes the remaining connections. [OpenShift relay timeouts](https://docs.okd.io/latest/networking/networking_operators/ingress-operator.html)

Deploy a single Canevif per database: a second one refuses to serve. Serving with several, and updating without interruption, is a choice to prepare: [Several pods](plusieurs-pods.md). Qualify the performance and the backup, restore and rollback cycle on the chosen storage before opening the shared service. [Back up and restore](postgresql.md#back-up-and-restore)

The container workflow runs the Linux build, then the image check with an arbitrary UID, a read-only root directory and a test volume. The check covers the API, WebSocket, a restart with a UID change, recovery after a forced stop and the restore of a backup on another volume. SCC admission, the storage class and the Route are to be checked on the target cluster. [Linux workflow](../../.github/workflows/container.yml)

### Qualification before opening the service

| Subject | Decision / procedure / evidence |
|---|---|
| Environments and permissions | To be defined; dev/test separate from preprod/prod |
| Deployment | Identity of the artifact/digest, promotion, approver |
| Configuration and secrets | Authorized vault, rotation, no secret in Git |
| Logs/metrics/traces | Minimized data, alerts, dashboards |
| SLO, RTO, RPO | Approved measurable objectives |
| Backup | Scope, encryption, retention, restore test |
| Migrations | Compatibility, preconditions, tests, rollback plan |
| Rollback | Tested procedure, impact on data, last healthy artifact |
| Incidents | Person responsible, alert, escalation, communication, postmortem |
| Vulnerabilities | Monitoring, triage, SLA, CVE→PR→build→promotion→evidence |
| Continuity | External dependencies, certificate renewal, costs, end of contract |

Carry out a restore in an isolated environment and a rollback exercise. Do not use a real database without authorization. Log the interventions, versions and evidence.

### Creating notes from a script

`CANEVIF_BOARD_NOTE_API=1` allows the owner of a personal board to create write tokens with a limited duration. On a shared installation, add the option to the container’s environment with the canonical HTTPS origin and secure cookies. Without a public origin, the token routes can be used only on the loopback interface. The change applies at the next start. Turning it off closes the routes, and old tokens keep their one-hour expiry. If a restored backup could contain tokens that are still valid, wait for them to expire or remove them before reopening the API. [Creation contract](api-lecture.md#creating-sticky-notes-with-a-script)

## Retention of organization archives

In **Workspaces**, select the organization, then open **Archive retention and holds**. Confirmation is explicit, and the audit log shows when the hold is placed or released. After a concurrent change, the list is refreshed before any new confirmation.

The organization’s owner uses an active session, the `X-Canevif-Account` header with their identifier and the current SSO proof if the organization requires one.

| Request | Result |
| --- | --- |
| `GET /api/organizations/{organization}/retention?limit=20` | `boards` and `nextCursor`. Each archive gives its name, its date, its standard 90-day restore deadline and its version for changing the hold. A restored board whose hold is still active also appears in the result. `cursor` continues with the next page. |
| `PUT /api/organizations/{organization}/retention/{board}` | JSON body `{"held":true,"expectedVersion":4}`. Returns `board` with the current state and version. Use `held:false` to release a hold. After `409`, read the board again before confirming the action. |

The hold protects attachments and versions already stored, including automatic versions. An earlier deletion remains final. Permissions and the ordinary restore deadline still apply. The procedure keeps the hold after a restore and logs its placing or its release. The release call erases no data. Ordinary maintenance can then resume for content past its deadline. Version and file quotas keep counting the data that is kept.

To go back to a previous package with an active hold, keep a backed-up and isolated volume. The database guards make an old cleanup fail if it would touch an archive on hold. The compatible package resumes cleanups and skips the protected data. [Reference flow for archives](https://help.miro.com/hc/en-us/articles/38445082353426-Manage-boards-in-the-Trash-view)

## Board templates

Published templates are in the same database as the boards, in the `archived = 4` state, under `template:user:<account>:…` or `template:space:<workspace>:…`. The ordinary backup contains them. A previous package ignores them and leaves them intact. The templates that ship with Canevif are files in `server/templates`: an invalid file prevents the server from starting, with its name in the message. To see those of a workspace, on a backup opened read-only:

```sql
SELECT id, name, owner_id AS auteur, created_at FROM boards WHERE archived = 4 AND id LIKE 'template:space:<workspace>:%' ORDER BY created_at;
```

## Content library

Each account keeps its content in the same database as the boards, in the `archived = 3` state. The ordinary backup contains it. A previous package ignores it and leaves it intact.

Content copied from an organization stays with the account that kept it, even after that person leaves, and the organization’s retention does not reach it. To find out which copies exist, on a backup opened read-only:

```sql
SELECT b.id AS contenu, b.owner_id AS compte, b.created_at AS date, a.payload::jsonb ->> 'boardId' AS tableau
FROM boards b JOIN board_objects a ON a.board_id = b.id AND a.id = 'about'
WHERE b.archived = 3 AND a.payload::jsonb ->> 'organizationId' = '<organization>'
ORDER BY b.created_at;
```

Erasing them requires the approval of the person responsible for the data and a verified backup. With the service stopped, in one transaction and in this order, for each content item found:

```sql
DELETE FROM board_objects WHERE board_id = '<content>';
DELETE FROM boards WHERE id = '<content>' AND archived = 3;
```

Content already placed on a board has become content of that board: these queries do not remove it.
