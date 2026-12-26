import { expect, test } from '@playwright/test';
import { register } from './support.mjs';
import { chooseAccountCommand } from './home-support.mjs';

// Page routes provide the synthetic identity service in this scenario.
test.use({ serviceWorkers: 'block' });

test('the optional organization sign-in validates navigation and confirms only a verified binding', async ({ page, baseURL }) => {
  const signIn = page.getByRole('button', { name: 'Se connecter avec mon organisation' });
  const linkedMessage = page.getByText('Votre identité d’organisation est associée à ce compte.', { exact: true });
  const configResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/oidc/config');
  await page.goto('/');
  expect(await (await configResponse).json()).toMatchObject({ enabled: false });
  await expect(signIn).toHaveCount(0);

  let linked = false;
  await page.route('**/api/auth/oidc/config', route => route.fulfill({ json: { enabled: true, linked } }));
  let startRequests = 0;
  await page.route('**/api/auth/oidc/start', route => {
    startRequests++;
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({});
    return route.fulfill({ json: { authorizationUrl: 'http://organisation.example.test/autoriser' } });
  });
  await page.reload();
  await expect(signIn).toBeEnabled();
  await signIn.click();
  await expect(page.getByRole('alert')).toHaveText('L’adresse de connexion est indisponible.');
  await expect(signIn).toBeEnabled();
  expect(startRequests).toBe(1);

  await register(page, 'Rémi Lefèvre');
  await page.goto('/?oidc=linked');
  // La commande est rangée dans le menu du compte.
  const account = page.getByRole('button', { name: 'Mon compte', exact: true });
  const command = name => page.getByRole('menu', { name: 'Mon compte', exact: true }).getByRole('menuitem', { name, exact: true });
  const link = 'Associer une identité d’organisation';
  const verify = 'Vérifier mon identité d’organisation';
  await account.click();
  await expect(command(link)).toBeEnabled();
  await expect(command(verify)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(account).toBeFocused();
  await expect(linkedMessage).toHaveCount(0);
  expect(new URL(page.url()).searchParams.has('oidc')).toBe(false);
  await chooseAccountCommand(page, link);
  const dialog = page.getByRole('dialog', { name: link });
  const password = dialog.getByLabel('Mot de passe actuel', { exact: true });
  await password.fill('mot-de-passe-de-recette');
  await dialog.getByRole('button', { name: 'Annuler' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(account).toBeFocused();
  await chooseAccountCommand(page, link);
  await expect(password).toHaveValue('');

  const provider = 'http://127.0.0.1:4541/oidc-ui/autoriser';
  let authorized = false;
  await page.route(provider, route => {
    authorized = route.request().isNavigationRequest();
    linked = true;
    const destination = new URL('/?oidc=linked', baseURL).href;
    return route.fulfill({ contentType: 'text/html', body: `<!doctype html><meta http-equiv="refresh" content="0; url=${destination}">` });
  });
  let attempts = 0;
  await page.route('**/api/auth/oidc/link', route => {
    attempts++;
    expect(route.request().method()).toBe('POST');
    if (attempts === 1) {
      expect(route.request().postDataJSON()).toEqual({ password: 'faux-secret-synthetique' });
      return route.fulfill({ status: 401, json: { message: 'Mot de passe incorrect.' } });
    }
    expect(route.request().postDataJSON()).toEqual({ password: 'preuve-synthetique' });
    return route.fulfill({ json: { authorizationUrl: provider } });
  });
  const submit = dialog.getByRole('button', { name: 'Associer mon identité' });
  await password.fill('faux-secret-synthetique');
  await submit.click();
  await expect(dialog.getByRole('alert')).toHaveText('Mot de passe incorrect.');
  await expect(password).toHaveValue('');
  await password.fill('preuve-synthetique');
  await submit.click();
  await expect(linkedMessage).toBeVisible();
  await account.click();
  await expect(command(verify)).toBeEnabled();
  await expect(command(link)).toHaveCount(0);
  expect(attempts).toBe(2);
  expect(authorized).toBe(true);
  expect(new URL(page.url()).searchParams.has('oidc')).toBe(false);
});
