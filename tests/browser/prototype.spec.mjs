import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi } from './support.mjs';

const dialogName = 'Prototype du tableau';
const button = (view, name) => view.getByRole('button', { name, exact: true });
const player = view => view.getByRole('dialog', { name: dialogName, exact: true })
  .getByRole('region', { name: 'Lecteur du prototype', exact: true });
const screenSelect = view => view.getByRole('combobox', { name: 'Écran du prototype', exact: true });

async function snapshot(view, boardId) {
  const response = await view.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  const { revision, objects } = await response.json();
  return { revision, objects };
}

async function actualScreen(view, frame) {
  await expect(screenSelect(view)).toHaveValue(frame.id);
  await expect(view.getByRole('heading', { name: frame.text, exact: true })).toBeVisible();
  const image = view.getByRole('img', { name: `Aperçu de l’écran ${frame.text}`, exact: true });
  await expect(image).toHaveAttribute('src', /^blob:/u);
  await expect.poll(() => image.evaluate(el => [el.naturalWidth, el.naturalHeight])).toEqual([frame.w * 2, frame.h * 2]);
  return image;
}

test('a board owner authors a prototype link and readers navigate without changing the board', async ({ page, browser, baseURL }) => {
  const [readerContext, strangerContext] = await Promise.all([
    browser.newContext({ baseURL, reducedMotion: 'reduce' }), browser.newContext({ baseURL }),
  ]);
  try {
    const [reader, stranger] = await Promise.all([readerContext.newPage(), strangerContext.newPage()]);
    const [, email] = await Promise.all([
      registerByApi(page, 'Noa Maquette'), registerByApi(reader, 'Lou Lecture'), registerByApi(stranger, 'Alix Hors tableau'),
    ]);
    const first = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 400, h: 200, text: 'Accueil du parcours' };
    const last = { id: randomUUID(), type: 'frame', x: 550, y: 0, w: 300, h: 180, text: 'Confirmation' };
    const control = { id: randomUUID(), type: 'rect', shape: 'rectangle', x: 50, y: 50, w: 100, h: 70,
      frameParentId: first.id, text: 'Continuer <b>', fill: '#10c26f' };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Parcours de recette', objects: [first, last, control] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    const before = await snapshot(page, board.id);
    const location = `/?board=${board.id}`;
    const linkedObject = `${location}#object=${control.id}`;

    await page.goto(linkedObject);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const target = page.getByRole('combobox', { name: 'Écran cible du prototype', exact: true });
    await expect(target).toHaveValue('');
    await expect(target.locator('option').filter({ hasText: last.text })).toHaveAttribute('value', last.id);
    await target.selectOption(last.id);
    const expected = { revision: before.revision + 1,
      objects: before.objects.map(object => object.id === control.id ? { ...object, prototypeTargetId: last.id } : object),
    };
    await expect.poll(() => snapshot(page, board.id)).toEqual(expected);

    await button(page, 'Options du tableau').click();
    await button(page, 'Prévisualiser le prototype').click();
    await actualScreen(player(page), first);

    const deepLink = `${location}#prototype=${last.id}`;
    await Promise.all([reader.goto(deepLink), stranger.goto(deepLink)]);
    const readPlayer = player(reader);
    await actualScreen(readPlayer, last);
    const previous = button(readPlayer, 'Écran précédent');
    await expect(previous).toBeDisabled();
    await screenSelect(readPlayer).selectOption(first.id);
    const image = await actualScreen(readPlayer, first);
    const overlay = readPlayer.locator('.prototype-player__screen');
    const hotspot = button(overlay, control.text);
    await expect(hotspot).toBeVisible();
    const placement = await hotspot.evaluate(element => {
      const box = element.getBoundingClientRect();
      const container = element.parentElement.getBoundingClientRect();
      return [(box.left - container.left) / container.width * 100, (box.top - container.top) / container.height * 100,
        box.width / container.width * 100, box.height / container.height * 100];
    });
    for (const [index, value] of [12.5, 25, 25, 35].entries()) expect(placement[index]).toBeCloseTo(value, 1);
    // A broad color range allows the JPEG encoder used by each browser to vary.
    const painted = await image.evaluate(element => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d');
      context.drawImage(element, element.naturalWidth / 4, element.naturalHeight / 2, 1, 1, 0, 0, 1, 1);
      const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
      return red < 65 && green > 145 && blue < 155 && alpha === 255;
    });
    expect(painted).toBe(true);
    await hotspot.click();
    await actualScreen(readPlayer, last);
    await previous.click();
    await actualScreen(readPlayer, first);

    await reader.goto(linkedObject);
    const readProperties = reader.getByRole('group', { name: 'Interaction du prototype', exact: true });
    await expect(readProperties.getByText(last.text, { exact: true })).toBeVisible();
    await expect(reader.getByRole('combobox', { name: 'Écran cible du prototype', exact: true })).toHaveCount(0);
    await expect(stranger.getByRole('alert').filter({ hasText: 'Tableau introuvable.' })).toBeVisible();
    await expect(player(stranger)).toHaveCount(0);
    expect((await stranger.request.get(`/api/boards/${board.id}`)).status()).toBe(404);
    expect(await snapshot(page, board.id)).toEqual(expected);
  } finally {
    await Promise.all([readerContext.close(), strangerContext.close()]);
  }
});
