import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { chooseBarCommand, createBoardByApi, openAtStartView, openBoardMenu, openBoardSettings, openCommandPalette, registerByApi } from './support.mjs';
import { fingers } from './touch-support.mjs';

test.use({ actionTimeout: 10_000, reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');
const at = (address, y) => ({ x: address * 256 + 1, y });
const letters = name => { const bytes = Buffer.from(name); return Array.from({ length: Math.ceil(bytes.length / 3) }, (_, index) => at(9600 + index, (bytes[index * 3] << 16) + ((bytes[index * 3 + 1] ?? 0) << 8) + (bytes[index * 3 + 2] ?? 0))); };
/** Tâche, choix, date. */
const dynamic = x => ({ id: randomUUID(), type: 'table', x, y: -100, w: 660, h: 180, stroke: '#c9ccd8', strokeWidth: 1,
  text: `canevif/table\n${JSON.stringify([['Tâche', 'État', 'Jour', 'Vu'], ['Alpha', 'À faire', '', ''], ['Beta', 'Fait', '', '']])}`, points: [at(9500, 1), at(9511, 17), at(9512, 3), at(9513, 2), ...letters('Équipe')] });
async function board(page, objects = [], background) {
  await registerByApi(page, 'Anne Affichage');
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Affichage', objects, ...(background && { background }) } })).json();
  await openAtStartView(page, id);
  return id;
}
/** Rapport de contraste WCAG du texte d’un élément sur le premier fond plein autour de lui. */
const contrast = (target, against) => target.evaluate((element, against) => {
  const read = color => { const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); c.fillStyle = color; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data]; };
  const light = ([r, g, b]) => [r, g, b].map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  let ground = against && read(against);
  for (let node = element; node && !ground; node = node.parentElement) { const color = read(getComputedStyle(node).backgroundColor); if (color[3] === 255) ground = color; }
  const [high, low] = [light(read(getComputedStyle(element).color)), light(ground)].sort((a, b) => b - a);
  return (high + .05) / (low + .05);
}, against);

test('H109 les raccourcis des menus se lisent sur la ligne choisie', async ({ page }) => {
  await board(page);
  const row = (await openBoardMenu(page)).getByRole('button').filter({ has: page.locator('kbd') }).first();
  await page.keyboard.press('Shift');
  await row.focus();
  expect(await contrast(row.locator('kbd').first())).toBeGreaterThanOrEqual(4.5);
});

test('H100 numéros de ligne sur un fond foncé', async ({ page }) => {
  await board(page, [dynamic(-330)]);
  const settings = await openBoardSettings(page);
  await page.locator('input[name=board-color][value=night]').check();
  await button(page, 'Enregistrer').click();
  await expect(page.locator('.canvas-area')).toHaveAttribute('data-dark', 'true');
  void settings;
  expect(await contrast(page.locator('.dynamic-table__numbers span').first(), '#1b2430')).toBeGreaterThanOrEqual(4.5);
});

test('H2 contraste élevé : les pastilles gardent leur couleur, l’outil choisi son cadre', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit ne connaît pas forced-colors.');
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await board(page);
  await button(page, 'Post-it (N)').click();
  const colors = await page.locator('.sticky-palette-colors button').evaluateAll(all => all.slice(0, 8).map(item => [item, ...item.querySelectorAll('*')].map(node => getComputedStyle(node).backgroundColor).join('|')));
  expect(new Set(colors).size).toBeGreaterThan(4);
  await page.keyboard.press('Escape');
  await button(page, 'Déplacer la vue (H)').click();
  await expect(button(page, 'Déplacer la vue (H)')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(720, 450);
  expect(await button(page, 'Déplacer la vue (H)').evaluate(tool => getComputedStyle(tool).outlineStyle)).toBe('solid');
});

test('H63 la fenêtre Actions dit ce qui est actif', async ({ page }) => {
  await board(page);
  const palette = await openCommandPalette(page);
  await palette.getByRole('combobox').or(palette.getByRole('textbox')).or(palette.getByRole('searchbox')).first().fill('commentaires');
  await expect(palette.locator('button[aria-label="Afficher les commentaires"]')).toHaveAttribute('aria-pressed', 'true');
});

test('H78 atteindre une colonne au clavier ne fait pas glisser le tableau', async ({ page }) => {
  await board(page, [dynamic(300)]);
  await page.keyboard.press('Shift');
  const area = page.locator('.canevif-canvas');
  for (const name of [/^Type de Vu/u, /^Trier par Vu/u]) await page.getByRole('button', { name }).first().evaluate(target => target.focus());
  expect(await area.evaluate(element => [element.scrollLeft, element.scrollTop])).toEqual([0, 0]);
});

test('H95 une liste ouverte cache les outils du tableau', async ({ page }) => {
  await board(page, [dynamic(-330)]);
  const layer = await page.getByTestId('dynamic-table').first().boundingBox();
  await page.waitForTimeout(400);
  for (let n = 0; n < 2; n++) await page.mouse.click(layer.x + layer.width * .35, layer.y + layer.height * .5);
  await expect(page.getByTestId('table-picker')).toBeVisible();
  // Tout ce que la liste montre est à elle.
  expect(await page.getByTestId('table-picker').evaluate(picker => {
    const box = picker.getBoundingClientRect();
    for (let x = box.left + 4; x < box.right; x += 6) for (let y = box.top + 4; y < box.bottom; y += 4) if (!picker.contains(document.elementFromPoint(x, y))) return document.elementFromPoint(x, y)?.outerHTML.slice(0, 90);
    return 'libre';
  })).toBe('libre');
});

test('H108 le message du croquis a ses espaces', async ({ page }) => {
  await board(page, [{ id: randomUUID(), type: 'sticky', text: 'Texte', x: -80, y: -80, w: 160, h: 160 }]);
  await canvas(page).focus();
  await page.keyboard.press('Control+a');
  await canvas(page).press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Passer au croquis', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('le croquis. Ctrl+Z');
});

test('H116 les notes du présentateur restent dans leur cadre au téléphone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await board(page, [{ id: randomUUID(), type: 'frame', text: 'Étape', x: -150, y: -100, w: 300, h: 200 }]);
  await button(page, 'Plus de commandes').click();
  await page.getByRole('menuitem', { name: 'Présenter', exact: true }).click();
  await chooseBarCommand(page, 'Notes du présentateur');
  const field = page.locator('.presenter-notes textarea');
  await field.pressSequentially('Bonjour');
  await page.waitForTimeout(400);
  const [inner, outer] = await field.evaluate(element => [element.getBoundingClientRect().right, element.closest('.presenter-notes').parentElement.getBoundingClientRect().right]);
  expect(inner).toBeLessThanOrEqual(outer + 1);
});

test('H40, H41 et H42 accueil et profil', async ({ page }) => {
  await registerByApi(page, 'Anne Affichage');
  const long = `${'L'.repeat(110)}😀`;
  await createBoardByApi(page, long);
  await page.goto('/');
  await button(page, `Actions de « ${long} »`).click();
  await page.getByRole('menuitem', { name: 'Dupliquer', exact: true }).click();
  const window = page.locator('dialog[open]');
  expect(await window.getByRole('textbox').first().inputValue()).toMatch(/^L{110} \(copie\)$/u);
  await window.getByRole('button', { name: /^(Dupliquer|Créer)/u }).click();
  const toast = page.locator('.toast').first();
  await expect(toast).toBeVisible();
  expect(await toast.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
  await page.goto('/#compte=profil');
  await expect(page.getByRole('heading', { name: 'Mot de passe', level: 2 })).toBeVisible();
});

for (const [name, open] of Object.entries({
  réglages: page => openBoardSettings(page).then(() => page.getByRole('dialog')),
  discussion: page => openBoardMenu(page).then(async menu => { await button(menu, 'Discussion du tableau').click(); return page.locator('.side-panel'); }),
  accueil: async page => { await page.goto('/'); await page.locator('#create-board').click(); return page.getByRole('dialog'); },
})) test(`H61 au doigt, les champs font 16 px : ${name}`, async ({ browser, baseURL, browserName }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, ...(browserName !== 'firefox' && { isMobile: true }), locale: 'fr-FR' });
  try {
    const page = await context.newPage();
    test.skip(browserName === 'firefox', 'Firefox n’émule pas un pointeur grossier.');
    await board(page);
    const fields = (await open(page)).locator('input:not([type=checkbox], [type=radio], [type=range], [type=color], [type=file]), textarea, select');
    await expect(fields.first()).toBeVisible();
    for (const size of await fields.evaluateAll(all => all.filter(field => field.getClientRects().length).map(field => Number.parseFloat(getComputedStyle(field).fontSize)))) expect(size).toBeGreaterThanOrEqual(16);
  } finally { await context.close(); }
});

for (const kind of ['post-it', 'cellule']) test(`H15 pincer sur la saisie : ${kind}`, async ({ browser, baseURL, browserName }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1024, height: 900 }, hasTouch: true, ...(browserName !== 'firefox' && { isMobile: true }), locale: 'fr-FR', reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await board(page, [kind === 'post-it' ? { id: randomUUID(), type: 'sticky', text: 'Texte', x: -150, y: -150, w: 300, h: 300 }
      : { id: randomUUID(), type: 'table', x: -200, y: -200, w: 400, h: 400, text: 'canevif/table\n[["a"]]' }]);
    const box = await canvas(page).boundingBox(), middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.dblclick(middle.x, middle.y);
    const editor = page.getByTestId(kind === 'post-it' ? 'canvas-editor' : 'table-cell-editor').or(page.locator('.canevif-canvas__editor:not([data-typing-field])')).first();
    await expect(editor).toBeVisible();
    const zoom = () => page.locator('.zoom-percent').textContent().then(Number.parseFloat);
    const before = await zoom(), touch = await fingers(page);
    await touch.down({ x: middle.x - 15, y: middle.y }, { x: middle.x + 15, y: middle.y + 20 });
    for (const step of [20, 50, 90]) await touch.move({ x: middle.x - 15 - step, y: middle.y - step }, { x: middle.x + 15 + step, y: middle.y + 20 + step });
    await touch.up();
    await expect.poll(zoom).toBeGreaterThan(before * 1.2);
    expect(await page.evaluate(() => window.visualViewport.scale)).toBeCloseTo(1, 1);
  } finally { await context.close(); }
});
