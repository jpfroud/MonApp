import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';
import { chooseOrganization, manageOrganization, openAdminSection, showHome } from './home-support.mjs';

test.use({ serviceWorkers: 'block', trace: 'off', screenshot: 'off', video: 'off' });

test('the owner requests an organization-specific SSO preflight and ignores a late report after switching', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Mina Laurent');
  const { user: owner } = await (await page.request.get('/api/auth/me')).json();
  async function createOrganization(name) {
    const response = await page.request.post('/api/organizations', { data: { name } });
    expect(response.status()).toBe(201);
    return (await response.json()).organization.id;
  }
  const first = await createOrganization('Atelier SSO Nord');
  const second = await createOrganization('Atelier SSO Sud');
  const path = id => `/api/organizations/${id}/sso/preflight`;
  const recorded = [];
  page.on('request', request => {
    const pathname = new URL(request.url()).pathname;
    if ([path(first), path(second)].includes(pathname)) recorded.push([pathname, request.method(), request.headers()['x-canevif-account']]);
  });

  const memberContext = await browser.newContext({ baseURL });
  const release = Promise.withResolvers();
  try {
    const member = await memberContext.newPage();
    await registerByApi(member, 'Salim Benali');
    const invite = await page.request.post(`/api/organizations/${first}/invites`, { data: {} });
    expect(invite.status()).toBe(201);
    const { token } = await invite.json();
    const joined = await member.request.post('/api/organization-invites/redeem', { data: { token } });
    expect(joined.status()).toBe(200);
    expect((await joined.json()).organization.role).toBe('member');

    await page.goto('/');
    const check = page.getByRole('button', { name: 'Vérifier la préparation SSO', exact: true });
    const report = page.getByRole('region', { name: 'Bilan de préparation SSO', exact: true });
    const fact = label => report.locator('dl > div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd');
    async function requestReport(id) {
      const [response] = await Promise.all([
        page.waitForResponse(response => new URL(response.url()).pathname === path(id)),
        check.click(),
      ]);
      expect(response.status()).toBe(200);
      return response.json();
    }

    await manageOrganization(page, first, 'Groupes et connexion');
    await expect(check).toBeVisible();
    await expect(report).toHaveCount(0);
    expect(recorded).toEqual([]);
    const firstReport = await requestReport(first);
    await expect(fact('Fournisseur SSO')).toHaveText('Configuration requise');
    await expect(fact('Installation')).toHaveText('Préparation uniquement');
    await expect(fact('Membres actifs')).toHaveText('2');
    await expect(fact('Membres avec identité liée')).toHaveText('0');

    const intercepted = Promise.withResolvers();
    const delivered = Promise.withResolvers();
    await page.route(url => url.pathname === path(first), async route => {
      intercepted.resolve();
      try {
        await release.promise;
        await route.fulfill({ json: firstReport }).catch(() => {});
      } finally {
        delivered.resolve();
      }
    }, { times: 1 });
    await Promise.all([intercepted.promise, check.click()]);
    await expect(check).toBeDisabled();
    // L’adresse de l’autre espace remplace la page sans repasser par l’accueil.
    await page.evaluate(id => { location.hash = `administration=${id}`; }, second);
    await expect(page.getByRole('list', { name: 'Chiffres de l’espace', exact: true })).toBeVisible();
    await openAdminSection(page, 'Groupes et connexion');
    await expect(report).toHaveCount(0);
    expect(recorded).toEqual([[path(first), 'GET', owner.id], [path(first), 'GET', owner.id]]);
    await requestReport(second);

    release.resolve();
    await delivered.promise;
    await member.goto('/');
    await chooseOrganization(member, first);
    await showHome(member, 'Salons');
    await expect(member.getByText('Préparer la connexion SSO', { exact: true })).toHaveCount(0);
    await expect(fact('Membres actifs')).toHaveText('1');
    expect(recorded).toEqual([[path(first), 'GET', owner.id], [path(first), 'GET', owner.id], [path(second), 'GET', owner.id]]);
  } finally {
    release.resolve();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await memberContext.close();
  }
});
