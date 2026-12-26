#!/usr/bin/env node
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { apiOrigin, createMuralClient, muralOrigins, MuralError } from './client.mjs';
import { exportMurals } from './export.mjs';
import { createAccess } from './oauth.mjs';

const help = `Enregistre vos tableaux Mural dans un dossier, à importer ensuite dans Canevif.

  node tools/mural-export/index.mjs --dossier <dossier> --conditions-lues [--espace <identifiant>]...

  --dossier           Où écrire. Relancer avec le même dossier reprend où l’outil s’est arrêté.
  --espace            Se limiter à un espace Mural. Répétable.
  --conditions-lues   Votre organisation a lu les conditions de Mural et autorise cet export.
  --port              Port local du retour de connexion (8717).

Variables, jamais écrites ni affichées :
  MURAL_CLIENT_ID, MURAL_CLIENT_SECRET   application créée dans Mural ; adresse de retour http://localhost:8717/retour
  MURAL_ENTERPRISE_KEY                   facultative : liste aussi les tableaux que vous ne pouvez pas lire
`;

async function main() {
  const { values } = parseArgs({ options: {
    dossier: { type: 'string' }, espace: { type: 'string', multiple: true }, port: { type: 'string', default: '8717' },
    'conditions-lues': { type: 'boolean' }, aide: { type: 'boolean' },
    // Essais du dépôt seulement : un serveur sur cette machine, jamais une autre adresse.
    'api-essai': { type: 'string' },
  } });
  if (values.aide || !values.dossier) {
    process.stdout.write(help);
    process.exitCode = values.aide ? 0 : 2;
    return;
  }
  if (!values['conditions-lues']) throw new MuralError('Faites lire les conditions de Mural par votre organisation, puis ajoutez --conditions-lues.');
  const { MURAL_CLIENT_ID: clientId, MURAL_CLIENT_SECRET: clientSecret, MURAL_ENTERPRISE_KEY: enterpriseKey } = process.env;
  if (!clientId || !clientSecret) throw new MuralError('Indiquez MURAL_CLIENT_ID et MURAL_CLIENT_SECRET.');
  if (!/^\d{4,5}$/u.test(values.port) || Number(values.port) > 65_535) throw new MuralError('Port invalide.');

  process.umask(0o077);
  const origin = apiOrigin(values['api-essai'], muralOrigins.public);
  const access = createAccess({ origin, clientId, clientSecret, redirectUri: `http://localhost:${values.port}/retour` });
  await access.signIn(address => console.log(`Ouvrez cette page dans votre navigateur et acceptez :\n${address}\n`));
  const client = createMuralClient({ origin, authorization: access.authorization, renew: access.renew });
  const enterprise = enterpriseKey && createMuralClient({
    origin: apiOrigin(values['api-essai'], muralOrigins.enterprise), authorization: () => `apikey ${enterpriseKey}`,
  });
  const total = await exportMurals({ client, enterprise, folder: resolve(values.dossier), workspaceIds: values.espace, log: console.log });
  console.log(`${total.saved} tableaux enregistrés, ${total.unchanged} inchangés, ${total.failed} en échec${enterprise ? `, ${total.unreachable} hors de votre accès` : ''}.`);
  if (total.incomplete) console.log(`${total.incomplete} tableaux incomplets : une image ou un renseignement manque. Le détail est dans leur fichier mural.json, sous « missing ».`);
  if (total.failed) {
    console.log('Relancez la même commande pour reprendre les tableaux en échec.');
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error(error instanceof MuralError ? error.message : `Erreur inattendue (${error.code ?? error.name}).`);
  process.exitCode = 1;
});
