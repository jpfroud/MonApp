import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import AxeBuilder from './axe.mjs';
import { createCanevifServer } from '../../server/index.mjs';
import { temporaryDatabase } from '../product/support.mjs';
import { chooseBarCommand, armTool, chooseContextCommand, chooseLibraryImport, chooseVersionAction, closeVersionHistory, grantByApi, makeBoard, openBoardSearch, openFacilitation, openVersionHistory, openWorkshopEntry, presentInWindow, register, registerByApi, selectFromSearch, setTimerDuration, share, openExport, showBoardOptionsGroup, showObjectProperties, sharingView, undoReady } from './support.mjs';

async function boardObjects(page, id) {
  const response = await page.request.get(`/api/boards/${id}`);
  expect(response.ok()).toBeTruthy();
  const { objects } = await response.json();
  return objects;
}

// Le centrage vise la surface que les barres et le volet laissent libre, pas le milieu du canevas.
async function freeCentreOffset(page) {
  return page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect();
    const compact = window.innerWidth < 840;
    const canvas = box('[data-testid="board-canvas"]');
    const panel = box('.side-panel-column');
    const left = compact ? canvas.left : Math.ceil(box('.board-toolbar').right);
    const right = compact || !panel.width ? canvas.right : Math.floor(panel.left);
    const top = box('.board-header').bottom;
    const bottom = box('.board-bottom').top;
    return { x: (left + right) / 2 - (canvas.left + canvas.right) / 2, y: (top + bottom) / 2 - (canvas.top + canvas.bottom) / 2 };
  });
}

async function showSelectionProperties(page) {
  await page.mouse.move(720, 30);
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Propriétés');
}

test('two editors see each other and retained work through the normal browser interface', async ({ page, browser, baseURL }) => {
  const peer = await browser.newContext({ baseURL });
  const collaborator = await peer.newPage();
  try {
    const editorEmail = await register(collaborator, 'Noa Perrin');
    await register(page, 'Ana Martin');
    const board = await makeBoard(page, 'Recette collaborative');
    await share(page, editorEmail, 'editor');
    await collaborator.goto(page.url());
    await expect(collaborator.locator('#connection-status')).toContainText('En direct');

    await armTool(page, 'n');
    await page.getByTestId('board-canvas').click({ position: { x: 350, y: 230 } });
    const editor = page.getByTestId('canvas-text-editor');
    await expect(editor).toBeVisible();
    await editor.fill('Préparer la revue collective');
    await editor.press('Control+Enter');

    await expect.poll(async () => (await boardObjects(collaborator, board)).map((item) => item.text)).toContain('Préparer la revue collective');
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await armTool(collaborator, 'r');
    const bounds = await collaborator.getByTestId('board-canvas').boundingBox();
    await collaborator.mouse.move(bounds.x + 450, bounds.y + 290);
    await collaborator.mouse.down();
    await collaborator.mouse.move(bounds.x + 600, bounds.y + 385, { steps: 8 });
    await collaborator.mouse.up();
    await expect.poll(async () => (await boardObjects(page, board)).map((item) => item.type)).toEqual(expect.arrayContaining(['sticky', 'rect']));

    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(page.getByTestId('board-canvas')).toBeVisible();
    expect(await boardObjects(page, board)).toHaveLength(2);

    const viewerContext = await browser.newContext({ baseURL });
    try {
      const viewer = await viewerContext.newPage();
      const viewerEmail = await register(viewer, 'Dani Abadie');
      await share(page, viewerEmail, 'viewer');
      await viewer.goto(page.url());
      await expect(viewer.locator('#connection-status')).toContainText('En direct');
      const notes = viewer.getByRole('button', { name: 'Post-it (N)', exact: true });
      await expect(viewer.getByRole('button', { name: 'Sélection (V)', exact: true })).toBeVisible();
      await expect(notes).toHaveCount(0);
      expect(await boardObjects(viewer, board)).toHaveLength(2);
    } finally {
      await viewerContext.close();
    }
  } finally {
    await peer.close();
  }
});

test('the demo opens an interactive populated board with reduced motion', async ({ page, browserName }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.locator('#demo-entry').click();
  await expect(page.locator('#board-app')).toBeVisible();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const id = new URL(page.url()).searchParams.get('board');
  await expect.poll(async () => (await boardObjects(page, id)).length).toBeGreaterThanOrEqual(8);
  await expect(page.getByTestId('board-canvas')).toBeVisible();
  const zoom = page.locator('.zoom-percent');
  const initialZoom = await zoom.textContent();
  await page.getByTestId('board-canvas').hover();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -160);
  await page.keyboard.up('Control');
  await expect(zoom).not.toHaveText(initialZoom);
  await zoom.click();
  await page.getByRole('button', { name: 'Post-it (N)', exact: true }).focus();
  await expect(page.getByRole('button', { name: 'Post-it (N)', exact: true })).toBeFocused();
  expect(errors).toEqual([]);
  await page.screenshot({ path: `.local/recette-tableau-${browserName}.png`, animations: 'disabled' });
});

test('login and the board expose accessible controls on a narrow viewport', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Le contrôle automatisé est exécuté une fois sur Chromium.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  for (const phase of ['login', 'board']) {
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })), phase).toEqual([]);
    const dimensions = await page.evaluate(() => ({ total: document.documentElement.scrollWidth, current: innerWidth }));
    expect(dimensions.total).toBeLessThanOrEqual(dimensions.current);
    if (phase === 'login') {
      await page.locator('#demo-entry').click();
      await expect(page.locator('#connection-status')).toContainText('En direct');
    }
  }
});

test('present example frames, export a PNG and import a private JSON copy', async ({ page }) => {
  await page.goto('/');
  await page.locator('#demo-entry').click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('#present-board')).toBeVisible();
  await presentInWindow(page);
  const presentation = page.getByRole('region', { name: 'Commandes de présentation' });
  await expect(presentation).toBeVisible();
  const framePicker = presentation.getByRole('combobox', { name: 'Zone présentée' });
  const first = await framePicker.inputValue();
  await presentation.getByRole('button', { name: 'Zone suivante' }).click();
  await expect(framePicker).not.toHaveValue(first);
  await page.keyboard.press('Escape');
  await expect(presentation).toHaveCount(0);

  async function exportFile(label) {
    await page.getByRole('button', { name: 'Options du tableau' }).click();
    await openExport(page, label);
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.getByRole('button', { name: label, exact: true }).click(),
    ]);
    const path = await download.path();
    expect(path).toBeTruthy();
    return path;
  }
  const image = await exportFile('Exporter en PNG');
  expect((await readFile(image)).subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const archive = await exportFile('Exporter le tableau (JSON)');
  const source = JSON.parse(await readFile(archive, 'utf8'));
  await page.locator('.home-mark').click();
  await chooseLibraryImport(page, 'Tableau Canevif (JSON)');
  const chooser = page.getByTestId('board-import-file');
  await chooser.setInputFiles({ name: 'atelier.json', mimeType: 'application/json', buffer: await readFile(archive) });
  await page.getByRole('dialog').getByRole('button', { name: 'Importer', exact: true }).click();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const id = new URL(page.url()).searchParams.get('board');
  expect((await boardObjects(page, id)).map(({ id }) => id)).toEqual(source.objects.map(({ id }) => id));
});

test('two participants share a timer and only see vote counts after closure', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const audience = await context.newPage();
    const email = await register(audience, 'Lectrice atelier');
    await register(page, 'Animatrice atelier');
    await makeBoard(page, 'Plan de travail');
    await share(page, email, 'viewer');
    await audience.goto(page.url());
    await expect(audience.locator('#connection-status')).toContainText('En direct');
    await openFacilitation(page, 'Minuteur');
    await setTimerDuration(page.getByRole('dialog', { name: 'Minuteur', exact: true }), 60);
    await page.getByRole('button', { name: 'Démarrer le minuteur' }).click();
    await expect(audience.getByRole('timer', { name: 'Temps restant de l’atelier' })).toBeVisible();
    await page.getByRole('button', { name: 'Régler le minuteur' }).click();
    await page.getByRole('button', { name: 'Arrêter le minuteur' }).click();
    await page.getByRole('button', { name: 'Animer', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Vote', exact: true }).press('ArrowRight');
    await page.getByRole('menuitem', { name: 'Question à choix', exact: true }).click();
    await openWorkshopEntry(audience, 'Question à choix');
    await page.getByRole('button', { name: 'Créer un vote' }).click();
    await page.getByLabel('Question', { exact: true }).fill('Quel parcours examiner ?');
    await page.getByLabel('Option 1', { exact: true }).fill('Navigation');
    await page.getByLabel('Option 2', { exact: true }).fill('Animation');
    await page.getByRole('button', { name: 'Ouvrir le vote' }).click();
    await audience.getByRole('radio', { name: 'Navigation' }).check();
    await audience.getByRole('button', { name: 'Voter', exact: true }).click();
    await expect(audience.getByText('Votre vote a été enregistré.')).toBeVisible();
    await expect(page.getByLabel('1 voix')).toHaveCount(0);
    await page.getByRole('button', { name: 'Clore le vote' }).click();
    await expect(audience.getByLabel('1 voix')).toBeVisible();
  } finally {
    await context.close();
  }
});

test('an invitation opens a private board for a newly authenticated viewer', async ({ page, browser, baseURL }) => {
  await register(page, 'Alix');
  const id = await makeBoard(page, 'Espace de revue');
  await page.locator('#share-board').click();
  const shareDialog = page.getByRole('dialog', { name: /^Partager « /u });
  await sharingView(shareDialog, 'invitations');
  await shareDialog.getByLabel('Rôle de l’invitation').selectOption('viewer');
  await shareDialog.getByRole('button', { name: 'Créer un lien d’invitation' }).click();
  const output = page.getByTestId('invite-link-output');
  await expect(output).toBeVisible();
  const url = new URL(await output.inputValue());
  expect(url.hash).toMatch(/^#invite=[0-9a-f]{64}$/);
  expect(url.search).toBe('');

  const context = await browser.newContext({ baseURL });
  try {
    const guest = await context.newPage();
    await register(guest, 'Lecteur invité', url.href, '.invitation-consent');
    await guest.getByRole('button', { name: 'Rejoindre ce tableau', exact: true }).click();
    await expect(guest.locator('#connection-status')).toContainText('En direct');
    expect(new URL(guest.url()).hash).toBe('');
    expect(new URL(guest.url()).searchParams.get('board')).toBe(id);
    const response = await guest.request.get(`/api/boards/${id}`);
    expect((await response.json()).board.role).toBe('viewer');
    await guest.locator('#share-board').click();
    const guestSharing = guest.getByRole('dialog', { name: /^Partager « /u });
    await expect(guestSharing.getByText('Votre rôle Lecteur', { exact: true })).toBeVisible();
    await expect(guestSharing.getByText('Réglages avancés', { exact: true })).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('a grid persists edited cells and exports spreadsheet-safe CSV', async ({ page }) => {
  await register(page, 'Léa');
  const objectId = randomUUID();
  const fixture = await page.request.post('/api/boards/import', {
    data: { name: 'Grille de recette', objects: [{ id: objectId, type: 'table', x: 10, y: 10, w: 450, h: 210 }] },
  });
  expect(fixture.status()).toBe(201);
  const { board } = await fixture.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await selectFromSearch(page, /^(?!Afficher )/u, { properties: true });
  await page.getByLabel('Cellule A2', { exact: true }).fill('=2+2');
  await page.getByLabel('Cellule B2', { exact: true }).fill('À revoir');
  await page.getByRole('button', { name: 'Enregistrer les cellules', exact: true }).click();
  await expect.poll(async () => (await boardObjects(page, board.id))[0].text).toContain('À revoir');
  const [file] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter en CSV', exact: true }).click(),
  ]);
  const csv = await readFile(await file.path(), 'utf8');
  expect(csv).toContain(`"'=2+2","À revoir"`);
});

test('the image editor uses a local file to create and replace a photo', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Le sélecteur de fichier natif est contrôlé sur Chromium.');
  await register(page, 'Aude');
  const board = await makeBoard(page, 'Images de travail');
  async function generatedImage(fill) {
    const data = await page.evaluate((color) => {
      const canvas = document.createElement('canvas');
      canvas.width = 30;
      canvas.height = 30;
      const context = canvas.getContext('2d');
      context.fillStyle = color;
      context.fillRect(0, 0, 30, 30);
      return canvas.toDataURL('image/png').split(',')[1];
    }, fill);
    return { name: 'couleur.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
  }
  const first = await generatedImage('#ff6429');
  const second = await generatedImage('#019dac');
  await page.locator('input[type=file][accept^="image/png"]').setInputFiles(first);
  await expect.poll(async () => (await boardObjects(page, board)).filter((object) => object.type === 'image').length).toBe(1);
  const [original] = await boardObjects(page, board);
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'), page.getByTestId('board-canvas').press('Enter'),
  ]);
  await picker.setFiles(second);
  await expect.poll(async () => (await boardObjects(page, board))[0].url).not.toEqual(original.url);
  expect((await boardObjects(page, board))[0].id).toBe(original.id);
  await expect(page.getByLabel('URL de l’image')).toHaveCount(0);
});

test('finds accented board text, centers the object and opens its link for a viewer', async ({ page, browser, baseURL }) => {
  await register(page, 'Maëlle');
  const objectId = randomUUID();
  const fixture = await page.request.post('/api/boards/import', { data: {
    name: 'Repères du projet', objects: [{ id: objectId, type: 'sticky', x: 12000, y: 8500, w: 200, h: 150, text: 'Échéance à vérifier', fill: '#f7dc93' }],
  } });
  expect(fixture.status()).toBe(201);
  const { board } = await fixture.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.keyboard.press('Control+f');
  const search = page.getByRole('searchbox', { name: 'Rechercher un objet' });
  await expect(search).toBeFocused();
  await search.fill('echeance');
  await search.press('Enter');
  await expect(page.getByRole('navigation', { name: 'Résultats de recherche' })).toContainText('Résultat 1 sur 1');
  await expect(search).toBeFocused();
  await showObjectProperties(page, 'Disposition et position');
  const position = page.getByRole('spinbutton', { name: 'Position horizontale' });
  await expect(position).toHaveValue('12000');
  await showObjectProperties(page, 'Étiquettes, liens et actions');
  await page.getByRole('button', { name: 'Lien vers l’objet', exact: true }).click();
  const link = await page.getByLabel('Adresse de l’objet').inputValue();
  expect(new URL(link).hash).toBe(`#object=${objectId}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Fermer' }).click();

  const context = await browser.newContext({ baseURL });
  try {
    const viewer = await context.newPage();
    const email = await register(viewer, 'Sam');
    await viewer.goto(link);
    await expect(viewer.getByRole('alert')).toBeVisible();
    await share(page, email, 'viewer');
    await viewer.reload();
    await expect(viewer.locator('#connection-status')).toContainText('En direct');
    const viewerProperties = await showObjectProperties(viewer, 'Disposition et position');
    await expect(viewerProperties.getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue('Échéance à vérifier');
    await expect(viewerProperties.getByRole('spinbutton', { name: 'Position horizontale', exact: true })).toBeDisabled();
    // The page opens off-origin content without first adjusting it manually.
    await expect.poll(() => viewer.getByTestId('board-canvas').evaluate((canvas) => {
      const pixels = canvas.getContext('2d').getImageData(Math.floor(canvas.width / 2) - 5, Math.floor(canvas.height / 2) - 5, 10, 10).data;
      return Array.from(pixels).some((channel, index) => index % 4 === 0 && channel === 247 && pixels[index + 1] === 220 && pixels[index + 2] === 147);
    })).toBe(true);
  } finally {
    await context.close();
  }
});

test('a reader steps through outline matches with arrow keys and buttons across result pages', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([register(page, 'Plan de recherche'), register(reader, 'Lecture des résultats')]);
    const samples = Array.from({ length: 50 }, (_, index) => ({
      id: randomUUID(), type: 'sticky', text: `Échéance ${index + 1}`, x: index * 480, y: 1200, w: 200, h: 150,
    }));
    const response = await page.request.post('/api/boards/import', { data: { name: 'Recherche paginée', objects: [
      ...samples, { ...samples[0], id: randomUUID(), text: 'Hors du résultat' },
    ] } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, email, 'viewer');
    const before = await boardObjects(page, board.id);
    let view;
    const writes = [];
    reader.on('websocket', socket => {
      if (new URL(socket.url()).pathname !== `/api/boards/${board.id}/live`) return;
      socket.on('framesent', ({ payload }) => {
        const message = JSON.parse(String(payload));
        if (message.type === 'view') view = message.view;
        if (message.type === 'op' || message.type.startsWith('op-batch')) writes.push(message.type);
      });
    });
    await reader.goto(`/?board=${board.id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await reader.keyboard.press('Control+f');
    const search = reader.getByRole('searchbox', { name: 'Rechercher un objet' });
    await expect(search).toBeFocused();
    await search.fill('echeance');
    const results = reader.getByRole('navigation', { name: 'Résultats de recherche' });
    const pages = reader.getByRole('navigation', { name: 'Pages des objets' });
    const selected = reader.locator('.outline-list .is-selected .outline-label strong');
    await expect(results).toContainText('50 résultats');
    await search.press('ArrowUp');
    await expect(results).toContainText('Résultat 50 sur 50');
    await expect(pages).toContainText('Page 2 / 2');
    await expect(search).toBeFocused();
    const selectedText = await selected.textContent();
    const last = samples.find(note => note.text === selectedText);
    expect(last).toBeDefined();
    const offset = await freeCentreOffset(reader);
    await expect.poll(() => view?.x).toBeCloseTo(last.x + last.w / 2 - offset.x, 1);

    await results.getByRole('button', { name: 'Résultat suivant' }).click();
    await expect(results).toContainText('Résultat 1 sur 50');
    await expect(pages).toContainText('Page 1 / 2');
    await expect(selected).toBeVisible();
    await search.press('ArrowDown');
    await expect(results).toContainText('Résultat 2 sur 50');
    await expect(search).toBeFocused();
    await search.fill('introuvable');
    await expect(results).toHaveCount(0);
    await expect(reader.getByText('Aucun objet correspondant.')).toBeVisible();
    const selectResults = reader.getByRole('button', { name: 'Tout sélectionner', exact: true });
    await expect(selectResults).toBeDisabled();
    await search.fill('echeance');
    await expect(selectResults).toBeEnabled();
    await selectResults.press('Enter');
    await expect(selectResults).toBeFocused();
    await showSelectionProperties(reader);
    await expect(reader.getByText('50 objets', { exact: true })).toBeVisible();
    await expect(reader.getByRole('group', { name: 'Ranger la sélection' })).toHaveCount(0);
    expect(await boardObjects(page, board.id)).toEqual(before);
    expect(writes).toEqual([]);
  } finally { await context.close(); }
});

test('selects matching objects across outline pages and packs them only after a separate command', async ({ page }) => {
  await registerByApi(page, 'Célia Recherche');
  const note = (text, x, y, options = {}) => ({ id: randomUUID(), type: 'sticky', text, x, y, w: 70, h: 55, ...options });
  const matches = Array.from({ length: 50 }, (_, index) =>
    note(`Revue ${index + 1}`, -650 + (index % 10) * 145, (Math.floor(index / 10) - 2) * 210));
  const excluded = [
    note('Autre sujet', 400, 450),
    note('Revue hors limites', 8700, 100),
    note('Revue transparente', 190, 450, { opacity: 0 }),
  ];
  const created = await page.request.post('/api/boards/import', { data: { name: 'Rangement des résultats', objects: [...matches, ...excluded] } });
  expect(created.status()).toBe(201);
  const { board: { id } } = await created.json();
  const path = `/api/boards/${id}`;
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const { draftScope } = await (await page.request.get(path)).json();
  const bounded = await page.request.patch(`${path}/appearance/canvas-bounds`, {
    headers: { 'X-Canevif-Account': user.id }, data: { expectedVersion: 0, bounds: { width: 12000, height: 6000 }, draftScope },
  });
  expect(bounded.status()).toBe(200);
  const snapshot = () => page.request.get(path).then(response => response.json());
  const before = await snapshot();
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await page.keyboard.press('Control+f');
  const search = page.getByRole('searchbox', { name: 'Rechercher un objet' });
  const selectResults = page.getByRole('button', { name: 'Tout sélectionner', exact: true });
  await expect(search).toBeFocused();
  await expect(selectResults).toBeDisabled();
  await search.fill('revue');
  await expect(page.getByRole('navigation', { name: 'Pages des objets' })).toContainText('Page 1 / 2');
  await expect(page.getByRole('navigation', { name: 'Résultats de recherche' })).toContainText('52 résultats');
  await selectResults.press('Enter');
  await expect(selectResults).toBeFocused();
  await showSelectionProperties(page);
  await expect(page.getByText('50 objets', { exact: true })).toBeVisible();
  expect((await snapshot()).revision).toBe(before.revision);

  await page.getByRole('button', { name: 'Ranger en rangée', exact: true }).press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Sélection rangée.' })).toBeVisible();
  const after = await snapshot();
  const matchIds = new Set(matches.map(object => object.id));
  const placed = after.objects.filter(object => matchIds.has(object.id));
  expect(new Set(placed.map(object => object.y)).size).toBe(1);
  expect(new Set(placed.map(object => object.x)).size).toBe(50);
  expect(after.objects.filter(object => !matchIds.has(object.id))).toEqual(before.objects.filter(object => !matchIds.has(object.id)));
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(async () => (await snapshot()).objects).toEqual(before.objects);
});

test('creates a diagram shape and persists its edited styles through reload and undo', async ({ page }) => {
  await register(page, 'Lina');
  const id = await makeBoard(page, 'Diagramme de service');
  await page.getByRole('button', { name: 'Formes et connecteurs', exact: true }).click();
  await page.getByRole('group', { name: 'Formes et connecteurs', exact: true }).getByRole('button', { name: 'Losange', exact: true }).click();
  await expect.poll(async () => (await boardObjects(page, id))[0]?.shape).toBe('diamond');
  await showObjectProperties(page, 'Apparence et format du texte');
  const shape = page.getByRole('combobox', { name: 'Forme', exact: true });
  await shape.selectOption('hexagon');
  await page.getByRole('combobox', { name: 'Alignement', exact: true }).selectOption('center');
  await page.getByRole('complementary', { name: 'Propriétés', exact: true }).getByRole('button', { name: 'Gras', exact: true }).click();
  const opacity = page.getByLabel('Opacité (%)', { exact: true });
  await opacity.fill('65');
  await opacity.press('Tab');
  await expect.poll(async () => (await boardObjects(page, id))[0]).toMatchObject({ shape: 'hexagon', opacity: 0.65, fontWeight: 'bold', textAlign: 'center' });
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(async () => (await boardObjects(page, id))[0].opacity).toBe(1);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await selectFromSearch(page, /^Hexagone/);
  await showObjectProperties(page, 'Apparence et format du texte');
  await expect(shape).toHaveValue('hexagon');
  await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true }).getByRole('button', { name: 'Gras', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

async function clipboard(target, action, entries = []) {
  return target.evaluate((element, { action, entries }) => {
    const data = new DataTransfer();
    entries.forEach(([type, value]) => data.setData(type, value));
    const event = new ClipboardEvent(action, { bubbles: true, cancelable: true });
    // Supply a virtual clipboard. Firefox discards the initializer's data for synthetic events.
    Object.defineProperty(event, 'clipboardData', { value: data });
    element.dispatchEvent(event);
    return { handled: event.defaultPrevented, content: Array.from(data.types, type => [type, data.getData(type)]) };
  }, { action, entries });
}

test('copies connected objects between boards and tracks a group as a single undo action', async ({ page }) => {
  await register(page, 'Iris');
  const first = { id: randomUUID(), type: 'sticky', x: 50, y: 50, w: 120, h: 100, text: 'Origine' };
  const second = { id: randomUUID(), type: 'rect', x: 350, y: 180, w: 150, h: 100, text: 'Destination', shape: 'diamond' };
  const line = { id: randomUUID(), type: 'connector', x: 70, y: 70, w: 10, h: 0, fromId: first.id, toId: second.id };
  const original = [first, second, line];
  const response = await page.request.post('/api/boards/import', { data: { name: 'Carte originale', objects: original } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await canvas.press('Control+a');
  await showSelectionProperties(page);
  await expect(page.getByText('3 objets', { exact: true })).toBeVisible();
  const copy = await clipboard(canvas, 'copy');
  expect(copy.handled).toBe(true);
  expect(copy.content.find(([type]) => type === 'text/plain')[1]).toBe('Origine\nDestination');

  await page.locator('.home-mark').click();
  const target = await makeBoard(page, 'Carte dupliquée');
  const paste = await clipboard(canvas, 'paste', copy.content.filter(([type]) => type === 'text/html'));
  expect(paste.handled).toBe(true);
  await expect.poll(async () => (await boardObjects(page, target)).length).toBe(3);
  const objects = await boardObjects(page, target);
  const clonedFirst = objects.find(o => o.type === 'sticky');
  const clonedSecond = objects.find(o => o.type === 'rect');
  const clonedConnector = objects.find(o => o.type === 'connector');
  expect(objects.map(o => o.id)).not.toEqual(original.map(o => o.id));
  expect(clonedConnector).toMatchObject({ fromId: clonedFirst.id, toId: clonedSecond.id });
  expect(clonedSecond).toMatchObject({ shape: 'diamond' });
  expect(clonedSecond.x - clonedFirst.x).toBeCloseTo(second.x - first.x);
  expect(clonedSecond.y - clonedFirst.y).toBeCloseTo(second.y - first.y);
  expect(await boardObjects(page, board.id)).toEqual(original);

  const invalid = 'Canevif/1\n' + JSON.stringify([first, { ...second, shape: 'unknown-shape' }]);
  expect((await clipboard(canvas, 'paste', [['text/plain', invalid]])).handled).toBe(true);
  await expect(page.getByRole('status').filter({ hasText: 'Style d’objet inconnu.' })).toBeVisible();
  expect(await boardObjects(page, target)).toHaveLength(3);

  await showSelectionProperties(page);
  await expect(page.getByText('3 objets', { exact: true })).toBeVisible();
  const undo = page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
  await undo.click();
  await expect.poll(async () => (await boardObjects(page, target)).length).toBe(0);
  await expect(page.getByText('3 objets', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
  await expect.poll(async () => (await boardObjects(page, target)).length).toBe(3);
  // The server acknowledges the redo independently of the visible client projection.
  await expect((await openBoardSearch(page)).getByText('3 éléments', { exact: true })).toBeVisible();
  await canvas.press('Control+a');
  await showSelectionProperties(page);
  await expect(page.getByText('3 objets', { exact: true })).toBeVisible();
  await canvas.press('Delete');
  await expect.poll(async () => (await boardObjects(page, target)).length).toBe(0);
  await undo.click();
  await expect.poll(async () => (await boardObjects(page, target)).length).toBe(3);
});

test('detaches an external connector, cuts safely and keeps normal clipboard commands in text fields', async ({ page, browser, baseURL }) => {
  await register(page, 'Nora');
  const note = { id: randomUUID(), type: 'sticky', x: 50, y: 50, w: 100, h: 100, text: 'Note repère' };
  const line = { id: randomUUID(), type: 'connector', x: 80, y: 60, w: 150, h: 30, fromId: note.id };
  const response = await page.request.post('/api/boards/import', { data: { name: 'Liaison indépendante', objects: [note, line] } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await selectFromSearch(page, /^Connecteur/);
  await page.getByTestId('board-canvas').press('Shift+F10');
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Dupliquer');
  await expect.poll(async () => (await boardObjects(page, board.id)).length).toBe(3);
  const cloned = (await boardObjects(page, board.id)).find(object => object.type === 'connector' && object.id !== line.id);
  expect(cloned.fromId).toBeUndefined();
  expect(cloned).toMatchObject({ x: expect.closeTo(256.5, 0), y: 90, points: [{ x: 0, y: 10 }, { x: 130, y: 0 }] });

  const canvas = page.getByTestId('board-canvas');
  await canvas.focus();
  const cut = await clipboard(canvas, 'cut');
  expect(cut.handled).toBe(true);
  await expect.poll(async () => (await boardObjects(page, board.id)).length).toBe(2);
  expect((await boardObjects(page, board.id)).find(object => object.id === line.id).fromId).toBe(note.id);
  expect((await clipboard(canvas, 'paste', [['text/plain', 'Retour de séance\nÀ compléter']])).handled).toBe(true);
  await page.getByRole('dialog', { name: 'Options de collage', exact: true }).getByRole('button', { name: 'Coller en un paragraphe', exact: true }).click();
  await expect.poll(async () => (await boardObjects(page, board.id)).find(object => object.type === 'text')?.text).toBe('Retour de séance\nÀ compléter');
  await showObjectProperties(page, 'Disposition et position');
  const editor = page.getByRole('textbox', { name: 'Texte', exact: true });
  await expect(editor).toBeVisible();
  expect((await clipboard(editor, 'paste', [['text/plain', 'Champ ordinaire']])).handled).toBe(false);

  await page.getByRole('checkbox', { name: 'Verrouiller l’objet' }).click();
  await expect.poll(async () => (await boardObjects(page, board.id)).find(object => object.type === 'text')?.locked).toBe(true);
  // Qui anime coupe un objet verrouillé ; annuler le rend, verrou compris.
  expect((await clipboard(canvas, 'cut')).handled).toBe(true);
  await expect.poll(async () => (await boardObjects(page, board.id)).length).toBe(2);
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(async () => (await boardObjects(page, board.id)).find(object => object.type === 'text')?.locked).toBe(true);

  const visitor = await browser.newContext({ baseURL });
  try {
    const viewer = await visitor.newPage();
    const email = await register(viewer, 'Alex');
    await share(page, email, 'viewer');
    await viewer.goto(page.url());
    await expect(viewer.locator('#connection-status')).toContainText('En direct');
    expect((await clipboard(viewer.getByTestId('board-canvas'), 'paste', cut.content)).handled).toBe(false);
    expect(await boardObjects(viewer, board.id)).toHaveLength(3);
  } finally { await visitor.close(); }
});

test('restores a named version as a private board while current edits stay on the original', async ({ page }) => {
  await register(page, 'Léon');
  const recorded = { id: randomUUID(), type: 'sticky', x: 50, y: 50, w: 100, h: 100, text: 'État du lundi' };
  const response = await page.request.post('/api/boards/import', { data: { name: 'Suivi de projet', objects: [recorded] } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const history = await openVersionHistory(page);
  await history.getByRole('button', { name: 'Enregistrer une version', exact: true }).click();
  const saving = page.getByRole('dialog', { name: 'Enregistrer une version', exact: true });
  await saving.getByRole('textbox', { name: 'Nom de la version' }).fill('Avant la réunion');
  await saving.getByRole('button', { name: 'Enregistrer la version', exact: true }).click();
  await expect(history.getByRole('button', { name: 'Afficher la version Avant la réunion', exact: true })).toBeVisible();
  await closeVersionHistory(page);
  const canvas = page.getByTestId('board-canvas');
  await clipboard(canvas, 'paste', [['text/plain', 'Ajout du mardi']]);
  await expect.poll(async () => (await boardObjects(page, board.id)).length).toBe(2);
  await chooseVersionAction(page, 'Avant la réunion', 'Créer un tableau depuis cette version');
  const copying = page.getByRole('dialog', { name: 'Restaurer en copie privée', exact: true });
  await copying.getByRole('textbox', { name: 'Nom de la copie' }).fill('Reprise du lundi');
  await copying.getByRole('button', { name: 'Créer la copie privée', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Reprise du lundi' })).toBeVisible();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const copy = new URL(page.url()).searchParams.get('board');
  expect(copy).not.toBe(board.id);
  const copyResponse = await page.request.get(`/api/boards/${copy}`);
  expect((await copyResponse.json()).members).toHaveLength(1);
  expect(await boardObjects(page, copy)).toEqual([recorded]);
  expect(await boardObjects(page, board.id)).toHaveLength(2);
});

test('keeps a board open until a large cut is confirmed by the server', async ({ page }) => {
  let pauseWrites = false;
  const buffered = [];
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const server = route.connectToServer();
    route.onMessage(message => {
      if (pauseWrites && JSON.parse(String(message)).type === 'op') buffered.push(() => server.send(message));
      else server.send(message);
    });
  });
  await register(page, 'Robin');
  const objects = Array.from({ length: 40 }, (_, index) => ({
    id: randomUUID(), type: 'sticky', x: (index % 8) * 130, y: Math.floor(index / 8) * 110, w: 120, h: 90,
  }));
  const fixture = await page.request.post('/api/boards/import', { data: { name: 'Sélection en transit', objects } });
  expect(fixture.status()).toBe(201);
  const { board } = await fixture.json();
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  await canvas.press('Control+a');
  await showSelectionProperties(page);
  await expect(page.getByText('40 objets', { exact: true })).toBeVisible();
  pauseWrites = true;
  expect((await clipboard(canvas, 'cut')).handled).toBe(true);
  await expect(page.locator('#connection-status')).toContainText('Synchronisation');
  await page.locator('.home-mark').click();
  await expect(page.getByRole('status').filter({ hasText: 'avant de quitter le tableau' })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('board')).toBe(board.id);
  expect(await boardObjects(page, board.id)).toHaveLength(40);
  pauseWrites = false;
  buffered.splice(0).forEach(send => send());
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(async () => (await boardObjects(page, board.id)).length).toBe(0);
  await page.locator('.home-mark').click();
  await expect(page.locator('#create-board')).toBeVisible();
});

test('leaves a revoked board when an image finishes decoding', async ({ page, browser, baseURL }) => {
  await register(page, 'Mila');
  const board = await makeBoard(page, 'Essai révocation');
  const guest = await browser.newContext({ baseURL });
  try {
    const editor = await guest.newPage();
    await editor.addInitScript(() => {
      const nativeDecode = HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode = function () {
        if (!this.src.startsWith('blob:')) return nativeDecode.call(this);
        return new Promise((resolve, reject) => {
          window.releaseImageDecode = () => nativeDecode.call(this).then(resolve, reject);
        });
      };
    });
    const email = await register(editor, 'Jules');
    await share(page, email, 'editor');
    await editor.goto(page.url());
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    await editor.locator('input[type=file][accept^="image/png"]').setInputFiles({
      name: 'point.gif', mimeType: 'image/gif', buffer: Buffer.from('R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs=', 'base64'),
    });
    await editor.waitForFunction(() => typeof window.releaseImageDecode === 'function');
    expect((await page.request.delete(`/api/boards/${board}/share?email=${encodeURIComponent(email)}`)).status()).toBe(200);
    await expect(editor.getByRole('alert')).toContainText('Vous n’avez plus accès à ce tableau.');
    await editor.evaluate(() => window.releaseImageDecode());
    await editor.getByRole('button', { name: 'Mes tableaux', exact: true }).click();
    await expect(editor.locator('#create-board')).toBeVisible();
    expect(await boardObjects(page, board)).toHaveLength(0);
  } finally { await guest.close(); }
});

async function importBoard(page, name, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name, objects } });
  expect(response.status()).toBe(201);
  return (await response.json()).board;
}

async function boardCenterShows(page, rgb, offset) {
  return page.getByTestId('board-canvas').evaluate((canvas, { color, offset }) => {
    const ratio = canvas.width / canvas.getBoundingClientRect().width;
    const cx = Math.floor(canvas.width / 2 + offset.x * ratio);
    const cy = Math.floor(canvas.height / 2 + offset.y * ratio);
    const pixels = canvas.getContext('2d').getImageData(cx - 10, cy - 10, 20, 20).data;
    return Array.from(pixels).some((value, index) => index % 4 === 0 && value === color[0] && pixels[index + 1] === color[1] && pixels[index + 2] === color[2]);
  }, { color: rgb, offset });
}

test('a reader follows a live view, resumes navigation and joins a targeted gathering', async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const viewer = await guest.newPage();
    const email = await register(viewer, 'Céleste');
    await register(page, 'Camille');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const notes = [{ text: 'Départ', x: 20, y: 40, fill: '#bde9e1' }, { text: 'Destination', x: 12000, y: 8500, fill: '#f7dc93' }].map(note => (
      { ...note, id: randomUUID(), type: 'sticky', w: 220, h: 150 }
    ));
    const board = await importBoard(page, 'Suivi de l’atelier', notes);
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await share(page, email, 'viewer');
    await viewer.goto(page.url());
    await expect(viewer.locator('#connection-status')).toContainText('En direct');

    const avatar = viewer.getByRole('button', { name: 'Camille', exact: true });
    const options = viewer.getByRole('menu', { name: 'Options pour Camille', exact: true });
    const follow = options.getByRole('menuitem', { name: 'Suivre Camille', exact: true });
    const stopFollowing = options.getByRole('menuitem', { name: 'Arrêter de suivre Camille', exact: true });
    const viewerPeople = viewer.getByRole('complementary', { name: 'Personnes', exact: true });
    const following = viewer.getByRole('status').filter({ hasText: 'Vous suivez Camille' });
    async function expectFollowOption(item) {
      await avatar.press('ArrowUp');
      await expect(item).toBeFocused();
      await viewer.keyboard.press('Escape');
      await expect(options).toHaveCount(0);
      await expect(avatar).toBeFocused();
    }
    await avatar.press('Enter');
    await expect(options).toHaveCount(0);
    await expect(following).toBeVisible();
    await expect(avatar).toHaveAttribute('aria-pressed', 'true');
    await expect(avatar).toBeFocused();
    await expectFollowOption(stopFollowing);
    await openBoardSearch(page);
    const offset = await freeCentreOffset(page);
    await page.locator('.outline-list').getByRole('button', { name: 'Destination Post-it', exact: true }).click();
    await expect.poll(() => boardCenterShows(viewer, [247, 220, 147], offset)).toBe(true);
    const formatting = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    await expect(formatting).toBeVisible();
    const ownerAvatar = page.getByRole('button', { name: 'Céleste', exact: true });
    await ownerAvatar.press('Delete');
    await expect(ownerAvatar).toBeFocused();
    await expect(formatting).toBeVisible();
    expect(await boardObjects(page, board.id)).toHaveLength(2);
    await page.getByRole('button', { name: 'Augmenter le zoom' }).click();
    const zoom = page.locator('.zoom-percent');
    await expect(zoom).not.toHaveText('100 %');
    await expect(viewer.locator('.zoom-percent')).toHaveText(await zoom.innerText());

    await viewer.getByTestId('board-canvas').click({ position: { x: 85, y: 105 } });
    await expect(following).toHaveCount(0);
    await expectFollowOption(follow);
    await page.locator('.outline-list').getByRole('button', { name: 'Départ Post-it', exact: true }).click();
    await expect.poll(() => boardCenterShows(page, [189, 233, 225], offset)).toBe(true);
    expect(await boardCenterShows(viewer, [247, 220, 147], offset)).toBe(true);

    await avatar.click();
    await expect(following).toBeVisible();
    await avatar.click();
    await expect(following).toHaveCount(0);
    await expect(avatar).toHaveAttribute('aria-pressed', 'false');
    await expectFollowOption(follow);
    await avatar.press('ArrowDown');
    await viewer.keyboard.press('Enter');
    await expect(following).toBeVisible();
    await viewer.getByRole('button', { name: 'Arrêter de suivre Camille', exact: true }).click();
    await expect(following).toHaveCount(0);

    const desktop = viewer.viewportSize();
    const shareButton = viewer.getByRole('button', { name: 'Partager', exact: true });
    const overflow = viewer.getByRole('button', { name: 'Plus de commandes', exact: true });
    const people = viewer.getByRole('menu', { name: 'Plus de commandes', exact: true }).getByRole('menuitem', { name: 'Personnes', exact: true });
    await avatar.focus();
    for (const width of [390, 360]) {
      await viewer.setViewportSize({ width, height: 760 });
      for (const control of [avatar, shareButton, overflow]) {
        await expect(control).toHaveCount(1);
        await expect(control).toBeInViewport({ ratio: 1 });
        await control.click({ trial: true });
      }
      await expect(avatar).toBeFocused();
    }
    await overflow.click();
    await people.click();
    await viewerPeople.getByRole('button', { name: /^Camille/u }).click();
    await expect(viewerPeople.getByRole('button', { name: 'Suivre sa vue', exact: true })).toBeVisible();
    await expect(viewerPeople.getByRole('button', { name: /^Rassembler|^Amener|^Proposer|^Demander/u })).toHaveCount(0);
    await viewerPeople.getByRole('button', { name: 'Suivre sa vue', exact: true }).click();
    await expect(following).toBeVisible();
    await expect(viewerPeople).toHaveCount(0);
    await expect(viewer.getByTestId('board-canvas')).toBeFocused();
    await overflow.press('Enter');
    await people.press('Enter');
    await viewerPeople.getByRole('button', { name: /^Camille/u }).press('Enter');
    await viewerPeople.getByRole('button', { name: 'Arrêter de suivre', exact: true }).press('Enter');
    await expect(following).toHaveCount(0);
    await viewer.setViewportSize(desktop);

    await openBoardSearch(viewer);
    const viewerSearch = viewer.getByRole('searchbox', { name: 'Rechercher un objet' });
    await viewerSearch.focus();
    await page.getByRole('button', { name: 'Personnes', exact: true }).click();
    const ownerPeople = page.getByRole('complementary', { name: 'Personnes', exact: true });
    await ownerPeople.getByRole('button', { name: /^Céleste/u }).click();
    await ownerPeople.getByRole('button', { name: 'Amener ici', exact: true }).click();
    await expect(viewer.getByRole('status').filter({ hasText: 'Camille vous propose de suivre sa vue' })).toBeVisible();
    await expect(viewerSearch).toBeFocused();
    await viewer.getByRole('button', { name: 'Suivre', exact: true }).click();
    await expect(following).toBeVisible();
    await expect.poll(() => boardCenterShows(viewer, [189, 233, 225], offset)).toBe(true);
    await avatar.focus();
    await page.locator('.home-mark').click();
    await expect(following).toHaveCount(0);
    await expect(avatar).toHaveCount(0);
    await expect(viewer.getByRole('group', { name: 'Présence : 1 personne', exact: true })).toBeVisible();
    await expect(viewer.getByRole('status').filter({ hasText: 'Cette vue n’est plus disponible' })).toBeVisible();
    await expect(viewer.getByRole('button', { name: 'Céleste (vous)', exact: true })).toBeFocused();
  } finally { await guest.close(); }
});

test('people exchange temporary reactions while a frame is being presented', async ({ page, browser, baseURL }) => {
  const guest = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const audience = await guest.newPage();
    const email = await register(audience, 'Charlie');
    await register(page, 'Estelle');
    const frame = { id: randomUUID(), type: 'frame', text: 'Décisions', x: 10, y: 20, w: 650, h: 440 };
    const board = await importBoard(page, 'Réactions en présentation', [frame]);
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await share(page, email, 'commenter');
    await audience.goto(page.url());
    await expect(audience.locator('#connection-status')).toContainText('En direct');
    const revision = (await boardSnapshot(page, board.id)).revision;

    await presentInWindow(page);
    const barMenu = page.getByRole('region', { name: 'Commandes de présentation' }).getByRole('button', { name: 'Autres commandes de présentation' });
    await chooseBarCommand(page, 'Réagir');
    await expect(page.getByRole('dialog', { name: 'Réagir' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Réagir' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Commandes de présentation' })).toBeVisible();
    await expect(barMenu).toBeFocused();
    await chooseBarCommand(page, 'Réagir');
    await page.getByRole('dialog', { name: 'Réagir' }).getByRole('button', { name: 'Célébrer', exact: true }).press('Enter');
    // La liste reste ouverte pour les clics suivants.
    await page.keyboard.press('Escape');
    await expect(barMenu).toBeFocused();

    const badge = audience.locator('[data-reaction-kind="celebrate"]');
    await expect(badge).toContainText('Estelle');
    await expect(audience.locator('.board-reactions-status')).toContainText('Célébrer');
    await audience.getByRole('button', { name: 'Réagir', exact: true }).click();
    await audience.getByRole('button', { name: 'Approuver', exact: true }).click();
    await expect(page.locator('[data-reaction-kind="approve"]')).toContainText('Charlie');
    await expect(badge).toHaveCount(0);
    expect((await boardSnapshot(page, board.id)).revision).toBe(revision);
    await audience.reload();
    await expect(audience.locator('#connection-status')).toContainText('En direct');
    await expect(audience.locator('.board-reaction-badge')).toHaveCount(0);
  } finally { await guest.close(); }
});

async function draftRecords(page, boardId, marker) {
  return page.evaluate(async ({ boardId, marker }) => {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('canevif-drafts');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const request = database.transaction('operations').objectStore('operations').getAll();
        request.onsuccess = () => resolve(request.result.filter(record => record.boardId === boardId).map(record => ({
          encrypted: record.ciphertext instanceof ArrayBuffer && record.ciphertext.byteLength > 16 && record.iv.length === 12,
          clearMarker: JSON.stringify(record).includes(marker),
        })));
        request.onerror = () => reject(request.error);
      });
    } finally { database.close(); }
  }, { boardId, marker });
}

async function boardSnapshot(page, id) {
  const response = await page.request.get(`/api/boards/${id}`);
  expect(response.ok()).toBeTruthy();
  return response.json();
}

async function renameNote(page, name, text) {
  await (await openBoardSearch(page)).locator('.outline-list').getByRole('button', { name: `${name} Post-it`, exact: true }).click();
  await showObjectProperties(page);
  const input = page.getByRole('textbox', { name: 'Texte', exact: true });
  await input.fill(text);
  await input.press('Tab');
}

test('recovers an acknowledged-on-server edit once and waits for the draft key on reload', async ({ browser }, testInfo) => {
  const database = await temporaryDatabase();
  let app;
  let context;
  let dropReceipt = true;
  let withholdKey = false;
  let unavailableResponses = 0;
  const writes = [];
  try {
    app = createCanevifServer({ dbPath: database.path, authRateLimit: false });
    const listeners = app.server.listeners('request');
    expect(listeners).toHaveLength(1);
    const [handle] = listeners;
    app.server.off('request', handle);
    app.server.on('request', function gateDraftKey(request, response) {
      if (!withholdKey || request.method !== 'POST' || request.url !== '/api/auth/draft-key') {
        handle.call(this, request, response);
        return;
      }
      // Network requests from an active service worker can bypass Playwright page routes.
      request.resume();
      response.once('finish', () => { unavailableResponses++; });
      response.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ code: 'fixture_draft_key_unavailable' }));
    });
    const listening = once(app.server, 'listening');
    app.server.listen(0, '127.0.0.1');
    await listening;
    context = await browser.newContext({ baseURL: `http://127.0.0.1:${app.server.address().port}` });
    const page = await context.newPage();
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      const suppressReceipts = dropReceipt;
      const server = route.connectToServer();
      route.onMessage(message => {
        const data = JSON.parse(String(message));
        if (data.type === 'op') writes.push(data);
        server.send(message);
      });
      server.onMessage(message => {
        const { type } = JSON.parse(String(message));
        if (!suppressReceipts || !['ack', 'op', 'ops'].includes(type)) route.send(message);
      });
    });
    await register(page, 'Lou');
    const note = { id: randomUUID(), type: 'sticky', x: 40, y: 60, w: 150, h: 100, text: 'Initiale' };
    const board = await importBoard(page, 'Modification en attente', [note]);
    await page.goto(`/?board=${board.id}`);
    const status = page.locator('#connection-status');
    await expect(status).toContainText('En direct');
    const baseRevision = (await boardSnapshot(page, board.id)).revision;
    const marker = `Brouillon-${randomUUID()}`;
    await renameNote(page, note.text, marker);
    await expect(status).toContainText('Synchronisation');
    await expect.poll(() => draftRecords(page, board.id, marker)).toEqual([{ encrypted: true, clearMarker: false }]);
    await expect.poll(async () => (await boardSnapshot(page, board.id)).objects[0].text).toBe(marker);

    dropReceipt = false;
    withholdKey = true;
    await page.reload();
    await expect.poll(() => unavailableResponses, { message: 'Le serveur de test doit avoir émis un HTTP 503 pour la clé.' }).toBeGreaterThan(0);
    await testInfo.attach('draft-key-gateway', { body: JSON.stringify({ status: 503, responses: unavailableResponses }), contentType: 'application/json' });
    await expect(status).toContainText('Récupération des brouillons');
    await expect(page.getByRole('button', { name: 'Sélection (V)', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Post-it (N)', exact: true })).toHaveCount(0);
    expect(writes).toHaveLength(1);
    withholdKey = false;
    await expect(status).toContainText('En direct');
    await expect(page.getByRole('button', { name: 'Post-it (N)', exact: true })).toBeEnabled();
    await expect.poll(() => draftRecords(page, board.id, marker)).toEqual([]);
    expect(writes).toHaveLength(2);
    // Une page rouverte dit en plus ce que son auteur voyait ; l’écriture est la même.
    const { seen, ...resent } = writes[1];
    expect(resent).toEqual(writes[0]);
    expect(seen).toMatchObject({ own: true });
    const persisted = await boardSnapshot(page, board.id);
    expect(persisted.revision).toBe(baseRevision + 1);
    expect(persisted.objects[0].text).toBe(marker);
  } finally {
    try { await context?.close(); }
    finally {
      try { await app?.close(); }
      finally { await database.close(); }
    }
  }
});

test('replays an unsent arrangement as a single intact batch after reloading', async ({ page }) => {
  let dropBatch = true;
  const writes = [];
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const server = route.connectToServer();
    route.onMessage(message => {
      const data = JSON.parse(String(message));
      if (data.type === 'op-batch-group') {
        writes.push(data);
        if (dropBatch) return;
      }
      server.send(message);
    });
  });
  await register(page, 'Alix');
  const objects = [40, 300].map(x => ({ id: randomUUID(), type: 'sticky', x, y: 60, w: 150, h: 100 }));
  const board = await importBoard(page, 'Disposition en attente', objects);
  await page.goto(`/?board=${board.id}`);
  const status = page.locator('#connection-status');
  await expect(status).toContainText('En direct');
  const baseRevision = (await boardSnapshot(page, board.id)).revision;
  await page.getByTestId('board-canvas').press('Control+a');
  await showSelectionProperties(page);
  await page.getByRole('button', { name: 'Grouper', exact: true }).click();
  await expect(status).toContainText('Synchronisation');
  await expect.poll(() => writes.length).toBe(1);
  const groupId = writes[0].operations[0].patch.groupId;
  await expect.poll(() => draftRecords(page, board.id, groupId)).toEqual([{ encrypted: true, clearMarker: false }]);
  expect((await boardSnapshot(page, board.id)).revision).toBe(baseRevision);

  dropBatch = false;
  await page.reload();
  await expect(status).toContainText('En direct');
  await expect.poll(() => draftRecords(page, board.id, groupId)).toEqual([]);
  expect(writes).toHaveLength(2);
  // Une page rouverte dit en plus ce que son auteur voyait ; l’écriture est la même.
  const { seen, ...resent } = writes[1];
  expect(resent).toEqual(writes[0]);
  expect(seen).toMatchObject({ own: true });
  const persisted = await boardSnapshot(page, board.id);
  expect(persisted.revision).toBe(baseRevision + 2);
  expect(persisted.objects.map(object => object.groupId)).toEqual([groupId, groupId]);
});

test('leaves offline edits from revoked access out of a fresh editing grant', async ({ page, browser, baseURL }) => {
  await register(page, 'Yona');
  const note = { id: randomUUID(), type: 'sticky', x: 40, y: 60, w: 150, h: 100, text: 'Ébauche' };
  const board = await importBoard(page, 'Accès renouvelé', [note]);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const guest = await browser.newContext({ baseURL });
  try {
    let dropWrites = true;
    const writes = [];
    await guest.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
      const server = route.connectToServer();
      route.onMessage(message => {
        const data = JSON.parse(String(message));
        if (data.type === 'op') {
          writes.push(data);
          if (dropWrites) return;
        }
        server.send(message);
      });
    });
    const editor = await guest.newPage();
    const email = await register(editor, 'Lior');
    await share(page, email, 'editor');
    await editor.goto(page.url());
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    const marker = `Brouillon-${randomUUID()}`;
    await renameNote(editor, note.text, marker);
    await expect.poll(() => writes.length).toBe(1);
    await expect.poll(() => draftRecords(editor, board.id, marker)).toEqual([{ encrypted: true, clearMarker: false }]);
    await editor.close();
    expect((await page.request.delete(`/api/boards/${board.id}/share?email=${encodeURIComponent(email)}`)).status()).toBe(200);
    await share(page, email, 'editor');

    dropWrites = false;
    const restoredEditor = await guest.newPage();
    await restoredEditor.goto(page.url());
    await expect(restoredEditor.locator('#connection-status')).toContainText('En direct');
    expect(writes).toHaveLength(1);
    expect((await boardSnapshot(page, board.id)).objects[0].text).toBe(note.text);
    // Le texte écrit sous l’ancien droit revient à son auteur, sans être envoyé : il le garde ou ferme la fenêtre.
    const returned = restoredEditor.getByRole('dialog', { name: 'Texte non ajouté', exact: true });
    await expect(returned.getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue(marker);
    await returned.getByRole('button', { name: 'Fermer', exact: true }).last().click();
    await expect(returned).toHaveCount(0);
    await renameNote(restoredEditor, note.text, 'Nouveau droit actif');
    await expect.poll(async () => (await boardSnapshot(page, board.id)).objects[0].text).toBe('Nouveau droit actif');
    expect(writes).toHaveLength(2);
    expect(writes[1].draftScope).not.toBe(writes[0].draftScope);
  } finally { await guest.close(); }
});

test('groups, moves and ungroups objects across two editors and a reload', async ({ page, browser, baseURL }) => {
  const otherContext = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const other = await otherContext.newPage();
    const email = await register(other, 'Maël');
    await register(page, 'Sofia');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const noteA = { id: randomUUID(), type: 'sticky', x: 40, y: 60, w: 150, h: 100, text: 'Première note' };
    const noteB = { ...noteA, id: randomUUID(), x: 310, y: 175, text: 'Seconde note' };
    const board = await importBoard(page, 'Groupe partagé', [noteA, noteB]);
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await share(page, email, 'editor');
    await other.goto(page.url());
    await expect(other.locator('#connection-status')).toContainText('En direct');

    const canvas = page.getByTestId('board-canvas');
    await canvas.press('Control+a');
    await showSelectionProperties(page);
    await page.getByRole('button', { name: 'Grouper', exact: true }).click();
    await expect.poll(async () => (await boardObjects(page, board.id)).every(object => typeof object.groupId === 'string')).toBe(true);
    const grouped = await boardObjects(page, board.id);
    expect(grouped[0].groupId).toBe(grouped[1].groupId);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect((await boardObjects(page, board.id)).map(object => object.groupId)).toEqual(grouped.map(object => object.groupId));

    await selectFromSearch(other, /^Première note/);
    await expect(other.locator('.outline-list').getByRole('button', { name: /^Première note/ })).toBeFocused();
    await expect(other.getByRole('complementary', { name: 'Propriétés', exact: true })).toHaveCount(0);
    const peerCanvas = other.getByTestId('board-canvas');
    const bounds = await peerCanvas.boundingBox();
    const offset = await freeCentreOffset(other);
    await peerCanvas.click({ position: { x: Math.floor(bounds.width / 2 + offset.x), y: Math.floor(bounds.height / 2 + offset.y) } });
    await showSelectionProperties(other);
    await expect(other.getByText('2 objets', { exact: true })).toBeVisible();
    await peerCanvas.press('ArrowRight');
    await expect.poll(async () => (await boardObjects(page, board.id)).map(object => object.x)).toEqual([noteA.x + 1, noteB.x + 1]);
    const undo = other.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
    await undo.click();
    await expect.poll(async () => (await boardObjects(page, board.id)).map(object => object.x)).toEqual([noteA.x, noteB.x]);
    await other.getByRole('button', { name: 'Dissocier', exact: true }).click();
    await expect.poll(async () => (await boardObjects(page, board.id)).map(object => object.groupId)).toEqual([null, null]);
  } finally { await otherContext.close(); }
});

test('aligns and distributes objects, then persists the front and back order', async ({ page, browserName }) => {
  await register(page, 'Zoé');
  const entries = [{ x: 0, y: 80 }, { x: 100, y: 140 }, { x: 350, y: 215 }];
  const objects = entries.map((point, index) => ({ ...point, id: randomUUID(), type: 'rect', w: 100, h: 75, text: `Bloc ${index + 1}` }));
  const board = await importBoard(page, 'Disposition du projet', objects);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByTestId('board-canvas').press('Control+a');
  await showSelectionProperties(page);
  await page.getByRole('button', { name: 'En haut', exact: true }).click();
  await expect.poll(async () => (await boardObjects(page, board.id)).map(object => object.y)).toEqual([80, 80, 80]);
  await page.getByRole('button', { name: 'Espacer horizontalement', exact: true }).click();
  await expect.poll(async () => (await boardObjects(page, board.id)).map(object => object.x)).toEqual([0, 175, 350]);
  if (browserName === 'chromium') await page.screenshot({ path: '.local/recette-disposition-chromium.png', animations: 'disabled' });

  await openBoardSearch(page);
  await page.locator('.outline-list').getByRole('button', { name: /^Bloc 1/ }).click();
  await showObjectProperties(page);
  await page.getByRole('complementary', { name: 'Propriétés', exact: true }).locator('summary').filter({ hasText: /^Disposition$/u }).click();
  await page.getByRole('button', { name: 'Premier plan', exact: true }).click();
  await expect.poll(async () => (await boardObjects(page, board.id)).find(object => object.id === objects[0].id)?.layer).toBe(1);
  await page.getByRole('button', { name: 'Arrière-plan', exact: true }).click();
  await expect.poll(async () => (await boardObjects(page, board.id)).find(object => object.id === objects[0].id)?.layer).toBe(-1);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  expect((await boardObjects(page, board.id)).find(object => object.id === objects[0].id)?.layer).toBe(-1);
});

test('retries a rate-limited arrangement unchanged and rolls back a definitive rejection', async ({ page }) => {
  const transmissions = [];
  let reply = 'rate_limited';
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), route => {
    const server = route.connectToServer();
    route.onMessage(message => {
      const input = JSON.parse(String(message));
      if (input.type === 'op-batch-group') {
        transmissions.push(input);
        if (reply) {
          route.send(JSON.stringify({ type: 'batch-error', id: input.id, code: reply, message: 'Disposition indisponible pendant cet essai.' }));
          reply = '';
          return;
        }
      }
      server.send(message);
    });
  });
  await register(page, 'Ari');
  const objects = [0, 180].map(x => ({ id: randomUUID(), type: 'sticky', x, y: 80, w: 140, h: 90 }));
  const board = await importBoard(page, 'Rejeu de disposition', objects);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await page.getByTestId('board-canvas').press('Control+a');
  await showSelectionProperties(page);
  await page.getByRole('button', { name: 'Grouper', exact: true }).click();
  await expect.poll(async () => (await boardObjects(page, board.id)).every(object => !!object.groupId)).toBe(true);
  expect(transmissions).toHaveLength(2);
  expect(transmissions[0]).toEqual(transmissions[1]);

  reply = 'object_locked';
  await page.getByRole('button', { name: 'Dissocier', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Disposition indisponible pendant cet essai.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dissocier', exact: true })).toBeEnabled();
  expect((await boardObjects(page, board.id)).every(object => !!object.groupId)).toBe(true);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(async () => (await boardObjects(page, board.id)).map(object => object.groupId)).toEqual([null, null]);
  const redo = page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true });
  await expect(redo).toBeEnabled();
  reply = 'object_locked';
  const group = page.getByRole('button', { name: 'Grouper', exact: true });
  await group.click();
  await expect.poll(() => transmissions.length).toBe(5);
  await expect(group).toBeEnabled();
  await expect(redo).toBeEnabled();
});

test('imports a CSV as an editable grid and rejects a malformed second file', async ({ page }) => {
  await register(page, 'Alma');
  const board = await makeBoard(page, 'Grille importée');
  const options = page.getByRole('button', { name: 'Options du tableau', exact: true });
  await options.click();
  await showBoardOptionsGroup(page, 'Insérer et importer');
  const [picker] = await Promise.all([
    page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Importer un CSV', exact: true }).click(),
  ]);
  const input = page.getByTestId('board-csv-file');
  await picker.setFiles({ name: 'tâches.csv', mimeType: 'text/csv', buffer: Buffer.from('\uFEFFNom;Statut\r\n"Ana";"À revoir"\r\n"=2+2";"Prêt"\r\n') });
  await showObjectProperties(page);
  await expect(page.getByLabel('Cellule A2', { exact: true })).toHaveValue('Ana');
  await expect(page.getByLabel('Cellule A3', { exact: true })).toHaveValue('=2+2');
  await page.getByLabel('Cellule B2', { exact: true }).fill('Terminé');
  await page.getByRole('button', { name: 'Enregistrer les cellules', exact: true }).click();
  await expect.poll(async () => (await boardObjects(page, board))[0]?.text).toContain('Terminé');
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter en CSV', exact: true }).click(),
  ]);
  expect(await readFile(await download.path(), 'utf8')).toContain(`"'=2+2","Prêt"`);
  await input.setInputFiles({ name: 'invalide.csv', mimeType: 'text/csv', buffer: Buffer.from('"guillemet sans fin') });
  await expect(page.getByRole('status').filter({ hasText: 'Les guillemets du CSV sont mal formés' })).toBeVisible();
  expect(await boardObjects(page, board)).toHaveLength(1);
});
