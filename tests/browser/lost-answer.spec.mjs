// La réponse à une écriture se perd avec la liaison : le geste fait juste après, retenu, part au retour.
import { expect, test } from '@playwright/test';
import { areaBoard, canvas, item, joinBoard } from './area-board-support.mjs';
import { withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
test.beforeEach(({ page }) => withoutGuides(page));

for (const meddled of [false, true]) test(`grouper puis déplacer aussitôt, réponse perdue : ${meddled ? 'le déplacement d’une autre personne n’est pas écrasé' : 'le déplacement se fait au retour'}`, async ({ page, request, baseURL }) => {
  let deaf = false, cut = () => {};
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    const server = socket.connectToServer();
    server.onMessage(wire => { if (!deaf) socket.send(wire); });
    cut = () => { deaf = false; return socket.close({ code: 1011 }); };
  });
  const board = await areaBoard(page, { objects: [item('sticky', 'A', -300, -100, 120, 120), item('sticky', 'B', -140, -100, 120, 120)] });
  const box = await canvas(page).boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  const notes = async () => (await board.archive()).objects.filter(({ type }) => type === 'sticky').sort((a, b) => a.text < b.text ? -1 : 1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+a');
  deaf = true;
  await page.keyboard.press('Control+g');
  await expect.poll(async () => (await notes()).every(({ groupId }) => groupId)).toBe(true);
  await page.mouse.move(...at(-240, -40));
  await page.mouse.down();
  await page.mouse.move(...at(-40, 110), { steps: 8 });
  await page.mouse.up();
  if (meddled) {
    const other = await joinBoard(page, board.id ?? new URL(page.url()).searchParams.get('board'), request, baseURL);
    for (const { id } of await notes()) await other.operate({ kind: 'update', objectId: id, patch: { y: 200 } });
    await other.close();
  }
  await cut();
  if (meddled) {
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await page.waitForTimeout(2_000);
    expect((await notes()).map(({ y }) => y)).toEqual([200, 200]);
  } else await expect.poll(async () => (await notes()).map(({ x, y }) => [x, y]), { timeout: 12_000 }).toEqual([[-100, 50], [60, 50]]);
});
