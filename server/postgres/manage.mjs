/** Commandes d’exploitation de la base PostgreSQL. Guide : docs/operations/postgresql.md. */
import { parseArgs } from 'node:util';
import { refuseFormerInstallation } from '../former-installation.mjs';
import { stopOnFormerSettings } from '../former-name.mjs';
import { contracts } from './frozen.mjs';
import { migrate, repairAdministration } from './installation.mjs';
import { postgresLocation } from './location.mjs';

stopOnFormerSettings();
const usage = `Usage, with the account that owns the schema:
  node server/postgres/manage.mjs migrate --database <postgres://...> --account <application account> [--contract <name>]...
      installs the schema or the missing step, then gives the application account its rights;
      while Canevif is running, only a step that merely adds something (otherwise: stop the service first)
  node server/postgres/manage.mjs repair --database <postgres://...>
      puts back the protections of the general administration when a startup says they are lost; service stopped, back up first

--database defaults to CANEVIF_POSTGRES_OWNER, and --account to CANEVIF_POSTGRES_ACCOUNT.
Optional contracts: ${contracts.join(', ')}.`;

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
      console.log(added.length ? `Steps installed: ${added.join(', ')}.` : 'Schema already up to date.');
      console.log(`In place: ${installed.join(', ')}.`);
    } else {
      const { restored, closed } = await repairAdministration(location);
      if (restored) console.log('Protections of the general administration put back.');
      if (closed) console.log(`Access of suspended accounts closed: ${closed}.`);
      if (!restored && !closed) console.log('Nothing to repair.');
    }
  }
} catch (error) { console.error(error.message); process.exitCode = 1; }
