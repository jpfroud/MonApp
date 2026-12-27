// La liaison tombe pendant un déplacement, un étirement ou un tracé : lâché, le geste reste à l’écran et s’enregistre au retour, comme s’il avait commencé hors ligne.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi, slowReceipts } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, serviceWorkers: 'block' });
const sticky = (text, x, y, more) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 120, h: 120, color: '#ff5d8f', ...more });

async function board(page, objects) {
  const receipts = await slowReceipts(page);
  await registerByApi(page, 'Anne Coupure');
  const created = await page.request.post('/api/boards/import', { data: { name: 'Geste coupé', objects } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const places = async () => {
    const saved = (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
    return objects.map(({ id }) => { const { x, y } = saved.find(object => object.id === id); return [x, y]; });
  };
  /** Appuie, déplace, coupe, lâche, puis laisse la liaison revenir. */
  async function through(from, to) {
    await page.mouse.move(...at(...from));
    await page.mouse.down();
    await page.mouse.move(...at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2), { steps: 4 });
    await receipts.down();
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
    await page.mouse.move(...at(...to), { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    receipts.up();
    await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 20_000 });
  }
  const quiet = () => expect(page.getByText(/ne peut plus être confirmé|a changé pendant le déplacement/u)).toHaveCount(0);
  return { at, places, through, quiet, page };
}

test('une note, puis deux notes ensemble', async ({ page }) => {
  const { places, through, quiet } = await board(page, [sticky('Une', -400, -200), sticky('Deux', -400, 60)]);
  await through([-340, -120], [-140, -60]);
  await quiet();
  await expect.poll(places).toEqual([[-200, -140], [-400, 60]]);
  await page.getByTestId('board-canvas').press('ControlOrMeta+a');
  await through([-140, -60], [60, 0]);
  await quiet();
  await expect.poll(places).toEqual([[0, -80], [-200, 120]]);
});

test('une zone avec son contenu', async ({ page }) => {
  const zone = { id: randomUUID(), type: 'frame', x: -420, y: -220, w: 320, h: 300, text: 'Zone' };
  const { places, through, quiet } = await board(page, [zone, sticky('Dedans', -320, -120, { frameParentId: zone.id })]);
  await through([-400, 60], [-200, 120]);
  await quiet();
  await expect.poll(places).toEqual([[-220, -160], [-120, -60]]);
});
