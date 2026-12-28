import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openAtStartView, openFacilitation, registerByApi } from './support.mjs';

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
    await page.getByRole('button', { name: 'Lancer le mode privé', exact: true }).click();
    await expect(field).toHaveCount(0);
    await openPresence(page, 'Alexis Moreau');
    await expect(control(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(presence(page)).toHaveCount(0);
    await expect(remote).toHaveCount(0);
    await page.getByRole('button', { name: 'Tout révéler', exact: true }).click();
    await page.getByRole('button', { name: 'Révéler', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toHaveCount(0);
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

test('la bulle d’un curseur passé derrière la barre d’outils se lit à côté d’elle', async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await registerByApi(page, 'Anne');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Bulles', objects: [] } })).json();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const other = await context.newPage();
    await grantByApi(page, board.id, await registerByApi(other, 'Bruno'), 'editor');
    await openAtStartView(page, board.id);
    await openAtStartView(other, board.id, undefined, page);
    await other.mouse.move(90, 840);
    await other.mouse.move(12, 850, { steps: 3 });
    await other.getByTestId('board-canvas').press(',');
    await other.keyboard.type('Bonjour');
    const bubble = page.locator('.cursor-chat-bubble').filter({ hasText: 'Bonjour' });
    await expect(bubble).toBeVisible();
    const bar = await page.locator('.board-toolbar').boundingBox();
    await expect.poll(async () => (await bubble.boundingBox()).x).toBeGreaterThanOrEqual(bar.x + bar.width);
  } finally { await context.close(); }
});
