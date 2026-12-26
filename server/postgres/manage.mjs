/** Commandes d’exploitation de la base PostgreSQL. Guide : docs/operations/postgresql.md. */
import { parseArgs } from 'node:util';
import { refuseFormerInstallation } from '../former-installation.mjs';
import { stopOnFormerSettings } from '../former-name.mjs';
import { contracts } from './frozen.mjs';
import { migrate, repairAdministration } from './installation.mjs';
import { postgresLocation } from './location.mjs';

stopOnFormerSettings();
const usage = `Usage, avec le compte propriétaire du schéma :
  node server/postgres/manage.mjs migrate --database <postgres://…> --account <compte de l’application> [--contract <nom>]…
      installe le schéma ou l’étape qui manque, puis donne ses droits au compte de l’application ;
      pendant que Canevif sert, seulement une étape qui ne fait qu’ajouter (sinon : arrêter le service d’abord)
  node server/postgres/manage.mjs repair --database <postgres://…>
      remet les protections de l’administration générale quand un démarrage les dit perdues ; service arrêté, sauvegarder d’abord

--database vaut par défaut CANEVIF_POSTGRES_OWNER, et --account CANEVIF_POSTGRES_ACCOUNT.
Contrats facultatifs : ${contracts.join(', ')}.`;

const { positionals: [command], values } = parseArgs({ allowPositionals: true, options: {
  database: { type: 'string', default: process.env.CANEVIF_POSTGRES_OWNER }, account: { type: 'string', default: process.env.CANEVIF_POSTGRES_ACCOUNT },
  contract: { type: 'string', multiple: true, default: [] },
} });
try {
  if (!['migrate', 'repair'].includes(command) || !values.database || command === 'migrate' && !values.account) { console.error(usage); process.exitCode = 2; }
  else {
    const location = postgresLocation(values.database);
    if (command === 'migrate') {
      await refuseFormerInstallation();
      const { added, installed } = await migrate(location, { contracts: values.contract, account: values.account });
      console.log(added.length ? `Étapes installées : ${added.join(', ')}.` : 'Schéma déjà à jour.');
      console.log(`En place : ${installed.join(', ')}.`);
    } else {
      const { restored, closed } = await repairAdministration(location);
      if (restored) console.log('Protections de l’administration générale remises en place.');
      if (closed) console.log(`Accès de comptes suspendus fermés : ${closed}.`);
      if (!restored && !closed) console.log('Rien à réparer.');
    }
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
