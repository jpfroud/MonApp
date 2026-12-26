import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, registerByApi } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const actions = (page, name) => button(page, `Actions de « ${name} »`);
const menu = (page, name) => page.getByRole('menu', { name: `Actions de « ${name} »`, exact: true });
const item = (menu, name) => menu.getByRole('menuitem', { name, exact: true });

for (const width of [390, 1280]) {
  test(`library card actions at ${width}px preserve the favorite and copy only the private board URL`, async ({ page, browser, baseURL }) => {
    const memberContext = await browser.newContext({ baseURL });
    try {
      const member = await memberContext.newPage();
      const email = await registerByApi(member, 'Camille Lecture');
      await registerByApi(page, 'Noa Portfolio');
      const { user } = await (await page.request.get('/api/auth/me')).json();
      const name = 'Tableau de portfolio';
      const boardId = await createBoardByApi(page, name);
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', {
          value: { async writeText(value) {
            if (window.libraryClipboardBlocked) throw new DOMException('Accès refusé', 'NotAllowedError');
            window.libraryClipboardValue = value;
          } },
        });
      });

      await page.goto('/');
      const favorite = button(page, `Favori « ${name} »`);
      await favorite.click();
      await expect(favorite).toHaveAttribute('aria-pressed', 'true');
      const trigger = actions(page, name);
      await trigger.press('Enter');
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
      const popup = menu(page, name);
      const copy = item(popup, 'Copier le lien du tableau');
      await expect(item(popup, 'Ouvrir dans un onglet')).toBeFocused();
      await expect(popup.getByRole('menuitem')).toHaveText(['Ouvrir dans un onglet', 'Retirer des favoris', 'Partager', 'Copier le lien du tableau',
        'Informations', 'Renommer', 'Dupliquer', 'Archiver']);
      const [menuBox, triggerBox, favoriteBox] = await Promise.all([popup.boundingBox(), trigger.boundingBox(), favorite.boundingBox()]);
      expect(menuBox && triggerBox && favoriteBox).toBeTruthy();
      expect(menuBox.x).toBeGreaterThanOrEqual(0);
      expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(width);
      expect(favoriteBox.y + favoriteBox.height).toBeLessThanOrEqual(triggerBox.y);
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');

      await trigger.press('Enter');
      await copy.press('Enter');
      await expect(page.getByRole('status').filter({ hasText: 'Lien copié.' })).toBeVisible();
      const url = await page.evaluate(() => window.libraryClipboardValue);
      expect(url).toBe(new URL(`/?board=${boardId}`, baseURL).href);
      await member.goto(url);
      await expect(member.getByRole('alert')).toContainText('Tableau introuvable');

      await page.evaluate(() => { window.libraryClipboardBlocked = true; });
      await trigger.press('Enter');
      await copy.press('Enter');
      const fallback = page.getByRole('dialog', { name: 'Lien du tableau', exact: true });
      const address = fallback.getByRole('textbox', { name: 'Adresse du tableau', exact: true });
      await expect(address).toHaveValue(url);
      await expect(address).toBeFocused();
      await expect(fallback.getByText('« Partager » indique qui peut entrer avec ce lien.', { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();

      await trigger.press('Enter');
      await page.keyboard.press('r');
      await expect(item(popup, 'Retirer des favoris')).toBeFocused();
      await page.keyboard.press('r');
      await expect(item(popup, 'Renommer')).toBeFocused();
      await page.keyboard.press('Enter');
      const rename = page.getByRole('dialog', { name: 'Renommer le tableau', exact: true });
      const input = rename.getByRole('textbox', { name: 'Nom du tableau', exact: true });
      await expect(input).toBeFocused();
      const updatedName = 'Tableau de portfolio renommé';
      await input.fill(updatedName);
      const readback = page.waitForRequest(request => request.method() === 'GET'
        && new URL(request.url()).pathname === `/api/boards/${boardId}` && new URL(request.url()).search === '?metadata=1');
      const mutation = page.waitForRequest(request => request.method() === 'PATCH' && new URL(request.url()).pathname === `/api/boards/${boardId}`);
      await button(rename, 'Enregistrer').click();
      expect((await readback).headers()['x-canevif-account']).toBe(user.id);
      expect((await mutation).headers()['x-canevif-account']).toBe(user.id);
      await expect(rename).toHaveCount(0);
      await expect(actions(page, updatedName)).toBeFocused();
      await expect(button(page, `Favori « ${updatedName} »`)).toHaveAttribute('aria-pressed', 'true');
      await expect(page).toHaveURL(new URL('/', baseURL).href);

      await grantByApi(page, boardId, email, 'viewer');
      await member.goto('/');
      await actions(member, updatedName).press('Enter');
      await expect(menu(member, updatedName).getByRole('menuitem')).toHaveText(['Ouvrir dans un onglet', 'Ajouter aux favoris', 'Partager',
        'Copier le lien du tableau', 'Informations', 'Quitter le tableau']);
      const revoke = await page.request.delete(`/api/boards/${boardId}/share?email=${encodeURIComponent(email)}`,
        { headers: { 'X-Canevif-Account': user.id } });
      expect(revoke.status()).toBe(200);
      await member.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(menu(member, updatedName)).toHaveCount(0);
      await expect(actions(member, updatedName)).toHaveCount(0);
      await page.reload();
      await expect(actions(page, updatedName)).toBeVisible();
    } finally { await memberContext.close(); }
  });
}

test('a rename dialog opened before a change of ownership cannot apply the old owner action', async ({ page, browser, baseURL }) => {
  const recipientContext = await browser.newContext({ baseURL });
  try {
    const recipient = await recipientContext.newPage();
    const email = await registerByApi(recipient, 'Camille Titulaire');
    const { user } = await (await recipient.request.get('/api/auth/me')).json();
    await registerByApi(page, 'Sacha Édition');
    const name = 'Tableau transféré';
    const boardId = await createBoardByApi(page, name);
    await grantByApi(page, boardId, email, 'editor');
    await page.goto('/');
    await actions(page, name).press('Enter');
    await item(menu(page, name), 'Renommer').press('Enter');
    const rename = page.getByRole('dialog', { name: 'Renommer le tableau', exact: true });
    await rename.getByRole('textbox', { name: 'Nom du tableau', exact: true }).fill('Nom à refuser');

    const writes = [];
    page.on('request', request => {
      if (request.method() === 'PATCH' && new URL(request.url()).pathname === `/api/boards/${boardId}`) writes.push(request);
    });
    const transfer = await page.request.post(`/api/boards/${boardId}/ownership`, { data: { userId: user.id } });
    expect(transfer.status()).toBe(200);
    await button(rename, 'Enregistrer').click();
    await expect(rename.getByRole('alert')).toContainText('Les droits ou le salon de ce tableau ont changé.');
    expect(writes).toEqual([]);
    await button(rename, 'Annuler').click();
    await expect(actions(page, name)).toBeFocused();
    const response = await recipient.request.get(`/api/boards/${boardId}?metadata=1`);
    expect(response.status()).toBe(200);
    expect((await response.json()).board).toMatchObject({ name, role: 'owner' });
  } finally { await recipientContext.close(); }
});
