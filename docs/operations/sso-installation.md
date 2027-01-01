# Canevif with your organization’s SSO

Canevif uses one **OpenID Connect** provider per instance. Start in preproduction with a dedicated database, a local test account and test identities at the provider. Register the client, then follow the procedure for your platform.

## Choose the sign-in mode

| Mode | Docker Compose | OpenShift | When Canevif is opened without a session |
|---|---|---|---|
| Manual, by default | `CANEVIF_OIDC_AUTO_LOGIN=0` or variable absent | Variable absent from the settings | Choice between the password and the SSO button. SSO sign-in requires prior linking. |
| Automatic | `CANEVIF_OIDC_AUTO_LOGIN=1` | `CANEVIF_OIDC_AUTO_LOGIN=1` in the settings | Redirect to the provider. Its existing session may be enough to return to **My boards**. A first access can create an account. |

**Before turning on automatic mode**, limit at the provider the people allowed to use this client. The SSO button in automatic mode uses the same account creation rules as the redirect. Plan a test of the local password at `https://tableau.example.test/?login=local`, replacing the host with yours.

If your users already have local accounts and the addresses differ or are missing at the provider, first do the linking in manual mode from the library, to avoid creating separate accounts.

Both modes keep local passwords and the permissions in place. A **required SSO** policy for an organization’s resources is an independent setting, described at the end of this guide.

The connection is for a confidential OIDC web client. If your organization offers only SAML, you must ask it for an OIDC application or a compatible intermediary provider. No Canevif role is automatically derived from the email address, the domain or the groups.

## 1. Register the client at the provider

| Field | Value to provide |
|---|---|
| Canevif public origin | HTTPS URL without a path, for example `https://tableau.example.test` |
| Exact callback URL | `https://tableau.example.test/api/auth/oidc/callback`, replacing the host name and the port, if any |
| Client profile | Confidential web application, authorization code, PKCE S256, `client_secret_basic` authentication |
| Scopes | `openid email profile` for sign-in in automatic mode. `openid` for manual mode, linking from the library and step-up verification. |
| Identity | RS256 ID token, stable subject (`sub`). To fill in a real address at creation, provide `email` and the boolean `email_verified=true` in this token. If the address is missing and the provider advertises a `UserInfo` endpoint on the same HTTPS origin, Canevif can read these fields there after checking for the same `sub`. |
| Reauthentication | Support `max_age=0` and `auth_time` for linking from the library, a collision without a verified address and step-up verification. Automatic sign-in lets the provider decide which steps to present. |
| Issuer | Exact HTTPS value of the `issuer` field in the discovery document, including the organization or realm path |

The authorization, code exchange and key endpoints must be on the same HTTPS origin as the issuer. Check discovery and the certificate authorities from the container. If the provider uses an internal authority, give it to Canevif as shown [below](#internal-authority). Do not disable TLS validation. Use the same canonical URL for the browser, for the Route or proxy, and for the server. Preserve the `Host`, accept WSS and exclude the OIDC callback parameters from logs, including at the proxy. A single replica serves the temporary five-minute flow.

The client secret stays in the organization’s vault. Have it delivered by the site’s secrets system. The mounted file contains a single UTF-8 value of 1 to 4,096 bytes, without a BOM, leading or trailing space, or control characters, with an optional final LF or CRLF. Never attach it to a ticket, put it in Git, give it to the agent or pass it as an argument. The old setting `CANEVIF_OIDC_CLIENT_SECRET` and the new `CANEVIF_OIDC_CLIENT_SECRET_FILE` are mutually exclusive.

### Internal authority

Without it, sign-in fails with `UNABLE_TO_VERIFY_LEAF_SIGNATURE`. With Compose, write `compose.autorite.yaml` and add it to every command, including `-f`:

```yaml
services:
  canevif:
    environment: { NODE_EXTRA_CA_CERTS: /run/config/autorite.crt }
    volumes: ["/chemin/absolu/autorite.crt:/run/config/autorite.crt:ro"]
```

On a cluster: a ConfigMap with this certificate, mounted in the `canevif` container, and the same variable.

## 2. Deploy on OpenShift or Kubernetes

Start from the `kubernetes` folder of the **same version** as the image. The operations team creates the Opaque Secret `canevif-oidc` in the project, with the key **client-secret**, separately from the manifests. Then, in [your copy of `kubernetes/exemple/`](../../kubernetes/README.md#openshift):

```yaml
components:
  - ../components/sso
  - ../components/adresse
configMapGenerator:
  - name: canevif
    behavior: merge
    literals:
      - CANEVIF_PUBLIC_ORIGIN=https://canevif.exemple.fr
      - CANEVIF_OIDC_ISSUER=https://identite.exemple.fr/realms/canevif
      - CANEVIF_OIDC_CLIENT_ID=canevif
      # - CANEVIF_OIDC_AUTO_LOGIN=1          # automatic mode
      # - CANEVIF_PASSWORD_REGISTRATION=0    # no more password accounts
```

```bash
oc apply -k kubernetes/our-site --dry-run=server
oc apply -k kubernetes/our-site
oc -n canevif rollout status deployment/canevif
curl --fail --silent --show-error "https://$ROUTE_HOST/api/health"
curl --fail --silent --show-error "https://$ROUTE_HOST/api/auth/oidc/config"
```

The key is mounted read-only at `/run/secrets/canevif-oidc/client-secret`, for the `canevif` container only, which reads it at startup. After replacing it, restart Canevif. The dry run does not guarantee that the Secret is present or that the credentials are valid. On an existing installation, keep the size and class of the volumes, the router addresses and the visitor link settings.

## 3. Deploy with Docker Compose

Load the version’s image and check its identifier against the receipt. Use a recent version of Compose that supports [removing the inherited build with `!reset`](https://docs.docker.com/reference/compose-file/merge/). The instance listens on `127.0.0.1:4173`. Plan for an HTTPS proxy on this host. Keep the name of the existing Compose project if an instance must find its volume again. For an isolated test, choose a dedicated name.

In Bash, export `CANEVIF_IMAGE` with the loaded local tag, `CANEVIF_PUBLIC_ORIGIN`, `CANEVIF_OIDC_ISSUER`, `CANEVIF_OIDC_CLIENT_ID` and `CANEVIF_OIDC_SECRET_PATH`. This last variable is the **absolute path** of the file supplied by the vault on the host. Also check that its real target is outside the repository and outside the build context. It must be readable by UID 1000 or its group 0 and protected from other users. The [Compose secret](https://docs.docker.com/compose/how-tos/use-secrets/) is mounted at `/run/secrets/canevif-oidc`.

In the same shell, choose the mode **before** running Compose. Also check the values supplied by the `.env` file, if there is one.

- **Automatic** — run `export CANEVIF_OIDC_AUTO_LOGIN=1`.
- **Manual** — run `export CANEVIF_OIDC_AUTO_LOGIN=0`.

From the folder of the two Compose files, run the following commands.

```bash
docker compose -f compose.yaml -f compose.oidc.yaml config --quiet
docker compose -f compose.yaml -f compose.oidc.yaml up -d --wait --no-build --pull never
docker compose -f compose.yaml -f compose.oidc.yaml ps
curl --fail --silent --show-error "$CANEVIF_PUBLIC_ORIGIN/api/health"
curl --fail --silent --show-error "$CANEVIF_PUBLIC_ORIGIN/api/auth/oidc/config"
```

Preloading the volume may create an empty database file on a new volume. The `config --quiet` command checks the Compose output. The server validates `CANEVIF_OIDC_AUTO_LOGIN` before opening SQLite. It refuses any explicit value other than `0` or `1`, including an empty string. An incomplete OIDC configuration, or automatic mode without OIDC, also blocks startup. At startup, an error on the file prompts you to check its path, mount, format and permissions, without displaying its content.

## 4. Check sign-in and permissions

After startup, `/api/health` checks the service. On `/api/auth/oidc/config`, check that `enabled` is `true` and that `autoLogin` appears with the value `true` only in automatic mode. These checks do not contact the provider. Continue the tests in separate browser profiles.

### Testing automatic mode

1. **New identity.** With a session open at the provider but no Canevif session, open the site root. Check that you arrive at **My boards**. The new account has no Canevif password. No invitation, membership or role assignment results from signing in. Without a usable verified address, and if there is no conflict, the account receives a random identifier ending in `@oidc.invalid`. This address receives no messages.
2. **Known identity.** Come back with the same issuer and the same subject (`iss`, `sub`). Check that the boards and permissions are identical, even if the name or address has changed at the provider. A suspended account remains inaccessible.
3. **Address already in use.** Try a still unknown identity whose address matches the local account. Canevif asks to confirm the link with the address and password of that account, on the Canevif origin, in the browser that has just completed SSO. Check the name, the address and the full issuer on screen before entering the Canevif password. If the address is present but the provider does not certify it, a new authentication of the same subject at the provider is required before this step. Check that another account is refused and that you can cancel. The total time limit is five minutes. After three failures, start the sign-in again. Start again, then confirm. The existing boards and permissions stay attached to the same account, accessible by SSO and by password. An identical address alone never allows a merge.
4. **Return and cancellation.** Check that an active Canevif session stays open. Try an invitation and a visitor link. The visitor must open the board directly, without an account. Open a member invitation without a session, choose **Sign in with my organization** and check the return to the invitation: name, role and account used. Nothing is accepted before **Join**, even after a reload. The link and its token never go through the provider: not in the callback address, nor in `state`, nor in a `Referer` header. They stay in the tab, for six minutes at most, and are erased on return. After that time, or if the browser refuses session storage, reopen the original link: it has not been used. An open invitation does not trigger the automatic redirect. An invitation is a bearer link: Canevif does not know its recipient address, and therefore shows the account used before the person agrees. Cancel the sign-in, go back or sign out deliberately. The sign-in screen must remain accessible without a new automatic redirect.

### Testing manual mode

1. On the HTTPS origin, open an existing Canevif test account and use **Link an organization identity** from the library. Confirm the Canevif password, choose **Link my identity** and complete the reauthentication at the provider.
2. Sign out. In another browser profile, choose **Sign in with my organization**. Check the identity found and the allowed boards. With an identity that is not linked, check that sign-in is refused. If it fails, check the exact issuer, the declared callback, the stability of the subject and the reauthentication parameters.

In both modes, check that a viewer remains a viewer, that a user without access does not see a private board, that WSS updates arrive live and that a visitor link respects the board’s permissions.

### Close password sign-up

By default, a person can still create an account with an address and a password, alongside SSO: the address is not verified, and this account escapes the directory. **With SSO, close this sign-up.**

1. First create a local emergency account and keep its password in the vault. It enters through `/?login=local`, even if the provider is down.
2. On OpenShift, add `CANEVIF_PASSWORD_REGISTRATION=0` to the settings. On Compose, run `export CANEVIF_PASSWORD_REGISTRATION=0`. Any value other than `0` or `1` blocks startup.
3. Check that `/api/auth/oidc/config` contains `"registration":false`, that the sign-in page no longer offers **Create an account** or the sample board, and that the emergency account can enter.

Existing accounts keep their password and their boards. An invitation does not create an account: the invited person first signs in through SSO. An earlier version of Canevif ignores this setting and reopens sign-up. To go back, remove the option or set it to `1` again.

To create an emergency account when sign-up is already closed, or replace a lost password, run on the server:

```bash
# On a cluster: oc exec -it deployment/canevif -- node …
docker compose exec canevif node server/manage-accounts.mjs password --email secours@example.test --create "Emergency account"
docker compose exec canevif node server/manage-accounts.mjs password --email personne@example.test
```

The second command also removes the linked organization identity, which the person will link again (`--keep-identity` keeps it), and closes all the account’s sessions; a board already open closes within 25 seconds at most. The read tokens created by the person remain valid until they expire. The password is displayed only once: hand it over through a secure channel, without writing it in a ticket or a command log. An SSO account or one managed by the directory is refused.

### Address already taken by another account

As long as password sign-up is open, the address entered is not verified. An account can therefore carry another person’s address, and that person, the first time they sign in through the organization, is asked for a password they do not have. At startup, with automatic sign-in, the log gives the number of accounts in this situation, without addresses.

```bash
node server/manage-accounts.mjs address                                          # list them, with their boards and workspaces
node server/manage-accounts.mjs address --email personne@example.test --release  # release an address
```

**First check with the person** that they never created this account. The old account keeps its password, its boards and its access, under a replacement address displayed by the command; its sessions are closed. Boards or workspaces may have been shared with it in the belief that the person was being invited: remove this account’s access in **Share** or in the workspace administration. The emergency account also appears in the list: keep it. An account managed by the directory is refused. An account with a linked identity does not appear in the list, and that identity may carry a different address: when in doubt, view it with `identity`, remove it if it is not the right one, then release the address.

### Identity linked to an account

The person sees the linked organization identity in **My account**, where a recent link is flagged. They remove it with their password, which closes their other sessions. In a workspace where this sign-in is required, a verification less than five minutes old is also needed. If the identity is not theirs, or if the person owns this workspace, the removal is up to the operator:

```bash
node server/manage-accounts.mjs identity --email personne@example.test           # view
node server/manage-accounts.mjs identity --email personne@example.test --remove  # remove and close the sessions
```

Without a linked identity, the owner of a workspace with required sign-in closes it to everyone: the command refuses, except after the workspace has been handed over or with `--space-closes`.

## 5. Recover access and go back to manual mode

- **Provider unavailable or attempt interrupted.** Open `/?login=local` on the Canevif site to use an existing password. This path does not give a password to an account created by SSO and does not bypass any required policy. For an SSO-only account, restore access at the provider with the same issuer and the same subject, then use **Sign in with my organization**.
- **Linking impossible.** The whole attempt expires after five minutes or on a restart. Check the selected identity, close any other Canevif session in this browser and start again from the SSO button. If the account is managed, suspended or already linked to another subject, have the administrator check the situation. Never modify the links directly in the database.
- **Sign-in error or secret rotation.** Check the OIDC profile, the exact HTTPS callback, the time and TLS trust. After replacing the secret, recreate the container with `up -d --wait --force-recreate --no-build --pull never`, keeping both `-f` options, or restart the OpenShift Deployment. Go through the user journey again before removing the old version from the vault. Exclude full callback URLs, cookies, passwords, codes and tokens from diagnostics.

**To stop automatic sign-in**, keep the same OIDC profile, the database and the organization policy, if any. On Compose, set `export CANEVIF_OIDC_AUTO_LOGIN=0`, then repeat the `config` and `up` procedure above. On OpenShift, set `CANEVIF_OIDC_AUTO_LOGIN=0` in `configMapGenerator`, then apply the overlay. Check that the `autoLogin` field is absent and test the SSO button with an account already linked. This operation keeps the accounts and links without a migration. Removing OIDC entirely would prevent SSO-only accounts from signing in again.

## 6. Make SSO required for an organization

First check the owner’s link, the retrieval of a recent proof and [startup with a policy](runbook.md#startup-with-a-required-sso-policy-already-prepared). The example below starts from an absent policy and requires a proof less than five minutes old. The public origin, the issuer and the client identifier must match the service’s profile.

The decision is written to the database, with Canevif stopped: **back up first** ([guide](postgresql.md#back-up-and-restore)), then do a dry run. With Compose, `docker compose` carrying the same `-f` options as at startup:

```bash
docker compose stop canevif
docker compose run --rm --no-deps schema node server/postgres/manage.mjs migrate --contract organization-sso
docker compose run --rm --no-deps canevif node scripts/prepare-organization-sso.mjs \
  --organization "$ORGANIZATION_ID" --owner "$OWNER_ID" --max-auth-age-seconds 300 --expected-version 0
```

The last command reads `CANEVIF_DB` and the service’s OIDC profile, runs all the startup checks, then undoes everything: it answers `"prepared":false` with `"startupPolicyChecksPassed":true`. Run it again with `--apply` to save, set `CANEVIF_ORGANIZATION_SSO_RUNTIME=1`, then start. A refusal gives its reason in `reason` and writes nothing, except `policy_outcome_unknown`: the connection dropped while saving, and the policy may have been written. In that case, run the same command again as a dry run: `policy_already_enforced` says that it was; a service still running shows up after 32 seconds (`postgres_in_use`). On OpenShift, run the same commands with the service stopped, `migrate` with the owner account and the preparation with the service account, then add `CANEVIF_ORGANIZATION_SSO_RUNTIME=1` to the OIDC output.

A local sign-in alone must then be refused for this organization’s protected resources. Test the renewal and expiry of the proof over HTTP and WSS.

To go back, stop writes and restore a package qualified for this register with its OIDC profile. A database with an active policy refuses to start if the option is removed. Never erase rows from the register. If a backup from before the policy has to be restored, the operator must first deal with the writes made since the backup and approve the recovery.

## References

The profile is based on [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html#AuthRequest), [provider discovery](https://openid.net/specs/openid-connect-discovery-1_0.html#ProviderConfigurationValidation) and [required Kubernetes Secrets](https://kubernetes.io/docs/concepts/configuration/secret/#optional-secrets). Local checks qualify neither the internal identity provider nor the target cluster.
