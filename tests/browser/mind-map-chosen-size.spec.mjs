// Un nœud agrandi par son texte reprend, à l’annulation, la taille choisie à la main ; ses voisins reviennent.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, redoReady, registerByApi, undoReady, writeAs } from './support.mjs';
test.use({ viewport: { width: 1300, height: 840 } });
for (const [name, w, h] of [['à sa taille d’origine', 176, 56], ['élargi à la main', 233.7, 71.3]]) for (const who of [0, 1]) test(`un nœud ${name} reprend sa taille quand son texte s’annule, ${who ? 'branche' : 'idée centrale'}`, async ({ page }) => {
  await registerByApi(page, 'Anne Carte');
  const ids = [0, 1, 2].map(() => randomUUID());
  const node = (at, x, y, parent) => ({ id: ids[at], type: 'rect', x, y, w, h, text: 'Idée', mindMapParentId: parent });
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Carte', objects: [node(0, -300, -30, null), node(1, 20 + w - 180, -80, ids[0]), node(2, 20 + w - 180, 40, ids[0])] } })).json();
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const state = async () => Object.fromEntries((await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.map(o => [ids.indexOf(o.id), [o.x, o.y, o.w, o.h, o.text].map(v => typeof v === 'number' ? Math.round(v * 10) / 10 : v.slice(0, 10))]));
  const start = await state();
  const at = who ? [30 + w - 180, -70] : [-290, -20];
  await page.mouse.dblclick(box.x + box.width / 2 + at[0] + 60, box.y + box.height / 2 + at[1] + 20);
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('Une idée nettement plus longue que la première, sur plusieurs lignes, pour agrandir ce nœud et pousser les autres');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await state())[who][2]).toBeGreaterThan(w + 20);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(state).toEqual(start);
});

test('un nœud écrit plus gros puis allongé reprend sa taille quand tout s’annule, puis se rétablit', async ({ page }) => {
  await registerByApi(page, 'Anne Carte');
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Carte', objects: [] } })).json();
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const node = async () => { const [{ w, h, fontSize = 17, text } = {}] = (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects; return { w, h, fontSize, text }; };
  const tool = await page.getByRole('toolbar', { name: 'Outils de tableau', exact: true }).getByRole('button', { name: 'Carte mentale', exact: true }).boundingBox();
  await page.mouse.move(tool.x + tool.width / 2, tool.y + tool.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  const long = 'Une idée assez longue pour tenir sur plusieurs lignes dans ce nœud, qui grandit avec elle';
  await page.keyboard.insertText(long);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await node()).h).toBeGreaterThan(70);
  await undoReady(page);
  const start = await node();
  await page.getByRole('button', { name: 'Augmenter la taille du texte', exact: true }).click();
  await expect.poll(async () => (await node()).fontSize).not.toBe(start.fontSize);
  // Le nœud suit aussi la taille de ses lettres.
  await expect.poll(async () => (await node()).h).toBeGreaterThan(start.h);
  const larger = await node();
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText(', et encore une suite pour l’agrandir de nouveau');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await node()).h).toBeGreaterThan(larger.h + 20);
  const longer = await node();
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(node).toEqual(larger);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(node).toEqual(start);
  for (const state of [larger, longer]) {
    await redoReady(page);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(node).toEqual(state);
  }
});

test('un nœud agrandi à la main entre deux textes garde cette taille quand les textes s’annulent', async ({ page }) => {
  await registerByApi(page, 'Anne Carte');
  const id = randomUUID();
  const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Carte', objects: [{ id, type: 'rect', x: -200, y: -60, w: 176, h: 56, text: 'Idée', mindMapParentId: null }] } })).json();
  await openAtStartView(page, board.id);
  const box = await page.getByTestId('board-canvas').boundingBox();
  const node = async () => { const [{ w, h, text }] = (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects; return { w, h, text }; };
  const write = async text => {
    await page.mouse.dblclick(box.x + box.width / 2 - 150, box.y + box.height / 2 - 30);
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(text);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await node()).text).toBe(text);
    await undoReady(page);
  };
  await write('Une idée un peu plus longue que la première');
  await expect.poll(async () => (await node()).w).toBeGreaterThan(180);
  await writeAs(page, board.id, { kind: 'update', objectId: id, patch: { w: 420, h: 210 } });
  await expect.poll(node).toMatchObject({ w: 420, h: 210 });
  await page.waitForTimeout(400);
  await write('Une très longue idée, '.repeat(40).trim());
  await expect.poll(async () => (await node()).h).toBeGreaterThan(215);
  for (const text of ['Une idée un peu plus longue que la première', 'Idée']) {
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(node).toEqual({ w: 420, h: 210, text });
  }
});
