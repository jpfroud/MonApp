/** Commandes d’exploitation de la base PostgreSQL. Guide : docs/operations/postgresql.md. */
import { parseArgs } from 'node:util';
import { contracts } from './frozen.mjs';
import { migrate } from './installation.mjs';
import { postgresLocation } from './location.mjs';

const usage = `Usage, service arrêté, avec le compte propriétaire du schéma :
  node server/postgres/manage.mjs migrate --database <postgres://…> --account <compte de l’application> [--contract <nom>]…
      installe le schéma ou l’étape qui manque, puis donne ses droits au compte de l’application
  node server/postgres/manage.mjs import --database <postgres://…> --account <compte de l’application> --from <base SQLite> [--apply]
      reprend une base SQLite dans une base PostgreSQL vide ; sans --apply, tout est joué et comparé, puis annulé

--database vaut par défaut MONAPP_POSTGRES_OWNER, et --account MONAPP_POSTGRES_ACCOUNT.
Contrats facultatifs : ${contracts.join(', ')}.`;

const { positionals: [command], values } = parseArgs({ allowPositionals: true, options: {
  database: { type: 'string', default: process.env.MONAPP_POSTGRES_OWNER }, account: { type: 'string', default: process.env.MONAPP_POSTGRES_ACCOUNT },
  contract: { type: 'string', multiple: true, default: [] }, from: { type: 'string' }, apply: { type: 'boolean', default: false },
} });
try {
  if (!['migrate', 'import'].includes(command) || !values.database || !values.account || (command === 'import') !== Boolean(values.from)) { console.error(usage); process.exitCode = 2; }
  else {
    const location = postgresLocation(values.database);
    if (command === 'migrate') {
      const { added, installed } = await migrate(location, { contracts: values.contract, account: values.account });
      console.log(added.length ? `Étapes installées : ${added.join(', ')}.` : 'Schéma déjà à jour.');
      console.log(`En place : ${installed.join(', ')}.`);
    } else {
      const { importSqlite } = await import('./import.mjs');
      await importSqlite(location, { from: values.from, account: values.account, apply: values.apply, report: line => console.log(line) });
    }
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
