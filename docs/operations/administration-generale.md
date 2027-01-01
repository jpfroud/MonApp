# Canevif general administration: activation, use and rollback

An optional database contract, `sqlite-application-administration-v1`, opens a “General administration” page to a few designated people. They set visitor links for the whole installation, see the workspaces and the accounts, assign a workspace, suspend an account. **It is absent by default**, no startup installs it, and once installed nothing changes as long as no one is designated.

**This role gives access to no board**: no title, no content, no room. It does, however, show the name, address and workspaces of all accounts. Grant it only to people authorized to see them.

## Activate

Follow the steps of [advanced administration](administration-avancee.md#activate): backup, trial on a copy, up-to-date image everywhere. Only the contract name changes; it brings in the other three.

```sh
docker compose run --rm --no-deps schema node server/postgres/manage.mjs migrate --contract application-administration
```

Then designate a person who already has an account:

```sh
docker compose exec canevif node server/manage-accounts.mjs administrator --email <address> --add
```

They find “General administration” at the bottom of the left column of the home page, in their account menu and in the workspaces menu, after reloading the page. “Workspace administration”, right next to it, sets only the open workspace. Ten people at most. If a workspace requires organization sign-in, they must also have signed in through it: the command reports it.

On a Windows PC, `canevif.ps1` installs this contract and asks who to designate: see the [guide](installation.md#windows-with-docker).

## Operations commands

| Command `manage-accounts.mjs administrator` | Effect |
|---|---|
| no option | Lists the designated people |
| `--email <address> --add` or `--remove` | Designates or removes. No page allows it. The settings stay in force even if no one is designated any more |
| `--email <address> --reactivate` | Lifts a suspension made in the page |
| `--reset-settings` | Returns the general settings to their initial state, which limits nothing |

An incomplete contract refuses the startup, like the other contracts: serving without its triggers would let a suspended account in. The refusal message gives the repair command. Stop the instance, back up the database, then:

```sh
docker compose run --rm --no-deps schema node server/postgres/manage.mjs repair
```

On OpenShift, put `["node","server/postgres/manage.mjs","repair"]` in place of the command of the `schema` step ([how to do it](postgresql.md)), then put `migrate` back: otherwise, the schema no longer updates. The command uses the account that owns the schema. It puts back this contract’s protections, closes the sessions, access and embedded boards that an account suspended in the meantime had kept, and records it in the log. A missing table, or a protection lost elsewhere, cancels it: a healthy backup is then needed. Restart afterward.

## Open visitor links, from end to end

The “Visitors” section shows the state of each condition.

1. **Operations**: `CANEVIF_VISITOR_LINKS=1`, and `CANEVIF_VISITOR_CONTRIBUTION=1` to allow editing. HTTPS is required.
2. **General administration**: the common rule. It is a maximum; at first it limits nothing.
3. **Workspace owner**: “Administration › Sharing and visitors”. They choose the open classifications. If the workspace publishes none, they check “Unclassified boards”. Publishing one later closes these links again.
4. **Required sign-in**: the common rule, then the workspace owner, must allow it.
5. **Board owner**: “Share”, then “Anyone else with the link”.

Tightening the rule deletes the links that exceed it and closes their visits. Loosening it does not give them back. Public embeds and activities open to the public do not depend on this rule.

## Suspend an account, assign a workspace

Suspending closes the sessions and live access, and removes the person’s visitor links, invitations, tokens and embeds. Reactivation does not give them back. Not possible on yourself, on another designated person, or on an account managed by the directory.

A workspace can be assigned when its owner is suspended by the directory, or here for at least seven days. In an emergency, operations uses `manage-accounts.mjs owner` (see the [runbook](runbook.md)). A designated person cannot assign a workspace to themselves.

## Roll back

| Rollback image | Result |
|---|---|
| Does not know this contract, classic mode, without V3 locks, V13 visitors or reaction counters or compensation (`63cd2828` and `e45dd7c` tried) | It starts. The page disappears, but **suspensions hold** and no link exceeds the chosen mode and duration: the database refuses them. The “required sign-in” part of the rule is ignored; links created in the meantime are sorted on return. Creating workspaces is open to everyone again |
| Rolling mode, or one of the other contracts present | It refuses to start, without writing anything |

Under an earlier image, to lift a suspension, run `--reactivate` with the up-to-date image. On return, roles, settings, suspensions and log are unchanged. No command removes the contract: restore the backup from before the activation, losing what has been written since.

## Limits

- “Last sign-in still open” is that of the most recent session still open: Canevif does not keep closed sessions.
- A designated person can suspend an owner and then, seven days later, assign the workspace to someone they are in league with. Both actions are in the log; nothing prevents it.
- A database migration will have to carry over these tables and their triggers.
