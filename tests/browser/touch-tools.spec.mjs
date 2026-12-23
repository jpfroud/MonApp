import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, openAtStartView, registerByApi } from './support.mjs';
import { finger, holdFor } from './touch-support.mjs';
import { fingerStroke } from './visitor-board.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const item = (page, name) => page.getByRole('menuitem', { name, exact: true });
const drawBar = page => page.getByRole('toolbar', { name: 'Outils de dessin', exact: true });
const boardMenu = page => page.getByRole('menu', { name: 'Actions du tableau', exact: true });

async function open(page, objects = []) {
  await registerByApi(page, 'Anne au doigt');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Outils au doigt', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { box, at: (x, y) => ({ x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y }),
    objects: async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects };
}

test.describe('au téléphone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });

  test('« Photo » ouvre l’appareil, ou plusieurs photos déjà prises', async ({ page }) => {
    await open(page);
    // Le choix du fichier ne s’ouvre pas : seul compte ce que la page demande au téléphone.
    await page.evaluate(() => {
      window.asked = [];
      HTMLInputElement.prototype.click = function () { window.asked.push([this.type, this.getAttribute('capture'), this.multiple]); };
    });
    await button(page, 'Photo').tap();
    await page.screenshot({ path: test.info().outputPath('photo.png') });
    await item(page, 'Prendre une photo').tap();
    await button(page, 'Photo').tap();
    await item(page, 'Choisir des photos').tap();
    expect(await page.evaluate(() => window.asked)).toEqual([['file', 'environment', false], ['file', null, true]]);
  });

  test('une zone et un tableau neufs tiennent dans l’écran', async ({ page }) => {
    const { at, box, objects } = await open(page);
    await holdFor(page, at(120, -100), boardMenu(page));
    await (await contextCommand(boardMenu(page), 'Ajouter une zone')).tap();
    await expect.poll(async () => (await objects()).length).toBe(1);
    await page.screenshot({ path: test.info().outputPath('zone.png') });
    await page.keyboard.press('Escape');
    await button(page, 'Plus d’outils').tap();
    await button(page, 'Tableaux et zones').tap();
    await page.locator('.tables-panel [data-kind=table]').tap();
    await expect.poll(async () => (await objects()).length).toBe(2);
    for (const { x, y, w, h } of await objects()) {
      expect(w).toBeLessThanOrEqual(box.width);
      expect(h).toBeLessThanOrEqual(box.height);
      expect(Math.abs(x)).toBeLessThanOrEqual(box.width / 2);
      expect(x + w).toBeLessThanOrEqual(box.width / 2);
      expect(y).toBeGreaterThanOrEqual(-box.height / 2);
      expect(y + h).toBeLessThanOrEqual(box.height / 2);
    }
  });

  test('un tableau dynamique neuf tient dans l’écran', async ({ page }) => {
    const { box, objects } = await open(page);
    await button(page, 'Plus d’outils').tap();
    await button(page, 'Tableaux et zones').tap();
    await page.locator('.tables-panel [data-kind=dynamic]').tap();
    await expect.poll(async () => (await objects()).length).toBe(1);
    const [{ x, y, w, h }] = await objects();
    expect(Math.abs(x)).toBeLessThanOrEqual(box.width / 2);
    expect(x + w).toBeLessThanOrEqual(box.width / 2);
    expect(y).toBeGreaterThanOrEqual(-box.height / 2);
    expect(y + h).toBeLessThanOrEqual(box.height / 2);
  });

  test('le doigt tourne une forme par sa poignée', async ({ page }) => {
    const shape = { id: randomUUID(), type: 'rect', text: '', x: -60, y: -160, w: 120, h: 80 };
    const { at, objects } = await open(page, [shape]);
    const middle = at(0, -120);
    await page.touchscreen.tap(middle.x, middle.y);
    await expect(page.locator('.object-bar')).toBeVisible();
    // La poignée est sous le coin bas gauche ; le doigt la prend un peu à côté.
    const from = at(-84, -56), to = at(-84, -184);
    const touch = await finger(page);
    await touch.down(from.x, from.y);
    for (let step = 1; step <= 8; step++) await touch.move(from.x - Math.sin(step / 8 * Math.PI) * 30, from.y + (to.y - from.y) * step / 8);
    await touch.up(to.x, to.y);
    await expect.poll(async () => (await objects())[0].rotation ?? 0).toBeGreaterThan(30);
    expect((await objects())[0]).toMatchObject({ w: shape.w, h: shape.h });
  });

  test('après un trait au stylet, le doigt déplace la vue ; sans stylet, il trace', async ({ page }) => {
    const { objects } = await open(page);
    const strokes = async () => (await objects()).filter(({ type }) => type === 'pen');
    await button(page, 'Dessiner (D)').tap();
    await fingerStroke(page, [-100, -100], [0, -100]);
    await expect.poll(async () => (await strokes()).length).toBe(1);
    await fingerStroke(page, [-100, -60], [0, -60], 'pen');
    await expect.poll(async () => (await strokes()).length).toBe(2);
    await fingerStroke(page, [0, 0], [0, 100]);
    await fingerStroke(page, [-100, 100], [0, 100], 'pen');
    await expect.poll(async () => (await strokes()).length).toBe(3);
    // Le doigt n’a rien tracé, et la vue est descendue de 100 px : le dernier trait se trouve plus haut dans le tableau.
    const top = Math.min(...(await strokes())[2].points.map(({ y }) => y));
    expect(Math.round(top)).toBe(0);
    await button(drawBar(page), 'Terminer le dessin').tap();
    await button(page, 'Dessiner (D)').tap();
    await fingerStroke(page, [-100, -30], [0, -30]);
    await expect.poll(async () => (await strokes()).length).toBe(4);
  });

  test('la paume posée avant le stylet n’empêche pas le trait', async ({ page }) => {
    const { objects } = await open(page);
    await button(page, 'Dessiner (D)').tap();
    await page.getByTestId('board-canvas').evaluate(surface => {
      const { left, top, width, height } = surface.getBoundingClientRect();
      Object.assign(surface, { setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {} });
      const send = (type, pointerType, pointerId, x, y) => surface.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType, pointerId,
        isPrimary: pointerId !== 82, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: left + width / 2 + x, clientY: top + height / 2 + y }));
      send('pointerdown', 'touch', 81, 100, 100);
      send('pointerdown', 'touch', 82, 120, 130);
      send('pointerdown', 'pen', 90, -100, 0);
      send('pointermove', 'touch', 81, 104, 90);
      send('pointermove', 'pen', 90, 0, 0);
      send('pointerup', 'pen', 90, 0, 0);
      send('pointerup', 'touch', 81, 104, 90);
      send('pointerup', 'touch', 82, 120, 130);
    });
    await expect.poll(async () => (await objects()).map(({ type }) => type)).toEqual(['pen']);
    expect((await objects())[0].points.map(({ y }) => Math.round(y))).not.toContain(90);
  });

  test('un écran tactile ne parle ni de clic ni de touche Échap', async ({ page }) => {
    await open(page);
    await button(page, 'Commentaire (C)').tap();
    await expect(page.locator('.board-lens')).toContainText('Touchez un objet ou un endroit libre');
  });
});

for (const width of [320, 390, 430]) {
  test.describe(`${width} px`, () => {
    test.use({ viewport: { width, height: 740 }, hasTouch: true, reducedMotion: 'reduce' });

    test('pointe, épaisseur, couleur et « Terminer » tiennent dans l’écran', async ({ page }) => {
      await open(page);
      await button(page, 'Dessiner (D)').tap();
      const names = ['Annuler (Ctrl+Z)', 'Rétablir (Ctrl+Maj+Z)', 'Couleur du tracé', 'Réglages du dessin', 'Terminer le dessin'];
      const controls = [...names.map(name => button(drawBar(page), name)), drawBar(page).getByRole('button', { name: /^Épaisseur/u })];
      for (const control of [...controls, ...await drawBar(page).getByRole('button').all()]) {
        const box = await control.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      }
      await page.screenshot({ path: test.info().outputPath('dessin.png') });
    });
  });
}
