import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { armTool, contextCommand, grantByApi, redoReady, registerByApi, showBoardOptionsGroup, undoReady } from './support.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const card = (view, name) => view.getByRole('dialog', { name, exact: true });
const canvas = view => view.getByTestId('board-canvas');
const retired = 'L’animateur a retiré cet outil pendant l’atelier.';
const live = view => expect(view.locator('#connection-status')).toContainText('En direct');

/** Une personne éditrice sur le tableau d’une autre, qui règle les outils sans quitter sa page. */
async function limited({ browser, baseURL, page }, objects, run) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const guest = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Camille Hôte'), registerByApi(guest, 'Alex Invité')]);
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Outils retirés', objects } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    const path = `/api/boards/${board.id}`;
    expect((await page.request.put(`${path}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await grantByApi(page, board.id, email, 'editor');

    // Coupure du réseau : la connexion en cours se ferme et les suivantes attendent son retour.
    const sockets = new Set();
    let down = false;
    // Dernière limite des outils reçue par la page.
    let known = 0;
    await guest.routeWebSocket(url => url.pathname === `${path}/live`, socket => {
      if (down) return void socket.close();
      const server = socket.connectToServer();
      server.onMessage(message => {
        const { type, workshopTools } = JSON.parse(String(message));
        socket.send(message);
        if ((type === 'workshop-tools' || type === 'snapshot') && workshopTools) known = workshopTools.version;
      });
      sockets.add(socket);
    });
    const network = async on => {
      down = !on;
      if (!on) for (const socket of sockets) await socket.close();
      sockets.clear();
    };
    const { draftScope } = await (await page.request.get(path)).json();
    let version = 0;
    const hide = async (...hidden) => {
      const response = await page.request.patch(`${path}/workshop/tools?participantTools=1`, { headers: { 'X-Canevif-Account': user.id },
        data: { draftScope, expectedVersion: version, active: true, hidden } });
      expect(response.status()).toBe(200);
      ({ version } = (await response.json()).workshopTools);
    };
    /** La page a reçu la dernière limite. */
    const told = async () => {
      await expect.poll(() => known).toBe(version);
      await guest.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    const read = async type => (await (await page.request.get(path)).json()).objects.filter(object => object.type === type);
    await guest.goto(`/?board=${board.id}`);
    await live(guest);
    await run({ guest, hide, network, read, told });
  } finally { await context.close(); }
}

test('a tool withdrawn or a lost network never closes the window where someone is writing', async ({ browser, baseURL, page }) => {
  await limited({ browser, baseURL, page }, [], async ({ guest, hide, network, read, told }) => {
    await button(guest.getByRole('toolbar', { name: 'Outils de tableau', exact: true }), 'Plus d’outils').click();
    await guest.getByRole('group', { name: 'Plus d’outils', exact: true }).getByRole('button', { name: /^Post-it en série/u }).click();
    const batch = card(guest, 'Ajouter des post-it en série');
    const ideas = batch.getByRole('textbox', { name: 'Une idée par ligne', exact: true });
    await ideas.fill('Accueil\nRepas');
    await hide('sticky');
    await expect(batch.getByText(retired, { exact: true })).toBeVisible();
    await expect(ideas).toHaveValue('Accueil\nRepas');
    await expect(button(batch, 'Créer les post-it')).toBeDisabled();
    expect(await read('sticky')).toHaveLength(0);
    await hide();
    await expect(batch.getByText(retired, { exact: true })).toHaveCount(0);
    await button(batch, 'Créer les post-it').click();
    await expect(batch).toHaveCount(0);
    await expect.poll(async () => (await read('sticky')).map(({ text }) => text).sort()).toEqual(['Accueil', 'Repas']);

    await button(await showBoardOptionsGroup(guest, 'Insérer et importer'), 'Insérer un diagramme Mermaid').click();
    const mermaid = card(guest, 'Insérer un diagramme Mermaid');
    const source = mermaid.getByRole('textbox', { name: 'Source Mermaid', exact: true });
    await source.fill('flowchart LR\nA[Demande] --> B[Livraison]');
    await button(mermaid, 'Prévisualiser').click();
    await expect(mermaid.getByRole('status')).toHaveText('2 formes, 1 lien');
    await network(false);
    await expect(guest.locator('#connection-status')).not.toContainText('En direct');
    await expect(source).toHaveValue('flowchart LR\nA[Demande] --> B[Livraison]');
    await network(true);
    await live(guest);
    await hide('import');
    await told();
    await button(mermaid, 'Insérer le diagramme').click();
    await expect(mermaid.getByRole('alert')).toContainText(retired);
    await expect(source).toHaveValue('flowchart LR\nA[Demande] --> B[Livraison]');
    await hide();
    await told();
    await button(mermaid, 'Insérer le diagramme').click();
    await expect(mermaid).toHaveCount(0);
    await expect.poll(async () => (await read('rect')).map(({ text }) => text).sort()).toEqual(['Demande', 'Livraison']);
  });
});

test('a pasted text keeps the shapes whose tool remains, and says why the others are missing', async ({ browser, baseURL, page }) => {
  await limited({ browser, baseURL, page }, [], async ({ guest, hide, read }) => {
    const removed = 'Outil retiré par l’animateur';
    const shapes = card(guest, 'Options de collage');
    const paste = async text => {
      await canvas(guest).focus();
      await canvas(guest).evaluate((element, value) => {
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', value);
        const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true });
        if (event.clipboardData !== clipboardData) Object.defineProperty(event, 'clipboardData', { value: clipboardData });
        element.dispatchEvent(event);
      }, text);
    };
    await hide('text');
    await expect(button(guest, 'Texte (T)')).toHaveCount(0);
    await paste('Accueil\nRepas');
    for (const name of ['Coller en paragraphes', 'Coller en un paragraphe']) {
      await expect(button(shapes, name)).toBeDisabled();
      await expect(button(shapes, name)).toHaveAccessibleDescription(removed);
    }
    await button(shapes, 'Coller en post-it').click();
    await expect.poll(async () => (await read('sticky')).map(({ text }) => text).sort()).toEqual(['Accueil', 'Repas']);

    await button(guest, 'Changer le collage').click();
    const change = guest.getByRole('menu', { name: 'Changer le collage', exact: true });
    await expect(change.getByRole('menuitemradio', { name: 'Plusieurs post-it', exact: true })).toBeChecked();
    for (const name of ['Un seul paragraphe', 'Plusieurs paragraphes']) {
      await expect(change.getByRole('menuitemradio', { name: `${name} (${removed})`, exact: true })).toBeDisabled();
    }
    await guest.keyboard.press('Escape');
    await expect(change).toHaveCount(0);

    await hide('sticky', 'text', 'tables');
    await expect(button(guest, 'Post-it (N)')).toHaveCount(0);
    await paste('Accueil\nRepas');
    await expect(guest.getByText(retired, { exact: true })).toBeVisible();
    await expect(shapes).toHaveCount(0);
  });
});

test('the saved contents leave the bar with their own box, and what is already placed can still be undone', async ({ browser, baseURL, page }) => {
  await limited({ browser, baseURL, page }, [], async ({ guest, hide, read }) => {
    const { user } = await (await guest.request.get('/api/auth/me')).json();
    const saved = await guest.request.put(`/api/content-library/${randomUUID()}`, { headers: { 'X-Canevif-Account': user.id },
      data: { name: 'Rituel', boardId: new URL(guest.url()).searchParams.get('board'),
        scene: { objects: [{ id: randomUUID(), type: 'sticky', text: 'Bonjour', x: 0, y: 0, w: 160, h: 160 }] } } });
    expect(saved.status(), await saved.text()).toBe(201);
    const entry = button(guest.getByRole('toolbar', { name: 'Outils de tableau', exact: true }), 'Bibliothèque de contenu');
    const panel = guest.getByRole('group', { name: 'Bibliothèque de contenu', exact: true });
    const content = panel.locator('[data-library-item]').filter({ hasText: 'Rituel' });
    const texts = async () => (await read('sticky')).map(({ text }) => text);
    await entry.click();
    await expect(content).toBeVisible();
    await hide('library');
    await expect(entry).toHaveCount(0);
    await expect(panel).toHaveCount(0);
    await expect(guest.getByText(retired, { exact: true })).toBeVisible();

    await hide();
    await entry.click();
    await content.click();
    await expect.poll(texts).toEqual(['Bonjour']);
    await hide('library');
    await expect(entry).toHaveCount(0);
    await undoReady(guest);
    await button(guest, 'Annuler (Ctrl+Z)').click();
    await expect.poll(texts).toEqual([]);
    await redoReady(guest);
    await button(guest, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(texts).toEqual(['Bonjour']);
  });
});

test('withdrawn tools leave the board: their commands disappear and what exists can still be duplicated', async ({ browser, baseURL, page }) => {
  const at = (type, text, x, y, fields) => ({ id: randomUUID(), type, text, x, y, w: 160, h: 120, ...fields });
  const shape = at('rect', 'Départ', -420, -60, { shape: 'rectangle', fill: '#eaddca', stroke: '#564824', strokeWidth: 3 });
  const note = at('sticky', 'Idée', -80, -280);
  const grid = at('table', 'Ville\tAvis\nLyon\tBien', 100, 60, { w: 320, h: 160 });
  await limited({ browser, baseURL, page }, [shape, note, grid], async ({ guest, hide, read }) => {
    const box = await canvas(guest).boundingBox();
    const spot = object => ({ x: box.width / 2 + object.x + object.w / 2, y: box.height / 2 + object.y + object.h / 2 });
    const commands = async object => {
      await canvas(guest).click({ position: spot(object), button: 'right' });
      const menu = guest.getByRole('menu', { name: 'Actions de la sélection', exact: true });
      await expect(menu).toBeVisible();
      return menu;
    };
    const close = async menu => {
      await guest.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    };
    const sketch = menu => contextCommand(menu, 'Passer au croquis');
    let menu = await commands(note);
    await expect(await sketch(menu)).toHaveCount(1);
    await close(menu);

    await hide('sticky', 'drawing', 'tables');
    for (const name of ['Post-it (N)', 'Dessiner (D)']) await expect(button(guest, name)).toHaveCount(0);
    menu = await commands(note);
    await expect(await contextCommand(menu, 'Dupliquer')).toHaveCount(1);
    await expect(await sketch(menu)).toHaveCount(0);
    await close(menu);

    // Un trait tiré dans le vide propose de quoi le prolonger, sans l’outil retiré.
    await armTool(guest, 'l');
    const from = spot(shape);
    await guest.mouse.move(box.x + from.x, box.y + from.y);
    await guest.mouse.down();
    await guest.mouse.move(box.x + box.width / 2 - 60, box.y + from.y, { steps: 6 });
    await guest.mouse.up();
    const palette = guest.getByRole('group', { name: 'Prolonger la liaison', exact: true });
    await expect(button(palette, 'Rectangle')).toBeVisible();
    await expect(button(palette, 'Post-it')).toHaveCount(0);
    await button(palette, 'Garder libre').click();
    await expect(palette).toHaveCount(0);
    await canvas(guest).press('Escape');

    for (const [object, type] of [[note, 'sticky'], [grid, 'table']]) {
      await canvas(guest).click({ position: spot(object) });
      await canvas(guest).press('Control+d');
      await expect.poll(async () => (await read(type)).length, { message: `copie : ${type}` }).toBe(2);
    }
    await expect(guest.getByText(retired, { exact: true })).toHaveCount(0);
  });
});

test('« Plus d’outils » disparaît quand l’animation a retiré tout ce qu’il proposait', async ({ browser, baseURL, page }) => {
  await limited({ browser, baseURL, page }, [], async ({ guest, hide, network, told }) => {
    const more = button(guest.getByRole('toolbar', { name: 'Outils de tableau', exact: true }), 'Plus d’outils');
    await expect(more).toBeVisible();
    await hide('sticky', 'content', 'shapes');
    await told();
    // La copie liée reste proposée, tant que la connexion est ouverte.
    await expect(more).toBeVisible();
    await network(false);
    await expect(more).toHaveCount(0);
    await network(true);
    await live(guest);
    await expect(more).toBeVisible();
    await hide('content');
    await told();
    await more.click();
    await expect(guest.getByRole('group', { name: 'Plus d’outils', exact: true }).getByRole('button', { name: /^Post-it en série/u })).toBeVisible();
  });
});
