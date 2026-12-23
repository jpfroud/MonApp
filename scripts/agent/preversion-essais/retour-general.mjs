// Administration générale : sans son contrat, avec, puis retour à l'ancienne image et remise à niveau.
//   eval "$(scripts/agent/tls-certs.sh)"
//   node scripts/agent/preversion-essais/retour-general.mjs <ancienne image> <nouvelle image> <dossier des captures>
// Une icône posée sous l'ancienne image doit aussi devenir nette sous la nouvelle, très agrandie.
import { join } from 'node:path';
import { bench, answer, expectSame, note, sticky } from './banc.mjs';

const [older, newer, out] = process.argv.slice(2);
if (!older || !newer || !out) throw new Error('Usage : retour-general.mjs <ancienne image> <nouvelle image> <dossier>');
const check = (label, right, seen = '') => { note(label, right ? 'oui' : `NON ${typeof seen === 'string' ? seen : JSON.stringify(seen)}`); if (!right) process.exitCode = 1; };
const base = '/var/lib/monapp/monapp.sqlite';
const general = '/api/application';
const visitors = { MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1' };

await bench({ first: older, out, secure: true, env: visitors, names: ['Camille Martin', 'Noa Petit', 'Lina Roux'], objects: [sticky('Idée', -600, -300)] }, async bed => {
  const { people: [admin, owner, member], path, serve, maintain, call, read, open } = bed;
  const email = async who => (await call(who, 'GET', '/api/auth/me')).body.user.email;
  const command = (...args) => maintain(newer, 'node', 'server/manage-accounts.mjs', 'administrator', ...args);
  const addresses = await Promise.all([admin, owner].map(email));

  // 1. Une icône posée sous l'ancienne image, par son panneau.
  await open(admin, 'general-0-ancienne');
  const { page } = admin;
  await page.getByRole('button', { name: 'Icônes', exact: true }).click();
  await page.getByRole('searchbox').or(page.getByPlaceholder(/Rechercher/u)).first().fill('ambulance');
  await page.locator('#icons-panel, .icons-panel').getByRole('button', { name: /ambulance/iu }).first().click();
  await page.waitForTimeout(600);
  const stage = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(stage.x + stage.width / 2, stage.y + stage.height / 2);
  await page.waitForTimeout(2000);
  const icon = (await read()).objects.find(({ type }) => type === 'image');
  check('icône posée sous l’ancienne', Boolean(icon));
  if (icon) note('icône agrandie', await bed.update(admin, icon, { x: -400, y: -400, w: 800, h: 800 }));
  await open(admin, 'general-1-ancienne-icone');
  const before = await read();

  // 2. La nouvelle image sans le contrat : la page et ses routes n'existent pas.
  await serve(newer);
  expectSame('nouvelle : relu à l’identique', await read(), before);
  await open(admin, 'general-2-nouvelle-icone');
  check('sans contrat : aucune route', (await call(admin, 'GET', `${general}/settings`)).status === 404);
  const { organization } = (await call(owner, 'POST', '/api/organizations', { name: 'Atelier' })).body;
  const { token } = (await call(owner, 'POST', `/api/organizations/${organization.id}/invites`, {})).body;
  note('membre de l’espace', answer(await call(member, 'POST', '/api/organization-invites/redeem', { token })));

  // 3. Le contrat installé : rien ne change tant que personne n'est désigné.
  note('contrats', await maintain(newer, 'node', 'scripts/migrate-workspace-administration.mjs', '--db', base, '--backup', '/var/lib/monapp/avant-generale.sqlite', '--legacy-drained', '--rollback-ready', '--application'));
  await serve(newer);
  check('avec contrat, personne désigné : aucune route', [403, 404].includes((await call(admin, 'GET', `${general}/settings`)).status));
  note('désigner', await command('--email', addresses[0], '--add'));
  await serve(newer);
  const { body } = await call(admin, 'GET', `${general}/settings`);
  const { revision, ...settings } = body.installation?.settings ?? {};
  check('réglages lus, rien de limité au départ', settings.visitorMode === 'contribute' && revision === 0, body);
  check('une autre personne n’y entre pas', [403, 404].includes((await call(member, 'GET', `${general}/settings`)).status));
  const link = (who, role, hours = 1) => call(who, 'POST', `${path}/visitor-link`, { durationHours: hours, role });
  note('lien qui permet d’écrire, avant la règle', answer(await link(admin, 'contribute')));
  note('règle : lecture, 24 heures', answer(await call(admin, 'PUT', `${general}/settings`, { ...settings, visitorMode: 'read', visitorMaxHours: 24, spaceCreation: 'administrators', expectedRevision: revision })));
  check('lien d’écriture refusé', (await link(admin, 'contribute')).status >= 400);
  check('lien de lecture d’un jour permis', (await link(admin, 'read', 24)).status === 201);
  check('créer un espace refusé aux autres', (await call(member, 'POST', '/api/organizations', { name: 'Refusé' })).status >= 400);
  note('suspendre', answer(await call(admin, 'PUT', `${general}/accounts/${owner.user.id}/suspension`, { suspended: true })));
  check('compte suspendu dehors', [401, 403].includes((await call(owner, 'GET', '/api/boards')).status));
  await page.goto('/#administration-generale=visiteurs');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(out, 'general-3-page.png') });
  const middle = await read();

  // 4. Retour en mode classique : la page disparaît, les suspensions et le plafond tiennent.
  await serve(older);
  expectSame('ancienne : relu à l’identique', await read(), middle);
  check('ancienne : aucune page', (await call(admin, 'GET', `${general}/settings`)).status === 404);
  check('ancienne : compte suspendu toujours dehors', [401, 403].includes((await call(owner, 'GET', '/api/boards')).status));
  check('ancienne : lien d’écriture toujours refusé', (await link(admin, 'contribute')).status >= 400);
  check('ancienne : tout compte crée de nouveau un espace', (await call(member, 'POST', '/api/organizations', { name: 'Entre-temps' })).status === 201);

  // 5. La nouvelle image revient, puis une réparation sur une base abîmée.
  await serve(newer);
  const again = (await call(admin, 'GET', `${general}/settings`)).body.installation?.settings;
  check('nouvelle : règle gardée', again?.visitorMode === 'read' && again.visitorMaxHours === 24, again);
  note('abîmer', await maintain(newer, 'node', '-e', `new (require('node:sqlite').DatabaseSync)('${base}').exec('DROP TRIGGER application_suspended_account_session')`));
  const refused = await serve(newer).then(() => 'démarrée', error => error.message);
  check('contrat abîmé : démarrage refusé, commande donnée', refused.includes('--repair'), refused);
  note('réparer', await command('--repair'));
  await serve(newer);
  check('réparée : compte suspendu toujours dehors', [401, 403].includes((await call(owner, 'GET', '/api/boards')).status));
  note('réactiver', await command('--email', addresses[1], '--reactivate'));
  await serve(newer);
  const rolling = await serve(older, { MONAPP_ROLLING: '1' }).then(() => 'démarrée', error => error.message);
  check('ancienne en mode roulant : refuse de démarrer', rolling.startsWith('Serveur muet'), rolling);
});
