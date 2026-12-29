import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createIdentityLinks, createUnprovenAddresses } from './account-profile.mjs';
import { applicationAdministrationContract, inspectApplicationAdministrationObjects } from './application-administration-schema.mjs';
import { administratorLimit, createApplicationRules } from './application-rules.mjs';
import { passwordDigest } from './auth.mjs';
import { openDatabase as openAddress, runTransaction } from './database.mjs';
import { stopOnFormerSettings } from './former-name.mjs';
import { oidcOptions } from './oidc.mjs';
import { createOwnershipRecovery, operatorActor } from './organization-ownership-recovery.mjs';
import { createScimDirectory, reissueDraftScopes } from './scim-directory.mjs';
import { scimOptions } from './scim-http.mjs';
import { emailAddress, personName } from './validation.mjs';

/** Un nom enregistré avant la règle des noms peut contenir des commandes de terminal ou inverser l’ordre de lecture. */
const printable = text => text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '\uFFFD');

function openDatabase(address) {
  if (!address) throw new Error('Donner la base : CANEVIF_DB ou --db.');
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
    throw new Error('Le rattachement demande un annuaire SCIM configuré avec CANEVIF_SCIM_BIND_OIDC_SUBJECT=1.');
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

const ownerNeedsIdentity = 'Cette personne possède un espace où la connexion de l’organisation est obligatoire : sans identité associée, cet espace se fermerait à tous. ';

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
        if (account) throw new Error('Un compte utilise déjà cette adresse.');
        db.prepare('INSERT INTO users (id, name, email, password_hash) VALUES (?, ?, ?, ?)').run(randomUUID(), name, email, digest);
        return { password, created: true, endedSessions: 0, removedIdentities: 0 };
      }
      if (!account) throw new Error('Aucun compte n’utilise cette adresse.');
      if (db.prepare('SELECT 1 FROM scim_directory_users WHERE user_id = ?').get(account.id)) {
        throw new Error('Ce compte est géré par l’annuaire : son mot de passe ne sert pas dans Canevif.');
      }
      if (account.password_hash.startsWith('!')) throw new Error('Ce compte se connecte par l’organisation : il n’a pas de mot de passe Canevif.');
      const identities = createIdentityLinks(db);
      const linked = identities.list(account.id).length;
      if (linked && !keepIdentity && identities.requiredAs(account.id) === 'owner') {
        throw new Error(`${ownerNeedsIdentity}Ajouter --keep-identity, ou confier d’abord l’espace à une autre personne (commande owner).`);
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
      if (!account) throw new Error('Aucun compte n’utilise cette adresse.');
      const identities = createIdentityLinks(db);
      const linked = identities.list(account.id);
      if (!remove) return { linked };
      if (!linked.length) throw new Error('Aucune identité n’est associée à ce compte.');
      if (db.prepare('SELECT 1 FROM scim_directory_users WHERE user_id = ?').get(account.id)) throw new Error('Ce compte est géré par l’annuaire : son identité se change là-bas.');
      if (account.password_hash.startsWith('!')) throw new Error('Ce compte n’a pas de mot de passe : sans cette identité, plus personne n’y entrerait.');
      if (!ownerSpaceCloses && identities.requiredAs(account.id) === 'owner') {
        throw new Error(`${ownerNeedsIdentity}Confier d’abord l’espace (commande owner), ou ajouter --space-closes : il rouvrira quand cette personne aura associé la bonne identité.`);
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
      if (!account) throw new Error('Aucun compte à l’adresse non prouvée n’utilise cette adresse. Si un compte la porte avec une identité associée, vérifier que c’est bien celle de la personne (commande identity) ; sinon la retirer, puis recommencer.');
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
    if (!from || !to || !ownerGone) throw new Error('Indiquer --from, --to, et attester le départ du propriétaire avec --owner-gone.');
    return recovery.assign(organizationId, { from, to });
  } finally { db.close(); }
}

/** Personnes qui administrent toute l’installation. Avec `email`, en ajoute ou en retire une ; avec `reset`, rend les réglages généraux à leur état de départ. */
export function manageAdministrators(path, { email, remove = false, reset = false, reactivate = false } = {}) {
  const db = openDatabase(path);
  try {
    return inTransaction(db)(() => {
      if (inspectApplicationAdministrationObjects(db) !== applicationAdministrationContract) {
        throw new Error('L’administration générale n’est pas installée dans cette base, ou elle est incomplète. Voir docs/operations/administration-generale.md.');
      }
      const rules = createApplicationRules(db, () => true);
      if (reset) {
        if (db.prepare('DELETE FROM application_settings').run().changes) rules.record({ type: 'application.settings.reset', actorId: operatorActor });
      } else if (email !== undefined) {
        const account = db.prepare('SELECT id FROM users WHERE email = ?').get(emailAddress(email));
        if (!account) throw new Error('Aucun compte n’utilise cette adresse.');
        if (reactivate) {
          if (!db.prepare('DELETE FROM application_account_suspensions WHERE user_id = ?').run(account.id).changes) throw new Error('Ce compte n’est pas suspendu par l’administration générale.');
          if (!db.prepare('SELECT 1 FROM scim_directory_users WHERE user_id = ? AND active = 0').get(account.id)) reissueDraftScopes(db, account.id);
          rules.record({ type: 'application.account.reactivated', actorId: operatorActor, subjectId: account.id });
        } else if (remove) {
          if (!db.prepare('DELETE FROM application_administrators WHERE user_id = ?').run(account.id).changes) throw new Error('Cette personne n’administre pas Canevif.');
          rules.record({ type: 'application.administrator.removed', actorId: operatorActor, subjectId: account.id });
        } else if (!rules.isAdministrator(account.id)) {
          if (rules.suspendedAt(account.id) !== null || db.prepare('SELECT 1 FROM scim_directory_users WHERE user_id = ? AND active = 0').get(account.id)) throw new Error('Ce compte est suspendu.');
          if (db.prepare('SELECT count(*) AS total FROM application_administrators').get().total >= administratorLimit) throw new Error(`Dix personnes au plus administrent Canevif. Retirez-en une d’abord.`);
          db.prepare('INSERT INTO application_administrators (user_id, granted_at) VALUES (?, ?)').run(account.id, Date.now());
          rules.record({ type: 'application.administrator.added', actorId: operatorActor, subjectId: account.id });
        }
      }
      return db.prepare(`SELECT u.id, u.name, u.email, EXISTS (SELECT 1 FROM oidc_identities i WHERE i.user_id = u.id) AS linked
        FROM application_administrators a JOIN users u ON u.id = a.user_id ORDER BY u.name COLLATE NOCASE, u.id`).all();
    });
  } finally { db.close(); }
}

const usage = `Usage, sur le serveur, avec la configuration de l’installation :
  node server/manage-accounts.mjs password --email <adresse>                  mot de passe provisoire, sessions fermées, identité associée retirée (--keep-identity la garde)
  node server/manage-accounts.mjs password --email <adresse> --create <nom>   nouveau compte local, par exemple de secours
  node server/manage-accounts.mjs identity --email <adresse>                  identités d’organisation associées à un compte
  node server/manage-accounts.mjs identity --email <adresse> --remove         les retirer et fermer ses sessions
  node server/manage-accounts.mjs address                                     comptes à mot de passe dont l’adresse n’est pas prouvée
  node server/manage-accounts.mjs address --email <adresse> --release         libérer cette adresse ; le compte garde son contenu sous une autre
  node server/manage-accounts.mjs directory                                   comptes nés avant l’import de l’annuaire
  node server/manage-accounts.mjs directory --attach-all                      rattacher ceux qui n’ont ni mot de passe local ni espace
  node server/manage-accounts.mjs directory --attach <identifiant> …          rattacher les comptes désignés
  node server/manage-accounts.mjs owner --organization <identifiant>          propriétaire d’un espace et personnes qui peuvent le recevoir
  node server/manage-accounts.mjs owner --organization <identifiant> --from <ancien propriétaire> --to <membre> --owner-gone
                                                                              confier l’espace d’un propriétaire parti pour de bon
  node server/manage-accounts.mjs administrator                               personnes qui administrent toute l’installation
  node server/manage-accounts.mjs administrator --email <adresse> --add       en désigner une ; --remove pour la retirer
  node server/manage-accounts.mjs administrator --email <adresse> --reactivate  lever la suspension d’un compte
  node server/manage-accounts.mjs administrator --reset-settings              rendre les réglages généraux à leur état de départ
Option commune : --db <adresse postgres://…>, CANEVIF_DB par défaut.`;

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
    if (values['reset-settings']) console.log('Réglages généraux rendus à leur état de départ. Les réglages de chaque espace décident seuls.');
    for (const { id, name, email, linked } of people) console.log([id, printable(name), printable(email), !linked && 'sans identité d’organisation : ne pourra pas administrer si la connexion devient obligatoire'].filter(Boolean).join('\t'));
    console.log(`Personnes qui administrent Canevif : ${people.length}.`);
    return;
  }
  if (command === 'identity' && values.email && !rest.length && given.every(name => ['email', 'remove', 'space-closes'].includes(name)) && (values.remove || !values['space-closes'])) {
    const { linked, endedSessions } = manageIdentity(path, values.email, { remove: values.remove, ownerSpaceCloses: values['space-closes'] });
    for (const { provider, linkedAt } of linked) console.log([printable(provider), `associée le ${linkedAt}`].join('\t'));
    console.log(values.remove ? `Identités retirées : ${linked.length}. Sessions fermées : ${endedSessions}.` : `Identités associées : ${linked.length}.`);
    return;
  }
  if (command === 'address' && !rest.length && ['', 'email release'].includes(given.toSorted().join(' '))) {
    const { accounts, replacement, endedSessions } = manageAddresses(path, { email: values.email, release: values.release });
    if (replacement) {
      console.log(`Adresse libérée. Sessions fermées : ${endedSessions}.\nLe compte garde son mot de passe et son contenu, sous l’adresse : ${replacement}`);
      return;
    }
    for (const { id, name, email, boards, organizations } of accounts) console.log([id, printable(name), printable(email), `tableaux : ${boards}`, `espaces : ${organizations}`].join('\t'));
    console.log(`Comptes dont l’adresse n’est pas prouvée : ${accounts.length}.`);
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
      console.log(`Espace « ${printable(organization.name)} » confié à : ${label(to)}`);
      console.log(`Ancien propriétaire, resté simple membre : ${label(from)}`);
      return;
    }
    console.log(`Espace « ${printable(organization.name)} »\nPropriétaire : ${label(owner)}${owner.active ? '' : '\tcompte suspendu par l’annuaire'}\nMembres :`);
    for (const person of candidates) {
      console.log([label(person), person.role === 'administrator' && 'administrateur', person.obstacle && `ne peut pas le recevoir : ${person.obstacle}`].filter(Boolean).join('\t'));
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
    console.log(created ? 'Compte créé.' : `Mot de passe remplacé. Sessions fermées : ${endedSessions}.`);
    if (removedIdentities) console.log('L’identité d’organisation associée est retirée. La personne l’associera de nouveau depuis son compte.');
    if (keptIdentities) console.log('Une identité d’organisation reste associée : vérifier avec la personne que c’est bien la sienne.');
    console.log(`Mot de passe provisoire, affiché une seule fois : ${password}`);
    console.log('À remettre par un canal sûr, puis à changer dans « Mon compte ».');
    return;
  }
  if (command === 'directory' && !rest.length && values.email === undefined && values.create === undefined && !values['keep-identity'] && !(values.attach && values['attach-all'])) {
    const directory = configuredDirectory(process.env);
    if (values.attach || values['attach-all']) {
      const { attached, kept } = attachDirectoryAccounts(path, directory, { apply: true, accountIds: values.attach });
      console.log(`Comptes rattachés à l’annuaire : ${attached.length}.`);
      if (kept) console.log(`Laissés de côté, car ils gardent un mot de passe local, sont propriétaires d’un espace ou y sont invités : ${kept}. Les désigner un par un avec --attach pour les rattacher.`);
      return;
    }
    const accounts = attachDirectoryAccounts(path, directory);
    for (const { id, name, email, localPassword, ownsOrganization } of accounts) {
      console.log([id, printable(name), printable(email), localPassword && 'mot de passe local', ownsOrganization && 'propriétaire d’un espace'].filter(Boolean).join('\t'));
    }
    console.log(`Comptes à rattacher : ${accounts.length}. L’annuaire pourra ensuite les suspendre ; leur mot de passe local ne servira plus.`);
    return;
  }
  console.error(usage);
  process.exitCode = 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  stopOnFormerSettings();
  await main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
