import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { expect, test as base } from '@playwright/test';
import { createBoardByApi, registerByApi } from './support.mjs';
import { manageOrganization, openRoomSettings } from './home-support.mjs';

const test = base.extend({
  oidcRedirect: async ({ baseURL }, use) => {
    let authorize;
    const provider = createServer((request, response) => {
      if (!authorize || request.method !== 'GET' || !request.url.startsWith('/authorize?')) {
        response.writeHead(404).end();
        return;
      }
      const result = authorize(request.url, request.headers.referer);
      const destination = new URL('/?oidc=' + result, baseURL);
      response.writeHead(303, { Location: destination.href, 'Cache-Control': 'no-store' }).end();
    });
    try {
      provider.listen(0, '127.0.0.1');
      await once(provider, 'listening');
      await use({ origin: 'http://127.0.0.1:' + provider.address().port, onAuthorize: callback => { authorize = callback; } });
    } finally {
      provider.closeAllConnections();
      await new Promise(resolve => provider.close(resolve));
    }
  },
});

async function fixture(page, context, baseURL, oidcRedirect, kind, { linked = true, interrupted = false, changeAccount = false, boardRecovery = false, signIn = false } = {}) {
  await registerByApi(page, 'Compte invitation synthétique');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const token = randomBytes(32).toString('hex');
  const header = 'x-canevif-account';
  const authority = oidcRedirect.origin + '/authorize';
  const redeemPath = kind === 'organization' ? '/api/organization-invites/redeem' : '/api/invites/redeem';
  const invitationUrl = new URL('/', baseURL);
  invitationUrl.hash = new URLSearchParams({ [kind === 'organization' ? 'organization-invite' : 'invite']: token }).toString();
  const headers = { 'X-Canevif-Account': user.id };
  let target;
  let space;
  if (kind === 'organization') {
    const created = await page.request.post('/api/organizations', { data: { name: 'Organisation privée de recette' } });
    expect(created.status()).toBe(201);
    const { organization } = await created.json();
    target = { organization };
    const child = await page.request.post(`/api/organizations/${organization.id}/spaces`, { headers, data: { name: 'Espace privé de recette' } });
    expect(child.status()).toBe(201);
    ({ space } = await child.json());
  } else target = { board: { id: await createBoardByApi(page, 'Tableau privé de recette') } };

  let activeUser = signIn ? null : user;
  const previews = [];
  let nextReturn;
  let verified = false;
  const attempts = [];
  const identityPosts = [];
  const providerRequests = [];
  const adminReads = new Map();
  oidcRedirect.onAuthorize((url, referer) => {
    providerRequests.push({ url, referer });
    if (url.includes(token) || referer?.includes(token)) return 'leaked-invitation';
    if (nextReturn === 'linked') linked = true;
    if (changeAccount && nextReturn === 'verify') activeUser = { ...user, id: randomUUID(), name: 'Autre compte de recette' };
    return nextReturn;
  });
  await context.route('**/api/**', async route => {
    const incoming = route.request();
    const url = new URL(incoming.url());
    const path = url.pathname;
    if (boardRecovery && !verified && path === `/api/boards/${target.board.id}` && url.searchParams.has('metadata')) {
      return route.fulfill({ status: 403, json: { code: 'organization_sso_required', message: 'Vérifiez votre identité.' } });
    }
    const pin = await incoming.headerValue(header);
    if (path === '/api/auth/me') return route.fulfill({ json: { user: activeUser } });
    if (path === '/api/auth/oidc/config') return route.fulfill({ json: { enabled: true, linked } });
    if (path === '/api/auth/oidc/link' || path === '/api/auth/oidc/verify') {
      expect(pin).toBe(user.id);
      expect(incoming.postData()).not.toContain(token);
      identityPosts.push(path);
      nextReturn = interrupted ? 'error' : path.endsWith('/link') ? 'linked' : 'verify';
      return route.fulfill({ json: { authorizationUrl: `${authority}?state=test-flow` } });
    }
    if (path === '/api/auth/oidc/complete-verification') {
      expect(pin).toBe(user.id);
      expect(incoming.postDataJSON()).toEqual({});
      identityPosts.push(path);
      verified = true;
      return route.fulfill({ json: { user: activeUser } });
    }
    if (path === '/api/auth/login') {
      activeUser = user;
      return route.fulfill({ json: { user } });
    }
    // Comme le vrai serveur : la page restée sur l’ancien compte est refusée, puis se relit. WebKit y revient sans la recharger.
    if (path === redeemPath.replace('redeem', 'preview') && pin !== activeUser.id) {
      return route.fulfill({ status: 403, json: { code: 'invitation_account_changed', message: 'Le compte actif a changé.' } });
    }
    if (path === redeemPath.replace('redeem', 'preview')) {
      expect(incoming.postDataJSON()).toEqual({ token });
      previews.push({ pin, verified });
      return verified
        ? route.fulfill({ json: { invitation: { name: 'Tableau privé de recette', role: 'editor', member: false } } })
        : route.fulfill({ status: 403, json: { code: 'organization_sso_required', message: 'Vérifiez votre identité.' } });
    }
    if (path === redeemPath) {
      expect(incoming.postDataJSON()).toEqual({ token });
      attempts.push({ pin, verified });
      return verified
        ? route.fulfill({ status: 200, json: target })
        : route.fulfill({ status: 403, json: { code: 'organization_sso_required', message: 'Vérifiez votre identité.' } });
    }
    if (kind === 'organization' && incoming.method() === 'GET' && /\/api\/(?:organizations|spaces)(?:\/|$)/u.test(path)) {
      adminReads.set(path, pin);
    }
    return route.continue();
  });
  if (boardRecovery) {
    await page.goto(`/?board=${target.board.id}`);
    await expect(page.getByRole('heading', { name: 'Vérifier l’identité d’organisation' })).toBeVisible();
  } else {
    await page.goto(invitationUrl.href);
    if (signIn) {
      await page.getByLabel('Adresse e-mail').fill('recette@example.test');
      await page.getByLabel('Mot de passe').fill('Mot de passe factice');
      await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    }
    await expect(page.getByRole('heading', { name: 'Vérifier l’identité pour cette invitation' })).toBeVisible();
    expect(new URL(page.url()).hash).toBe(invitationUrl.hash);
    expect(signIn ? previews : attempts).toEqual([{ pin: user.id, verified: false }]);
  }
  const expectPrivateRedirect = () => {
    expect(providerRequests.some(({ url, referer }) => url.includes(token) || referer?.includes(token))).toBe(false);
  };
  const become = next => { activeUser = next; verified = true; };
  return { become, user, target, space, attempts, previews, identityPosts, providerRequests, adminReads, invitationUrl, expectPrivateRedirect };
}

const verificationButton = page => page.getByRole('button', { name: 'Continuer vers mon organisation', exact: true });

test.use({ serviceWorkers: 'block', trace: 'off', screenshot: 'off', video: 'off' });

test('organization invitation resumes after association and proof and pins private administration reads', async ({ page, context, baseURL, oidcRedirect }) => {
  const f = await fixture(page, context, baseURL, oidcRedirect, 'organization', { linked: false });
  await page.getByLabel('Mot de passe actuel').fill('Mot de passe factice');
  await page.getByRole('button', { name: 'Associer mon identité', exact: true }).click();
  await expect(verificationButton(page)).toBeVisible();
  expect(new URL(page.url()).hash).toBe(f.invitationUrl.hash);
  expect(f.attempts).toHaveLength(1);
  await verificationButton(page).click();
  await openRoomSettings(page, f.space.name);
  await page.getByText(`Membres du salon « ${f.space.name} »`, { exact: true }).click();
  // Ce choix n’apparaît qu’une fois les membres du salon et de l’organisation lus.
  await expect(page.getByRole('combobox', { name: 'Membre de l’organisation', exact: true })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  await manageOrganization(page, f.target.organization.id, 'Journal d’audit');
  await expect(page.getByRole('list', { name: 'Actions de l’organisation' })).toBeVisible();

  const org = `/api/organizations/${f.target.organization.id}`;
  for (const path of ['/api/organizations', `${org}/spaces`, `${org}/members`, `${org}/audit`, `/api/spaces/${f.space.id}/members`]) {
    expect(f.adminReads.get(path)).toBe(f.user.id);
  }
  expect(f.attempts).toEqual([{ pin: f.user.id, verified: false }, { pin: f.user.id, verified: true }]);
  expect(f.identityPosts.map(path => path.split('/').pop())).toEqual(['link', 'verify', 'complete-verification']);
  expect(f.providerRequests).toHaveLength(2);
  f.expectPrivateRedirect();
  expect(page.url()).not.toContain(new URLSearchParams(f.invitationUrl.hash.slice(1)).get('organization-invite'));
  expect(await page.evaluate(() => sessionStorage.getItem('canevif-oidc-invitation'))).toBeNull();
});

test('board invitation resumes the same link once with the verified account', async ({ page, context, baseURL, oidcRedirect }) => {
  const f = await fixture(page, context, baseURL, oidcRedirect, 'board');
  await verificationButton(page).click();
  await expect(page.locator('#board-app')).toBeVisible();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  expect(new URL(page.url()).searchParams.get('board')).toBe(f.target.board.id);
  expect(new URL(page.url()).hash).toBe('');
  expect(f.attempts).toEqual([{ pin: f.user.id, verified: false }, { pin: f.user.id, verified: true }]);
  expect(f.providerRequests).toHaveLength(1);
  f.expectPrivateRedirect();
});

test('an invitation opened before signing in still waits for consent after the identity proof', async ({ page, context, baseURL, oidcRedirect }) => {
  const f = await fixture(page, context, baseURL, oidcRedirect, 'board', { signIn: true });
  await verificationButton(page).click();
  await expect(page.getByRole('heading', { name: 'Votre invitation', exact: true })).toBeVisible();
  expect(f.attempts).toEqual([]);
  await page.getByRole('button', { name: 'Rejoindre ce tableau', exact: true }).click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  expect(f.attempts).toEqual([{ pin: f.user.id, verified: true }]);
  f.expectPrivateRedirect();
});

test('a provider rejection keeps the invitation available until cancellation', async ({ page, context, baseURL, oidcRedirect }) => {
  const f = await fixture(page, context, baseURL, oidcRedirect, 'board', { interrupted: true });
  await verificationButton(page).click();
  await expect(page.getByRole('alert')).toHaveText('La vérification n’a pas pu être confirmée. Réessayez depuis cette invitation.');
  await expect(page.getByText('Si cela continue, contactez la personne qui gère Canevif', { exact: false })).toBeVisible();
  f.expectPrivateRedirect();
  expect(new URL(page.url()).hash).toBe(f.invitationUrl.hash);
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  expect(f.attempts).toHaveLength(1);
  expect(await page.evaluate(() => sessionStorage.getItem('canevif-oidc-invitation'))).toBeNull();
});

test('going back to a cancelled invitation with another account asks for consent again', async ({ page, context, baseURL, oidcRedirect }) => {
  const f = await fixture(page, context, baseURL, oidcRedirect, 'board', { interrupted: true });
  await verificationButton(page).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Accueil' })).toBeVisible();
  f.become({ ...f.user, id: randomUUID(), name: 'Autre compte de recette' });
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Votre invitation', exact: true })).toBeVisible();
  await expect(page.getByText('Compte utilisé : Autre compte de recette')).toBeVisible();
  expect(new URL(page.url()).hash).toBe(f.invitationUrl.hash);
  expect(f.attempts).toHaveLength(1);
});

test('a changed account after authorization cannot consume the invitation or finish its proof', async ({ page, context, baseURL, oidcRedirect }) => {
  const f = await fixture(page, context, baseURL, oidcRedirect, 'board', { changeAccount: true });
  await verificationButton(page).click();
  await expect(page.getByText('Rouvrez l’invitation avec le compte utilisé pour la vérification.', { exact: true })).toBeVisible();
  f.expectPrivateRedirect();
  expect(f.attempts).toHaveLength(1);
  expect(f.identityPosts.map(path => path.split('/').pop())).toEqual(['verify']);
  expect(new URL(page.url()).hash).toBe('');
  expect(await page.evaluate(() => sessionStorage.getItem('canevif-oidc-invitation'))).toBeNull();
});

test('a direct board verification resumes the existing board path independently from invitations', async ({ page, context, baseURL, oidcRedirect }) => {
  const f = await fixture(page, context, baseURL, oidcRedirect, 'board', { boardRecovery: true });
  await verificationButton(page).click();
  await expect(page.locator('#board-app')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('board')).toBe(f.target.board.id);
  expect(new URL(page.url()).hash).toBe('');
  expect(f.attempts).toEqual([]);
  expect(f.identityPosts.map(path => path.split('/').pop())).toEqual(['verify', 'complete-verification']);
  expect(await page.evaluate(() => sessionStorage.getItem('canevif-oidc-verification'))).toBeNull();
  f.expectPrivateRedirect();
});
