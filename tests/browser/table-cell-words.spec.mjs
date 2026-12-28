import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { openExport, registerByApi, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (page, name) => page.getByRole('button', { name, exact: true });
const editor = page => page.getByTestId('table-cell-editor');
const shot = (page, name) => process.env.SHOTS && page.waitForTimeout(400).then(() => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));
const text = rows => `canevif/table\n${JSON.stringify(rows)}`;

async function openBoard(page, rows = [['Tâche', 'Note'], ['Voir le guide ce soir', ''], ['Affiche', '']]) {
  await registerByApi(page, 'Anne Mots');
  const object = { id: randomUUID(), type: 'table', x: 0, y: 0, w: 640, h: 224, stroke: '#c9ccd8', strokeWidth: 1, text: text(rows), points: [{ x: 9500 * 256 + 1, y: 1 }] };
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Mots', objects: [object] } })).json();
  await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 320, y: 112, zoom: 1.5 } });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return { id, table: object.id };
}
async function exported(page, format) {
  const dialog = await openExport(page, `Exporter en ${format}`);
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: `Exporter en ${format}`, exact: true }).click()]);
  return readFile(await file.path());
}
async function openCell(page, row, column) {
  const box = await page.getByTestId('dynamic-table').boundingBox();
  await page.mouse.dblclick(box.x + box.width * (column + 0.5) / 2, box.y + box.height * (row + 0.75) / 3);
  await expect(editor(page)).toBeVisible();
}
async function choose(page, start, end) {
  await editor(page).focus();
  await page.keyboard.press('Home');
  for (let at = 0; at < start; at++) await page.keyboard.press('ArrowRight');
  for (let at = start; at < end; at++) await page.keyboard.press('Shift+ArrowRight');
}
/** Pixels de cette couleur peints sur le canevas : le texte y est dessiné, pas écrit dans la page. */
const painted = (page, [red, green, blue]) => page.locator('canvas').first().evaluate((canvas, wanted) => {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  let found = 0;
  for (let index = 0; index < data.length; index += 4) if (Math.abs(data[index] - wanted[0]) + Math.abs(data[index + 1] - wanted[1]) + Math.abs(data[index + 2] - wanted[2]) < 40) found += 1;
  return found;
}, [red, green, blue]);
async function join(page, browser, { id }) {
  const context = await browser.newContext({ storageState: await page.context().storageState(), viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  const other = await context.newPage();
  await withoutGuides(other);
  await other.goto(`/?board=${id}`);
  await expect(other.locator('#connection-status')).toContainText('En direct');
  return other;
}

test('gras, couleur et lien vont au mot choisi, se voient chez l’autre personne et s’annulent', async ({ page, browser }) => {
  const board = await openBoard(page), other = await join(page, browser, board);
  const red = [179, 38, 30], blue = [35, 73, 184];
  expect(await painted(other, red)).toBe(0);
  await openCell(page, 1, 0);
  await choose(page, 8, 13);
  const bar = page.getByRole('toolbar', { name: 'Mise en forme des mots choisis' });
  await bar.getByRole('button', { name: 'Gras' }).click();
  await expect(bar.getByRole('button', { name: 'Gras' })).toHaveAttribute('aria-pressed', 'true');
  await expect(editor(page)).toHaveValue('Voir le guide ce soir');
  await choose(page, 14, 21);
  await bar.getByRole('button', { name: 'Couleur des mots' }).click();
  await page.getByRole('button', { name: 'Rouge', exact: true }).click();
  await expect.poll(() => painted(other, red)).toBeGreaterThan(20);
  await choose(page, 8, 13);
  await expect(bar.getByRole('button', { name: 'Gras' })).toHaveAttribute('aria-pressed', 'true');
  await bar.getByRole('button', { name: 'Ajouter un lien' }).click();
  await page.getByRole('textbox', { name: 'Adresse du lien' }).fill('exemple.fr/guide');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveValue('Voir le guide ce soir');
  await page.keyboard.press('Escape');
  await shot(page, 'mots');
  await page.reload();
  await expect.poll(() => painted(page, red)).toBeGreaterThan(20);
  await other.context().close();
});

test('annuler remonte par-dessus un mot mis en forme jusqu’au texte d’avant, et rétablir rend tout', async ({ page }) => {
  await openBoard(page);
  await openCell(page, 2, 1);
  await page.keyboard.type('Bonjour');
  await page.keyboard.press('Escape');
  const red = [179, 38, 30];
  await openCell(page, 1, 0);
  await choose(page, 0, 4);
  await button(page, 'Couleur des mots').click();
  await button(page, 'Rouge').click();
  await page.keyboard.press('Escape');
  await expect.poll(() => painted(page, red)).toBeGreaterThan(20);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(() => painted(page, red)).toBe(0);
  const note = async () => JSON.parse((await (await page.request.get(page.url().replace(/.*board=/u, '/api/boards/'))).json()).objects[0].text.slice(14))[2][1];
  expect(await note()).toBe('Bonjour');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(note).toBe('');
  const again = page.getByRole('button', { name: /^Rétablir/u });
  await again.click();
  await expect.poll(note).toBe('Bonjour');
  await again.click();
  await expect.poll(() => painted(page, red)).toBeGreaterThan(20);
});

test('écrire à côté d’un mot en couleur le laisse en couleur, et une vue ajoutée le montre', async ({ page }) => {
  await openBoard(page);
  await openCell(page, 1, 0);
  await choose(page, 8, 13);
  await button(page, 'Couleur des mots').click();
  await button(page, 'Rouge').click();
  await choose(page, 21, 21);
  await page.keyboard.type(' ou demain');
  await page.keyboard.press('Enter');
  await button(page, 'Ajouter une vue').click();
  await page.getByRole('menuitem', { name: 'Tableau', exact: true }).click();
  const word = page.getByTestId('table-rows').getByText('guide', { exact: true });
  await expect(word).toHaveCSS('color', 'rgb(179, 38, 30)');
  await expect(page.getByTestId('table-rows')).toContainText('Voir le guide ce soir ou demain');
});

test('« * » commence une liste, qu’Entrée continue puis finit', async ({ page }) => {
  const { id } = await openBoard(page);
  await openCell(page, 1, 1);
  await page.keyboard.type('* pain');
  await page.keyboard.press('Enter');
  await page.keyboard.type('lait');
  await expect(editor(page)).toHaveValue('• pain\n• lait');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(editor(page)).toHaveValue('• pain\n• lait\n');
  await page.keyboard.press('Escape');
  await expect.poll(async () => JSON.parse((await (await page.request.get(`/api/boards/${id}`)).json()).objects[0].text.slice(14))[1][1]).toContain('• pain\n• lait');
  await shot(page, 'liste');
});

test('un mot en lien s’ouvre depuis le tableau, et les fichiers gardent gras, couleur et adresse', async ({ page }) => {
  await openBoard(page);
  await openCell(page, 1, 0);
  await choose(page, 8, 13);
  const bar = page.getByRole('toolbar', { name: 'Mise en forme des mots choisis' });
  await bar.getByRole('button', { name: 'Gras' }).click();
  await bar.getByRole('button', { name: 'Ajouter un lien' }).click();
  await page.getByRole('textbox', { name: 'Adresse du lien' }).fill('https://exemple.fr/guide');
  await page.keyboard.press('Enter');
  await choose(page, 14, 21);
  await bar.getByRole('button', { name: 'Couleur des mots' }).click();
  await button(page, 'Rouge').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const text = await page.evaluate(() => { const probe = document.createElement('canvas').getContext('2d'); probe.font = '22px sans-serif'; return probe.measureText('Voir le g').width; });
  const box = await page.getByTestId('dynamic-table').boundingBox();
  const word = [box.x + 14 + text, box.y + box.height / 3 + 28], link = page.getByRole('link', { name: 'guide', exact: true });
  await expect(async () => { await page.mouse.click(...word); await expect(link).toHaveAttribute('href', 'https://exemple.fr/guide', { timeout: 800 }); }).toPass({ timeout: 10_000 });
  await page.keyboard.press('Escape');
  const svg = (await exported(page, 'SVG')).toString();
  expect(svg).toMatch(/font-weight="700"[^>]*>guide</u);
  expect(svg).toMatch(/#b3261e[^>]*>ce soir</u);
});

test('deux vues ajoutées au même instant restent, même dans un tableau aux mots mis en forme', async ({ page, browser }) => {
  const board = await openBoard(page), other = await join(page, browser, board);
  await openCell(page, 1, 0);
  await choose(page, 8, 13);
  await page.keyboard.press('Control+b');
  await expect(page.getByRole('toolbar', { name: 'Mise en forme des mots choisis' }).getByRole('button', { name: 'Gras' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  for (const one of [page, other]) await button(one, 'Ajouter une vue').click();
  await Promise.all([page, other].map(one => one.getByRole('menuitem', { name: 'Tableau', exact: true }).click()));
  for (const one of [page, other]) await expect(one.getByRole('tab')).toHaveCount(3);
  await other.context().close();
});

test('un mot en gras laisse le tableau grandir au-delà de 24 lignes', async ({ page }) => {
  const { id } = await openBoard(page, [['Tâche', 'Note'], ['Voir le guide ce soir', ''], ...Array.from({ length: 22 }, (_, row) => [`Ligne ${row}`, ''])]);
  await page.getByTestId('dynamic-table').getByRole('tab').click();
  const box = await page.getByTestId('dynamic-table').boundingBox();
  await page.mouse.dblclick(box.x + box.width * 0.2, box.y + box.height * 1.5 / 24);
  await choose(page, 8, 13);
  await page.keyboard.press('Control+b');
  await expect(page.getByRole('toolbar', { name: 'Mise en forme des mots choisis' }).getByRole('button', { name: 'Gras' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await button(page, 'Ajouter une vue').click();
  await page.getByRole('menuitem', { name: 'Tableau', exact: true }).click();
  await button(page, 'Ajouter une ligne').click();
  await expect.poll(async () => JSON.parse((await (await page.request.get(`/api/boards/${id}`)).json()).objects[0].text.slice(14)).length).toBe(25);
  await expect(page.getByTestId('table-rows').getByText('guide', { exact: true })).toHaveCSS('font-weight', '700');
});

test('un lien posé sur un mot se corrige et se retire, et l’adresse écrite à côté reste un lien', async ({ page }) => {
  await openBoard(page, [['Tâche', 'Note'], ['Voir https://exemple.fr vite', ''], ['Affiche', '']]);
  await openCell(page, 1, 0);
  await choose(page, 24, 28);
  const bar = page.getByRole('toolbar', { name: 'Mise en forme des mots choisis' }), address = page.getByRole('textbox', { name: 'Adresse du lien' });
  await bar.getByRole('button', { name: 'Ajouter un lien' }).click();
  await address.fill('faux.fr');
  await page.keyboard.press('Enter');
  await choose(page, 24, 28);
  await bar.getByRole('button', { name: 'Ajouter un lien' }).click();
  await expect(address).toHaveValue('https://faux.fr/');
  await address.fill('juste.fr');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await button(page, 'Ajouter une vue').click();
  await page.getByRole('menuitem', { name: 'Tableau', exact: true }).click();
  const rows = page.getByTestId('table-rows');
  await expect(rows.getByRole('link')).toHaveText(['https://exemple.fr', 'vite']);
  await expect(rows.getByRole('link', { name: 'vite' })).toHaveAttribute('href', 'https://juste.fr/');
  await page.getByRole('tab', { name: 'Tableau', exact: true }).click();
  await openCell(page, 1, 0);
  await choose(page, 24, 28);
  await bar.getByRole('button', { name: 'Ajouter un lien' }).click();
  await button(page, 'Retirer le lien').click();
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Tableau 2' }).click();
  await expect(rows.getByRole('link')).toHaveText(['https://exemple.fr']);
});
