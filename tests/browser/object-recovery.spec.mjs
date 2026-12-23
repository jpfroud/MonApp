import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openBoardHistory, openBoardSearch, register, share, showObjectProperties } from './support.mjs';

// The page route delays an actual recovery request before forwarding it.
test.use({ serviceWorkers: 'block' });

test('history restores one deleted object on the active board with other content and local undo intact', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const email = await register(reader, 'Diane Caron');
    await register(page, 'Louis Chevalier');
    const memo = { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 190, h: 140, text: 'Note à retrouver' };
    const neighbor = { ...memo, id: randomUUID(), x: 390, text: 'Note voisine' };
    const created = await page.request.post('/api/boards/import', { data: { name: 'Reprise du chantier', objects: [memo, neighbor] } });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    const boardUrl = `/?board=${board.id}`;
    const boardApi = `/api/boards/${board.id}`;
    await page.goto(boardUrl);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await share(page, email, 'viewer');
    await reader.goto(boardUrl);
    await expect(reader.locator('#connection-status')).toContainText('En direct');

    const noteLink = view => view.locator('.outline-list').getByRole('button', { name: /^Note à retrouver/ });
    await openBoardSearch(reader);
    await expect(noteLink(reader)).toBeVisible();
    await openBoardSearch(page);
    await noteLink(page).click();
    const properties = await showObjectProperties(page, 'Étiquettes, liens et actions');
    await properties.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await expect(noteLink(reader)).toHaveCount(0);
    const before = await (await page.request.get(boardApi)).json();
    expect(before.objects.map(object => object.id)).toEqual([neighbor.id]);
    const filter = view => view.getByRole('combobox', { name: 'Afficher l’activité', exact: true });
    await openBoardHistory(reader);
    await expect(reader.getByText('a supprimé un objet', { exact: true })).toBeVisible();
    await expect(filter(reader)).toHaveCount(0);
    await expect(reader.getByRole('button', { name: /^Récupérer l’objet/ })).toHaveCount(0);
    expect((await reader.request.get(`${boardApi}/history?kind=deleted`)).status()).toBe(403);
    await openBoardSearch(reader);

    await openBoardHistory(page);
    await filter(page).selectOption('deleted');
    const recoveryRequests = [];
    await page.route(`**${boardApi}/history/${before.revision}`, async route => {
      const body = route.request().postDataJSON();
      recoveryRequests.push(body.operationId);
      if (recoveryRequests.length !== 1) { await route.continue(); return; }
      const committed = await route.fetch();
      expect(committed.ok()).toBe(true);
      await route.abort('connectionfailed');
    });
    await page.getByRole('button', { name: `Récupérer l’objet de la révision ${before.revision}`, exact: true }).click();
    await expect(page.getByText('Aucune suppression récupérable.')).toBeVisible();
    await openBoardSearch(reader);
    await expect(noteLink(reader)).toBeVisible();
    const restored = await (await page.request.get(boardApi)).json();
    expect(new Set(recoveryRequests).size).toBe(1);
    expect(restored.revision).toBe(before.revision + 1);
    expect(restored.objects).toHaveLength(2);
    expect(restored.objects.find(object => object.id === memo.id)).toMatchObject(memo);
    expect(restored.objects.find(object => object.id === neighbor.id)).toMatchObject(neighbor);
    await filter(page).selectOption('recent');
    await expect(page.getByText('a récupéré un objet', { exact: true })).toBeVisible();
    const activity = revision => page.locator(`.activity-list li[data-revision="${revision}"]`);
    await expect(activity(before.revision).getByText('Récupéré', { exact: true })).toBeVisible();
    await activity(restored.revision).getByRole('button').click();
    await showObjectProperties(page);
    await expect(page.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(memo.text);

    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect(noteLink(reader)).toHaveCount(0);
    await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
    await openBoardSearch(reader);
    await expect(noteLink(reader)).toBeVisible();
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect(noteLink(reader)).toHaveCount(0);
    await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
    await openBoardSearch(reader);
    await expect(noteLink(reader)).toBeVisible();
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await openBoardSearch(reader);
    await expect(noteLink(reader)).toBeVisible();
  } finally { await context.close(); }
});
