import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseContextCommand, grantByApi, registerByApi } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

async function board(page, objects, name = 'Verrous') {
  const imported = await page.request.post('/api/boards/import', { data: { name, objects } });
  expect(imported.status(), await imported.text()).toBe(201);
  const { board } = await imported.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return board.id;
}

/** Couleur d’un point de l’écran, lue dans le canevas. */
const colorAt = (page, x, y) => page.getByTestId('board-canvas').evaluate((canvas, { x, y }) => {
  const box = canvas.getBoundingClientRect();
  return [...canvas.getContext('2d').getImageData((x - box.x) * canvas.width / box.width, (y - box.y) * canvas.height / box.height, 1, 1).data].slice(0, 3);
}, { x, y });

test('un objet verrouillé porte un petit cadenas gris sans être choisi', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const from = randomUUID();
  const to = randomUUID();
  const item = (type, x, y, extra = {}) => ({ id: randomUUID(), type, text: 'Objet', x, y, w: 150, h: 120, locked: true, ...extra });
  await board(page, [
    item('sticky', -420, -200, { id: from }), item('sticky', -420, 0, { locked: false, id: to }),
    item('rect', -220, -200), item('ellipse', -20, -200), item('text', 180, -200, { h: 50 }),
    item('frame', -220, 0, { w: 220, h: 160 }), item('rect', 60, 20, { rotation: 30, rotationActive: true }),
    { id: randomUUID(), type: 'arrow', x: 300, y: 20, w: 120, h: 90, locked: true },
    { id: randomUUID(), type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: from, toId: to, locked: true },
  ]);
  // Un gris au milieu du cadenas ; l’objet libre garde sa couleur au même endroit.
  await expect.poll(() => colorAt(page, 480 - 11, 387 - 9)).toEqual([107, 119, 133]);
  expect(await colorAt(page, 480 - 11, 587 - 9)).not.toEqual([107, 119, 133]);
  expect(await colorAt(page, 750 - 11, 628 - 9)).toEqual([107, 119, 133]);
  await page.screenshot({ path: test.info().outputPath('cadenas.png') });
});

test('« Dissocier » reste au clic droit après avoir déplacé le groupe', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const groupId = randomUUID();
  const note = (text, x) => ({ id: randomUUID(), type: 'sticky', text, x, y: -60, w: 120, h: 120, groupId });
  const id = await board(page, [note('Un', -160), note('Deux', 0)]);
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  const at = (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
  await page.mouse.move(...at(-100, 0));
  await page.mouse.down();
  await page.mouse.move(...at(-60, 40), { steps: 6 });
  await page.mouse.move(...at(-20, 80), { steps: 6 });
  await page.mouse.up();
  const objects = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects;
  await expect.poll(async () => (await objects()).every(object => object.y > -20)).toBe(true);
  await page.mouse.click(...at(-20, 80), { button: 'right' });
  await chooseContextCommand(page.getByRole('menu').first(), 'Dissocier', 'Organiser');
  await expect.poll(async () => (await objects()).some(object => object.groupId)).toBe(false);
});

const locks = async (page, id) => Object.fromEntries((await (await page.request.get(`/api/boards/${id}`)).json()).objects.map(object => [object.text, Boolean(object.locked)]));
const shape = (type, text, x, extra = {}) => ({ id: randomUUID(), type, text, x, y: -60, w: 120, h: 120, ...extra });
async function middle(page) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  return (x, y) => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
}
const toast = page => page.locator('.toast');

test('un geste refusé par un verrou le dit une fois et propose de déverrouiller', async ({ page }) => {
  await registerByApi(page, 'Camille');
  const id = await board(page, [shape('rect', 'Décor', -160, { locked: true }), shape('sticky', 'Libre', 40)]);
  const at = await middle(page);
  await page.mouse.move(...at(-100, 0));
  await page.mouse.down();
  await page.mouse.move(...at(-60, 40), { steps: 8 });
  await page.mouse.up();
  await expect(toast(page)).toContainText('Cet objet est verrouillé.');
  await page.screenshot({ path: test.info().outputPath('geste-refuse.png') });

  // Supprimer le dit aussi, et ne supprime rien.
  await page.keyboard.press('Delete');
  await expect(toast(page)).toContainText('il n’a pas été supprimé');
  expect(Object.keys(await locks(page, id)).length).toBe(2);
  await toast(page).getByRole('button', { name: 'Déverrouiller', exact: true }).click();
  await expect.poll(() => locks(page, id)).toEqual({ Décor: false, Libre: false });
  await expect(toast(page)).toContainText('1 objet déverrouillé.');

  // Annuler rend le verrou.
  await page.getByTestId('board-canvas').press('Control+z');
  await expect.poll(() => locks(page, id)).toEqual({ Décor: true, Libre: false });
});

test('« Tout déverrouiller » libère tous les types ; un membre laisse les verrous des animateurs et l’apprend', async ({ page, browser }) => {
  await registerByApi(page, 'Animatrice');
  const id = await board(page, [shape('rect', 'Rectangle', -320, { locked: true }), shape('frame', 'Zone', -160, { locked: true }),
    shape('sticky', 'Note', 0, { locked: true }), shape('sticky', 'Réservé', 160)]);
  const at = await middle(page);
  await page.mouse.click(...at(220, 0));
  await page.getByRole('button', { name: 'Options de verrouillage', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Seuls les animateurs peuvent déverrouiller' }).click();
  await expect.poll(() => locks(page, id)).toEqual({ Rectangle: true, Zone: true, Note: true, Réservé: true });

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  try {
    const member = await context.newPage();
    const email = await registerByApi(member, 'Membre');
    await grantByApi(page, id, email, 'editor');
    await member.goto(`/?board=${id}`);
    await expect(member.locator('#connection-status')).toContainText('En direct');
    const there = await middle(member);
    await member.mouse.click(...there(60, 0), { button: 'right' });
    await member.getByRole('menuitem', { name: 'Tout déverrouiller', exact: true }).click();
    await expect.poll(() => locks(page, id)).toEqual({ Rectangle: false, Zone: false, Note: false, Réservé: true });
    await expect(toast(member)).toContainText('3 objets déverrouillés. Un verrou reste.');
  } finally { await context.close(); }

  await page.mouse.click(...at(0, 200), { button: 'right' });
  await page.getByRole('menuitem', { name: 'Tout déverrouiller', exact: true }).click();
  await expect.poll(() => locks(page, id)).toEqual({ Rectangle: false, Zone: false, Note: false, Réservé: false });

  // Le cadenas reprend le dernier niveau : un membre ne peut pas lever ce verrou.
  await page.mouse.click(...at(60, 0));
  await page.getByRole('button', { name: 'Verrouiller la note', exact: true }).click();
  await expect.poll(async () => (await locks(page, id)).Note).toBe(true);
  await page.getByRole('button', { name: 'Options de verrouillage', exact: true }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Seuls les animateurs peuvent déverrouiller' })).toHaveAttribute('aria-checked', 'true');
});

test('à 390 px, le geste refusé s’explique ; un lecteur ne voit ni cadenas ni message', async ({ page, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerByApi(page, 'Camille');
  const id = await board(page, [shape('rect', 'Décor', -60, { locked: true })]);
  const drag = async view => {
    // Le milieu du canevas tombe dans l’objet, barres comprises.
    const at = await middle(view);
    await view.mouse.move(...at(0, 0));
    await view.mouse.down();
    await view.mouse.move(...at(30, 30), { steps: 6 });
    await view.mouse.up();
  };
  const locksShown = view => view.getByTestId('board-canvas').evaluate(canvas => {
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < data.length; index += 4) if (data[index] === 107 && data[index + 1] === 119 && data[index + 2] === 133) return true;
    return false;
  });
  await expect.poll(() => locksShown(page)).toBe(true);
  await drag(page);
  const unlock = toast(page).getByRole('button', { name: 'Déverrouiller', exact: true });
  await expect(unlock).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: test.info().outputPath('telephone.png') });

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Lecture');
    await grantByApi(page, id, email, 'viewer');
    await reader.goto(`/?board=${id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await reader.waitForFunction(() => {
      const canvas = document.querySelector('[data-testid="board-canvas"]');
      const { data } = canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1);
      return data[0] === 255 && data[1] === 255 && data[2] === 255;
    });
    expect(await locksShown(reader)).toBe(false);
    await drag(reader);
    await expect(toast(reader)).toHaveCount(0);
  } finally { await context.close(); }
});
