// Un texte importé à une hauteur qui n’est pas la sienne la retrouve à l’annulation ; « Tout sélectionner » ouvre les branches repliées.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { joinBoard } from './area-board-support.mjs';
import { openAtStartView, openBoardSearch, redoReady, registerByApi, undoReady, withoutGuides } from './support.mjs';

test.use({ viewport: { width: 1300, height: 840 }, reducedMotion: 'reduce' });
test.beforeEach(({ page }) => withoutGuides(page));
const button = (where, name) => where.getByRole('button', { name, exact: true });

async function openBoard(page, objects) {
  await registerByApi(page, 'Alix Retour');
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Retours', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  return { all: async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects, click: (x, y, options) => page.mouse.click(box.x + box.width / 2 + x, box.y + box.height / 2 + y, options),
    dblclick: (x, y) => page.mouse.dblclick(box.x + box.width / 2 + x, box.y + box.height / 2 + y) };
}

for (const [name, turn] of [['droit', {}], ['tourné', { rotation: 30, rotationActive: true }]]) {
  for (const change of ['une taille', 'une frappe']) test(`un texte ${name} importé trop haut reprend sa hauteur quand ${change} s’annule`, async ({ page }) => {
    const { all, click, dblclick } = await openBoard(page, [{ id: randomUUID(), type: 'text', text: 'Bonjour', x: -100, y: -80, w: 200, h: 166.25, ...turn }]);
    const place = async () => { const [{ x, y, w, h, text }] = await all(); return [x, y, w, h].map(value => Math.round(value * 100) / 100).concat(text); };
    const start = await place();
    if (change === 'une taille') {
      await click(0, 0);
      await button(page, 'Augmenter la taille du texte').click();
    } else {
      await dblclick(0, 0);
      await page.keyboard.press('Control+End');
      await page.keyboard.insertText(' à tous');
      await page.keyboard.press('Escape');
    }
    await expect.poll(async () => (await place())[3]).toBeLessThan(100);
    const changed = await place();
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(place).toEqual(start);
    await redoReady(page);
    await page.keyboard.press('Control+y');
    await expect.poll(place).toEqual(changed);
  });
}

for (const [size, text, h] of [['haut', 'texte', 166.25], ['bas', 'Un paragraphe assez long pour tenir sur plusieurs lignes dans ce cadre étroit, et encore un peu.', 49.25]]) test(`un texte importé trop ${size}, supprimé puis rendu, garde sa hauteur`, async ({ page }) => {
  const { all, click } = await openBoard(page, [{ id: randomUUID(), type: 'text', text, x: -100, y: -80, w: 139.25, h, rotation: -27.25, rotationActive: true }]);
  const start = await all();
  await click(-30, -80 + h / 2);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await all()).length).toBe(0);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await all()).length).toBe(1);
  // La mesure suivait le retour : lui laisser le temps d’arriver.
  await page.waitForTimeout(800);
  expect(await all()).toEqual(start);
});

test('un texte allongé par une autre personne, sans sa mesure, ne revient pas dans une boîte trop basse', async ({ page, request, baseURL }) => {
  const text = { id: randomUUID(), type: 'text', text: 'court', x: -100, y: -80, w: 160, h: 36 };
  const { all, click } = await openBoard(page, [text]);
  const other = await joinBoard(page, new URL(page.url()).searchParams.get('board'), request, baseURL);
  const long = 'Une phrase bien plus longue, sur plusieurs lignes, écrite ailleurs';
  // La mesure de l’autre page n’arrive jamais, comme après une coupure.
  await other.operate({ kind: 'update', objectId: text.id, patch: { text: long } });
  await other.close();
  await page.waitForTimeout(500);
  await click(-60, -65);
  await button(page, 'Augmenter la taille du texte').click();
  await expect.poll(async () => (await all())[0].h).toBeGreaterThan(90);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => { const [{ h, fontSize = 17 }] = await all(); return fontSize === 17 && h; }).toBeGreaterThan(60);
  await page.waitForTimeout(600);
  expect((await all())[0].h).toBeGreaterThan(60);
});

test('la police d’une sélection, annulée, rend la hauteur de textes importés trop hauts', async ({ page }) => {
  const { all, click } = await openBoard(page, [0, 1].map(rank => ({ id: randomUUID(), type: 'text', text: `texte ${rank}`, x: -250 + rank * 260, y: -80, w: 200, h: 140 })));
  const heights = async () => (await all()).map(({ h }) => h);
  await click(0, 250);
  await page.keyboard.press('Control+a');
  await button(page, 'Format du texte').click();
  await page.getByRole('group', { name: 'Police', exact: true }).getByRole('button').nth(1).click();
  await expect.poll(async () => (await heights()).every(h => h < 100)).toBe(true);
  await page.keyboard.press('Escape');
  await undoReady(page);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(heights).toEqual([140, 140]);
});

test('« Tout sélectionner » ouvre les branches repliées et choisit autant d’objets que la recherche en compte', async ({ page }) => {
  const node = (text, x, y, parent = null) => ({ id: randomUUID(), type: 'rect', x, y, w: 160, h: 60, text, mindMapParentId: parent?.id ?? null, fill: '#ffffff' });
  const root = node('piste centre', -450, -30), middle = node('piste milieu', -240, -30, root), leaves = [node('piste une', -30, -70, middle), node('piste deux', -30, 10, middle)];
  const { all, click } = await openBoard(page, [root, middle, ...leaves]);
  await click(-160, 0);
  await button(page, 'Replier cette branche').first().click();
  const panel = await openBoardSearch(page);
  await panel.getByRole('searchbox', { name: 'Rechercher un objet', exact: true }).fill('piste');
  await expect(panel.locator('.outline-row')).toHaveCount(4);
  await button(panel, 'Tout sélectionner').click();
  await expect(panel.locator('.outline-row .is-selected')).toHaveCount(4);
  await page.getByTestId('board-canvas').press('ArrowDown');
  await expect.poll(async () => (await all()).filter(({ id, y }) => y !== [root, middle, ...leaves].find(former => former.id === id).y).length).toBe(4);
});

test('un texte mis en forme par une autre personne, sans sa mesure, ne revient pas dans une boîte trop basse', async ({ page, request, baseURL }) => {
  const words = 'iiii iiii iiii iiii iiii';
  const text = { id: randomUUID(), type: 'text', text: words, x: -100, y: -80, w: 110, h: 24 };
  const { all, click } = await openBoard(page, [text]);
  const other = await joinBoard(page, new URL(page.url()).searchParams.get('board'), request, baseURL, 'editor', true);
  const answer = await other.operate({ kind: 'update', objectId: text.id, observedRevision: other.revision, expectedText: words, expectedTextFormat: null, patch: {},
    textFormat: { version: 1, label: { basis: words, runs: [{ start: 0, end: words.length, family: 'mono' }] } } }, 'op-rich-text');
  expect(answer.type, JSON.stringify(answer)).toBe('op');
  await other.close();
  await page.waitForTimeout(500);
  await click(-60, -68);
  await button(page, 'Augmenter la taille du texte').click();
  await expect.poll(async () => (await all())[0].h).toBeGreaterThan(40);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => { const [{ h, fontSize = 17 }] = await all(); return fontSize === 17 && h; }).toBeGreaterThan(40);
  await page.waitForTimeout(600);
  expect((await all())[0].h).toBeGreaterThan(40);
});
