import { expect, test } from '@playwright/test';
import { acknowledgePrivateMode, createBoardByApi, openAtStartView, registerByApi } from './support.mjs';

// Sous WebKit, `route` ne voit pas les demandes d’une page suivie par le service worker.
test.use({ serviceWorkers: 'block' });

for (const older of [false, true]) {
  test(older ? 'un serveur plus ancien reçoit toujours les notes une par une' : 'cent post-it privés collés d’un coup partent en quelques envois', async ({ page }) => {
    const count = older ? 5 : 100;
    await registerByApi(page, 'Camille');
    await acknowledgePrivateMode(page.context());
    const id = await createBoardByApi(page, 'Série privée');
    const path = `/api/boards/${id}/private-workshop`;
    const sent = [];
    await page.route(url => url.pathname === path, async route => {
      const action = route.request().postDataJSON()?.action;
      if (action?.startsWith('save-note')) sent.push(action);
      if (!older) return route.continue();
      const response = await route.fetch();
      const { batch, ...state } = await response.json();
      return route.fulfill({ response, json: state });
    });
    await openAtStartView(page, id);
    expect((await page.request.post(path, { data: { action: 'start', anonymous: false, allowOthersToClose: false } })).status()).toBe(200);
    await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Plus d’outils', exact: true }).click();
    await page.getByRole('button', { name: /^Post-it en série/u }).click();
    const dialog = page.getByRole('dialog', { name: 'Ajouter des post-it en série', exact: true });
    await dialog.getByRole('textbox', { name: 'Une idée par ligne', exact: true }).fill(Array.from({ length: count }, (_, index) => `Idée ${index}`).join('\n'));
    await dialog.getByRole('button', { name: 'Créer les post-it', exact: true }).click();
    const read = async () => (await (await page.request.get(path)).json()).notes.length;
    await expect.poll(read, { timeout: older ? 7500 : 4000 }).toBe(count);
    if (older) expect(sent).toEqual(Array(count).fill('save-note'));
    else expect(sent.length).toBeLessThanOrEqual(5);
  });
}
