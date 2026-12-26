import { invalid, personName, RequestError } from './validation.mjs';

const byPassword = row => !row.password_hash.startsWith('!');

export function profileInput(input) {
  const { name, ...rest } = input ?? {};
  if (Object.keys(rest).length) throw invalid('Profil invalide.');
  return personName(name);
}

/** Ce qu’une personne change à son propre compte : son nom et son mot de passe. */
export function createAccountProfile(db, { transaction, requireCurrentSession, managed }) {
  const account = db.prepare('SELECT id, name, email, password_hash FROM users WHERE id = ?');
  const names = db.prepare('SELECT id, name FROM users WHERE id IN (SELECT value FROM json_each(?))');
  const rename = db.prepare('UPDATE users SET name = ? WHERE id = ?');
  const setPassword = db.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?');
  const boards = db.prepare('SELECT board_id FROM board_members WHERE user_id = ?');
  // Toutes, même arrivées à échéance : rien de ce que l’ancien mot de passe a ouvert ne reste.
  const endOthers = db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ? RETURNING token_hash');
  const directory = () => new RequestError(409, 'account_managed', 'Votre compte est géré par l’annuaire de votre organisation. Demandez-lui ce changement.');

  return {
    read(userId, sessionHash) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        const row = account.get(userId);
        const isManaged = Boolean(managed(userId));
        return { name: row.name, email: row.email, canRename: !isManaged, canChangePassword: !isManaged && byPassword(row) };
      }, 'DEFERRED');
    },
    rename(userId, sessionHash, name) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        if (managed(userId)) throw directory();
        const { id, email, name: previous } = account.get(userId);
        if (name !== previous) rename.run(name, userId);
        return { user: { id, name, email }, changed: name !== previous, boardIds: boards.all(userId).map(({ board_id }) => board_id) };
      });
    },
    /** Le nom d’une personne et ses tableaux, pour ses pages déjà ouvertes dans un autre pod (pod-echo.mjs). */
    called(userId) {
      const row = account.get(userId);
      return row && { name: row.name, boardIds: boards.all(userId).map(({ board_id }) => board_id) };
    },
    /** Les noms de ces personnes, en une lecture. */
    names: userIds => names.all(JSON.stringify(userIds)),
    requirePassword(userId) {
      if (managed(userId)) throw directory();
      if (!byPassword(account.get(userId))) {
        throw new RequestError(409, 'password_unavailable', 'Ce compte se connecte par votre organisation : il n’a pas de mot de passe Canevif.');
      }
    },
    /** `verified` est l’empreinte contrôlée avant le calcul : un changement survenu entre-temps l’emporte. */
    changePassword(userId, sessionHash, verified, next) {
      return transaction(() => {
        requireCurrentSession(userId, sessionHash, Date.now());
        if (managed(userId)) throw directory();
        if (!setPassword.run(next, userId, verified).changes) {
          throw new RequestError(409, 'password_changed', 'Le mot de passe a changé entre-temps. Recommencez.');
        }
        return endOthers.all(userId, sessionHash).map(({ token_hash }) => token_hash);
      });
    },
  };
}
