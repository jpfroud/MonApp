import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { grantByApi, openAtStartView, registerByApi, slowReceipts, writeAs } from './support.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const at = (address, y) => ({ x: address * 256 + 1, y });
const lines = [['Tâche', 'Note'], ['Salle', ''], ['Badges', '']];
const field = page => page.getByTestId('table-cell-editor');
const bar = page => page.getByRole('toolbar', { name: 'Mise en forme de la cellule', exact: true });
const mark = (page, name) => bar(page).getByRole('button', { name, exact: true });

async function start(page, { w = 480 } = {}) {
  await registerByApi(page, 'Anne Barre');
  const table = { id: randomUUID(), type: 'table', x: -w / 2, y: -84, w, h: 168, stroke: '#c9ccd8', strokeWidth: 1,
    text: `canevif/table\n${JSON.stringify(lines)}`, points: [at(9500, 1)] };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Barre de cellule', objects: [table] } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  await openAtStartView(page, id);
  // Un premier clic choisit le tableau, le suivant une cellule.
  const whole = await page.getByTestId('dynamic-table').boundingBox();
  await page.mouse.click(whole.x + whole.width * .2, whole.y + whole.height * .83);
  await expect(page.getByRole('button', { name: /^Renommer le tableau/u })).toBeVisible();
  const read = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.find(object => object.id === table.id);
  return { id, read, rows: async () => JSON.parse((await read()).text.split('\n').slice(1).join('\n')),
    /** Un clic choisit la cellule, un second y écrit. */
    async write(row, column) {
      const box = await page.getByTestId('dynamic-table').boundingBox();
      const point = [box.x + box.width * (column + .4) / 2, box.y + box.height * (row + .5) / 3];
      await page.mouse.click(...point);
      await expect(field(page)).toBeFocused();
      await page.mouse.click(...point);
      await expect(bar(page)).toBeVisible();
    } };
}

test('la barre met en forme la cellule sans quitter la saisie, au clic et au clavier', async ({ page }) => {
  const table = await start(page);
  const box = await page.getByTestId('dynamic-table').boundingBox();
  await page.mouse.click(box.x + box.width * .7, box.y + box.height / 2);
  // Une cellule seulement choisie garde la barre du tableau, sans celle-ci.
  await expect(field(page)).toBeFocused();
  await expect(bar(page)).toHaveCount(0);
  await table.write(1, 1);
  const before = JSON.stringify((await table.read()).points);
  await page.keyboard.type('Plan');
  // La frappe continue aussitôt, sans attendre l’enregistrement.
  await mark(page, 'Gras').click();
  await page.keyboard.type(' B');
  await expect(mark(page, 'Gras')).toHaveAttribute('aria-pressed', 'true');
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue('Plan B');
  await mark(page, 'Italique').click();
  await mark(page, 'Code').click();
  await expect(field(page)).toHaveCSS('font-weight', /^(700|bold)$/u);
  await expect(field(page)).toHaveCSS('font-style', 'italic');
  await expect(field(page)).toHaveCSS('font-family', /mono/iu);
  await expect.poll(table.rows).toEqual([lines[0], ['Salle', 'Plan B'], lines[2]]);
  expect(JSON.stringify((await table.read()).points)).not.toBe(before);
  // Au clavier : Alt+F10 entre dans la barre, Échap rend la cellule.
  await page.keyboard.press('Alt+F10');
  await expect(mark(page, 'Gras')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(mark(page, 'Gras')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Escape');
  await expect(field(page)).toBeFocused();
  await expect(field(page)).toHaveValue('Plan B');
});

test('« Ajouter un lien » écrit l’adresse au curseur et refuse une adresse incomplète', async ({ page }) => {
  const table = await start(page);
  await table.write(1, 1);
  await page.keyboard.type('Voir ici');
  for (let index = 0; index < 4; index += 1) await page.keyboard.press('ArrowLeft');
  await mark(page, 'Ajouter un lien').click();
  const address = bar(page).getByRole('textbox', { name: 'Adresse du lien', exact: true });
  await expect(address).toBeFocused();
  await address.fill('exemple');
  await page.keyboard.press('Enter');
  await expect(bar(page).getByRole('alert')).toHaveText('Adresse web incomplète.');
  await address.fill('https://exemple.fr/plan');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await table.rows())[1][1]).toBe('Voir https://exemple.fr/plan ici');
  await expect(field(page)).toBeFocused();
});

test('sur un en-tête la barre passe dessous ; à 390 px elle reste entière, et une autre personne voit le résultat', async ({ page, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const table = await start(page, { w: 340 });
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block' });
  try {
    const guest = await other.newPage();
    const email = await registerByApi(guest, 'Noé Barre');
    await grantByApi(page, table.id, email, 'editor');
    await openAtStartView(guest, table.id, undefined, page);
    await table.write(0, 0);
    const header = await field(page).boundingBox();
    expect((await bar(page).boundingBox()).y).toBeGreaterThanOrEqual(header.y + header.height - 1);
    await page.keyboard.press('Escape');
    await table.write(1, 1);
    for (const open of [false, true]) {
      if (open) await mark(page, 'Ajouter un lien').click();
      const box = await bar(page).boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
    }
    await page.keyboard.type('exemple');
    // L’autre personne insère une ligne au-dessus : l’adresse en cours reste, et part dans la bonne cellule.
    const { text } = await table.read(), inserted = [lines[0], ['Traiteur', ''], ...lines.slice(1)];
    await writeAs(guest, table.id, { kind: 'update', objectId: (await table.read()).id, expectedText: text, patch: { text: `canevif/table\n${JSON.stringify(inserted)}` } });
    await expect(field(page)).toHaveAttribute('aria-label', 'Cellule B3');
    await page.keyboard.type('.fr');
    await page.keyboard.press('Enter');
    await expect(field(page)).toBeFocused();
    await mark(page, 'Gras').click();
    await expect.poll(async () => (await table.rows())[2][1]).toBe('https://exemple.fr/');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/cellule-390.png` });
    const box = await guest.getByTestId('dynamic-table').boundingBox();
    const point = [box.x + box.width * .7, box.y + box.height * .625];
    await guest.mouse.click(...point);
    await expect(guest.getByRole('button', { name: /^Renommer le tableau/u })).toBeVisible();
    await guest.mouse.click(...point);
    // Le texte est devenu un vrai lien chez l’autre personne : le clic ouvre sa fiche.
    await expect(guest.getByRole('link', { name: 'https://exemple.fr/', exact: true })).toHaveAttribute('href', 'https://exemple.fr/');
  } finally { await other.close(); }
});

test('la frappe qui suit aussitôt Ctrl+B part du texte déjà écrit', async ({ page }) => {
  const table = await start(page);
  await table.write(1, 1);
  let text = '';
  // La mise en forme enregistre le texte ; la lettre suivante peut tomber avant que le tableau ne le porte.
  for (let index = 0; index < 24; index += 1) {
    const word = `m${index} `;
    await page.keyboard.type(word);
    await page.keyboard.press(index % 2 ? 'Control+i' : 'Control+b');
    text += word;
  }
  await expect(field(page)).toHaveValue(text);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows())[1][1]).toBe(text);
  await expect(page.getByText('vient d’être modifiée par quelqu’un d’autre')).toHaveCount(0);
});

const paste = (page, text) => field(page).evaluate((element, value) => {
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', value);
  const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
  // Firefox refuse un presse-papiers fourni au constructeur.
  if (!event.clipboardData?.getData('text/plain')) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  element.dispatchEvent(event);
}, text);

test('une invitation ne s’écrit pas en clair dans une cellule, ni collée ni ajoutée comme lien', async ({ page }) => {
  const table = await start(page);
  const secret = `${new URL(page.url()).origin}/#invite=${'a'.repeat(43)}`;
  await table.write(1, 1);
  await page.keyboard.type('Voir ');
  await paste(page, `ici ${secret} demain`);
  await expect(field(page)).toHaveValue('Voir ici Tableau Canevif demain');
  await expect(page.getByText('Une invitation Canevif est remplacée')).toBeVisible();
  await mark(page, 'Ajouter un lien').click();
  const address = bar(page).getByRole('textbox', { name: 'Adresse du lien' });
  await address.fill(secret);
  await address.press('Enter');
  await expect(bar(page).getByRole('alert')).toContainText('Ce lien donne un accès');
  await address.press('Escape');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await table.rows())[1][1]).toBe('Voir ici Tableau Canevif demain');
  // Une plage de tableur passe par la même règle.
  await table.write(1, 0);
  await paste(page, `Accès\t${secret}\nBadge\tprêt`);
  await expect.poll(table.rows).toEqual([lines[0], ['Accès', 'Tableau Canevif'], ['Badge', 'prêt']]);
  expect(JSON.stringify(await table.read())).not.toContain('invite=');
});

test('après un refus, le lien demandé ne s’ajoute pas au texte de l’autre personne', async ({ page, browser }) => {
  const table = await start(page);
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block' });
  try {
    const guest = await other.newPage();
    await grantByApi(page, table.id, await registerByApi(guest, 'Noé Barre'), 'editor');
    await openAtStartView(guest, table.id, undefined, page);
    await table.write(1, 1);
    await page.keyboard.type('Le mien');
    const { text, id } = await table.read();
    const theirs = [lines[0], ['Salle', 'Le sien'], lines[2]];
    await writeAs(guest, table.id, { kind: 'update', objectId: id, expectedText: text, patch: { text: `canevif/table\n${JSON.stringify(theirs)}` } });
    await expect.poll(table.rows).toEqual(theirs);
    // Laisse la modification arriver sous la saisie.
    await page.waitForTimeout(500);
    await mark(page, 'Ajouter un lien').click();
    // Le refus rend le texte à sa cellule, avec le curseur ; la demande de lien peut suivre.
    await expect(page.getByText('vient d’être modifiée par quelqu’un d’autre')).toBeVisible();
    await expect(field(page)).toBeFocused();
    const address = bar(page).getByRole('textbox', { name: 'Adresse du lien' });
    await address.fill('exemple.fr');
    await address.press('Enter');
    await expect(page.getByText('Votre texte n’est pas enregistré')).toBeVisible();
    await expect(field(page)).toHaveValue('Le mien');
    await mark(page, 'Gras').click();
    await expect(field(page)).toHaveValue('Le mien');
    await page.waitForTimeout(500);
    expect(await table.rows()).toEqual(theirs);
  } finally { await other.close(); }
});

for (const count of [2, 3]) test(`${count} cellules refusées à la suite : tous les textes reviennent dans une fenêtre, à copier`, async ({ page, browser }) => {
  const network = await slowReceipts(page);
  const table = await start(page);
  const other = await browser.newContext({ baseURL: test.info().project.use.baseURL, serviceWorkers: 'block' });
  try {
    const guest = await other.newPage();
    await grantByApi(page, table.id, await registerByApi(guest, 'Noé Barre'), 'editor');
    await openAtStartView(guest, table.id, undefined, page);
    network.hold();
    const { text: known, id } = await table.read();
    const theirs = [lines[0], ['Salle', 'Le sien'], ['Badges', 'Le sien aussi']];
    if (count === 3) theirs[0] = [lines[0][0], 'Encore le sien'];
    await writeAs(guest, table.id, { kind: 'update', objectId: id, expectedText: known, patch: { text: `canevif/table\n${JSON.stringify(theirs)}` } });
    await table.write(1, 1);
    await page.keyboard.type('Premier texte');
    await table.write(2, 1);
    await page.keyboard.type('Second texte');
    if (count === 3) {
      await table.write(0, 1);
      await page.keyboard.type('Troisième texte');
    }
    await page.keyboard.press('Tab');
    network.resume();
    const returned = page.getByRole('dialog', { name: /^Textes? non ajoutés?$/u });
    const text = returned.getByRole('textbox', { name: 'Votre texte' });
    for (const mine of ['Premier texte', 'Second texte', 'Troisième texte'].slice(0, count)) await expect(text).toHaveValue(new RegExp(mine, 'u'));
    // Ils attendent d’être lus : un message, lui, s’effaçait.
    await page.waitForTimeout(6000);
    await expect(text).toHaveValue(/Premier texte/u);
    await returned.getByRole('button', { name: 'Fermer', exact: true }).last().click();
    await expect(returned).toHaveCount(0);
    expect(await table.rows()).toEqual(theirs);
  } finally { await other.close(); }
});

test('la molette avance aussi sur la ligne qui sépare deux rangées', async ({ page }) => {
  await start(page);
  const line = page.getByTestId('table-line-row-0').first();
  await expect(line).toBeAttached();
  const place = async () => (await page.getByTestId('dynamic-table').boundingBox()).y;
  const before = await place();
  await line.evaluate(element => {
    const { x, y } = element.getBoundingClientRect();
    element.dispatchEvent(new WheelEvent('wheel', { deltaY: 40, deltaX: 3, clientX: x + 20, clientY: y + 1, bubbles: true, cancelable: true }));
  });
  await expect.poll(async () => Math.abs(await place() - before)).toBeGreaterThan(5);
});
