import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openFacilitation, registerByApi } from './support.mjs';

test('cursor chat reaches readers and keeps drafts outside the board and private workshop', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [email] = await Promise.all([registerByApi(reader, 'Emma Tissot'), registerByApi(page, 'Alexis Moreau')]);
    const id = await createBoardByApi(page, 'Revue du jalon');
    const path = `/api/boards/${id}`;
    await grantByApi(page, id, email, 'viewer');
    await Promise.all([page.goto(`/?board=${id}`), reader.goto(`/?board=${id}`)]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    const presence = view => view.getByRole('menu', { name: 'Vos options de présence', exact: true });
    const control = view => presence(view).getByRole('menuitem', { name: 'Chat du curseur', exact: true });
    const openPresence = async (view, name) => {
      if (!await presence(view).isVisible()) await view.getByRole('button', { name: `${name} (vous)`, exact: true }).click();
      await expect(presence(view)).toBeVisible();
    };
    const field = page.getByRole('textbox', { name: 'Message temporaire', exact: true });
    const hostCanvas = page.getByTestId('board-canvas');
    const remote = reader.getByRole('group', { name: 'Messages des curseurs' });
    const saved = async () => (await (await page.request.get(path)).json());
    const initial = await saved();
    await openPresence(reader, 'Emma Tissot');
    await expect(control(reader)).toHaveCount(0);
    await reader.keyboard.press('Escape');
    await expect(presence(reader)).toHaveCount(0);
    await openPresence(page, 'Alexis Moreau');
    await control(page).click();
    await expect(field).toBeFocused();
    await field.fill('Balise violette temporaire');
    const bubble = remote.getByRole('button', { name: /Alexis Moreau.*Balise violette temporaire/ });
    await expect(bubble).toBeVisible();
    await bubble.click();
    await field.press('Enter');
    await expect(field).toHaveValue('');
    await expect(bubble).toHaveCount(0);
    await expect(field).toBeFocused();

    const rapid = 'Publication sans attendre';
    const sawRapid = reader.waitForFunction(text => Array.from(document.querySelectorAll('.cursor-chat-bubble span')).some(node => node.textContent === text), rapid);
    await field.evaluate((input, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, value);
      input.dispatchEvent(new InputEvent('input', { bubbles: true, data: value }));
      input.form.requestSubmit();
    }, rapid);
    await sawRapid;
    await expect(field).toHaveValue('');

    await field.fill('Point de suivi immédiat');
    await expect(remote.getByText('Point de suivi immédiat', { exact: true })).toBeVisible();
    await field.press('Escape');
    await expect(field).toHaveCount(0);
    await expect(hostCanvas).toBeFocused();
    await expect(remote).toHaveCount(0);

    await hostCanvas.press(',');
    await expect(field).toBeFocused();
    await field.fill('Ce message précède le tour privé');
    await expect(remote.getByText('Ce message précède le tour privé', { exact: true })).toBeVisible();
    await openFacilitation(page, 'Mode privé');
    await page.getByRole('button', { name: 'Ouvrir le tour privé', exact: true }).click();
    await expect(field).toHaveCount(0);
    await openPresence(page, 'Alexis Moreau');
    await expect(control(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(presence(page)).toHaveCount(0);
    await expect(remote).toHaveCount(0);
    await page.getByRole('button', { name: 'Clore le tour', exact: true }).click();
    await page.getByRole('button', { name: 'Confirmer la publication', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Ouvrir le tour privé', exact: true })).toBeVisible();
    await openPresence(page, 'Alexis Moreau');
    await control(page).click();
    await expect(field).toHaveValue('');
    await field.fill('Dernière indication éphémère');
    await expect(remote.getByText('Dernière indication éphémère', { exact: true })).toBeVisible();
    await expect(remote).toHaveCount(0, { timeout: 12_000 });
    await expect(field).toHaveCount(0);
    await expect(hostCanvas).toBeFocused();
    const after = await saved();
    expect(after.revision).toBe(initial.revision);
    expect(after.objects).toEqual(initial.objects);
    const search = await page.request.post('/api/search', { data: { query: 'balise violette temporaire' } });
    expect(await search.json()).toEqual({ results: [] });
  } finally { await context.close(); }
});
