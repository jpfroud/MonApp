import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { createBoardByApi, openAtStartView, registerByApi } from './support.mjs';
import { plainGif } from '../support/gif.mjs';

const canvasOf = page => page.getByTestId('board-canvas');
const objectsOf = async (page, id) => (await (await page.request.get('/api/boards/' + id)).json()).objects;
const red = [220, 40, 40], blue = [40, 60, 220];
const urlOf = bytes => 'data:image/gif;base64,' + bytes.toString('base64');
const moving = page => page.locator('.moving-image');
const stop = page => page.getByRole('button', { name: /^Arrêter l’animation/u });

async function pasteFile(page, bytes) {
  await canvasOf(page).evaluate((element, content) => {
    const data = new DataTransfer();
    data.items.add(new File([Uint8Array.from(atob(content), letter => letter.charCodeAt(0))], 'image.gif', { type: 'image/gif' }));
    const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    element.dispatchEvent(event);
  }, bytes.toString('base64'));
}

/** Couleur vraiment peinte à l’écran, une fois l’animation comprise. */
async function painted(page, x, y) {
  const shot = await page.screenshot({ clip: { x, y, width: 1, height: 1 }, scale: 'css', animations: 'allow' });
  return page.evaluate(async source => {
    const picture = new Image();
    picture.src = source;
    await picture.decode();
    const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
    context.drawImage(picture, 0, 0);
    const [r, , b] = context.getImageData(0, 0, 1, 1).data;
    return r > 180 && b < 100 ? 'rouge' : b > 180 && r < 100 ? 'bleu' : 'autre';
  }, 'data:image/png;base64,' + shot.toString('base64'));
}

async function open(page, person, objects) {
  await registerByApi(page, person);
  let id;
  if (objects) {
    const response = await page.request.post('/api/boards/import', { data: { name: 'Images animées', objects } });
    expect(response.status()).toBe(201);
    id = (await response.json()).board.id;
  } else id = await createBoardByApi(page, 'Images animées');
  await openAtStartView(page, id, { x: 0, y: 0, zoom: 1 });
  return id;
}

const image = (url, x, y, extra) => ({ id: randomUUID(), type: 'image', url, x, y, w: 200, h: 160, ...extra });

test('un GIF collé bouge et s’arrête d’un bouton ; trop lourd, il devient fixe et un message le dit', async ({ page }) => {
  const id = await open(page, 'Elio Animation');
  await canvasOf(page).focus();
  await pasteFile(page, plainGif(200, 160, [red, blue], { delay: 30, comment: 'secret' }));
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(1);
  const [object] = await objectsOf(page, id);
  expect(object).toMatchObject({ w: 200, h: 160 });
  expect(object.url).toMatch(/^data:image\/gif;base64,/u);
  expect(Buffer.from(object.url.split(',')[1], 'base64').includes('secret')).toBe(false);
  await expect(moving(page)).toHaveCount(1);
  const box = await moving(page).boundingBox();
  const at = [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
  await expect.poll(() => painted(page, ...at), { intervals: [130] }).toBe('bleu');
  await expect.poll(() => painted(page, ...at), { intervals: [130] }).toBe('rouge');
  await page.screenshot({ path: test.info().outputPath('gif-1280.png') });

  await stop(page).press('Enter');
  await expect(page.getByRole('button', { name: 'Relancer l’animation' })).toBeFocused();
  // La première image se peint juste après l’arrêt : WebKit peut encore montrer la précédente un instant. Ensuite, plus rien ne bouge.
  await expect.poll(() => painted(page, ...at)).toBe('rouge');
  for (let look = 0; look < 6; look += 1) { expect(await painted(page, ...at)).toBe('rouge'); await page.waitForTimeout(110); }
  await page.getByRole('button', { name: 'Relancer l’animation' }).click();
  await expect.poll(() => painted(page, ...at), { intervals: [130] }).toBe('bleu');

  await canvasOf(page).focus();
  await pasteFile(page, plainGif(700, 500, [red, blue]));
  await expect(page.getByText('Cette image animée est trop lourde pour bouger')).toBeVisible();
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(2);
  expect((await objectsOf(page, id)).map(({ url }) => url.slice(5, 14))).toEqual(['image/gif', expect.not.stringContaining('gif')]);
});

test('ce qui est posé sur un GIF reste devant ; le GIF suit la vue, et se fige si le système demande moins d’animations', async ({ page }) => {
  const url = urlOf(plainGif(200, 160, [red, blue], { delay: 30 }));
  const note = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: -20, y: -20, w: 60, h: 60, fill: '#33aa55', text: '' };
  const line = { id: randomUUID(), type: 'line', x: -95, y: -75, w: 190, h: 150, stroke: '#111111', strokeWidth: 8 };
  const round = { id: randomUUID(), type: 'ellipse', x: 40, y: 20, w: 50, h: 50, fill: '#33aa55', text: '' };
  await open(page, 'Fanny Devant', [image(url, -100, -80), image(url, 150, -80), note, line, round]);
  await expect(moving(page)).toHaveCount(2);
  const middle = await canvasOf(page).boundingBox();
  const at = [Math.round(middle.x + middle.width / 2 + 10), Math.round(middle.y + middle.height / 2 + 10)];
  for (let look = 0; look < 5; look += 1) { expect(await painted(page, ...at)).toBe('autre'); await page.waitForTimeout(110); }
  await expect.poll(() => painted(page, at[0] - 70, at[1]), { intervals: [130] }).toBe('bleu');
  // Un trait en diagonale et une ellipse ne cachent que ce qu’ils peignent : le GIF bouge dans leur rectangle.
  const center = [Math.round(middle.x + middle.width / 2), Math.round(middle.y + middle.height / 2)];
  for (const [dx, dy] of [[-60, 40], [43, 23], [86, 24]]) await expect.poll(() => painted(page, center[0] + dx, center[1] + dy), { intervals: [130] }).toBe('bleu');
  for (const [dx, dy] of [[-76, -60], [65, 45]]) for (let look = 0; look < 4; look += 1) { expect(await painted(page, center[0] + dx, center[1] + dy)).toBe('autre'); await page.waitForTimeout(110); }
  await page.screenshot({ path: test.info().outputPath('gif-devant.png') });

  const before = await moving(page).first().boundingBox();
  await page.mouse.move(...at);
  await page.mouse.wheel(0, 120);
  // Le GIF garde la place et la taille de l’objet sous lui.
  const zoomed = async () => Number.parseInt(await page.locator('.zoom-percent').textContent(), 10) / 100;
  await expect.poll(async () => (await moving(page).first().boundingBox()).width).not.toBe(before.width);
  await expect.poll(async () => Math.abs((await moving(page).first().boundingBox()).width / before.width - await zoomed())).toBeLessThan(.02);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(moving(page)).toHaveCount(0);
  await expect(stop(page)).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(moving(page)).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(stop(page).first()).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('gif-390.png') });
});

test('un GIF ne bouge jamais sans son bouton, ni en grand quand il est arrêté', async ({ page }) => {
  const url = urlOf(plainGif(200, 160, [red, blue], { delay: 30 }));
  await open(page, 'Gaël Pause', [image(url, -100, -80), image(url, 150, -80, { w: 50, h: 40 }),
    { id: randomUUID(), type: 'rect', shape: 'rectangle', x: -110, y: -90, w: 60, h: 60, fill: '#33aa55', text: '' }]);
  await expect(moving(page)).toHaveCount(1);
  // Le coin habituel est couvert : le bouton en prend un autre.
  const [picture, control] = [await moving(page).boundingBox(), await stop(page).boundingBox()];
  expect(control.x).toBeGreaterThan(picture.x + picture.width / 2);
  await stop(page).click();
  await expect(moving(page)).toHaveCount(0);
  await page.mouse.dblclick(picture.x + 120, picture.y + 120);
  const large = page.getByRole('dialog', { name: 'Image en grand' });
  await expect(large.getByRole('button', { name: 'Relancer l’animation' })).toBeVisible();
  const at = [640, 400];
  for (let look = 0; look < 4; look += 1) { expect(await painted(page, ...at)).toBe('rouge'); await page.waitForTimeout(110); }
  await large.getByRole('button', { name: 'Relancer l’animation' }).click();
  await expect.poll(() => painted(page, ...at), { intervals: [130] }).toBe('bleu');
  await page.screenshot({ path: test.info().outputPath('gif-grand.png') });
  // Juste à côté de l’image, un clic referme.
  const shown = await large.getByRole('img').boundingBox();
  await page.mouse.click(shown.x - 12, shown.y + shown.height / 2);
  await expect(large).toHaveCount(0);
});
