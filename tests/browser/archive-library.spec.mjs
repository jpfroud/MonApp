import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { register, share, showBoardOptionsGroup } from './support.mjs';

test('the owner recovers the original archived board privately from the library', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const email = await register(reader, 'Élise Gautier');
    await register(page, 'Noah Brun');
    const name = 'Travaux du canal';
    const note = { id: randomUUID(), type: 'sticky', x: 20, y: 40, w: 210, h: 130, text: 'Décision à conserver' };
    const imported = await page.request.post('/api/boards/import', { data: { name, objects: [note] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await share(page, email, 'viewer');
    await reader.goto(`/?board=${board.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');

    await page.getByRole('button', { name: 'Options du tableau', exact: true }).click();
    await showBoardOptionsGroup(page, 'Gérer le tableau');
    await page.getByRole('button', { name: 'Archiver', exact: true }).click();
    const confirmation = page.getByRole('dialog', { name: 'Archiver le tableau' });
    await confirmation.getByRole('button', { name: 'Confirmer l’archivage' }).click();
    await expect(page.getByRole('heading', { name: 'Mes tableaux' })).toBeVisible();
    await expect(reader.getByRole('alert')).toContainText('Vous n’avez plus accès à ce tableau.');
    await expect(page.locator('.board-grid').getByRole('button', { name: /^Travaux du canal/ })).toHaveCount(0);

    await page.getByRole('button', { name: 'Tableaux archivés', exact: true }).click();
    const archive = page.getByRole('dialog', { name: 'Tableaux archivés' });
    const restore = archive.getByRole('button', { name: `Sélectionner ${name} pour restauration` });
    await restore.click();
    await archive.getByRole('button', { name: 'Annuler' }).click();
    await expect(restore).toBeFocused();
    await restore.click();
    await archive.getByRole('button', { name: 'Restaurer en privé' }).click();
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(new URL(page.url()).searchParams.get('board')).toBe(board.id);
    const snapshot = await (await page.request.get(path)).json();
    expect(snapshot.objects).toEqual([note]);
    expect(snapshot.members.map(member => member.role)).toEqual(['owner']);
    expect((await reader.request.get(path)).status()).toBe(404);
    const listing = await (await page.request.get('/api/boards/archived')).json();
    expect(listing.boards).toEqual([]);
  } finally { await context.close(); }
});
