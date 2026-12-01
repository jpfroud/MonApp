import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { registerByApi } from './support.mjs';

test.use({ serviceWorkers: 'block' });

async function createOrganization(page, name) {
  const response = await page.request.post('/api/organizations', { data: { name } });
  expect(response.status()).toBe(201);
  return (await response.json()).organization;
}

test('an owner opens the directory catalog for the selected organization', async ({ page, browser, baseURL }) => {
  const memberContext = await browser.newContext({ baseURL });
  const emptyCatalog = Promise.withResolvers();
  try {
    const member = await memberContext.newPage();
    await Promise.all([registerByApi(page, 'Salomé Responsable'), registerByApi(member, 'Jo Membre')]);
    const session = await page.request.get('/api/auth/me');
    expect(session.ok()).toBe(true);
    const { user } = await session.json();
    const first = await createOrganization(page, 'Atelier Verre');
    const second = await createOrganization(page, 'Maison Cobalt');
    const invitation = await page.request.post(`/api/organizations/${first.id}/invites`, { data: {} });
    expect(invitation.status()).toBe(201);
    const { token } = await invitation.json();
    const joined = await member.request.post('/api/organization-invites/redeem', { data: { token } });
    expect(joined.ok()).toBe(true);

    const firstPath = `/api/organizations/${first.id}/directory-groups`;
    const secondPath = `/api/organizations/${second.id}/directory-groups`;
    const group = { id: randomUUID(), displayName: 'Équipe Cartographie', memberCount: 3, lastModified: '2026-11-17T12:00:00.000Z' };
    const calls = [];
    await page.route(url => url.pathname === firstPath || url.pathname === secondPath, async route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      calls.push({ path, method: request.method(), account: request.headers()['x-monapp-account'] });
      if (path === secondPath) {
        await emptyCatalog.promise;
        return route.fulfill({ json: { groups: [] } });
      }
      if (calls.length === 1) return route.fulfill({ status: 503, json: {} });
      return route.fulfill({ json: { groups: [group] } });
    });

    await page.goto('/');
    const organizations = page.getByRole('combobox', { name: 'Organisation', exact: true });
    const opener = page.locator('details > summary').filter({ hasText: /^Groupes d’annuaire$/u });
    const catalog = page.getByRole('region', { name: 'Groupes d’annuaire', exact: true });
    await organizations.selectOption(first.id);
    await expect(opener).toBeVisible();
    await expect(catalog).toHaveCount(0);
    expect(calls).toEqual([]);
    await opener.click();
    await expect(catalog.getByRole('alert')).toHaveText('Le catalogue des groupes est indisponible.');
    await catalog.getByRole('button', { name: 'Réessayer', exact: true }).click();
    const groups = catalog.getByRole('list', { name: 'Groupes d’annuaire', exact: true });
    const item = groups.getByRole('listitem');
    await expect(item).toHaveCount(1);
    await expect(item).toContainText(group.displayName);
    await expect(item).toContainText('3 membres');
    await expect(item.locator('time')).toHaveAttribute('datetime', group.lastModified);
    await expect(item).not.toContainText(group.id);

    await organizations.selectOption(second.id);
    await expect(catalog).toHaveCount(0);
    await opener.click();
    await expect(catalog.getByRole('status')).toHaveText('Chargement des groupes…');
    await expect(catalog.getByText(group.displayName, { exact: true })).toHaveCount(0);
    emptyCatalog.resolve();
    await expect(catalog.getByRole('status')).toHaveText('Aucun groupe d’annuaire.');
    await expect(groups).toHaveCount(0);
    expect(calls).toEqual([
      { path: firstPath, method: 'GET', account: user.id },
      { path: firstPath, method: 'GET', account: user.id },
      { path: secondPath, method: 'GET', account: user.id },
    ]);

    await member.goto('/');
    await member.getByRole('combobox', { name: 'Organisation', exact: true }).selectOption(first.id);
    await expect(member.getByRole('heading', { name: 'Espaces privés', exact: true })).toBeVisible();
    await expect(member.getByText('Groupes d’annuaire', { exact: true })).toHaveCount(0);
  } finally {
    emptyCatalog.resolve();
    await memberContext.close();
  }
});
