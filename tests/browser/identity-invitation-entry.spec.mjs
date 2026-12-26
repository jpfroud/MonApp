import { expect, test } from '@playwright/test';
import { createBoardByApi, registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const signIn = page => page.getByRole('button', { name: 'Se connecter avec mon organisation', exact: true });
const reminder = 'Après la connexion, vous reviendrez à cette invitation pour la confirmer.';
const provider = 'http://127.0.0.1:4541/identity-invitation';

async function configureIdentity(page, autoLogin = true) {
  let starts = 0;
  await page.route('**/api/auth/oidc/config', route => route.fulfill({
    json: { enabled: true, linked: false, ...(autoLogin && { autoLogin }) },
  }));
  await page.route('**/api/auth/oidc/start', route => {
    starts++;
    expect(route.request().method()).toBe('POST');
    expect(route.request().postData()).toBe('{}');
    return route.fulfill({ json: { authorizationUrl: provider } });
  });
  await page.route(`${provider}**`, route => route.fulfill({ contentType: 'text/html', body: '<h1>Organisation</h1>' }));
  return () => starts;
}

for (const kind of ['invite', 'organization-invite']) {
  test(`member invitation ${kind} waits for a manual SSO and keeps only its own address when the person comes back`, async ({ page }) => {
    const starts = await configureIdentity(page, kind === 'invite');
    const synthetic = 'a'.repeat(64);
    await page.goto(`/#${kind}=${synthetic}`);
    await expect(signIn(page)).toBeEnabled();
    await expect(page.getByText(reminder, { exact: true })).toBeVisible();
    await expect(signIn(page)).toHaveAccessibleDescription(reminder);
    expect(starts()).toBe(0);
    await page.getByRole('button', { name: 'Créer un compte', exact: true }).click();
    await expect(page.getByText(reminder)).toHaveCount(0);
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();

    const external = page.waitForRequest(request => request.url().startsWith(provider));
    await signIn(page).click();
    await expect(page.getByRole('heading', { name: 'Organisation' })).toBeVisible();
    expect(page.url() === provider).toBe(true);
    expect((await (await external).headerValue('referer')) === null).toBe(true);
    await page.goBack();
    await expect(signIn(page)).toBeEnabled();
    const retained = await page.evaluate(value => [sessionStorage, localStorage, history.state]
      .some(storage => JSON.stringify(storage)?.includes(value)), synthetic);
    expect(retained).toBe(false);
    expect(starts()).toBe(1);
  });
}

test('returning from automatic SSO and reloading keep manual login available', async ({ page }) => {
  const starts = await configureIdentity(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Organisation' })).toBeVisible();
  await page.goBack();
  await expect(signIn(page)).toBeEnabled();
  await expect(page.getByText(reminder)).toHaveCount(0);
  await page.reload();
  await expect(signIn(page)).toBeEnabled();
  expect(starts()).toBe(1);
});

test('logging out of a board keeps manual login after a reload and history traversal', async ({ page }) => {
  const starts = await configureIdentity(page);
  await registerByApi(page, 'Canevif atelier');
  const id = await createBoardByApi(page, 'Atelier de navigation');
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByRole('button', { name: 'Mon compte', exact: true }).click();
  await page.getByRole('menu', { name: 'Mon compte', exact: true }).getByRole('menuitem', { name: 'Se déconnecter', exact: true }).click();
  await expect(signIn(page)).toBeEnabled();
  expect(new URL(page.url()).search).toBe('');
  await page.reload();
  await expect(signIn(page)).toBeEnabled();
  await page.goBack();
  await expect(signIn(page)).toBeEnabled();
  await page.goForward();
  await expect(signIn(page)).toBeEnabled();
  expect(starts()).toBe(0);
});
