// Lien visiteur sous connexion obligatoire, de bout en bout, avec la vraie image et les commandes du guide.
//   eval "$(scripts/agent/tls-certs.sh)"
//   node scripts/agent/preversion-essais/visiteur-sso.mjs <image> <dossier des captures>
// Seul le fournisseur d'identité est imité ; il connecte toute personne qui passe par lui.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium, expect } from '@playwright/test';
import { createOidcTestProvider } from '../../../tests/support/oidc-provider.mjs';
import { docker, freePort, healthy, note, remove, secureFront } from './banc.mjs';

const [image, out] = process.argv.slice(2);
const certificates = process.env.MONAPP_OIDC_BROWSER_CERTS;
if (!image || !out || !certificates) throw new Error('Usage : visiteur-sso.mjs <image> <dossier>, après tls-certs.sh');
mkdirSync(out, { recursive: true });
const tag = `canevif-sso-${randomUUID().slice(0, 8)}`;
const data = '/var/lib/monapp';
const people = { proprietaire: 'Nour Essai', membre: 'Luc Essai' };
const button = (scope, name) => scope.getByRole('button', { name, exact: true });

const port = await freePort();
const front = await secureFront(port);
const origin = `https://127.0.0.1:${front.address().port}`;
let subject = 'proprietaire', attempts = 0, provider;
const authority = createServer({ key: readFileSync(join(certificates, 'server.key')), cert: readFileSync(join(certificates, 'server.pem')) }, (request, response) => {
  if (request.url.startsWith('/realm/authorize')) attempts += 1;
  void provider.handleRequest(request, response);
});
await new Promise(resolve => authority.listen(0, '127.0.0.1', resolve));
const issuer = `https://127.0.0.1:${authority.address().port}/realm`, clientId = randomUUID(), clientSecret = randomUUID();
provider = createOidcTestProvider({ issuer, clientId, clientSecret, loginScope: 'openid email profile', redirectUri: `${origin}/api/auth/oidc/callback`,
  identity: () => ({ subject, claims: { email: `${subject}@example.test`, email_verified: true, name: people[subject] } }) });

// Le secret inventé et l'autorité jetable, montés en lecture seule comme le Secret d'OpenShift.
const mounted = mkdtempSync(join(tmpdir(), 'canevif-sso-'));
chmodSync(mounted, 0o755);
writeFileSync(join(mounted, 'client'), clientSecret, { mode: 0o644 });
copyFileSync(join(certificates, 'ca.pem'), join(mounted, 'ca.pem'));
chmodSync(join(mounted, 'ca.pem'), 0o644);
const settings = { HOST: '127.0.0.1', PORT: port, MONAPP_SECURE_COOKIES: '1', MONAPP_PUBLIC_ORIGIN: origin, MONAPP_OIDC_ISSUER: issuer, MONAPP_OIDC_CLIENT_ID: clientId,
  MONAPP_OIDC_CLIENT_SECRET_FILE: '/run/essai/client', MONAPP_OIDC_AUTO_LOGIN: '1', NODE_EXTRA_CA_CERTS: '/run/essai/ca.pem', MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1' };
const common = extra => ['--network', 'host', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges=true', '--user', '12001:0', '--tmpfs', '/tmp:rw,nodev,nosuid,noexec,size=64m,mode=1777',
  '--mount', `type=volume,source=${tag},target=${data}`, '--mount', `type=bind,source=${mounted},target=/run/essai,readonly`,
  ...Object.entries({ ...settings, ...extra }).flatMap(([name, value]) => ['--env', `${name}=${value}`])];
const serve = async extra => {
  docker('run', '--detach', '--name', tag, ...common(extra), image);
  for (let tries = 0; tries < 120; tries += 1) {
    if (await healthy(port, new URL(origin).host)) return;
    if (docker('inspect', '--format', '{{.State.Running}}', tag) !== 'true') break;
    await delay(250);
  }
  throw new Error(`Serveur muet : ${spawnSync('docker', ['logs', '--tail', '20', tag], { encoding: 'utf8' }).stderr}`);
};
const stop = () => { docker('stop', '--time', '40', tag); docker('rm', tag); };
const command = (...args) => docker('run', '--rm', ...common({}), image, 'node', ...args);

docker('volume', 'create', tag);
const installed = '/opt/pw-browsers/chromium';
const browser = await chromium.launch(existsSync(installed) ? { executablePath: installed } : {});
const errors = [];
const tab = async (options = {}) => {
  const page = await (await browser.newContext({ baseURL: origin, ignoreHTTPSErrors: true, locale: 'fr-FR', serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 1440, height: 900 }, ...options })).newPage();
  page.on('pageerror', error => errors.push(error.message));
  return page;
};
const shot = (page, name) => page.screenshot({ path: join(out, `sso-${name}.png`) });
const verify = async page => {
  await page.goto('/');
  await button(page, 'Mon compte').click();
  await page.getByRole('menuitem', { name: 'Vérifier mon identité d’organisation', exact: true }).click();
  await Promise.all([page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/oidc/complete-verification'), button(page, 'Continuer vers mon organisation').click()]);
  await expect(page.getByRole('heading', { name: 'Accueil', exact: true })).toBeVisible();
};
const blank = who => Promise.all(who.map(({ page }) => page.goto('about:blank')));

try {
  await serve();
  const signIn = async name => {
    subject = name;
    const page = await tab();
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Accueil', exact: true })).toBeVisible();
    return { page, user: (await (await page.request.get('/api/auth/me')).json()).user };
  };
  const owner = await signIn('proprietaire');
  const send = async (method, path, body) => {
    const response = await owner.page.request.fetch(`/api${path}`, { method, data: body, headers: { Origin: origin, 'X-MonApp-Account': owner.user.id } });
    if (!response.ok()) throw new Error(`${method} ${path} : ${response.status()} ${await response.text()}`);
    return response.json();
  };
  const { organization } = await send('POST', '/organizations', { name: 'Studio Nord' });
  const root = `/organizations/${organization.id}`;
  const { space } = await send('POST', `${root}/spaces`, { name: 'Ateliers' });
  const labels = [{ id: 'ouvert', name: 'Ouvert', description: '', color: 'teal', guidelineUrl: null, restrictReplication: false }];
  const { state } = await send('PUT', `${root}/classification`, { expectedVersion: 0, catalog: { defaultId: 'ouvert', labels } });
  await send('POST', `${root}/classification/publish`, { expectedVersion: state.version });
  const { board } = await send('POST', '/boards', { name: 'Atelier commun', spaceId: space.id });
  await blank([owner]);
  stop();

  // 1. L'exploitation rend la connexion obligatoire, sur une copie qu'elle met ensuite en place.
  note('connexion obligatoire', command('scripts/prepare-organization-sso.mjs', '--source', `${data}/monapp.sqlite`, '--out', `${data}/candidat.sqlite`,
    '--organization', organization.id, '--owner', owner.user.id, '--max-auth-age-seconds', '3600', '--expected-version', '0'));
  command('-e', `const fs = require('node:fs'); for (const end of ['-wal', '-shm']) fs.rmSync('${data}/monapp.sqlite' + end, { force: true }); fs.renameSync('${data}/candidat.sqlite', '${data}/monapp.sqlite'); fs.chmodSync('${data}/monapp.sqlite', 0o660)`);
  const required = { MONAPP_ORGANIZATION_SSO_RUNTIME: '1' };
  await serve(required);
  await verify(owner.page);

  // 2. Sans la commande, le partage nomme ce qui manque.
  const share = async () => {
    await owner.page.goto(`/?board=${board.id}`);
    await expect(owner.page.locator('#connection-status')).toContainText('En direct');
    await owner.page.locator('#share-board').click();
    return owner.page.getByRole('dialog', { name: /^Partager « /u }).getByRole('region', { name: 'Toute autre personne avec le lien', exact: true });
  };
  await expect((await share()).getByText('la personne qui exploite Canevif doit d’abord installer l’option.')).toBeVisible();
  await shot(owner.page, '1-sans-commande');
  await blank([owner]);
  stop();

  // 3. La commande du guide, serveur arrêté.
  note('commande', command('scripts/migrate-workspace-administration.mjs', '--db', `${data}/monapp.sqlite`, '--backup', `${data}/avant.sqlite`, '--legacy-drained', '--rollback-ready'));
  await serve(required);
  await verify(owner.page);
  const outside = await share();
  await expect(outside.getByText('Fermé : l’organisation impose sa propre connexion.')).toBeVisible();
  await shot(owner.page, '2-ferme');

  // 4. Le réglage de l'espace, puis les classifications.
  const [admin] = await Promise.all([owner.page.waitForEvent('popup'), outside.getByRole('link', { name: 'Ouvrir le réglage de l’organisation', exact: true }).click()]);
  const permission = admin.getByRole('region', { name: 'Visiteurs et connexion obligatoire', exact: true });
  await permission.getByRole('checkbox', { name: 'Autoriser les visiteurs alors que la connexion de l’organisation est obligatoire', exact: true }).check();
  await button(permission, 'Enregistrer').click();
  await button(permission, 'Autoriser les visiteurs').click();
  await expect(permission.getByRole('status')).toContainText('Réglage enregistré.');
  const policy = admin.getByRole('region', { name: 'Liens visiteurs de l’organisation', exact: true });
  await policy.getByRole('combobox', { name: 'Accès par lien visiteur', exact: true }).selectOption({ label: 'Lecture et contribution' });
  await policy.getByRole('checkbox', { name: 'Ouvert', exact: true }).check();
  await button(policy, 'Enregistrer').click();
  await expect(policy.getByText(/^La politique est enregistrée/u)).toBeVisible();
  await shot(admin, '3-espace');

  // 5. Partager, puis la visite sans compte ni page d'identité.
  await outside.getByRole('combobox').selectOption({ label: 'Peut modifier' });
  const link = owner.page.getByRole('textbox', { name: 'Lien de contribution', exact: true, includeHidden: true });
  await expect(link).toHaveValue(/^https:/u);
  const address = await link.inputValue();
  await shot(owner.page, '4-partager');
  const before = attempts;
  const visitor = await tab();
  await visitor.goto(address);
  await button(visitor, 'Entrer en visiteur').click();
  await expect(visitor.getByRole('heading', { name: 'Atelier commun', exact: true })).toBeVisible();
  await shot(visitor, '5-visiteur');
  note('entré sans page d’identité', attempts === before);
  note('sans compte', (await (await visitor.request.get('/api/auth/me')).json()).user === null);
  if (attempts !== before) process.exitCode = 1;
  await outside.getByRole('combobox').selectOption({ label: 'Aucun accès' });
  const confirm = owner.page.getByRole('button', { name: /^(?:Retirer|Fermer) (?:le lien|l’accès)/u });
  if (await confirm.count()) await confirm.first().click();
  await expect(visitor.getByRole('heading', { name: 'Visite indisponible', exact: true })).toBeVisible({ timeout: 15_000 });
  note('lien retiré', 'le visiteur est sorti');
  note('erreurs de page', errors);
  if (errors.length) process.exitCode = 1;
} finally {
  await browser.close();
  for (const server of [front, authority]) { server.close(); server.closeAllConnections(); }
  remove('rm', '--force', tag);
  remove('volume', 'rm', tag);
  rmSync(mounted, { recursive: true, force: true });
}
