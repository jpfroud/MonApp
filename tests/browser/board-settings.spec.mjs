import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openBoardMenu, openBoardSettings, openCommandPalette, registerByApi, showBoardOptionsGroup, undoReady } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const settings = view => view.getByRole('dialog', { name: 'Réglages du tableau', exact: true });

async function open(page, id) {
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
}

/** Colle ce texte comme le ferait le clavier. */
const paste = (page, text) => page.getByTestId('board-canvas').evaluate((canvas, value) => {
  const clipboardData = new DataTransfer();
  clipboardData.setData('text/plain', value);
  canvas.focus();
  // Firefox vide les données confiées au constructeur.
  const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  canvas.dispatchEvent(event);
}, text);

for (const width of [390, 1440]) {
  test(`the shared settings are saved together at ${width}px`, async ({ page, browser, baseURL }) => {
    await page.setViewportSize({ width, height: 768 });
    await registerByApi(page, 'Camille Réglages');
    const id = await createBoardByApi(page, 'Avant');
    const editor = await browser.newPage({ baseURL, viewport: { width, height: 768 } });
    try {
      await grantByApi(page, id, await registerByApi(editor, 'Élie Éditeur'), 'editor');
      await Promise.all([open(page, id), open(editor, id)]);

      const general = await openBoardSettings(page);
      const save = button(settings(page), 'Enregistrer');
      await expect(save).toBeDisabled();
      const bounds = await settings(page).boundingBox();
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(768);

      const name = general.getByLabel('Nom du tableau');
      await name.fill('  ');
      await expect(save).toBeDisabled();
      await name.fill('Après');
      await expect(save).toBeEnabled();
      await expect(general.getByRole('radio', { name: 'Brume', exact: true })).toBeChecked();
      await general.getByRole('radio', { name: 'Nuit', exact: true }).check();
      await general.getByRole('radio', { name: 'Personnalisée', exact: true }).check();
      await general.getByLabel('Largeur').fill('10');
      await expect(save).toBeDisabled();
      await general.getByLabel('Largeur').fill('3000');
      await general.getByLabel('Hauteur').fill('2000');
      await general.getByLabel('Son du minuteur').selectOption({ label: 'Cloche' });
      await expect(button(general, 'Écouter')).toBeEnabled();
      await general.getByRole('radio', { name: 'Voyage', exact: true }).check();
      await general.getByRole('checkbox', { name: /^Transformer les liens collés/u }).uncheck();
      await save.click();
      await expect(settings(page)).toHaveCount(0);
      await expect(page.getByText('Réglages enregistrés.')).toBeVisible();

      await page.reload();
      await expect(page.locator('#connection-status')).toContainText('En direct');
      const again = await openBoardSettings(page);
      await expect(again.getByLabel('Nom du tableau')).toHaveValue('Après');
      await expect(again.getByRole('radio', { name: 'Nuit', exact: true })).toBeChecked();
      await expect(again.getByLabel('Largeur')).toHaveValue('3000');
      await expect(again.getByLabel('Hauteur')).toHaveValue('2000');
      await expect(again.getByLabel('Son du minuteur')).toHaveValue('bell');
      await expect(again.getByRole('radio', { name: 'Voyage', exact: true })).toBeChecked();
      await expect(again.getByRole('checkbox', { name: /^Transformer les liens collés/u })).not.toBeChecked();
      await expect(save).toBeDisabled();

      // L’éditeur change la couleur, rien d’autre : le reste revient au propriétaire.
      const theirs = await openBoardSettings(editor);
      await expect(theirs.getByRole('radio', { name: 'Nuit', exact: true })).toBeChecked();
      await expect(theirs.getByRole('radio')).toHaveCount(4);
      await expect(theirs.getByLabel('Nom du tableau')).toHaveCount(0);
      await expect(theirs.getByRole('checkbox')).toHaveCount(0);
    } finally { await editor.close(); }
  });
}

test('a pasted link becomes a card, or stays a text when the owner prefers', async ({ page }) => {
  await registerByApi(page, 'Camille Liens');
  const id = await createBoardByApi(page, 'Liens');
  await open(page, id);
  const types = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.map(({ type }) => type);
  await paste(page, 'https://example.test/guide');
  await expect.poll(async () => (await types()).length).toBe(1);
  const [card] = await types();
  expect(card).not.toBe('text');
  const general = await openBoardSettings(page);
  await general.getByRole('checkbox', { name: /^Transformer les liens collés/u }).uncheck();
  await button(settings(page), 'Enregistrer').click();
  await expect(settings(page)).toHaveCount(0);
  await paste(page, 'https://example.test/annexe');
  await expect.poll(types).toEqual([card, 'text']);
});

test('every command of the settings window is also in the actions window', async ({ page }) => {
  await registerByApi(page, 'Camille Commandes');
  await open(page, await createBoardByApi(page, 'Commandes'));
  await openBoardSettings(page);
  const names = [];
  // Listes lues par balise : lues par rôle, elles font planter le Firefox des essais.
  const tabs = page.locator('.board-settings nav button');
  for (const label of (await tabs.allTextContents()).filter(label => label !== 'Général')) {
    await openBoardSettings(page, label);
    names.push(...await page.locator('.board-settings__panel button').allTextContents());
  }
  expect(names.length).toBeGreaterThan(20);
  await button(settings(page), 'Fermer').click();
  await openCommandPalette(page);
  const offered = new Set(await page.locator('.command-list button').evaluateAll(entries => entries.map(entry => entry.getAttribute('aria-label'))));
  expect(names.filter(name => !offered.has(name) && name !== 'Partager mon curseur')).toEqual([]);
  expect([...offered]).toEqual(expect.arrayContaining(['Masquer mon curseur', 'Renommer le tableau', 'Dupliquer le tableau', 'Archiver le tableau', 'Réglages du tableau']));
});

test('the information panel opens on hover, without a window', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 768 });
  await registerByApi(page, 'Camille Survol');
  await open(page, await createBoardByApi(page, 'Survol'));
  await button(page, 'Options du tableau').click();
  const panel = page.locator('#board-options-panel');
  await button(panel, 'Informations').hover();
  await expect(panel.locator('dl')).toContainText('Camille Survol');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await button(panel, 'Navigation').hover();
  await expect(button(panel, 'Détection automatique')).toHaveAccessibleDescription('Selon l’appareil qui défile.');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.getByTestId('board-canvas').hover();
  await page.mouse.wheel(0, 100);
  await expect(button(await showBoardOptionsGroup(page, 'Navigation'), 'Détection automatique')).toHaveAccessibleDescription(/^Reconnu : /u);
});

test('la neige tombe derrière les barres, pour soi seul, et se tait avec les animations réduites', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 768 });
  await registerByApi(page, 'Lou Flocon');
  const boardId = await createBoardByApi(page, 'Atelier d’hiver');
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const snow = page.getByTestId('snow');
  const line = async () => (await openBoardMenu(page)).getByRole('button', { name: 'Neige', exact: true });
  await expect(snow).toHaveCount(0);
  await (await line()).click();
  await expect(await line()).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(snow).toBeVisible();
  // Elle tombe : ce qui est peint change tout seul.
  const painted = () => snow.evaluate(canvas => canvas.toDataURL());
  const first = await painted();
  await expect.poll(painted).not.toBe(first);
  // Rien ne la touche : le bouton de la barre et le tableau reçoivent le pointeur.
  const { x, y, width, height } = await page.getByRole('button', { name: 'Post-it (N)', exact: true }).boundingBox();
  expect(await page.evaluate(([left, top]) => document.elementFromPoint(left, top).closest('button')?.getAttribute('aria-label'), [x + width / 2, y + height / 2])).toBe('Post-it (N)');
  expect(await page.evaluate(() => document.elementFromPoint(720, 200).closest('.snow'))).toBeNull();
  // Rendue touchable, elle couvre le tableau et reste sous la barre.
  await page.addStyleTag({ content: '.snow { pointer-events: auto !important; }' });
  expect(await page.evaluate(() => Boolean(document.elementFromPoint(720, 200).closest('.snow')))).toBe(true);
  expect(await page.evaluate(([left, top]) => document.elementFromPoint(left, top).closest('button')?.getAttribute('aria-label'), [x + width / 2, y + height / 2])).toBe('Post-it (N)');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(snow).toBeHidden();
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(await line()).toBeDisabled();
});

test('le journal montre la vignette de l’objet et déplie un lot, qui se récupère d’un clic', async ({ page }) => {
  await registerByApi(page, 'Lou Journal');
  const note = (text, x, color) => ({ id: crypto.randomUUID(), type: 'sticky', text, x, y: 0, w: 120, h: 120, color });
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Trois idées', objects: [note('Un', -200, '#ffb3c1'), note('Deux', 0, '#c5f0a4'), note('Trois', 200, '#fff1a5')] } });
  const { board } = await imported.json();
  const objects = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.map(({ text }) => text).sort();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await canvas.press('Control+a');
  await canvas.press('Delete');
  await expect.poll(objects).toEqual([]);

  await (await openBoardMenu(page)).getByRole('button', { name: 'Journal d’activité', exact: true }).click();
  const batch = page.locator('.activity-batch');
  const fold = batch.getByRole('button', { name: /a supprimé 3 objets/u });
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(batch.locator('.object-thumb[data-kind="sticky"]')).toHaveCount(3);
  await fold.press('Enter');
  await expect(batch.getByRole('listitem')).toHaveCount(3);
  await expect(batch.getByRole('listitem').locator('.object-thumb rect[fill="#ffb3c1"]')).toHaveCount(1);
  await batch.getByRole('button', { name: 'Récupérer les 3 objets', exact: true }).press('Enter');
  await expect.poll(objects).toEqual(['Deux', 'Trois', 'Un']);
  await expect(page.getByText('3 objets récupérés sur le tableau.', { exact: true })).toBeVisible();
  await expect(fold).toBeFocused();
  // Le lot revient et repart d’un seul geste.
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(objects).toEqual([]);
  await expect.poll(async () => { await canvas.press('Control+y'); return objects(); }).toEqual(['Deux', 'Trois', 'Un']);
});

test.describe('réponse simulée', () => {
  // Sans cela, WebKit laisse passer la requête par le service worker.
  test.use({ serviceWorkers: 'block' });
  test('un objet déjà récupéré ailleurs n’arrête pas le lot, et le journal en fait le compte', async ({ page }) => {
    await registerByApi(page, 'Lou Partage');
    const note = (text, x) => ({ id: crypto.randomUUID(), type: 'sticky', text, x, y: 0, w: 120, h: 120, color: '#fff1a5' });
    const { board } = await (await page.request.post('/api/boards/import', { data: { name: 'Lot', objects: [note('Un', -200), note('Deux', 0), note('Trois', 200)] } })).json();
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await page.getByTestId('board-canvas').press('Control+a');
    await page.getByTestId('board-canvas').press('Delete');
    await (await openBoardMenu(page)).getByRole('button', { name: 'Journal d’activité', exact: true }).click();
    let calls = 0;
    await page.route(/\/history\/\d+$/u, route => ++calls === 2
      ? route.fulfill({ status: 404, json: { error: { code: 'object_restore_unavailable', message: 'Cette suppression ne peut plus être récupérée.' } } }) : route.continue());
    await page.getByRole('button', { name: 'Récupérer les 3 objets', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('2 objets récupérés sur 3. Les autres ne sont plus récupérables.');
    await expect.poll(async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.length).toBe(2);
  });
});

test('« Gérer les personnes » ouvre la page du propriétaire à côté du tableau', async ({ page }) => {
  await registerByApi(page, 'Lou Accès');
  await open(page, await createBoardByApi(page, 'Équipe'));
  const opening = page.context().waitForEvent('page');
  await button(await showBoardOptionsGroup(page, 'Options'), 'Gérer les personnes').click();
  const people = await opening;
  await expect(people.getByRole('heading', { level: 1 })).toHaveText(/^Personnes de «\sÉquipe\s»$/u);
  await expect(people.getByRole('table', { name: 'Personnes ayant accès' }).getByText('Lou Accès')).toBeVisible();
  await expect(page.locator('#connection-status')).toContainText('En direct');
});
