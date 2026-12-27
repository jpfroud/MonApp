// Un nœud agrandi par son texte reprend, à l’annulation, la taille choisie à la main ; ses voisins reviennent.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { openAtStartView, registerByApi, undoReady } from './support.mjs';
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
