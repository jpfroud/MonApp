import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createIdentityLinks, createUnprovenAddresses } from './account-profile.mjs';
import { applicationAdministrationContract, inspectApplicationAdministrationObjects } from './application-administration-schema.mjs';
import { administratorLimit, createApplicationRules } from './application-rules.mjs';
import { passwordDigest } from './auth.mjs';
import { openDatabase as openAddress, runTransaction } from './database.mjs';
import { inEnglish } from './english.mjs';
import { stopOnFormerSettings } from './former-name.mjs';
import { oidcOptions } from './oidc.mjs';
import { createOwnershipRecovery, operatorActor } from './organization-ownership-recovery.mjs';
import { createScimDirectory, reissueDraftScopes } from './scim-directory.mjs';
import { scimOptions } from './scim-http.mjs';
import { emailAddress, personName } from './validation.mjs';

/** Un nom enregistré avant la règle des noms peut contenir des commandes de terminal ou inverser l’ordre de lecture. */
const printable = text => text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '\uFFFD');

function openDatabase(address) {
  if (!address) throw new Error('Give the database: CANEVIF_DB or --db.');
  const db = openAddress(address);
  db.exec('PRAGMA busy_timeout = 5000');
  return db;
}

function inTransaction(db) {
  return (work, mode) => runTransaction(db, work, mode);
}

/** L’annuaire de cette installation, tel que le serveur le lit au démarrage. */
export function configuredDirectory(env) {
  const secureCookies = env.CANEVIF_SECURE_COOKIES === '1';
  const directory = scimOptions(env, secureCookies, oidcOptions(env, secureCookies));
  if (!directory?.oidcIssuer) {
    throw new Error('Attaching accounts needs a SCIM directory configured with CANEVIF_SCIM_BIND_OIDC_SUBJECT=1.');
  }
  return directory;
}

/** Comptes nés avant l’import, reconnus par leur identité SSO enregistrée. `accountIds` absent : tous ceux qui n’ont pas de mot de passe local. */
export function attachDirectoryAccounts(path, directory, { accountIds, apply = false } = {}) {
  const db = openDatabase(path);
  try {
    const scim = createScimDirectory(db, { transaction: inTransaction(db) });
    return apply ? scim.attach(directory, accountIds) : scim.attachable(directory);
  } finally { db.close(); }
}

const ownerNeedsIdentity = 'This person owns a workspace where signing in through the organization is mandatory: without a linked identity, this workspace would close to everyone. ';

/**
 * Mot de passe provisoire d’un compte local, ou création de ce compte quand l’inscription est fermée. Toutes ses sessions se ferment, et
 * l’identité d’organisation associée est retirée, sauf avec `keepIdentity`.
 */
export async function issuePassword(path, address, { create, keepIdentity = false } = {}) {
  const email = emailAddress(address);
  const name = create === undefined ? undefined : personName(create);
  const password = randomBytes(18).toString('base64url');
  const digest = await passwordDigest(password);
  const db = openDatabase(path);
  try {
    return inTransaction(db)(() => {
      const account = db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(email);
      if (name !== undefined) {
        if (account) throw new Error('An account already uses this address.');
        db.prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)').run(randomUUID(), name, email, digest);
        return { password, created: true, endedSessions: 0, removedIdentities: 0 };
      }
      if (!account) throw new Error('No account uses this address.');
      if (db.prepare('SELECT 1 FROM scim_directory_users WHERE user_id = ?').get(account.id)) {
        throw new Error('This account is managed by the directory: its password is not used in Canevif.');
      }
      if (account.password_hash.startsWith('!')) throw new Error('This account signs in through the organization: it has no Canevif password.');
      const identities = createIdentityLinks(db);
      const linked = identities.list(account.id).length;
      if (linked && !keepIdentity && identities.requiredAs(account.id) === 'owner') {
        throw new Error(`${ownerNeedsIdentity}Add --keep-identity, or first hand the workspace over to someone else (owner command).`);
      }
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(digest, account.id);
      return { password, created: false, removedIdentities: keepIdentity ? 0 : identities.remove(account.id), keptIdentities: keepIdentity ? linked : 0,
        endedSessions: Number(db.prepare('DELETE FROM sessions WHERE user_id = ?').run(account.id).changes) };
    });
  } finally { db.close(); }
}

/** Identités d’organisation associées à un compte ; avec `remove`, les retire et ferme ses sessions. */
export function manageIdentity(path, address, { remove = false, ownerSpaceCloses = false } = {}) {
  const email = emailAddress(address);
  const db = openDatabase(path);
  try {
    return inTransaction(db)(() => {
      const account = db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(email);
      if (!account) throw new Error('No account uses this address.');
      const identities = createIdentityLinks(db);
      const linked = identities.list(account.id);
      if (!remove) return { linked };
      if (!linked.length) throw new Error('No identity is linked to this account.');
      if (db.prepare('SELECT 1 FROM scim_directory_users WHERE user_id = ?').get(account.id)) throw new Error('This account is managed by the directory: its identity is changed there.');
      if (account.password_hash.startsWith('!')) throw new Error('This account has no password: without this identity, no one could sign in to it.');
      if (!ownerSpaceCloses && identities.requiredAs(account.id) === 'owner') {
        throw new Error(`${ownerNeedsIdentity}First hand the workspace over (owner command), or add --space-closes: it will open again once this person has linked the right identity.`);
      }
      identities.remove(account.id);
      return { linked, endedSessions: Number(db.prepare('DELETE FROM sessions WHERE user_id = ?').run(account.id).changes) };
    });
  } finally { db.close(); }
}

/**
 * Comptes à mot de passe dont l’adresse n’est pas prouvée. Avec `release`, l’un d’eux perd la sienne : il garde son contenu, son mot de passe et ses
 * accès sous une adresse de remplacement, et ses sessions se ferment.
 */
export function manageAddresses(path, { email, release = false } = {}) {
  const db = openDatabase(path);
  try {
    return inTransaction(db)(() => {
      const addresses = createUnprovenAddresses(db);
      if (!release) return { accounts: addresses.list() };
      const address = emailAddress(email);
      const account = addresses.find(address);
      if (!account) throw new Error('No account with an unproven address uses this address. If an account has it with a linked identity, check that it is really the identity of that person (identity command); otherwise remove it, then try again.');
      const replacement = `${randomUUID()}@liberee.invalid`;
      db.prepare('UPDATE users SET email = ? WHERE id = ?').run(replacement, account.id);
      return { replacement, endedSessions: Number(db.prepare('DELETE FROM sessions WHERE user_id = ?').run(account.id).changes) };
    });
  } finally { db.close(); }
}

/** Propriétaire et candidats d’un espace. Avec `from`, `to` et `ownerGone`, l’espace change de mains. */
export function recoverOwnership(path, organizationId, { from, to, ownerGone = false } = {}) {
  const db = openDatabase(path);
  try {
    const recovery = createOwnershipRecovery(db, { transaction: inTransaction(db) });
    if (from === undefined && to === undefined) return recovery.inspect(organizationId);
    if (!from || !to || !ownerGone) throw new Error('Give --from and --to, and confirm with --owner-gone that the owner has left.');
    return recovery.assign(organizationId, { from, to });
  } finally { db.close(); }
}

/** Personnes qui administrent toute l’installation. Avec `email`, en ajoute ou en retire une ; avec `reset`, rend les réglages généraux à leur état de départ. */
export function manageAdministrators(path, { email, remove = false, reset = false, reactivate = false } = {}) {
  const db = openDatabase(path);
  try {
    return inTransaction(db)(() => {
      if (inspectApplicationAdministrationObjects(db) !== applicationAdministrationContract) {
        throw new Error('The general administration is not installed in this database, or is incomplete. See docs/operations/administration-generale.md.');
      }
      const rules = createApplicationRules(db, () => true);
      if (reset) {
        if (db.prepare('DELETE FROM application_settings').run().changes) rules.record({ type: 'application.settings.reset', actorId: operatorActor });
      } else if (email !== undefined) {
        const account = db.prepare('SELECT id FROM users WHERE email = ?').get(emailAddress(email));
        if (!account) throw new Error('No account uses this address.');
        if (reactivate) {
          if (!db.prepare('DELETE FROM application_account_suspensions WHERE user_id = ?').run(account.id).changes) throw new Error('This account is not suspended by the general administration.');
          if (!db.prepare('SELECT 1 FROM scim_directory_users WHERE user_id = ? AND active = 0').get(account.id)) reissueDraftScopes(db, account.id);
          rules.record({ type: 'application.account.reactivated', actorId: operatorActor, subjectId: account.id });
        } else if (remove) {
          if (!db.prepare('DELETE FROM application_administrators WHERE user_id = ?').run(account.id).changes) throw new Error('This person does not administer Canevif.');
          rules.record({ type: 'application.administrator.removed', actorId: operatorActor, subjectId: account.id });
        } else if (!rules.isAdministrator(account.id)) {
          if (rules.suspendedAt(account.id) !== null || db.prepare('SELECT 1 FROM scim_directory_users WHERE user_id = ? AND active = 0').get(account.id)) throw new Error('This account is suspended.');
          if (db.prepare('SELECT count(*) AS total FROM application_administrators').get().total >= administratorLimit) throw new Error('At most ten people administer Canevif. First remove one of them.');
          db.prepare('INSERT INTO application_administrators (user_id, granted_at) VALUES (?, ?)').run(account.id, Date.now());
          rules.record({ type: 'application.administrator.added', actorId: operatorActor, subjectId: account.id });
        }
      }
      return db.prepare(`SELECT u.id, u.name, u.email, EXISTS (SELECT 1 FROM oidc_identities i WHERE i.user_id = u.id) AS linked
        FROM application_administrators a JOIN users u ON u.id = a.user_id ORDER BY u.name COLLATE NOCASE, u.id`).all();
    });
  } finally { db.close(); }
}

const usage = `Usage, on the server, with the configuration of the installation:
  node server/manage-accounts.mjs password --email <address>                  temporary password, sessions closed, linked identity removed (--keep-identity keeps it)
  node server/manage-accounts.mjs password --email <address> --create <name>  new local account, for example for emergencies
  node server/manage-accounts.mjs identity --email <address>                  organization identities linked to an account
  node server/manage-accounts.mjs identity --email <address> --remove         remove them and close its sessions
  node server/manage-accounts.mjs address                                     password accounts whose address is not proven
  node server/manage-accounts.mjs address --email <address> --release         release this address; the account keeps its content under another one
  node server/manage-accounts.mjs directory                                   accounts created before the directory was imported
  node server/manage-accounts.mjs directory --attach-all                      attach those with neither a local password nor a workspace
  node server/manage-accounts.mjs directory --attach <identifier> ...         attach the named accounts
  node server/manage-accounts.mjs owner --organization <identifier>           owner of a workspace and people who can receive it
  node server/manage-accounts.mjs owner --organization <identifier> --from <former owner> --to <member> --owner-gone
                                                                              hand over the workspace of an owner who has left for good
  node server/manage-accounts.mjs administrator                               people who administer the whole installation
  node server/manage-accounts.mjs administrator --email <address> --add       name one; --remove to remove them
  node server/manage-accounts.mjs administrator --email <address> --reactivate  lift the suspension of an account
  node server/manage-accounts.mjs administrator --reset-settings              put the general settings back to their initial state
Common option: --db <postgres://... address>, CANEVIF_DB by default.`;

async function main() {
  const { values, positionals: [command, ...rest] } = parseArgs({ allowPositionals: true, options: {
    db: { type: 'string' }, email: { type: 'string' }, create: { type: 'string' },
    attach: { type: 'string', multiple: true }, 'attach-all': { type: 'boolean' },
    organization: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, 'owner-gone': { type: 'boolean' },
    add: { type: 'boolean' }, remove: { type: 'boolean' }, 'reset-settings': { type: 'boolean' }, reactivate: { type: 'boolean' },
    'keep-identity': { type: 'boolean' }, 'space-closes': { type: 'boolean' }, release: { type: 'boolean' },
  } });
  const path = values.db ?? process.env.CANEVIF_DB;
  const given = Object.keys(values).filter(name => name !== 'db');
  if (command === 'administrator' && !rest.length) {
    const asked = given.toSorted().join(' ');
    if (!['', 'add email', 'email remove', 'email reactivate', 'reset-settings'].includes(asked)) {
      console.error(usage);
      process.exitCode = 2;
      return;
    }
    const people = manageAdministrators(path, { email: values.email, remove: values.remove, reset: values['reset-settings'], reactivate: values.reactivate });
    if (values['reset-settings']) console.log('General settings are back to their initial state. Only the settings of each workspace decide.');
    for (const { id, name, email, linked } of people) console.log([id, printable(name), printable(email), !linked && 'without an organization identity: will not be able to administer if signing in through the organization becomes mandatory'].filter(Boolean).join('\t'));
    console.log(`People who administer Canevif: ${people.length}.`);
    return;
  }
  if (command === 'identity' && values.email && !rest.length && given.every(name => ['email', 'remove', 'space-closes'].includes(name)) && (values.remove || !values['space-closes'])) {
    const { linked, endedSessions } = manageIdentity(path, values.email, { remove: values.remove, ownerSpaceCloses: values['space-closes'] });
    for (const { provider, linkedAt } of linked) console.log([printable(provider), `linked on ${linkedAt}`].join('\t'));
    console.log(values.remove ? `Identities removed: ${linked.length}. Sessions closed: ${endedSessions}.` : `Linked identities: ${linked.length}.`);
    return;
  }
  if (command === 'address' && !rest.length && ['', 'email release'].includes(given.toSorted().join(' '))) {
    const { accounts, replacement, endedSessions } = manageAddresses(path, { email: values.email, release: values.release });
    if (replacement) {
      console.log(`Address released. Sessions closed: ${endedSessions}.\nThe account keeps its password and its content, under the address: ${replacement}`);
      return;
    }
    for (const { id, name, email, boards, organizations } of accounts) console.log([id, printable(name), printable(email), `boards: ${boards}`, `workspaces: ${organizations}`].join('\t'));
    console.log(`Accounts whose address is not proven: ${accounts.length}.`);
    return;
  }
  if (['add', 'remove', 'reset-settings', 'reactivate', 'space-closes', 'release'].some(name => given.includes(name))) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  if (command === 'owner' && !rest.length && values.organization && given.every(name => ['organization', 'from', 'to', 'owner-gone'].includes(name))) {
    const label = ({ id, name, email }) => [id, printable(name), printable(email)].join('\t');
    const { organization, owner, candidates, from, to } = recoverOwnership(path, values.organization, { from: values.from, to: values.to, ownerGone: values['owner-gone'] });
    if (to) {
      console.log(`Workspace "${printable(organization.name)}" handed over to: ${label(to)}`);
      console.log(`Former owner, now a simple member: ${label(from)}`);
      return;
    }
    console.log(`Workspace "${printable(organization.name)}"\nOwner: ${label(owner)}${owner.active ? '' : '\taccount suspended by the directory'}\nMembers:`);
    for (const person of candidates) {
      console.log([label(person), person.role === 'administrator' && 'administrator', person.obstacle && `cannot receive it: ${inEnglish(person.obstacle)}`].filter(Boolean).join('\t'));
    }
    return;
  }
  if (['organization', 'from', 'to', 'owner-gone'].some(name => given.includes(name))) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  if (command === 'password' && values.email && !rest.length && !values.attach && !values['attach-all'] && !(values.create !== undefined && values['keep-identity'])) {
    const { password, created, endedSessions, removedIdentities, keptIdentities } = await issuePassword(path, values.email, { create: values.create, keepIdentity: values['keep-identity'] });
    console.log(created ? 'Account created.' : `Password replaced. Sessions closed: ${endedSessions}.`);
    if (removedIdentities) console.log('The linked organization identity was removed. The person will link it again from their account.');
    if (keptIdentities) console.log('An organization identity is still linked: check with the person that it is really theirs.');
    console.log(`Temporary password, shown only once: ${password}`);
    console.log('Hand it over through a safe channel; the person then changes it in "My account".');
    return;
  }
  if (command === 'directory' && !rest.length && values.email === undefined && values.create === undefined && !values['keep-identity'] && !(values.attach && values['attach-all'])) {
    const directory = configuredDirectory(process.env);
    if (values.attach || values['attach-all']) {
      const { attached, kept } = attachDirectoryAccounts(path, directory, { apply: true, accountIds: values.attach });
      console.log(`Accounts attached to the directory: ${attached.length}.`);
      if (kept) console.log(`Left aside, because they keep a local password, own a workspace or are guests in one: ${kept}. Name them one by one with --attach to attach them.`);
      return;
    }
    const accounts = attachDirectoryAccounts(path, directory);
    for (const { id, name, email, localPassword, ownsOrganization } of accounts) {
      console.log([id, printable(name), printable(email), localPassword && 'local password', ownsOrganization && 'owner of a workspace'].filter(Boolean).join('\t'));
    }
    console.log(`Accounts to attach: ${accounts.length}. The directory will then be able to suspend them; their local password will no longer be used.`);
    return;
  }
  console.error(usage);
  process.exitCode = 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  stopOnFormerSettings();
  await main().catch(error => { console.error(inEnglish(error.spoken ?? error.message)); process.exitCode = 1; });
}
