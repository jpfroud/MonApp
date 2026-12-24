/** Pose un contrat facultatif du schéma sur une base d’essai ; `node server/postgres/manage.mjs migrate --contract` le fait sur une vraie base. */
import { openDatabase, runTransaction } from '../../server/database.mjs';
import { contracts, plan, step } from '../../server/postgres/frozen.mjs';

/** Rend vrai si quelque chose manquait. Les contrats dont dépendent `names` suivent ; ceux que la base porte restent tels quels. */
export function installContracts(db, ...names) {
  const present = db.prepare('SELECT 1 FROM sqlite_schema WHERE name = ? AND sql = ?');
  // Chaque contrat finit par un objet qui n’appartient qu’à lui.
  const missing = plan(names).filter(name => contracts.includes(name)).map(step).filter(({ statements }) => {
    const [, name] = /^CREATE (?:UNIQUE )?\w+ (\w+)/u.exec(statements.at(-1));
    return !present.get(name, statements.at(-1));
  });
  for (const { statements } of missing) runTransaction(db, () => { for (const sql of statements) db.exec(sql); });
  return missing.length > 0;
}
export function installContractsAt(path, ...names) {
  const db = openDatabase(path);
  try { return installContracts(db, ...names); } finally { db.close(); }
}
/** L’administration avancée, les réglages des visiteurs et les espaces à rejoindre ; avec `application`, l’administration générale. */
export const installAdministration = (path, { application = false } = {}) => installContractsAt(path, application ? 'application-administration' : 'space-openings');
