import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, copyText, createBoardByApi } from './support.mjs';
import { button, everythingConfirmed, openBoard, redoOf, undoOf } from './slow-support.mjs';

test.use({ serviceWorkers: 'block' });

const menu = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const note = (text, x, y, more) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 120, h: 120, ...more });
const unapplied = page => page.getByText('Commande non appliquée', { exact: false });

test('un menu ouvert avant la réponse du serveur copie le texte affiché, copie comprise', async ({ page }) => {
  await page.addInitScript(() => {
    window.written = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.written.push(text); } } });
  });
  const { apart, canvas, count, pick, receipts } = await openBoard(page);
  await pick(apart);
  receipts.hold();
  await canvas.press('Control+d');
  await expect.poll(count).toBe(4);
  // La copie, déjà partie, se dessine à l’image suivante : « tout sélectionner » prend ce qui est à l’écran.
  await page.evaluate(() => new Promise(drawn => requestAnimationFrame(() => requestAnimationFrame(drawn))));
  await canvas.press('Control+a');
  await canvas.press('Shift+F10');
  const copy = await contextCommand(menu(page), 'Copier le texte');
  await expect(copy).toBeVisible();
  const entries = () => menu(page).getByRole('menuitem').allTextContents();
  const shown = await entries();
  // La réponse arrive pendant que le menu est ouvert : il garde ses commandes, et aucune ne se déplace sous le pointeur.
  receipts.resume();
  await everythingConfirmed(page);
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
  expect(await entries()).toEqual(shown);
  await copy.click();
  await expect(page.getByText('Texte copié.', { exact: true })).toBeVisible();
  const [text] = await page.evaluate(() => window.written);
  expect(text.split('\n').sort()).toEqual(['Droite', 'Gauche', 'À part', 'À part']);
});

test('vider une note juste après l’avoir déplacée garde sa nouvelle place, puis tout s’annule en deux étapes', async ({ page }) => {
  const { apart, canvas, noted, pick, receipts } = await openBoard(page);
  const state = async () => { const { text, x } = await noted(undefined, apart.id); return [text ?? '', x]; };
  await pick(apart);
  receipts.hold();
  await canvas.press('Shift+ArrowRight');
  await expect.poll(state).toEqual(['À part', apart.x + 10]);
  await canvas.press('Control+Backspace');
  receipts.resume();
  await expect.poll(state).toEqual(['', apart.x + 10]);
  await expect(page.getByText('La sélection a changé', { exact: false })).toHaveCount(0);
  await canvas.press('Control+z');
  await canvas.press('Control+z');
  await expect.poll(state).toEqual(['À part', apart.x]);
});

test('une étiquette supprimée partout revient par Ctrl+Z, même si la réponse n’est pas encore arrivée', async ({ page }) => {
  const [first, second] = [note('Un', -300, -260, { tags: ['Urgent', 'Client'] }), note('Deux', -120, -260, { tags: ['Urgent'] })];
  const { canvas, noted, pick, receipts } = await openBoard(page, undefined, [first, second]);
  const tags = async () => [(await noted('Un')).tags ?? [], (await noted('Deux')).tags ?? []];
  await pick(first);
  await button(page, 'Étiquettes du post-it').click();
  receipts.hold();
  await button(page, 'Modifier ou supprimer l’étiquette Urgent').click();
  await page.getByRole('group', { name: 'Actions sur l’étiquette Urgent', exact: true }).getByRole('button', { name: 'Supprimer', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer', exact: true }).click();
  await expect.poll(tags).toEqual([['Client'], []]);
  // Échap quitte la modification, puis le panneau, sans attendre la réponse.
  const search = page.getByRole('textbox', { name: 'Nouvelle étiquette', exact: true });
  await page.keyboard.press('Escape');
  await expect(search).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(search).toHaveCount(0);
  await canvas.press('Control+z');
  receipts.resume();
  await expect.poll(tags).toEqual([['Urgent', 'Client'], ['Urgent']]);
});

test('agrandir deux notes puis régler leur écart pendant un enregistrement gardent leur ordre', async ({ page }) => {
  const [first, second] = [note('Un', -300, -260), note('Deux', -120, -260)];
  const { at, canvas, drag, pick, read, receipts } = await openBoard(page, undefined, [first, second]);
  const places = async () => {
    const saved = await read();
    return [first, second].map(({ id }) => { const { x, w } = saved.find(object => object.id === id); return [Math.round(x), Math.round(w)]; });
  };
  await pick(first);
  await page.keyboard.down('Shift');
  await page.mouse.click(...at(-60, -170));
  await page.keyboard.up('Shift');
  const gap = page.getByRole('slider', { name: 'Écart entre les colonnes', exact: true });
  await expect(gap).toHaveAttribute('aria-valuenow', '60');
  receipts.hold();
  await canvas.press('Shift+ArrowRight');
  await expect.poll(places).toEqual([[-290, 120], [-110, 120]]);
  // Les deux notes grandissent en un seul lot, qui attend la confirmation du déplacement ; l’écart suit, calculé sur la nouvelle taille.
  await canvas.press('Control+Alt+Shift+Equal');
  await gap.focus();
  await page.keyboard.press('ArrowRight');
  expect(await places()).toEqual([[-290, 120], [-110, 120]]);
  receipts.resume();
  await expect.poll(places).toEqual([[-305, 132], [-101, 132]]);
  await canvas.focus();
  for (const expected of [[[-305, 132], [-107, 132]], [[-290, 120], [-110, 120]], [[-300, 120], [-120, 120]]]) {
    await canvas.press('Control+z');
    await expect.poll(places).toEqual(expected);
  }
  // À la souris aussi : le coin tiré pendant l’attente donne la taille montrée au lâcher.
  await expect(undoOf(page)).toBeDisabled();
  receipts.hold();
  await canvas.press('Shift+ArrowRight');
  await expect.poll(places).toEqual([[-290, 120], [-110, 120]]);
  await drag([13, -137], [163, -77]);
  expect(await places()).toEqual([[-290, 120], [-110, 120]]);
  receipts.resume();
  await expect.poll(places).toEqual([[-290, 180], [-20, 180]]);
  await expect(unapplied(page)).toHaveCount(0);
});

test('annuler pendant la pose d’un contenu de la bibliothèque retire ce contenu, pas l’action d’avant', async ({ page }) => {
  const { apart, canvas, count, noted, pick, step } = await openBoard(page);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const kept = await page.request.put(`/api/content-library/${randomUUID()}`, { headers: { 'X-MonApp-Account': user.id },
    data: { name: 'Duo', boardId: await createBoardByApi(page, 'Origine'), scene: { objects: [note('Avant', 900, 700), note('Après', 1100, 700)] } } });
  expect(kept.status()).toBe(201);
  await step('Shift+ArrowRight', [10, 0]);
  await pick(apart);
  await canvas.press('Shift+ArrowRight');
  await expect.poll(async () => (await noted('À part')).x).toBe(apart.x + 10);
  let answer;
  const answered = new Promise(resolve => { answer = resolve; });
  await page.route('**/scene-placements', async route => {
    const response = await route.fetch();
    await answered;
    await route.fulfill({ response });
  }, { times: 1 });
  await button(page, 'Bibliothèque de contenu').click();
  await page.locator('[data-library-item]').filter({ hasText: 'Duo' }).click();
  await expect.poll(count).toBe(5);
  await canvas.press('Control+z');
  answer();
  await expect.poll(count).toBe(3);
  await expect(redoOf(page)).toBeEnabled();
  expect((await noted('À part')).x).toBe(apart.x + 10);
  await canvas.press('Control+Shift+z');
  await expect.poll(count).toBe(5);
});

test('changer deux fois la forme d’un collage sans attendre la réponse garde la dernière, et chaque étape s’annule', async ({ page }) => {
  const { canvas, read, receipts } = await openBoard(page);
  const pasted = async () => (await read()).filter(({ text }) => !['Gauche', 'Droite', 'À part'].includes(text)).map(({ type, text }) => [type, text]).sort();
  const lines = ['Ligne un', 'Ligne deux', 'Ligne trois'];
  const as = type => lines.map(text => [type, text]).sort();
  await copyText(page, lines.join('\n'));
  await canvas.press('Control+v');
  await page.getByRole('dialog', { name: 'Options de collage', exact: true }).getByRole('button', { name: 'Coller en post-it', exact: true }).click();
  await expect.poll(pasted).toEqual(as('sticky'));
  const choose = async name => {
    await button(page, 'Changer le collage').click();
    await page.getByRole('menuitemradio', { name, exact: true }).click();
  };
  await expect(button(page, 'Changer le collage')).toBeVisible();
  receipts.hold();
  await choose('Plusieurs paragraphes');
  await expect.poll(pasted).toEqual(as('text'));
  await choose('Un seul paragraphe');
  receipts.resume();
  await expect.poll(pasted).toEqual([['text', lines.join('\n')]]);
  await canvas.focus();
  await canvas.press('Control+z');
  await expect.poll(pasted).toEqual(as('text'));
  await canvas.press('Control+z');
  await expect.poll(pasted).toEqual(as('sticky'));
  await expect(unapplied(page)).toHaveCount(0);
});

test('annuler vise la ligne que l’on vient d’ajouter, même si le tableau relit encore ses colonnes', async ({ page }) => {
  const table = { id: randomUUID(), type: 'table', x: -160, y: -260, w: 320, h: 120, text: `monapp-table/1\n${JSON.stringify([['Tâche', 'Fin'], ['Cadrer', 'Jeudi']])}` };
  const { apart, at, canvas, noted, pick } = await openBoard(page, undefined, [table]);
  const rows = async () => JSON.parse((await noted(undefined, table.id)).text.split('\n')[1]).length;
  const place = async () => (await noted('À part')).x;
  await pick(apart);
  await canvas.press('Shift+ArrowRight');
  await expect.poll(place).toBe(apart.x + 10);
  await everythingConfirmed(page);
  // Chaque lecture des colonnes attend que l’essai la laisse passer.
  let open;
  const gate = new Promise(resolve => { open = resolve; });
  let read = 0;
  await page.route(url => url.pathname.includes('/table-fields/'), async route => { read++; await gate; await route.continue(); });
  await page.mouse.click(...at(table.x + 40, table.y + 20));
  await button(page, 'Lignes et colonnes').click();
  await page.getByRole('menuitem', { name: 'Ajouter une ligne', exact: true }).click();
  await expect.poll(() => read).toBeGreaterThan(0);
  await canvas.press('Control+z');
  open();
  await expect(redoOf(page)).toBeEnabled();
  expect([await rows(), await place()]).toEqual([2, apart.x + 10]);
  await canvas.press('Control+Shift+z');
  await expect.poll(rows).toBe(3);
  await expect(undoOf(page)).toBeEnabled();
  await canvas.press('Control+z');
  await expect.poll(rows).toBe(2);
  await expect(undoOf(page)).toBeEnabled();
  await canvas.press('Control+z');
  await expect.poll(place).toBe(apart.x);
});

test('doubler une ligne de tableau puis la retirer n’enlève que la copie', async ({ page }) => {
  const table = { id: randomUUID(), type: 'table', x: -160, y: -200, w: 320, h: 180,
    text: `monapp-table/1\n${JSON.stringify([['Tâche', 'Fin'], ['Cadrer', 'Jeudi'], ['Livrer', 'Lundi']])}` };
  const { at, noted } = await openBoard(page, undefined, [table]);
  const tasks = async () => JSON.parse((await noted(undefined, table.id)).text.split('\n')[1]).map(([task]) => task);
  await page.mouse.move(...at(table.x + 40, table.y + 90));
  await button(page, 'Ligne 2').click();
  await page.keyboard.press('Control+d');
  await expect(page.getByTestId('table-line-row-2')).toHaveCount(1);
  await page.mouse.move(...at(table.x + 40, table.y + 150));
  await expect(button(page, 'Ligne 3')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Delete');
  await expect.poll(tasks).toEqual(['Tâche', 'Cadrer', 'Livrer']);
});
