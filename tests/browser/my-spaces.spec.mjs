import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { manageOrganization, openAdminSection, openSpaceMenu, spaceButton } from './home-support.mjs';
import { registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { name, exact: true, level: 1 });

test('my spaces lists what I belong to, with numbers only where I administer', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const other = await (await browser.newContext({ baseURL })).newPage();
  try {
    await Promise.all([registerByApi(page, 'Camille Martin'), registerByApi(other, 'Malo Lefèvre')]);
    const create = async (person, name) => (await (await person.request.post('/api/organizations', { data: { name } })).json()).organization;
    const [studio, atelier] = [await create(page, 'Studio Horizon'), await create(page, 'Atelier Rive')];
    const guest = await create(other, 'Collectif Sud');
    await create(other, 'Espace secret');
    const { token } = await (await other.request.post(`/api/organizations/${guest.id}/invites`, { data: {} })).json();
    expect((await page.request.post('/api/organization-invites/redeem', { data: { token } })).status()).toBe(200);
    const read = [];
    page.on('request', request => { if (request.url().endsWith('/overview')) read.push(new URL(request.url()).pathname); });
    // Preuve d’identité absente dans un espace : les autres gardent leurs nombres.
    await page.route(`**/api/organizations/${atelier.id}/overview`, route => route.fulfill({ status: 403,
      json: { code: 'organization_sso_required', message: 'Vérifiez votre identité.' } }));

    await page.goto('/');
    await (await openSpaceMenu(page)).getByRole('menuitem', { name: 'Voir mes espaces', exact: true }).click();
    await expect(heading(page, 'Mes espaces')).toBeVisible();
    const rows = page.getByRole('list', { name: 'Mes espaces', exact: true }).getByRole('listitem');
    const row = name => rows.filter({ hasText: name });
    await expect(rows).toHaveCount(3);
    await expect(row('Studio Horizon')).toContainText('Propriétaire · 1 membre · 0 tableau');
    await expect(row('Atelier Rive')).toContainText('Vérifiez votre identité pour voir ses nombres');
    await expect(row('Collectif Sud').getByRole('paragraph')).toHaveText('Membre');
    await expect(page.locator('body')).not.toContainText('Espace secret');
    expect(read.some(path => path.includes(guest.id)), 'aucun nombre n’est demandé pour un espace que l’on n’administre pas').toBe(false);
    expect((await page.request.get(`/api/organizations/${guest.id}/overview`)).status()).toBe(403);
    await expect(button(row('Collectif Sud'), 'Gérer Collectif Sud')).toHaveCount(0);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const { violations } = await new AxeBuilder({ page }).include('main').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(violations.map(({ id }) => id)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/spaces-${width}.png` });
    }
    await page.setViewportSize({ width: 1440, height: 844 });
    await page.reload();
    await expect(heading(page, 'Mes espaces')).toBeVisible();
    await button(row('Collectif Sud'), 'Quitter Collectif Sud').click();
    await expect(page.getByRole('dialog', { name: 'Quitter « Collectif Sud » ?', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button(row('Collectif Sud'), 'Quitter Collectif Sud')).toBeFocused();
    await button(row('Studio Horizon'), 'Gérer Studio Horizon').click();
    await expect(heading(page, 'Vue d’ensemble')).toBeVisible();
  } finally { await other.context().close(); }
});

test('the administration changes space from its name and keeps its section', async ({ page, browser, baseURL }) => {
  const other = await (await browser.newContext({ baseURL })).newPage();
  try {
    await Promise.all([registerByApi(page, 'Camille Martin'), registerByApi(other, 'Malo Lefèvre')]);
    const create = async (person, name) => (await (await person.request.post('/api/organizations', { data: { name } })).json()).organization;
    const [studio, atelier] = [await create(page, 'Studio Horizon'), await create(page, 'Atelier Rive')];
    const guest = await create(other, 'Collectif Sud');
    const { token } = await (await other.request.post(`/api/organizations/${guest.id}/invites`, { data: {} })).json();
    await page.request.post('/api/organization-invites/redeem', { data: { token } });
    await page.goto('/');
    await manageOrganization(page, studio.id);
    await openAdminSection(page, 'Membres');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/admin-menu.png` });
    // Sans repasser par l’accueil, contrairement à `openSpaceMenu`.
    const menu = page.getByRole('menu', { name: 'Espace de travail', exact: true });
    const choose = async (from, to) => {
      await spaceButton(page, from).click();
      await expect(menu.getByRole('menuitem', { name: /^Gérer /u })).toHaveCount(0);
      await menu.getByRole('menuitemradio', { name: to, exact: true }).click();
    };
    await choose('Studio Horizon', 'Atelier Rive');
    await expect(spaceButton(page, 'Atelier Rive')).toBeVisible();
    await expect(heading(page, 'Membres')).toBeVisible();
    expect(Object.fromEntries(new URLSearchParams(new URL(page.url()).hash.slice(1)))).toEqual({ administration: atelier.id, rubrique: 'membres' });
    await page.goBack();
    await expect(spaceButton(page, 'Studio Horizon')).toBeVisible();
    await expect(heading(page, 'Membres')).toBeVisible();
    // Un espace dont on est simple membre s’ouvre sur ses salons, sans passer par un refus.
    await choose('Studio Horizon', 'Collectif Sud');
    await expect(heading(page, 'Salons')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(new URL(page.url()).hash).toBe('');
  } finally { await other.context().close(); }
});
