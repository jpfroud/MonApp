import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { parseTableText } from '../../server/table-text.mjs';
import { chooseContextCommand, createBoardByApi, freeAreaCenter, grantByApi, openFacilitation, redoReady, registerByApi, undoReady, writeAs } from './support.mjs';

const sample = 'Sujet\tOrdre\nNouvelle idée\t=1+2';
const windowOf = page => page.getByRole('dialog', { name: 'Options de collage', exact: true });
const format = (page, name) => windowOf(page).getByRole('button', { name, exact: true });
const canvasOf = page => page.getByTestId('board-canvas');

const excelHtml = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body>'
  + '<table><tr><td>Ignorer ce texte HTML<img src="/absent-excel.png"></td></tr></table></body></html>';

async function snapshot(page, boardId) {
  const response = await page.request.get(`/api/boards/${boardId}`);
  expect(response.status()).toBe(200);
  return response.json();
}

async function openEmptyBoard(page, name) {
  const id = await createBoardByApi(page, name);
  const start = await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(start.status()).toBe(200);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = canvasOf(page);
  return { id, canvas };
}

function paste(target, text, { html, image } = {}) {
  return target.evaluate((element, payload) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', payload.text);
    if (payload.html) clipboardData.setData('text/html', payload.html);
    if (payload.image) {
      const sample = document.createElement('canvas');
      sample.width = sample.height = 8;
      sample.getContext('2d').fillRect(0, 0, 8, 8);
      const bytes = Uint8Array.from(atob(sample.toDataURL('image/png').split(',')[1]), letter => letter.charCodeAt(0));
      clipboardData.items.add(new File([bytes], 'recette.png', { type: 'image/png' }));
    }
    const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
    if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  }, { text, html, image });
}

const threeLines = 'Coucou, voici un texte\nQui est sur plusieurs lignes\nEt de 3';
const changeButton = page => page.getByRole('button', { name: 'Changer le collage', exact: true });
const changeMenu = page => page.getByRole('menu', { name: 'Changer le collage', exact: true });
const form = (page, name) => changeMenu(page).getByRole('menuitemradio', { name, exact: true });
const objectsOf = async (page, id) => (await snapshot(page, id)).objects;
/** Forme et place d’un collage, sans les identifiants. */
const shapeOf = objects => objects.map(({ type, text, x, y }) => [type, text, Math.round(x), Math.round(y)]);

async function pasteAs(page, name, text = threeLines) {
  await canvasOf(page).focus();
  expect(await paste(canvasOf(page), text)).toBe(true);
  await format(page, name).click();
  await expect(changeButton(page)).toBeVisible();
}

test('external paste previews text, applies one selected native format, and undoes the entire lot', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Jules Collage'), registerByApi(reader, 'Camille Lecture')]);
    const id = await createBoardByApi(page, 'Collage des idées');
    await grantByApi(page, id, email, 'viewer');
    await Promise.all([page.goto(`/?board=${id}`), reader.goto(`/?board=${id}`)]);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await page.bringToFront();
    const canvas = canvasOf(page);
    await canvas.focus();
    const baseline = await snapshot(reader, id);
    expect(await paste(canvas, sample, { html: '<a href="https://example.test/absent">Non projeté</a>' })).toBe(true);
    const chooser = windowOf(page);
    await expect(chooser).toBeVisible();
    await expect(chooser).toContainText('Nouvelle idée');
    await expect(page.getByText('Non projeté', { exact: true })).toHaveCount(0);
    expect((await snapshot(reader, id)).revision).toBe(baseline.revision);
    await format(page, 'Coller en tableau').press('Escape');
    await expect(chooser).toHaveCount(0);
    await expect(canvas).toBeFocused();
    expect((await snapshot(reader, id)).revision).toBe(baseline.revision);

    expect(await paste(canvas, sample)).toBe(true);
    await format(page, 'Un post-it par cellule').click();
    await expect.poll(async () => (await snapshot(reader, id)).objects.map(({ type, text }) => [type, text])).toEqual(
      [['sticky', 'Sujet'], ['sticky', 'Ordre'], ['sticky', 'Nouvelle idée'], ['sticky', '=1+2']],
    );
    expect((await snapshot(reader, id)).revision).toBe(baseline.revision + 4);
    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(async () => (await snapshot(reader, id)).objects).toEqual([]);

    expect(await paste(canvas, sample)).toBe(true);
    await format(page, 'Coller en tableau').click();
    await expect.poll(async () => (await snapshot(reader, id)).objects.map(object => object.type)).toEqual(['table']);
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    expect(parseTableText((await snapshot(reader, id)).objects[0].text)).toEqual([['Sujet', 'Ordre'], ['Nouvelle idée', '=1+2']]);
    expect(await paste(canvasOf(reader), sample)).toBe(false);
    expect(await paste(canvasOf(reader), 'Interdit', { html: excelHtml })).toBe(false);
    await expect(windowOf(reader)).toHaveCount(0);

    expect(await paste(canvas, sample, { image: true })).toBe(true);
    await expect.poll(async () => (await snapshot(reader, id)).objects.map(object => object.type)).toEqual(['table', 'image']);
    expect(await paste(canvas, 'Texte d’une ligne')).toBe(true);
    await expect.poll(async () => (await snapshot(reader, id)).objects.map(object => object.type)).toEqual(['table', 'image', 'text']);

    await canvas.press('ControlOrMeta+f');
    const search = page.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
    await expect(search).toBeFocused();
    expect(await paste(search, sample)).toBe(false);
    expect(await paste(search, 'Recherche', { html: excelHtml })).toBe(false);
    await expect(chooser).toHaveCount(0);
  } finally { await context.close(); }
});

test('the paste window drives by keyboard, keeps the board shortcuts out and closes without writing', async ({ page }) => {
  await registerByApi(page, 'Jules Fenêtre');
  const { id, canvas } = await openEmptyBoard(page, 'Options de collage');
  const initial = await snapshot(page, id);
  const lines = 'Coucou, voici un texte\nQui est sur plusieurs lignes\nEt de 3';
  const chooser = windowOf(page);
  await canvas.focus();
  expect(await paste(canvas, lines)).toBe(true);
  // Sans colonnes, les post-it viennent d’abord et le tableau en dernier.
  await expect(format(page, 'Coller en post-it')).toBeFocused();
  await expect(chooser.getByRole('listitem')).toHaveCount(4);
  for (let step = 0; step < 3; step += 1) await page.keyboard.press('ArrowRight');
  await expect(format(page, 'Coller en tableau')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(format(page, 'Coller en un paragraphe')).toBeFocused();
  // Un second collage et les raccourcis du tableau restent sans effet derrière la fenêtre.
  expect(await paste(format(page, 'Coller en un paragraphe'), 'Derrière la fenêtre')).toBe(false);
  await page.keyboard.press('n');
  await expect(chooser).toBeVisible();
  await expect(page.locator('.board-toolbar').getByRole('button', { name: 'Sélection (V)', includeHidden: true })).toHaveAttribute('aria-pressed', 'true');
  await chooser.getByRole('button', { name: 'Fermer', exact: true }).click();
  await expect(chooser).toHaveCount(0);
  await expect(canvas).toBeFocused();

  expect(await paste(canvas, lines)).toBe(true);
  await page.mouse.click(12, 12);
  await expect(chooser).toHaveCount(0);
  await expect(canvas).toBeFocused();
  expect((await snapshot(page, id)).revision).toBe(initial.revision);

  expect(await paste(canvas, lines)).toBe(true);
  await format(page, 'Coller en post-it').press('Enter');
  await expect.poll(async () => (await snapshot(page, id)).objects.map(note => note.text)).toEqual(lines.split('\n'));
  await expect(canvas).toBeFocused();
  await undoReady(page);
  await canvas.press('ControlOrMeta+z');
  await expect.poll(async () => (await snapshot(page, id)).objects).toEqual([]);
});

test('the table card can keep the first row as data and a format that does not fit says why', async ({ page }) => {
  await registerByApi(page, 'Jules En-têtes');
  const { id, canvas } = await openEmptyBoard(page, 'En-têtes du collage');
  await canvas.focus();
  expect(await paste(canvas, sample)).toBe(true);
  const headers = windowOf(page).getByRole('switch', { name: 'Première ligne comme en-têtes', exact: true });
  await expect(headers).toBeChecked();
  await headers.click();
  await expect(headers).not.toBeChecked();
  await expect(windowOf(page)).toBeVisible();
  await format(page, 'Coller en tableau').click();
  await expect.poll(async () => (await snapshot(page, id)).objects.map(object => parseTableText(object.text)))
    .toEqual([[['Colonne 1', 'Colonne 2'], ['Sujet', 'Ordre'], ['Nouvelle idée', '=1+2']]]);

  expect(await paste(canvas, Array.from({ length: 100 }, (_, index) => `Ligne ${index + 1}`).join('\n'))).toBe(true);
  await expect(headers).toBeChecked();
  await expect(headers).toBeDisabled();
  await expect(headers).toHaveAccessibleDescription('Garde les lignes et les colonnes. Une ligne d’en-têtes en plus n’y tient pas.');
  await page.keyboard.press('Escape');
  expect(await paste(canvas, Array.from({ length: 50 }, (_, index) => `Idée ${index + 1}`).join('\n\n\n'))).toBe(true);
  await expect(format(page, 'Coller en tableau')).toBeDisabled();
  await expect(windowOf(page)).toContainText('100 lignes et 26 colonnes au plus');
  await expect(format(page, 'Coller en post-it')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await snapshot(page, id)).objects.filter(object => object.type === 'sticky')).toHaveLength(50);
});

test('contextual external paste stays within a small viewport and disappears when edit access is removed', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 680 } });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Jules propriétaire'), registerByApi(editor, 'Camille édition')]);
    const id = await createBoardByApi(page, 'Collage contextuel');
    await grantByApi(page, id, email, 'editor');
    await editor.goto(`/?board=${id}`);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    await editor.bringToFront();
    await expect(editor.getByRole('button', { name: 'Post-it (N)', exact: true })).toBeVisible();
    const canvas = canvasOf(editor);

    await editor.evaluate(text => {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => text } });
    }, sample);
    await canvas.click({ button: 'right', position: { x: 330, y: 440 } });
    await chooseContextCommand(editor.getByRole('menu', { name: 'Actions du tableau', exact: true }), 'Coller ici');
    const chooser = windowOf(editor);
    await expect(chooser).toBeVisible();
    const bounds = await chooser.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(680);
    await expect(format(editor, 'Coller en tableau')).toBeFocused();
    // Les cinq formes s’atteignent en faisant défiler la fenêtre, sans rien couper en largeur.
    const choices = chooser.getByRole('listitem');
    await expect(choices).toHaveCount(5);
    for (const choice of await choices.all()) {
      const button = choice.getByRole('button');
      await button.scrollIntoViewIfNeeded();
      const box = await button.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(bounds.x);
      expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width);
      expect(box.y).toBeGreaterThanOrEqual(bounds.y);
      expect(box.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height);
      await button.click({ trial: true });
    }

    await grantByApi(page, id, email, 'viewer');
    await expect(chooser).toHaveCount(0);
    await expect(editor.locator('.board-access-mode')).toHaveText('Lecture seule');
    await expect(editor.getByRole('button', { name: 'Post-it (N)', exact: true })).toHaveCount(0);
    expect(await paste(canvas, sample)).toBe(false);
    expect((await snapshot(page, id)).objects).toEqual([]);
  } finally { await context.close(); }
});

test('one Excel cell pastes as a sticky with the literal plain text and undoes in one step', async ({ page }) => {
  await registerByApi(page, 'Jules Cellule');
  const requested = [];
  page.on('request', request => { if (request.url().endsWith('/absent-excel.png')) requested.push(request.url()); });
  const { id, canvas } = await openEmptyBoard(page, 'Cellule isolée');
  await canvas.focus();
  expect(await paste(canvas, '  =1+2  \r\n', { html: excelHtml })).toBe(true);
  await expect.poll(async () => (await snapshot(page, id)).objects.map(({ type, text }) => [type, text]))
    .toEqual([['sticky', '  =1+2  ']]);
  const [note] = (await snapshot(page, id)).objects;
  expect(note.x + note.w / 2).toBeCloseTo(0);
  expect(note.y + note.h / 2).toBeCloseTo(0);
  await expect(windowOf(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect.poll(async () => (await snapshot(page, id)).objects).toEqual([]);

  expect(await paste(canvas, 'Avec aperçu', { html: excelHtml, image: true })).toBe(true);
  await expect.poll(async () => (await snapshot(page, id)).objects.map(({ type, text }) => [type, text]))
    .toEqual([['sticky', 'Avec aperçu']]);
  const range = excelHtml.replace('</td>', '</td><td>Autre</td>');
  expect(await paste(canvas, 'A\tB', { html: range, image: true })).toBe(true);
  await expect(windowOf(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(windowOf(page)).toHaveCount(0);
  expect(await paste(canvas, 'Une ligne', { html: '<table><tr><td>Simple</td></tr></table>' })).toBe(true);
  await expect.poll(async () => (await snapshot(page, id)).objects.map(object => object.type)).toEqual(['sticky', 'text']);
  expect(await paste(canvas, 'x'.repeat(8193), { html: excelHtml })).toBe(true);
  await expect(page.getByText('Le texte dépasse les 8 192 caractères disponibles par objet.', { exact: true })).toBeVisible();
  expect((await snapshot(page, id)).objects).toHaveLength(2);
  expect(requested).toEqual([]);
});

test('a sparse or merged Excel range always requires confirmation, and becomes a private table during a private round', async ({ page }) => {
  await registerByApi(page, 'Jules Plage');
  const { id, canvas } = await openEmptyBoard(page, 'Plage avec une valeur');
  const sparse = excelHtml.replace('</tr>', '</tr><tr><td></td></tr>');
  const merged = excelHtml.replace('<td>', '<td colspan=2>');
  const initial = await snapshot(page, id);
  for (const [html, text] of [[sparse, 'A\r\n\r\n'], [merged, 'A']]) {
    expect(await paste(canvas, text, { html, image: true })).toBe(true);
    await expect(windowOf(page)).toBeVisible();
    expect((await snapshot(page, id)).revision).toBe(initial.revision);
    await page.keyboard.press('Escape');
    await expect(windowOf(page)).toHaveCount(0);
  }
  await openFacilitation(page, 'Mode privé');
  await page.getByRole('button', { name: 'Lancer le mode privé', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Terminer', exact: true })).toBeVisible();
  // Des lignes de texte deviennent des post-it privés : rien ne s’en montre aux autres.
  const held = page.locator('.private-note');
  expect(await paste(canvas, 'Un\nDeux')).toBe(true);
  await expect(held).toHaveCount(2);
  expect((await snapshot(page, id)).objects).toEqual([]);
  // Une plage de tableur devient un tableau privé, sans choix de forme.
  expect(await paste(canvas, 'A', { html: merged })).toBe(true);
  await expect(held).toHaveCount(3);
  await expect(windowOf(page)).toHaveCount(0);
  expect((await snapshot(page, id)).objects).toEqual([]);
});

for (const [name, text] of [['des lignes', 'Un secret\nDeux secrets'], ['un paragraphe', 'Un seul secret']]) {
  test(`mode privé fini pendant que ${name} collées attendent leur tour : le texte revient à son auteur, rien ne se publie`, async ({ page }) => {
    const late = [];
    let slow = false;
    await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
      socket.connectToServer().onMessage(wire => { if (slow) late.push({ wire: String(wire), send: () => socket.send(wire) }); else socket.send(wire); });
    });
    await registerByApi(page, 'Jules Manche');
    const { id, canvas } = await openEmptyBoard(page, 'Manche brève');
    await writeAs(page, id, { kind: 'create', object: { id: 'note', type: 'sticky', text: 'Déjà là', x: -100, y: -100, w: 200, h: 200, color: '#fff1aa' } });
    await openFacilitation(page, 'Mode privé');
    await page.getByRole('button', { name: 'Lancer le mode privé', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Terminer', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    const { x, y } = await freeAreaCenter(page);
    const { round } = await (await page.request.get(`/api/boards/${id}/private-workshop`)).json();
    const { user } = await (await page.request.get('/api/auth/me')).json();
    await page.mouse.click(x, y + 60);
    // Le réseau traîne : un déplacement n’est pas confirmé, la commande suivante attend, et le collage attend derrière elle.
    slow = true;
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ControlOrMeta+BracketRight');
    expect(await paste(canvas, text)).toBe(true);
    await expect(page.locator('.private-note')).toHaveCount(0);
    const closed = await page.request.post(`/api/boards/${id}/private-workshop`, { headers: { 'X-Canevif-Account': user.id }, data: { action: 'close', roundId: round.id } });
    expect(closed.status(), await closed.text()).toBe(200);
    const end = () => late.findIndex(({ wire }) => wire.includes('private-workshop-changed'));
    await expect.poll(end).toBeGreaterThanOrEqual(0);
    late.splice(end(), 1)[0].send();
    slow = false;
    late.splice(0).forEach(({ send }) => send());
    await expect(page.getByRole('dialog', { name: 'Texte non ajouté', exact: true }).getByRole('textbox', { name: 'Votre texte', exact: true })).toHaveValue(text);
    expect((await objectsOf(page, id)).map(object => object.text)).toEqual(['Déjà là']);
  });
}

test('a vertical Excel range keeps quoted lines in one note or one grid cell', async ({ page }) => {
  await registerByApi(page, 'Jules Colonne');
  const { id, canvas } = await openEmptyBoard(page, 'Colonne de tableur');
  const html = excelHtml.replace('</tr>', '</tr><tr><td>B<br>C</td></tr>');
  const input = 'A\r\n"B\r\nC"\r\n';
  expect(await paste(canvas, input, { html })).toBe(true);
  await format(page, 'Coller en post-it').click();
  await expect.poll(async () => (await snapshot(page, id)).objects.map(note => note.text)).toEqual(['A', 'B\r\nC']);
  expect(await paste(canvas, input, { html })).toBe(true);
  await format(page, 'Coller en tableau').click();
  await expect.poll(async () => (await snapshot(page, id)).objects.map(object => object.type)).toEqual(['sticky', 'sticky', 'table']);
  expect(parseTableText((await snapshot(page, id)).objects[2].text)).toEqual([['A'], ['B\r\nC']]);
});

test('Excel paste waits for the assigned workshop frame before creating notes or confirming ranges', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Jules Animation'), registerByApi(editor, 'Lou Tableur')]);
    const frames = ['Matin', 'Soir'].map((text, index) => ({
      id: randomUUID(), type: 'frame', text, x: 4000 + 5000 * index, y: 1200, w: 1100, h: 800,
    }));
    const response = await page.request.post('/api/boards/import', { data: { name: 'Collage en atelier', objects: frames } });
    expect(response.status()).toBe(201);
    const { board } = await response.json();
    await grantByApi(page, board.id, email, 'editor');
    // Paste in the same event as the real assignment, before React publishes the new navigation frame.
    await editor.addInitScript(html => {
      const add = WebSocket.prototype.addEventListener;
      const listeners = new WeakMap(), heard = new WeakMap();
      WebSocket.prototype.addEventListener = function (type, listen, ...args) {
        if (type !== 'message' || !this.url.includes('/live')) return add.call(this, type, listen, ...args);
        listeners.set(this, (listeners.get(this) ?? 0) + 1);
        return add.call(this, type, function (event) {
          listen.call(this, event);
          // La surveillance du silence écoute aussi, avant la page : le collage vient quand toutes deux ont lu l’affectation.
          heard.set(event, (heard.get(event) ?? 0) + 1);
          if (heard.get(event) < listeners.get(this)) return;
          const message = JSON.parse(event.data);
          if (message.type !== 'breakout-state' || !message.session?.frameId || window.earlyPaste !== undefined) return;
          const clipboardData = new DataTransfer();
          clipboardData.setData('text/plain', 'Trop tôt');
          clipboardData.setData('text/html', html);
          const paste = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
          if (paste.clipboardData !== clipboardData) Object.defineProperty(paste, 'clipboardData', { value: clipboardData });
          document.querySelector('[data-testid=board-canvas]').dispatchEvent(paste);
          window.earlyPaste = paste.defaultPrevented;
        }, ...args);
      };
    }, excelHtml);
    await Promise.all([page, editor].map(async participant => {
      await participant.goto(`/?board=${board.id}`);
      await expect(participant.locator('#connection-status')).toContainText('En direct');
    }));
    await openFacilitation(page, 'Groupes d’atelier');
    const groups = page.getByRole('dialog', { name: 'Groupes d’atelier', exact: true });
    for (const frame of frames) await groups.getByRole('checkbox', { name: frame.text, exact: true }).check();
    await groups.getByRole('checkbox', { name: 'Limiter la navigation à la zone du groupe', exact: true }).check();
    await groups.getByRole('combobox', { name: 'Groupe de Lou Tableur', exact: true }).selectOption(frames[0].id);
    await groups.getByRole('button', { name: 'Démarrer les groupes', exact: true }).click();
    await expect(editor.getByText('Navigation limitée à la zone du groupe.', { exact: true })).toBeVisible();
    expect(await editor.evaluate(() => window.earlyPaste)).toBe(true);
    const notes = async () => (await snapshot(page, board.id)).objects.filter(object => object.type === 'sticky')
      .map(({ text, frameParentId }) => [text, frameParentId]);
    const canvas = canvasOf(editor);
    expect(await paste(canvas, 'Cellule', { html: excelHtml })).toBe(true);
    await expect.poll(notes).toEqual([['Cellule', frames[0].id]]);
    const sparse = excelHtml.replace('</tr>', '</tr><tr><td></td></tr>');
    expect(await paste(canvas, 'Plage\r\n\r\n', { html: sparse })).toBe(true);
    await format(editor, 'Coller en post-it').click();
    await expect.poll(notes).toEqual([['Cellule', frames[0].id], ['Plage', frames[0].id]]);
  } finally { await context.close(); }
});

test('Paste here reads spreadsheet metadata from the plain text item and keeps the contextual point', async ({ page }) => {
  await registerByApi(page, 'Jules Tableur');
  const { id, canvas } = await openEmptyBoard(page, 'Cellule au pointeur');
  const box = await canvas.boundingBox();
  const here = async (x, y) => {
    await canvas.click({ button: 'right', position: { x: Math.round(box.width / 2 + x), y: Math.round(box.height / 2 + y) } });
    await chooseContextCommand(page.getByRole('menu', { name: 'Actions du tableau', exact: true }), 'Coller ici');
  };
  await page.evaluate(html => {
    let count = 0;
    const read = async () => [{
      types: ['text/plain', 'text/html'],
      getType: async type => {
        if (type === 'text/plain') return new Blob(['Idée'], { type });
        if (count++) throw new Error('Format indisponible');
        return new Blob([html], { type });
      },
    }];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read } });
  }, excelHtml);

  await here(168, -100);
  await expect.poll(async () => (await snapshot(page, id)).objects.map(object => object.type)).toEqual(['sticky']);
  const [sticky] = (await snapshot(page, id)).objects;
  expect(sticky.text).toBe('Idée');
  expect(Math.abs(sticky.x + sticky.w / 2 - 168)).toBeLessThanOrEqual(1);
  expect(Math.abs(sticky.y + sticky.h / 2 + 100)).toBeLessThanOrEqual(1);
  await here(-180, 90);
  await expect.poll(async () => (await snapshot(page, id)).objects.map(object => object.type)).toEqual(['sticky', 'text']);
});

test('native Chromium clipboard prioritizes an Excel cell over its PNG for Ctrl+V and Paste here', async ({ page, context, browserName, baseURL }) => {
  test.skip(browserName !== 'chromium', 'Cette recette accorde les permissions natives de Chromium.');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(baseURL).origin });
  await registerByApi(page, 'Jules Presse-papiers');
  const id = await createBoardByApi(page, 'Cellule Excel avec aperçu');
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = canvasOf(page);
  await page.evaluate(async () => {
    const html = '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><!--StartFragment-->'
      + '<table><tr><td x:num="32">32</td></tr></table><!--EndFragment--></body></html>';
    const png = await new Promise(resolve => document.createElement('canvas').toBlob(resolve, 'image/png'));
    await navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob(['32\r\n'], { type: 'text/plain' }),
      'text/html': new Blob([html], { type: 'text/html' }),
      'image/png': png,
    })]);
  });
  const contents = async () => (await snapshot(page, id)).objects.map(({ type, text }) => [type, text]);
  await canvas.press('ControlOrMeta+v');
  await expect.poll(contents).toEqual([['sticky', '32']]);
  await canvas.click({ button: 'right', position: { x: 310, y: 190 } });
  await chooseContextCommand(page.getByRole('menu', { name: 'Actions du tableau', exact: true }), 'Coller ici');
  await expect.poll(contents).toEqual([['sticky', '32'], ['sticky', '32']]);
});

test('the corner button turns a paste into another form in place, and one undo gives the previous one back', async ({ page }) => {
  await registerByApi(page, 'Agathe Forme');
  const { id } = await openEmptyBoard(page, 'Une forme, puis une autre');
  await pasteAs(page, 'Coller en post-it');
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(3);
  const notes = await objectsOf(page, id);
  const left = Math.min(...notes.map(({ x }) => x));
  const top = Math.min(...notes.map(({ y }) => y));

  // Le collage est centré dans la partie libre : le bouton se pose dehors, contre son coin bas droit.
  const center = await freeAreaCenter(page);
  const canvasBox = await canvasOf(page).boundingBox();
  const corner = { x: canvasBox.x + center.x + (Math.max(...notes.map(({ x, w }) => x + w)) - left) / 2,
    y: canvasBox.y + center.y + (Math.max(...notes.map(({ y, h }) => y + h)) - top) / 2 };
  const box = await changeButton(page).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(corner.x - 1);
  expect(box.x).toBeLessThan(corner.x + 40);
  expect(box.y).toBeGreaterThanOrEqual(corner.y - 1);
  expect(box.y).toBeLessThan(corner.y + 40);

  await changeButton(page).click();
  await expect(changeMenu(page).getByRole('menuitemradio')).toHaveText(['Un seul paragraphe', 'Plusieurs post-it', 'Plusieurs paragraphes']);
  await expect(form(page, 'Plusieurs post-it')).toHaveAttribute('aria-checked', 'true');
  await form(page, 'Plusieurs paragraphes').click();
  await expect.poll(async () => (await objectsOf(page, id)).map(({ type, text }) => [type, text]))
    .toEqual(threeLines.split('\n').map(text => ['text', text]));
  const paragraphs = await objectsOf(page, id);
  expect(Math.min(...paragraphs.map(({ x }) => x))).toBeCloseTo(left, 0);
  expect(Math.min(...paragraphs.map(({ y }) => y))).toBeCloseTo(top, 0);

  // Le bouton n’est là que si le nouveau collage est sélectionné en entier.
  await changeButton(page).click();
  await expect(form(page, 'Plusieurs paragraphes')).toHaveAttribute('aria-checked', 'true');
  await form(page, 'Un seul paragraphe').click();
  await expect.poll(async () => (await objectsOf(page, id)).map(({ type, text }) => [type, text])).toEqual([['text', threeLines]]);

  await canvasOf(page).focus();
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => objectsOf(page, id)).toEqual(paragraphs);
  await expect(changeButton(page)).toBeVisible();
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => objectsOf(page, id)).toEqual(notes);
  await undoReady(page);
  await page.keyboard.press('Control+z');
  await expect.poll(() => objectsOf(page, id)).toEqual([]);
  await expect(changeButton(page)).toHaveCount(0);

  for (const expected of [notes, paragraphs]) {
    await redoReady(page);
    await page.keyboard.press('Control+Shift+Z');
    await expect.poll(async () => shapeOf(await objectsOf(page, id))).toEqual(shapeOf(expected));
  }
  await redoReady(page);
  await page.keyboard.press('Control+Shift+Z');
  await expect.poll(async () => (await objectsOf(page, id)).map(({ text }) => text)).toEqual([threeLines]);
});

/** Clique sur un objet. `centered` est le collage d’abord posé : il est au centre de la partie libre tant que la vue n’a pas bougé. */
async function selectOne(page, centered, object) {
  await canvasOf(page).focus();
  await page.keyboard.press('Escape');
  const center = await freeAreaCenter(page);
  const middle = (from, to) => (Math.min(...centered.map(from)) + Math.max(...centered.map(to))) / 2;
  await canvasOf(page).click({ position: {
    x: center.x + object.x + 20 - middle(({ x }) => x, ({ x, w }) => x + w),
    y: center.y + object.y + object.h / 2 - middle(({ y }) => y, ({ y, h }) => y + h),
  } });
}

const objectBar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const refusedChange = page => page.getByText('Le collage a été modifié depuis. La dernière version reste en place.', { exact: true });
async function undo(page) {
  await canvasOf(page).focus();
  await undoReady(page);
  await page.keyboard.press('Control+z');
}

test('a style set on one pasted object then undone leaves the change of form undoable', async ({ page }) => {
  await registerByApi(page, 'Émile Réglage');
  const { id } = await openEmptyBoard(page, 'Un réglage annulé');
  await pasteAs(page, 'Coller en paragraphes');
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(3);
  const paragraphs = await objectsOf(page, id);
  await selectOne(page, paragraphs, paragraphs[0]);
  await objectBar(page).getByRole('button', { name: 'Gras', exact: true }).click();
  await expect.poll(async () => (await objectsOf(page, id)).filter(({ fontWeight }) => fontWeight === 'bold').length).toBe(1);
  await undo(page);
  await expect.poll(async () => (await objectsOf(page, id)).filter(({ fontWeight }) => fontWeight === 'bold').length).toBe(0);

  await canvasOf(page).press('Control+a');
  await expect(changeButton(page)).toHaveCount(0);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(0);
  await pasteAs(page, 'Coller en paragraphes');
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(3);
  const centered = await objectsOf(page, id);
  await changeButton(page).click();
  await form(page, 'Plusieurs post-it').click();
  await expect.poll(async () => (await objectsOf(page, id)).map(({ type }) => type)).toEqual(['sticky', 'sticky', 'sticky']);
  await undoReady(page);
  const notes = await objectsOf(page, id);
  await selectOne(page, centered, notes[0]);
  await objectBar(page).getByRole('button', { name: 'Couleur du post-it', exact: true }).click();
  await objectBar(page).getByRole('group', { name: 'Couleur du post-it', exact: true }).getByRole('button').nth(3).click();
  await expect.poll(async () => (await objectsOf(page, id)).some(({ fill }) => fill && fill !== notes[0].color)).toBe(true);
  await undo(page);
  await expect.poll(async () => (await objectsOf(page, id)).some(({ fill }) => fill && fill !== notes[0].color)).toBe(false);
  await undo(page);
  await expect.poll(async () => (await objectsOf(page, id)).map(({ type }) => type)).toEqual(['text', 'text', 'text']);
  await expect(refusedChange(page)).toHaveCount(0);
  await undo(page);
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(0);
});

test('a change of form that can no longer be undone does not block the earlier steps', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Fanny Suite'), registerByApi(member, 'Gilles Retouche')]);
    const { id } = await openEmptyBoard(page, 'Annuler plus loin');
    await grantByApi(page, id, email, 'editor');
    await member.goto('/');
    await canvasOf(page).focus();
    expect(await paste(canvasOf(page), 'Posé avant')).toBe(true);
    await expect.poll(async () => (await objectsOf(page, id)).length).toBe(1);
    await pasteAs(page, 'Coller en paragraphes');
    for (const name of ['Plusieurs post-it', 'Un seul paragraphe']) {
      await changeButton(page).click();
      await form(page, name).click();
      await expect(changeMenu(page)).toHaveCount(0);
      await expect(changeButton(page)).toBeVisible();
    }
    await expect.poll(async () => (await objectsOf(page, id)).length).toBe(2);
    const [block] = (await objectsOf(page, id)).filter(({ text }) => text === threeLines);
    await writeAs(member, id, { kind: 'update', objectId: block.id, patch: { text: 'Retouché ailleurs' } });
    await expect(changeButton(page)).toHaveCount(0);

    // Le texte retouché reste ; ni la forme d’avant ni les étapes qui la concernaient ne peuvent revenir.
    await undo(page);
    await expect(refusedChange(page)).toBeVisible();
    expect((await objectsOf(page, id)).map(({ text }) => text).sort()).toEqual(['Posé avant', 'Retouché ailleurs']);
    await undo(page);
    await expect.poll(async () => (await objectsOf(page, id)).map(({ text }) => text)).toEqual(['Retouché ailleurs']);
    await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeDisabled();
  } finally { await context.close(); }
});

test('the corner button works from the keyboard and keeps the focus after a change', async ({ page }) => {
  await registerByApi(page, 'Basile Clavier');
  const { id } = await openEmptyBoard(page, 'Changer au clavier');
  await pasteAs(page, 'Coller en post-it');
  await expect.poll(async () => (await objectsOf(page, id)).length).toBe(3);
  const { revision } = await snapshot(page, id);
  await canvasOf(page).focus();
  const focused = () => changeButton(page).evaluate(element => element === document.activeElement);
  for (let step = 0; step < 40 && !await focused(); step += 1) await page.keyboard.press('Tab');
  await expect(changeButton(page)).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(form(page, 'Plusieurs post-it')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(changeMenu(page)).toHaveCount(0);
  await expect(changeButton(page)).toBeFocused();
  // Reprendre la forme en cours n’écrit rien.
  await page.keyboard.press('Enter');
  await expect(form(page, 'Plusieurs post-it')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(changeMenu(page)).toHaveCount(0);
  expect((await snapshot(page, id)).revision).toBe(revision);

  await expect(changeButton(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(form(page, 'Plusieurs paragraphes')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await objectsOf(page, id)).map(({ type }) => type)).toEqual(['text', 'text', 'text']);
  await expect(changeButton(page)).toBeFocused();
});

test('the corner button hides while the view moves, then comes back at the corner of the paste', async ({ page }) => {
  await registerByApi(page, 'Clara Vue');
  await openEmptyBoard(page, 'Collage et vue');
  await pasteAs(page, 'Coller en post-it');
  await expect(changeButton(page)).toBeVisible();
  const before = await changeButton(page).boundingBox();
  const board = await canvasOf(page).boundingBox();
  const start = { x: board.x + board.width / 2, y: board.y + board.height - 120 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(start.x + 60, start.y - 40, { steps: 3 });
  await expect(changeButton(page)).toBeHidden();
  await page.mouse.up({ button: 'middle' });
  await expect(changeButton(page)).toBeVisible();
  await expect.poll(async () => {
    const after = await changeButton(page).boundingBox();
    return [Math.round(after.x - before.x), Math.round(after.y - before.y)];
  }).toEqual([60, -40]);
});

test('the middle button moves the view and never pastes the last selected text', async ({ page }) => {
  await registerByApi(page, 'Clara Molette');
  const { id, canvas } = await openEmptyBoard(page, 'Vue au bouton du milieu');
  // Sous Linux, ce bouton colle le dernier texte sélectionné, d’où qu’il vienne.
  await page.keyboard.press('Control+f');
  const search = page.getByRole('searchbox').first();
  await search.fill('Zone');
  await search.dblclick({ position: { x: 14, y: 12 } });
  await expect.poll(() => search.evaluate(field => field.value.slice(field.selectionStart, field.selectionEnd))).toBe('Zone');
  await page.getByRole('button', { name: 'Fermer le volet', exact: true }).press('Enter');
  await expect(search).toHaveCount(0);

  const box = await canvas.boundingBox();
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(start.x + 60, start.y - 40, { steps: 3 });
  await page.mouse.up({ button: 'middle' });
  const undo = page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true });
  await expect(undo, 'déplacer la vue n’ajoute rien').toBeDisabled();
  await page.getByRole('button', { name: 'Post-it (N)', exact: true }).click({ button: 'middle' });
  await expect(undo, 'un bouton des barres n’ajoute rien').toBeDisabled();

  await canvas.focus();
  await page.keyboard.press('t');
  await page.mouse.click(start.x, start.y);
  await page.keyboard.type('Écrit ensuite');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await objectsOf(page, id)).map(({ text }) => text)).toContain('Écrit ensuite');
  expect((await objectsOf(page, id)).map(({ text }) => text)).toEqual(['Écrit ensuite']);
});

test('the corner button leaves for good once the paste is edited, by anyone, or unselected', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  try {
    const member = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Clara Collage'), registerByApi(member, 'Denis Retouche')]);
    const { id } = await openEmptyBoard(page, 'Collage retouché');
    await grantByApi(page, id, email, 'editor');
    await member.goto('/');
    await pasteAs(page, 'Coller en post-it');
    await expect.poll(async () => (await objectsOf(page, id)).length).toBe(3);

    // Déplacer le collage ne touche ni son texte ni son style.
    const placed = await objectsOf(page, id);
    await canvasOf(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await objectsOf(page, id)).every(({ x }, index) => x > placed[index].x)).toBe(true);
    await expect(changeButton(page)).toBeVisible();

    const [first] = placed;
    await changeButton(page).click();
    await expect(form(page, 'Plusieurs post-it')).toBeFocused();
    await writeAs(member, id, { kind: 'update', objectId: first.id, patch: { text: 'Retouché ailleurs' } });
    await expect(changeButton(page)).toHaveCount(0);
    await expect(changeMenu(page)).toHaveCount(0);
    await expect(canvasOf(page)).toBeFocused();
    const restored = await writeAs(member, id, { kind: 'update', objectId: first.id, patch: { text: first.text } });
    await expect.poll(async () => (await snapshot(page, id)).revision).toBe(restored);
    await writeAs(member, id, { kind: 'create', object: { id: randomUUID(), type: 'sticky', text: 'Repère', x: 900, y: 0, w: 160, h: 160 } });
    await expect.poll(async () => (await objectsOf(page, id)).length).toBe(4);
    await expect(changeButton(page)).toHaveCount(0);

    // Un commentaire suffit au serveur pour refuser : le collage d’une autre personne n’est jamais effacé avec ce qu’il porte.
    await pasteAs(page, 'Coller en paragraphes');
    await expect.poll(async () => (await objectsOf(page, id)).length).toBe(7);
    const before = await objectsOf(page, id);
    const posted = await member.request.post(`/api/boards/${id}/comments`, { data: { objectId: before.at(-1).id, text: 'À garder' } });
    expect(posted.status()).toBe(201);
    await changeButton(page).click();
    await form(page, 'Un seul paragraphe').click();
    await expect(page.getByText('Le collage a changé, ou porte un lien, un commentaire, une réaction, un vote ou une étape de présentation. Rien n’a été remplacé.', { exact: true })).toBeVisible();
    await expect(changeButton(page)).toHaveCount(0);
    expect(await objectsOf(page, id)).toEqual(before);

    await pasteAs(page, 'Coller en un paragraphe');
    await canvasOf(page).focus();
    await page.keyboard.press('Escape');
    await expect(changeButton(page)).toHaveCount(0);
  } finally { await context.close(); }
});

test('the corner button and its menu fit a phone and follow a tap', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 780 }, hasTouch: true });
  try {
    const page = await context.newPage();
    await registerByApi(page, 'Édith Mobile');
    const { id } = await openEmptyBoard(page, 'Collage au doigt');
    expect(await paste(canvasOf(page), threeLines)).toBe(true);
    await format(page, 'Coller en post-it').tap();
    await expect(changeButton(page)).toBeInViewport({ ratio: 1 });
    await changeButton(page).tap();
    await expect(changeMenu(page)).toBeInViewport({ ratio: 1 });
    await form(page, 'Plusieurs paragraphes').tap();
    await expect.poll(async () => (await objectsOf(page, id)).map(({ type }) => type)).toEqual(['text', 'text', 'text']);
    await expect(changeButton(page)).toBeInViewport({ ratio: 1 });
  } finally { await context.close(); }
});
