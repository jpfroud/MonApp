import { expect, test } from '@playwright/test';
import { createBoardByApi, openAtStartView, registerByApi, undoReady } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const toolbar = page => page.getByRole('toolbar', { name: 'Outils de tableau', exact: true });
const canvas = page => page.getByTestId('board-canvas');
const editor = page => page.getByTestId('canvas-text-editor');
const preview = page => page.getByTestId('placement-preview');
const panel = (page, name) => page.getByRole('group', { name, exact: true });

async function open(page) {
  await registerByApi(page, 'Anne Gestes');
  const id = await createBoardByApi(page, 'Glisser depuis la barre');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAtStartView(page, id);
  const area = await canvas(page).boundingBox();
  return {
    objects: async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects,
    /** Point de l’écran et centre attendu de l’objet, vue centrée sur l’origine à 100 %. */
    at: (x, y) => ({ x: Math.round(area.x + area.width / 2) + x, y: Math.round(area.y + area.height / 2) + y }),
  };
}

async function pull(page, tool, target) {
  const box = await button(toolbar(page), tool).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 5 });
}

/** L’aperçu annonce la place et la taille de l’objet qui sera posé. */
async function drop(page, target, size) {
  await expect(async () => {
    const box = await preview(page).boundingBox();
    expect(Math.abs(box.x + box.width / 2 - target.x)).toBeLessThan(1);
    expect(Math.abs(box.y + box.height / 2 - target.y)).toBeLessThan(1);
    expect([Math.round(box.width), Math.round(box.height)]).toEqual(size);
  }).toPass({ timeout: 5000 });
  await page.mouse.up();
  await expect(preview(page)).toHaveCount(0);
}

const middle = ({ x, y, w, h }) => ({ x: Math.round(x + w / 2), y: Math.round(y + h / 2) });

for (const [tool, size, type, written] of [
  ['Post-it (N)', [160, 160], 'sticky', editor],
  ['Texte (T)', [500, 67], 'text', editor],
  ['Formes et connecteurs', [128, 128], 'ellipse', editor],
  ['Icônes', [72, 72], 'image'],
  ['Carte mentale', [176, 56], 'rect', editor],
  ['Tableaux et zones', [1110, 660], 'table', page => page.getByTestId('table-cell-editor')],
]) {
  test(`glisser « ${tool} » pose l’objet là où on lâche, prêt à recevoir la frappe`, async ({ page }) => {
    const { objects, at } = await open(page);
    await pull(page, tool, at(-180, 90));
    await drop(page, at(-180, 90), size);
    await expect.poll(async () => (await objects()).map(({ type }) => type)).toEqual([type]);
    const [created] = await objects();
    expect(middle(created)).toEqual({ x: -180, y: 90 });
    expect([created.w, created.h]).toEqual(size);
    if (written) {
      await page.keyboard.type('note');
      await expect(written(page)).toHaveValue('note');
      await page.keyboard.press('Escape');
      await expect.poll(async () => (await objects())[0].text).toContain('note');
      expect(await objects()).toHaveLength(1);
      await undoReady(page);
      await page.keyboard.press('Control+z');
      await expect.poll(async () => (await objects())[0]?.text ?? '').not.toContain('note');
    }
  });
}

test('le dernier objet choisi avec un outil est celui que l’on glisse ensuite', async ({ page }) => {
  const { objects, at } = await open(page);
  const added = async count => {
    await expect.poll(async () => (await objects()).length).toBe(count);
    return (await objects()).at(-1);
  };
  await button(toolbar(page), 'Post-it (N)').click();
  await button(page, 'Rond').click();
  await button(panel(page, 'Créer un post-it'), 'Post-it Bleu').click();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Escape');
  const round = await added(1);
  await pull(page, 'Post-it (N)', at(-250, -150));
  await drop(page, at(-250, -150), [round.w, round.h]);
  expect(await added(2)).toMatchObject({ type: 'sticky', shape: 'ellipse', color: round.color });
  await page.keyboard.press('Escape');

  await button(toolbar(page), 'Formes et connecteurs').click();
  await button(panel(page, 'Formes et connecteurs'), 'Losange').click();
  const diamond = await added(3);
  await pull(page, 'Formes et connecteurs', at(250, -150));
  await drop(page, at(250, -150), [diamond.w, diamond.h]);
  expect(await added(4)).toMatchObject({ shape: diamond.shape, fill: diamond.fill });

  await button(toolbar(page), 'Tableaux et zones').click();
  await button(panel(page, 'Tableaux et zones'), 'Zone').click();
  await page.keyboard.press('Escape');
  const area = await added(5);
  // Faute de place dans la vue, la zone s’est posée plus loin et la vue l’a suivie : le glisser se mesure à 100 %.
  await page.keyboard.press('Control+Alt+Digit0');
  await expect(button(page, 'Tableaux et zones')).toBeVisible();
  await pull(page, 'Tableaux et zones', at(-250, 170));
  await drop(page, at(-250, 170), [area.w, area.h]);
  await expect(editor(page)).toHaveValue('Zone');
  expect(await added(6)).toMatchObject({ type: 'frame', w: area.w, h: area.h });
});

test('un geste qui va droit sur la barre de l’objet sélectionné y pose l’objet', async ({ page }) => {
  const { objects, at } = await open(page);
  await button(toolbar(page), 'Post-it (N)').click();
  await button(panel(page, 'Créer un post-it'), 'Post-it Bleu').click();
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await objects()).length).toBe(1);
  const bar = page.locator('.canevif-canvas__selection-toolbar[data-positioned]');
  await expect(bar).toBeVisible();
  const box = await bar.boundingBox();
  const target = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  const source = await button(toolbar(page), 'Texte (T)').boundingBox();
  // Un seul mouvement, sans passer par le tableau : rien n’a encore pu effacer la barre.
  const jump = async () => {
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x, target.y);
    await expect(preview(page)).toBeVisible();
    await expect(bar).toBeHidden();
  };
  await jump();
  await page.keyboard.press('Escape');
  await expect(preview(page)).toHaveCount(0);
  await expect(bar).toBeVisible();
  await page.mouse.up();
  await jump();
  await page.mouse.up();
  await expect.poll(async () => (await objects()).length).toBe(2);
  const placed = middle((await objects()).at(-1));
  const origin = at(0, 0);
  expect(Math.abs(origin.x + placed.x - target.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(origin.y + placed.y - target.y)).toBeLessThanOrEqual(1);
});

test('Échap, la barre elle-même ou la perte de la fenêtre n’ajoutent rien, et la barre reste utilisable', async ({ page }) => {
  const { objects, at } = await open(page);
  const abandoned = async () => {
    await expect(preview(page)).toHaveCount(0);
    await page.mouse.up();
    await expect(editor(page)).toHaveCount(0);
    await expect(panel(page, 'Créer un post-it')).toHaveCount(0);
  };
  await pull(page, 'Post-it (N)', at(0, 0));
  await expect(preview(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await abandoned();
  await pull(page, 'Post-it (N)', at(0, 0));
  await expect(preview(page)).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await abandoned();
  // Hors du tableau : sur un autre bouton de la barre.
  await pull(page, 'Post-it (N)', at(0, 0));
  await expect(preview(page)).toBeVisible();
  const other = await button(toolbar(page), 'Texte (T)').boundingBox();
  await page.mouse.move(other.x + 10, other.y + 10);
  await abandoned();
  expect(await objects()).toEqual([]);

  // Un clic qui a tremblé reste un clic.
  const box = await button(toolbar(page), 'Post-it (N)').boundingBox();
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 24, box.y + 22, { steps: 3 });
  await page.mouse.up();
  await expect(panel(page, 'Créer un post-it')).toBeVisible();
  await pull(page, 'Texte (T)', at(0, 0));
  await drop(page, at(0, 0), [500, 67]);
  await expect(panel(page, 'Créer un post-it')).toHaveCount(0);
  await expect.poll(async () => (await objects()).map(({ type }) => type)).toEqual(['text']);
});

test('sans image déjà posée, glisser « Images » ouvre le panneau pour en choisir une', async ({ page }) => {
  const { objects, at } = await open(page);
  await pull(page, 'Images', at(0, 0));
  await expect(preview(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(button(toolbar(page), 'Images')).toHaveAttribute('aria-expanded', 'true');
  expect(await objects()).toEqual([]);
  // Panneau déjà ouvert : le geste le garde, au lieu de le refermer.
  await pull(page, 'Images', at(40, 0));
  await page.mouse.up();
  await expect(button(toolbar(page), 'Images')).toHaveAttribute('aria-expanded', 'true');
  await panel(page, 'Images').getByRole('button').first().focus();
  await page.keyboard.press('Escape');
  await expect(button(toolbar(page), 'Images')).toHaveAttribute('aria-expanded', 'false');
  await expect(button(toolbar(page), 'Images')).toBeFocused();
});

test('le tableau qui reprend le curseur pendant le geste ne l’annule pas ; Échap, encore', async ({ page }) => {
  const { objects, at } = await open(page);
  const steal = () => canvas(page).evaluate(surface => surface.focus());
  const box = await button(toolbar(page), 'Post-it (N)').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await steal();
  await page.mouse.move(at(-180, 90).x, at(-180, 90).y, { steps: 5 });
  await steal();
  await drop(page, at(-180, 90), [160, 160]);
  await expect.poll(async () => (await objects()).length).toBe(1);
  await page.keyboard.press('Escape');
  await pull(page, 'Post-it (N)', at(200, 90));
  await steal();
  await expect(preview(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preview(page)).toHaveCount(0);
  await page.mouse.up();
  expect(await objects()).toHaveLength(1);
});
