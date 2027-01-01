/** Les erreurs de PostgreSQL, dites comme SQLite les dirait, et le tri entre un refus certain et un sort inconnu. */
import { renamedRefusal } from '../former-name.mjs';
import { boardLeaseLost, databaseLinkLost, podLeaseLost } from './codes.mjs';

const primaries = { 1: 'SQL logic error', 5: 'database is locked', 8: 'attempt to write a readonly database', 14: 'unable to open database file',
  19: 'constraint failed', 25: 'column index out of range', 26: 'file is not a database' };
export function sqliteError(errcode, message, cause) {
  const primary = primaries[errcode & 0xff] ?? 'SQL logic error';
  return Object.assign(new Error(message ?? primary, cause && { cause }), { code: 'ERR_SQLITE_ERROR', errcode, errstr: primary });
}
export const invalidState = message => Object.assign(new Error(message), { code: 'ERR_INVALID_STATE' });

export const linkLost = databaseLinkLost;
export function lostLink(reason) {
  return Object.assign(new Error(`Connection to PostgreSQL lost: ${reason}`), { code: linkLost });
}

export const leaseLost = whole => Object.assign(new Error(whole ? 'This pod is no longer recognized: it stops writing.' : 'This board no longer belongs to this pod.'), { code: whole ? podLeaseLost : boardLeaseLost });

/**
 * Refus certains : PostgreSQL a répondu, l’instruction n’a rien laissé, et le travail peut se rejouer.
 * Une classe absente de cette liste vaut « sort inconnu » : 08 (liaison), 57P (arrêt du serveur), 58 et XX (panne), 40003, et tout code
 * que Node donne à une prise réseau (ECONNRESET…). Rejouer écrirait peut-être deux fois.
 */
const certainClasses = new Set([
  '0A', '21', '22', '23', '25', '26', '28', '2B', '2F', '34', '3B', '3D', '3F', '42', '44', '54', '55', // La demande ou l’état de la session la rend impossible.
  '40', // Conflit entre transactions, PostgreSQL ayant tout annulé.
  '53', // Mémoire, disque ou connexions épuisés : l’instruction est annulée.
  'P0', 'CV', // Levés par nos fonctions et nos déclencheurs.
]);
export function certainRefusal(code) {
  if (typeof code !== 'string' || !/^[0-9A-Z]{5}$/u.test(code) || code === '40003') return false;
  return code === '57014' || certainClasses.has(code.slice(0, 2)); // 57014 : instruction interrompue par statement_timeout.
}

/** Le serveur lit `code`, `errcode` et parfois le message ; `postgres` garde le code d’origine. */
export function translated(error, statement) {
  const { code, message, detail = '', table, column, constraint = '', where } = error;
  const found = refusal();
  found.postgres ??= code ?? 'liaison perdue';
  return found;
  function refusal() {
    if (code === linkLost) return lostLink(message);
    if (code?.startsWith('postgres_')) return Object.assign(new Error(message), { code }); // Refus de servir, dit tel quel (worker.mjs).
    if (code === 'CV001') return sqliteError(1811, renamedRefusal(message));
    if (code === '23505') {
      const columns = /^Key \(([^=]*)\)=/u.exec(detail)?.[1];
      const plain = columns && !/[():]/u.test(columns);
      return sqliteError(constraint.endsWith('_pkey') ? 1555 : 2067, `UNIQUE constraint failed: ${plain ? columns.split(', ').map(item => `${table}.${item.replaceAll('"', '')}`).join(', ') : `index '${constraint}'`}`);
    }
    if (code === '23503') return sqliteError(787, 'FOREIGN KEY constraint failed');
    if (code === '23514') return sqliteError(275, `CHECK constraint failed: ${constraint}`);
    if (code === '23502') return sqliteError(1299, `NOT NULL constraint failed: ${table}.${column}`);
    if (code === 'CV003' || code === 'CV004') return leaseLost(code === 'CV004');
    if (code === 'CV002') return sqliteError(3091, message);
    if (code === '55P03') return sqliteError(5);
    if (code === '40001') return sqliteError(517, 'database is locked');
    if (code === '25006') return sqliteError(8);
    return sqliteError(1, `PostgreSQL ${code ?? ''}: ${message}${where ? `\n    ${where}` : ''}${statement ? `\n    ${statement.slice(0, 1500)}` : ''}`);
  }
}
