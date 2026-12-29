import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseAccountCommand } from './home-support.mjs';
import { runWithProvider } from './oidc-support.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const sso = page => button(page, 'Se connecter avec mon organisation');
const home = page => page.getByRole('heading', { name: 'Accueil', exact: true });
const consent = page => page.getByRole('heading', { name: 'Votre invitation', exact: true });
const storageKey = 'canevif-invitation-sign-in';
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const claims = (email, name) => ({ email, email_verified: true, name });
/** Ce que l’onglet garde hors de son adresse : celle-ci porte l’invitation tant que la personne n’a pas répondu. */
const known = page => page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }, history.state, document.cookie]));

/** Nour possède l’espace et le tableau ; l’autre personne n’a encore ni compte ni session. */
async function workshop({ tab, state, post, origin }) {
  const owner = await tab();
  const { user } = await post(owner, '/auth/register', { name: 'Nour Propriétaire', email: 'nour@example.test', password: randomUUID() });
  const { organization } = await post(owner, '/organizations', { name: 'Studio Horizon' }, user.id);
  const { board } = await post(owner, '/boards', { name: 'Rétrospective du trimestre' }, user.id);
  const token = async role => (await post(owner, `/boards/${board.id}/invite`, { role }, user.id)).token;
  const spaceToken = async () => (await post(owner, `/organizations/${organization.id}/invites`, {}, user.id)).token;
  const members = async () => (await (await owner.request.get(`/api/boards/${board.id}`)).json()).members;
  state.subject = 'invitee';
  state.claims = claims('camille@example.test', 'Camille Essai');
  return { owner, user, organization, board, token, spaceToken, members, link: value => `${origin}/#invite=${value}`, spaceLink: value => `${origin}/#organization-invite=${value}` };
}

/** Le jeton ne part que dans le corps des deux demandes d’invitation, vers Canevif. */
function watch(page, token) {
  const leaks = [];
  const calls = [];
  page.context().on('request', request => {
    const url = new URL(request.url());
    const headers = JSON.stringify(request.headers());
    const body = request.postData() ?? '';
    const expected = /^\/api\/(?:organization-)?invites\/(?:preview|redeem)$/u.test(url.pathname);
    if (expected) calls.push(url.pathname.split('/').pop());
    if (`${url.pathname}${url.search}`.includes(token) || headers.includes(token) || (!expected && body.includes(token))) leaks.push(url.pathname);
  });
  return { leaks, calls };
}

test('un lien de tableau ouvert sans session revient à l’invitation après le SSO, et n’est accepté que par la personne', async ({ browser }) => {
  await runWithProvider(browser, async fixture => {
    const { tab, state, origin } = fixture;
    const shop = await workshop(fixture);
    const token = await shop.token('commenter');
    const page = await tab();
    const { leaks, calls } = watch(page, token);
    await page.goto(shop.link(token));
    await expect(sso(page)).toHaveAccessibleDescription('Après la connexion, vous reviendrez à cette invitation pour la confirmer.');
    expect(state.starts).toBe(0);
    await sso(page).click();

    await expect(consent(page)).toBeVisible();
    await expect(consent(page)).toBeFocused();
    await expect(page.getByRole('definition')).toHaveText(['Rétrospective du trimestre', 'Commentateur']);
    await expect(page.getByText('Compte utilisé : Camille Essai (camille@example.test).')).toBeVisible();
    expect(state.attempts).toBe(1);
    // Gardé le temps de l’aller-retour, effacé dès la reprise ; recharger ne vaut pas accord.
    expect(await known(page)).not.toContain(token);
    await page.reload();
    await expect(consent(page)).toBeVisible();
    expect(calls).not.toContain('redeem');
    expect(await shop.members()).toHaveLength(1);

    await button(page, 'Rejoindre ce tableau').click();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(page.url()).toBe(`${origin}/?board=${shop.board.id}`);
    expect(await known(page)).not.toContain(token);
    expect((await shop.members()).map(({ name, role }) => [name, role])).toContainEqual(['Camille Essai', 'commenter']);
    expect(calls.filter(call => call === 'redeem')).toHaveLength(1);
    expect(leaks).toEqual([]);
    expect(state.requests.length).toBeGreaterThan(0);
    expect([...state.requests, ...state.addresses].filter(value => value.includes(token))).toEqual([]);

    // Le même lien, une seconde fois, dans une session déjà ouverte : il ramène au tableau, sans nouvel accès.
    const members = await shop.members();
    await page.goto('/');
    await page.goto(shop.link(token));
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(await shop.members()).toEqual(members);
    expect(page.url()).toBe(`${origin}/?board=${shop.board.id}`);
    expect(await known(page)).not.toContain(token);
    // Sans souvenir dans ce navigateur, il dit qu’il a servi.
    await page.evaluate(() => localStorage.clear());
    await page.goto('/');
    await page.goto(shop.link(token));
    await expect(page.getByRole('alert')).toHaveText('Cette invitation a expiré ou a déjà été utilisée. Demandez-en une nouvelle à la personne qui vous a invité.');
    expect(page.url()).toBe(`${origin}/`);
  });
});

test('une invitation d’espace survit à l’annulation puis à l’association d’un compte existant', async ({ browser }) => {
  await runWithProvider(browser, async fixture => {
    const { tab, state, post, origin } = fixture;
    const shop = await workshop(fixture);
    const password = randomUUID();
    await post(await tab(), '/auth/register', { name: 'Camille Essai', email: 'camille@example.test', password });
    const token = await shop.spaceToken();
    const page = await tab();
    const { leaks, calls } = watch(page, token);
    await page.goto(shop.spaceLink(token));
    state.cancel = true;
    await sso(page).click();
    // Annuler ramène à la connexion, l’invitation toujours nommée, sans nouvelle redirection.
    await expect(page.getByText('La connexion avec votre organisation n’a pas pu être confirmée.')).toBeVisible();
    await expect(page.getByText('Identifiez-vous pour accepter l’invitation.')).toBeVisible();
    expect(await page.evaluate(key => sessionStorage.getItem(key), storageKey)).toBeNull();
    expect(state.starts).toBe(1);

    state.cancel = false;
    await sso(page).click();
    await expect(page.getByRole('heading', { name: 'Associer mon compte' })).toBeVisible();
    await page.getByLabel('Adresse e-mail').fill('camille@example.test');
    await page.getByLabel('Mot de passe').fill(password);
    await button(page, 'Associer et se connecter').click();
    await expect(consent(page)).toBeVisible();
    await expect(page.getByRole('definition')).toHaveText(['Studio Horizon', 'Membre']);
    expect(calls).not.toContain('redeem');
    await button(page, 'Rejoindre cet espace de travail').click();
    await expect(page.getByRole('heading', { name: 'Salons', exact: true })).toBeVisible();
    await expect(page.getByText('Studio Horizon').first()).toBeVisible();
    expect(page.url()).toBe(`${origin}/`);
    expect(leaks).toEqual([]);
    expect(state.requests.filter(value => value.includes(token))).toEqual([]);
  });
});

test('mot de passe, création de compte et changement de compte redemandent l’accord', async ({ browser }) => {
  await runWithProvider(browser, async fixture => {
    const { tab, post } = fixture;
    const shop = await workshop(fixture);
    const password = randomUUID();
    await post(await tab(), '/auth/register', { name: 'Robin Local', email: 'robin@example.test', password });
    const token = await shop.token('viewer');
    const page = await tab();
    const { calls } = watch(page, token);
    await page.goto(shop.link(token));
    await page.getByLabel('Adresse e-mail').fill('robin@example.test');
    await page.getByLabel('Mot de passe').fill(password);
    await button(page, 'Se connecter').click();
    await expect(consent(page)).toBeVisible();
    await expect(page.getByText('Compte utilisé : Robin Local')).toBeVisible();

    await button(page, 'Utiliser un autre compte').click();
    await expect(page.getByText('Identifiez-vous pour accepter l’invitation.')).toBeVisible();
    await button(page, 'Créer un compte').click();
    await page.getByLabel('Nom', { exact: true }).fill('Lou Nouveau');
    await page.getByLabel('Adresse e-mail').fill('lou@example.test');
    await page.getByLabel('Mot de passe').fill(randomUUID());
    await button(page, 'Créer mon compte').click();
    await expect(page.getByText('Compte utilisé : Lou Nouveau')).toBeVisible();
    expect(calls).not.toContain('redeem');
    await button(page, 'Rejoindre ce tableau').click();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect((await shop.members()).map(({ name }) => name).sort()).toEqual(['Lou Nouveau', 'Nour Propriétaire']);
  });
});

test('refuser, se déconnecter, abandonner la connexion ou laisser passer le délai ne rejoue rien', async ({ browser }) => {
  await runWithProvider(browser, async fixture => {
    const { tab, state, origin } = fixture;
    const shop = await workshop(fixture);
    const token = await shop.token('editor');
    const page = await tab();
    const { calls } = watch(page, token);
    await page.goto(shop.link(token));
    await sso(page).click();
    await button(page, 'Pas maintenant').click();
    await expect(home(page)).toBeVisible();
    expect(page.url()).toBe(`${origin}/`);
    expect(await known(page)).not.toContain(token);
    await chooseAccountCommand(page, 'Se déconnecter');
    await expect(sso(page)).toBeVisible();
    await expect(page.getByText('Identifiez-vous pour accepter l’invitation.')).toHaveCount(0);
    await sso(page).click();
    await expect(home(page)).toBeVisible();

    // Partir chez le fournisseur, l’abandonner et revenir par l’accueil : rien n’est repris.
    await chooseAccountCommand(page, 'Se déconnecter');
    await page.goto(shop.link(token));
    state.hold = true;
    await sso(page).click();
    await expect(page.getByRole('heading', { name: 'Organisation', exact: true })).toBeVisible();
    state.hold = false;
    await page.goto('/');
    await expect(home(page)).toBeVisible();
    expect(await known(page)).not.toContain(token);

    // Coller un second lien pendant l’accord, puis recharger, ne l’accepte pas.
    await chooseAccountCommand(page, 'Se déconnecter');
    await page.goto(shop.link(token));
    await sso(page).click();
    await expect(consent(page)).toBeVisible();
    await page.evaluate(value => { location.hash = `invite=${value}`; }, await shop.token('viewer'));
    await expect(page.getByRole('definition').last()).toHaveText('Lecteur');
    await page.reload();
    await expect(page.getByRole('definition').last()).toHaveText('Lecteur');
    await button(page, 'Pas maintenant').click();
    await expect(home(page)).toBeVisible();

    // Une invitation gardée puis abandonnée : l’arrivée ordinaire suivante l’oublie, comme une invitation trop ancienne.
    const keep = expiresIn => page.evaluate(([key, value, delay]) => sessionStorage.setItem(key,
      JSON.stringify({ invitation: { kind: 'board', token: value }, expiresAt: Date.now() + delay })), [storageKey, token, expiresIn]);
    await keep(60_000);
    await page.goto('/');
    await expect(home(page)).toBeVisible();
    expect(await known(page)).not.toContain(token);
    await keep(-1);
    await page.goto('/?oidc=complete');
    await expect(home(page)).toBeVisible();
    expect(await known(page)).not.toContain(token);

    expect(calls).not.toContain('redeem');
    expect(await shop.members()).toHaveLength(1);
    // Le lien n’a pas servi : dans une session ouverte, il entre directement, comme avant.
    await page.goto(shop.link(token));
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(state.cancel).toBe(false);
  });
});

test('lien périmé, compte étranger à l’espace, session finie et compte remplacé s’expliquent sans rien consommer', async ({ browser }) => {
  await runWithProvider(browser, async fixture => {
    const { tab, state, post } = fixture;
    const shop = await workshop(fixture);
    const page = await tab();
    await page.goto(shop.link('a'.repeat(64)));
    await sso(page).click();
    await expect(page.getByRole('alert')).toHaveText('Cette invitation a expiré ou a déjà été utilisée. Demandez-en une nouvelle à la personne qui vous a invité.');

    const { board } = await post(shop.owner, '/boards', { name: 'Budget confidentiel', organizationId: shop.organization.id }, shop.user.id);
    const { token: reserved } = await post(shop.owner, `/boards/${board.id}/invite`, { role: 'viewer' }, shop.user.id);
    await chooseAccountCommand(page, 'Se déconnecter');
    await page.goto(shop.link(reserved));
    await sso(page).click();
    await expect(page.getByRole('heading', { name: 'Invitation pour un autre compte' })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('ce compte n’en fait pas partie');
    await expect(page.getByText('Budget confidentiel')).toHaveCount(0);
    await button(page, 'Mes tableaux').click();
    await expect(home(page)).toBeVisible();

    const token = await shop.token('viewer');
    await chooseAccountCommand(page, 'Se déconnecter');
    await page.goto(shop.link(token));
    await sso(page).click();
    await expect(consent(page)).toBeVisible();
    // La session finit pendant la lecture de l’invitation.
    await page.context().clearCookies();
    await button(page, 'Rejoindre ce tableau').click();
    await expect(page.getByText('Votre session est terminée. Reconnectez-vous pour continuer.')).toBeVisible();
    await sso(page).click();
    await expect(consent(page)).toBeVisible();
    // Un autre compte s’ouvre dans un second onglet : l’accord donné ici ne vaut pas pour lui.
    await post(page, '/auth/register', { name: 'Autre Personne', email: 'autre@example.test', password: randomUUID() });
    await button(page, 'Rejoindre ce tableau').click();
    await expect(page.getByText('Compte utilisé : Autre Personne')).toBeVisible();
    expect(await shop.members()).toHaveLength(1);
    expect(state.failed).toBe(false);
  });
});

test('connexion d’entreprise manuelle : un compte connu revient à son invitation', async ({ browser }) => {
  await runWithProvider(browser, async fixture => {
    const shop = await workshop(fixture);
    const page = await fixture.tab(), password = randomUUID();
    await fixture.post(page, '/auth/register', { name: 'Camille Essai', email: 'camille@example.test', password });
    await page.goto('/');
    await chooseAccountCommand(page, 'Associer une identité d’organisation');
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Mot de passe actuel').fill(password);
    await dialog.getByRole('button', { name: 'Associer mon identité' }).click();
    await expect(page.getByText('Votre identité d’organisation est associée à ce compte.')).toBeVisible();
    await chooseAccountCommand(page, 'Se déconnecter');
    const token = await shop.token('commenter');
    await page.goto(shop.link(token));
    await sso(page).click();
    await expect(consent(page)).toBeVisible();
    await button(page, 'Rejoindre ce tableau').click();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(await known(page)).not.toContain(token);
  }, { autoLogin: '0' });
});

test('le propriétaire qui ouvre une invitation ne la consomme pas, et le lit', async ({ browser }) => {
  await runWithProvider(browser, async fixture => {
    const shop = await workshop(fixture);
    const [token, space] = [await shop.token('commenter'), await shop.spaceToken()];
    await shop.owner.goto(shop.link(token));
    const notice = shop.owner.getByRole('status').filter({ hasText: 'L’invitation reste valable pour une autre personne.' });
    await expect(notice).toBeVisible();
    await notice.getByRole('button', { name: 'Compris' }).click();
    await expect(notice).toHaveCount(0);
    await shop.owner.goto(shop.spaceLink(space));
    await expect(notice).toBeVisible();
    const page = await fixture.tab();
    await page.goto(shop.link(token));
    await sso(page).click();
    await button(page, 'Rejoindre ce tableau').click();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await page.goto(shop.spaceLink(space));
    await expect(page.getByRole('heading', { name: 'Salons', exact: true })).toBeVisible();
  });
});
