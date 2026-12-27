// Des cellules écrites pendant une coupure, puis la page fermée : si une autre personne a changé le tableau entre-temps, leur texte revient à copier.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi, slowReceipts, writeAs } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });
const text = rows => `canevif/table\n${JSON.stringify(rows)}`;

test('les cellules écrites hors ligne avant de recharger la page ne se perdent pas', async ({ page, browser, baseURL }) => {
  const live = await slowReceipts(page);
  await registerByApi(page, 'Nina Cellules');
  const rows = [['Nom', 'État'], ['Accueil', ''], ['Paiement', '']];
  const table = { id: randomUUID(), type: 'table', x: -240, y: -90, w: 480, h: 180, text: text(rows) };
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Cellules', objects: [table] } })).json();
  const context = await browser.newContext({ baseURL });
  try {
    const lou = await context.newPage();
    await grantByApi(page, board.id, await registerByApi(lou, 'Lou Autre'), 'editor');
    await openAtStartView(page, board.id);
    await lou.goto('/');
    const box = await page.getByTestId('board-canvas').boundingBox();
    const cell = (row, column) => [box.x + box.width / 2 - 240 + 240 * column + 60, box.y + box.height / 2 - 90 + 60 * row + 30];
    await live.down();
    await page.mouse.dblclick(...cell(1, 1));
    await page.keyboard.type('En cours');
    await page.keyboard.press('Tab');
    await page.mouse.dblclick(...cell(2, 1));
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Bloqué');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    const theirs = [['Nom', 'État'], ['Accueil', ''], ['Paiement carte', '']];
    await writeAs(lou, board.id, { kind: 'update', objectId: table.id, patch: { text: text(theirs) }, expectedText: table.text });
    page.on('dialog', dialog => void dialog.accept());
    await page.reload();
    live.up();
    await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
    const field = page.getByRole('dialog', { name: /^Textes? non ajoutés?$/u }).getByRole('textbox', { name: 'Votre texte' });
    for (const mine of ['En cours', 'Bloqué']) await expect(field).toHaveValue(new RegExp(mine, 'u'));
    const [saved] = (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
    expect(JSON.parse(saved.text.split('\n').slice(1).join('\n'))).toEqual(theirs);
  } finally { await context.close(); }
});
