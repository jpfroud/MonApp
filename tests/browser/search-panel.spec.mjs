import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { connectBoard } from '../product/support.mjs';
import { expectBoardFocused, freeAreaCenter, grantByApi, openAtStartView, openBoardSearch, openFacilitation, registerByApi, searchChoice, searchFamily, undoReady } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const searchPanel = page => page.getByRole('complementary', { name: 'Rechercher', exact: true });
const searchField = panel => panel.getByRole('searchbox', { name: 'Rechercher un objet', exact: true });
const resultLine = panel => panel.getByRole('navigation', { name: 'Résultats de recherche', exact: true });
const rows = panel => panel.locator('.outline-list li');

async function importBoard(page, name, objects) {
  const response = await page.request.post('/api/boards/import', { data: { name, objects } });
  expect(response.status()).toBe(201);
  return (await response.json()).board.id;
}

/** Modifie le texte d’objets au nom de cette personne, sans passer par sa page. */
async function writer(page, baseURL, boardId) {
  const cookie = (await page.context().cookies(baseURL)).find(item => item.name === 'canevif_session');
  const live = connectBoard(baseURL, boardId, `${cookie.name}=${cookie.value}`);
  await live.open;
  const { draftScope } = await live.next(message => message.type === 'snapshot');
  return { close: live.close, async write(objectId, text) {
    const op = { id: randomUUID(), kind: 'update', objectId, patch: { text } };
    live.send({ type: 'op', draftScope, op });
    expect((await live.next(message => message.op?.id === op.id || message.opId === op.id)).type).toBe('op');
  } };
}

const readsAuthors = request => new URL(request.url()).pathname.endsWith('/note-last-editors');

async function tabTo(page, control) {
  for (let count = 0; count < 12; count++) {
    if (await control.evaluate(node => node === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(control).toBeFocused();
}

/** L’objet est au milieu de la surface que les barres et le volet laissent libre. */
async function expectCentred(page, views, object) {
  const free = await freeAreaCenter(page);
  await expect.poll(() => {
    const view = views.at(-1);
    return Math.max(Math.abs((object.x + object.w / 2 - view.x) * view.zoom + free.width / 2 - free.x),
      Math.abs((object.y + object.h / 2 - view.y) * view.zoom + free.height / 2 - free.y));
  }).toBeLessThan(2);
}

test('the keyboard opens the search, reads its numbers, filters, steps, selects, replaces and undoes in one step', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Inès Recherche');
  const place = (type, text, index, fields) => ({ id: randomUUID(), type, text, x: index * 700, y: 400, w: 180, h: 140, ...fields });
  const yellow = [place('sticky', 'Lot A, puis lot A bis', 0), place('sticky', 'Lot B', 1), place('sticky', 'Pilote C', 2)];
  const blue = place('sticky', 'Lot D', 3, { fill: '#cbdcfa' });
  const shape = place('rect', 'Lot en forme', 4, { fill: '#fff1a5' });
  const title = place('text', 'Titre du lot', 5);
  const boardId = await importBoard(page, 'Recherche au clavier', [...yellow, blue, shape, title]);
  const read = async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects;
  const texts = async () => Object.fromEntries((await read()).map(({ id, text }) => [id, text]));
  const original = await read();
  const views = await openAtStartView(page, boardId);
  const canvas = page.getByTestId('board-canvas');

  await canvas.press('Control+f');
  const panel = searchPanel(page);
  const field = searchField(panel);
  await expect(field).toBeFocused();
  // Aucun bouton « Filtres » : les familles et leurs nombres sont là dès l’ouverture, sans famille vide.
  const type = name => searchChoice(panel, 'Type', name);
  const color = name => searchChoice(panel, 'Couleur', name);
  await expect(type('Post-it')).toHaveAccessibleName('Post-it, 4 objets');
  await expect(type('Formes')).toHaveAccessibleName('Formes, 1 objet');
  await expect(type('Textes')).toHaveAccessibleName('Textes, 1 objet');
  await expect(color('Jaune')).toHaveAccessibleName('Jaune, 4 objets');
  await expect(color('Bleu')).toHaveAccessibleName('Bleu, 1 objet');
  await expect(searchFamily(panel, 'Étiquettes')).toHaveCount(0);
  await expect(searchFamily(panel, 'Dernière modification par')).toHaveCount(0);
  await expect(panel.getByText('6 éléments', { exact: true })).toBeVisible();
  // Seul un résultat s’annonce : le nombre d’objets change à chaque ajout, d’où qu’il vienne.
  const announced = panel.locator('.search-results [aria-live]');
  await expect(announced).toBeEmpty();
  await expect(resultLine(panel)).toHaveCount(0);
  await expect(button(panel, 'Tout sélectionner')).toBeDisabled();

  // Une famille est une seule étape de tabulation ; les flèches passent d’un choix à l’autre.
  await tabTo(page, type('Post-it'));
  await page.keyboard.press('ArrowRight');
  await expect(type('Textes')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(type('Post-it')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(type('Post-it')).toHaveAttribute('aria-pressed', 'true');
  await expect(resultLine(panel)).toContainText('4 résultats');
  await expect(announced).toHaveText('4 résultats');
  await expect(color('Jaune')).toHaveAccessibleName('Jaune, 3 objets');
  await tabTo(page, color('Bleu'));
  await page.keyboard.press('ArrowRight');
  await expect(color('Jaune')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(color('Jaune')).toHaveAttribute('aria-pressed', 'true');
  await expect(resultLine(panel)).toContainText('3 résultats');
  await expect(rows(panel)).toHaveCount(3);

  // Les flèches avancent depuis la ligne de résultats, Entrée et Maj+Entrée depuis le champ.
  await button(panel, 'Résultat suivant').focus();
  await page.keyboard.press('ArrowRight');
  await expect(resultLine(panel)).toContainText('Résultat 1 sur 3');
  await expectCentred(page, views, yellow[0]);
  await page.keyboard.press('ArrowDown');
  await expect(resultLine(panel)).toContainText('Résultat 2 sur 3');
  await expectCentred(page, views, yellow[1]);
  await page.keyboard.press('ArrowLeft');
  await expect(resultLine(panel)).toContainText('Résultat 1 sur 3');
  await field.focus();
  await page.keyboard.press('Shift+Enter');
  await expect(resultLine(panel)).toContainText('Résultat 3 sur 3');
  await expectCentred(page, views, yellow[2]);
  await page.keyboard.press('Enter');
  await expect(resultLine(panel)).toContainText('Résultat 1 sur 3');
  await expect(field).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath('recherche-bureau.png') });

  // Un second clic enlève la couleur et garde le type.
  await color('Jaune').click();
  await expect(color('Jaune')).toHaveAttribute('aria-pressed', 'false');
  await expect(type('Post-it')).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(panel)).toHaveCount(4);
  await button(panel, 'Tout sélectionner').press('Enter');
  await expect(panel.locator('.outline-list .is-selected')).toHaveCount(4);
  await expect(button(panel, 'Tout sélectionner')).toBeFocused();
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
  expect(await read()).toEqual(original);

  await type('Post-it').press('Enter');
  await field.fill('lot');
  await expect(resultLine(panel)).toContainText('6 résultats');
  await button(panel, 'Mot entier').press('Enter');
  await expect(resultLine(panel)).toContainText('5 résultats');
  await button(panel, 'Remplacer du texte').press('Enter');
  const replacement = panel.getByRole('textbox', { name: 'Remplacer par', exact: true });
  await expect(replacement).toBeFocused();
  await replacement.fill('phase');
  // Rien n’est réécrit avant d’être montré : la première fois, « Remplacer » va au premier résultat.
  await replacement.press('Enter');
  await expect(resultLine(panel)).toContainText('Résultat 1 sur 5');
  expect(await read()).toEqual(original);
  await replacement.press('Enter');
  await expect.poll(async () => (await texts())[yellow[0].id]).toBe('phase A, puis phase A bis');
  await expect(resultLine(panel)).toContainText('Résultat 1 sur 4');
  await expectCentred(page, views, yellow[1]);
  await button(panel, 'Tout remplacer').press('Enter');
  await expect(panel.getByText('Aucun objet correspondant.', { exact: true })).toBeVisible();
  await expect.poll(texts).toEqual({ [yellow[0].id]: 'phase A, puis phase A bis', [yellow[1].id]: 'phase B', [yellow[2].id]: 'Pilote C',
    [blue.id]: 'phase D', [shape.id]: 'phase en forme', [title.id]: 'Titre du phase' });
  // Un bloc de texte réécrit ajuste ensuite sa hauteur : d’ici là, l’application refuse d’annuler le lot.
  await expect.poll(async () => (await read()).find(({ id }) => id === title.id).h).toBeLessThan(title.h);
  await expect(page.locator('#connection-status')).toContainText('En direct');

  // « Tout remplacer » s’annule en une fois, puis le premier remplacement.
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(texts).toEqual({ ...Object.fromEntries(original.map(({ id, text }) => [id, text])), [yellow[0].id]: 'phase A, puis phase A bis' });
  await undoReady(page);
  await canvas.press('Control+z');
  await expect.poll(texts).toEqual(Object.fromEntries(original.map(({ id, text }) => [id, text])));

  // Ailleurs que dans le champ, Échap n’efface rien : un remplacement écrit le retient, un filtre le laisse fermer le volet.
  await canvas.press('Control+f');
  await expect(field).toBeFocused();
  await type('Formes').click();
  await replacement.press('Escape');
  await expect(replacement).toHaveValue('phase');
  await expect(replacement).toBeFocused();
  await type('Formes').press('Escape');
  await expect(panel).toHaveCount(0);
  await expectBoardFocused(page);
  await page.keyboard.press('Control+f');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('lot');
  await expect(type('Formes')).toHaveAttribute('aria-pressed', 'true');

  // Dans le champ, il efface d’abord le texte et les filtres, puis ferme et rend le clavier au tableau.
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();
  await expect(type('Formes')).toHaveAttribute('aria-pressed', 'false');
  await expect(button(panel, 'Mot entier')).toHaveCount(0);
  await expect(panel.getByText('6 éléments', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expectBoardFocused(page);
});

test('the filters keep plain keys away from the board, even when a pressed button is left without the keyboard', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Inès Raccourcis');
  const place = (type, text, index) => ({ id: randomUUID(), type, text, x: index * 400, y: 0, w: 180, h: 140 });
  const objects = [place('sticky', 'Lot A', 0), place('sticky', 'Lot B', 1), place('rect', 'Lot C', 2)];
  const boardId = await importBoard(page, 'Touches de la recherche', objects);
  const read = async () => (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects.map(({ id }) => id).sort();
  const ids = objects.map(({ id }) => id).sort();
  await openAtStartView(page, boardId);
  const panel = await openBoardSearch(page);
  const field = searchField(panel);
  const notes = searchChoice(panel, 'Type', 'Post-it');
  const select = button(page, 'Sélection (V)');
  await field.fill('lot');
  await button(panel, 'Résultat suivant').click();
  await expect(resultLine(panel)).toContainText('Résultat 1 sur 3');

  async function typeFrom(control) {
    await control.click();
    await expect(control).toBeFocused();
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Delete');
    await page.keyboard.type('texte');
    await expect(control).toBeFocused();
    await expect(select).toHaveAttribute('aria-pressed', 'true');
    expect(await read()).toEqual(ids);
  }
  await typeFrom(notes);
  await expect(resultLine(panel)).toContainText('Résultat 1 sur 2');
  await typeFrom(button(panel, 'Respecter la casse'));
  // Safari laisse sans clavier le bouton cliqué : ce réglage fait pareil dans les autres navigateurs.
  await page.evaluate(() => addEventListener('mousedown', event => {
    if (!event.target.closest('button')) return;
    event.preventDefault();
    document.activeElement.blur();
  }, true));
  await typeFrom(notes);
  await typeFrom(searchChoice(panel, 'Couleur', 'Jaune'));
  await field.fill('');
  await typeFrom(button(panel, 'Remplacer du texte'));

  // Un résultat choisit l’objet sans mettre le tableau sous les doigts : Suppr attend que la personne y revienne.
  await rows(panel).filter({ hasText: 'Lot B' }).getByRole('button').first().click();
  await page.keyboard.press('Delete');
  await page.waitForTimeout(400);
  expect(await read()).toEqual(ids);
  await page.keyboard.press('Alt+Equal');
  await page.keyboard.press('Delete');
  await expect.poll(read).toEqual(ids.filter(id => id !== objects[1].id));
});

test('the last page keeps the keyboard on its button, and a replacement shows the page the next result has moved to', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Inès Pages');
  const notes = Array.from({ length: 60 }, (_, index) => ({ id: randomUUID(), type: 'sticky', text: `Lot numéro ${index + 1}`, x: index % 10 * 260, y: Math.floor(index / 10) * 220, w: 180, h: 140 }));
  const boardId = await importBoard(page, 'Pages de la recherche', notes);
  await openAtStartView(page, boardId);
  const panel = await openBoardSearch(page);
  await searchField(panel).fill('lot');
  await expect(resultLine(panel)).toContainText('60 résultats');
  const pages = panel.getByRole('navigation', { name: 'Pages des objets', exact: true });
  const [previous, next] = ['Page précédente', 'Page suivante'].map(name => button(pages, name));
  await expect(previous).toBeDisabled();
  await next.focus();
  for (const _ of ['va à la dernière page', 'n’y fait plus rien']) {
    await page.keyboard.press('Enter');
    await expect(pages).toContainText('Page 2 / 2');
    await expect(next).toBeDisabled();
    await expect(next).toBeFocused();
  }
  await expect(rows(panel)).toHaveCount(12);
  await expect(rows(panel).first()).toContainText('Lot numéro 49');
  await previous.press('Enter');
  await expect(pages).toContainText('Page 1 / 2');
  await expect(previous).toBeFocused();

  // Le dernier résultat de la page 1 est réécrit et s’en va : le suivant, qui ouvrait la page 2, prend sa place.
  await rows(panel).last().getByRole('button').first().click();
  await expect(resultLine(panel)).toContainText('Résultat 48 sur 60');
  await button(panel, 'Remplacer du texte').click();
  const replacement = panel.getByRole('textbox', { name: 'Remplacer par', exact: true });
  await expect(replacement).toBeFocused();
  await replacement.fill('Phase');
  await replacement.press('Enter');
  await expect(resultLine(panel)).toContainText('Résultat 48 sur 59');
  await expect(pages).toContainText('Page 1 / 2');
  await expect(panel.locator('.outline-list .is-selected')).toContainText('Lot numéro 49');
});

test('the replacement field takes the keyboard when asked for, not when the right to edit comes back', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', locale: 'fr-FR', viewport: { width: 1440, height: 900 } });
  try {
    const editor = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Jules Droits'), registerByApi(editor, 'Malo Remplacement')]);
    const boardId = await importBoard(page, 'Droit de modifier', [{ id: randomUUID(), type: 'sticky', text: 'Lot A', x: 0, y: 0, w: 160, h: 160 }]);
    await grantByApi(page, boardId, email, 'editor');
    await editor.goto(`/?board=${boardId}`);
    await expect(editor.locator('#connection-status')).toContainText('En direct');
    const panel = await openBoardSearch(editor);
    const field = searchField(panel);
    const toggle = button(panel, 'Remplacer du texte');
    const replacement = panel.getByRole('textbox', { name: 'Remplacer par', exact: true });
    // Sans texte à remplacer, le clavier reste sur le bouton : c’est le champ de recherche qui manque.
    await toggle.click();
    await expect(replacement).toBeVisible();
    await expect(toggle).toBeFocused();
    await toggle.click();
    await field.fill('lot');
    await toggle.click();
    await expect(replacement).toBeFocused();
    await field.focus();
    await grantByApi(page, boardId, email, 'viewer');
    await expect(toggle).toHaveCount(0);
    await expect(replacement).toHaveCount(0);
    await grantByApi(page, boardId, email, 'editor');
    await expect(replacement).toBeVisible();
    await expect(field).toBeFocused();
  } finally { await context.close(); }
});

test('an author chosen before a failed reading hides nothing, keeps through typing, and filters again once the authors are read', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    const { fetch } = window;
    window.authorReading = { down: false, refused: 0 };
    window.fetch = (...request) => {
      if (!window.authorReading.down || !String(request[0]).includes('/note-last-editors')) return fetch(...request);
      window.authorReading.refused++;
      return Promise.reject(new TypeError('Lecture coupée par le parcours'));
    };
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Inès Autrice');
  const note = (text, x) => ({ id: randomUUID(), type: 'sticky', text, x, y: 0, w: 160, h: 160 });
  const [mine, other] = [note('Lot A', 0), note('Lot B', 300)];
  const boardId = await importBoard(page, 'Auteurs non lus', [mine, other]);
  const author = await writer(page, baseURL, boardId);
  try {
    await author.write(mine.id, 'Lot relu');
    const reads = [];
    page.on('request', request => { if (readsAuthors(request)) reads.push(Date.now()); });
    await openAtStartView(page, boardId);
    const panel = await openBoardSearch(page);
    const person = searchChoice(panel, 'Dernière modification par', 'Inès Autrice');
    await expect(person).toHaveAccessibleName('Inès Autrice, 1 objet');
    await person.click();
    await expect(rows(panel)).toHaveCount(1);
    await button(panel, 'Fermer le volet').click();
    await expect(panel).toHaveCount(0);

    await page.evaluate(() => { window.authorReading.down = true; });
    await openBoardSearch(page);
    await expect.poll(() => page.evaluate(() => window.authorReading.refused)).toBeGreaterThan(0);
    await expect(rows(panel)).toHaveCount(2);
    await expect(panel.getByText('2 éléments', { exact: true })).toBeVisible();
    await expect(searchFamily(panel, 'Dernière modification par')).toHaveCount(0);
    await searchField(panel).fill('lot');
    await expect(rows(panel)).toHaveCount(2);

    await page.evaluate(() => { window.authorReading.down = false; });
    await expect(person).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 });
    await expect(rows(panel)).toHaveCount(1);
    await expect(rows(panel)).toContainText('Lot relu');

    // Sans auteur choisi, les nombres se relisent au plus toutes les cinq secondes.
    await person.click();
    await expect(rows(panel)).toHaveCount(2);
    const [known, changed] = [reads.length, Date.now()];
    await author.write(other.id, 'Lot relu aussi');
    await expect(rows(panel).filter({ hasText: 'Lot relu aussi' })).toHaveCount(1);
    await expect(person).toHaveAccessibleName('Inès Autrice, 1 objet');
    await expect.poll(() => reads.length, { timeout: 20_000 }).toBeGreaterThan(known);
    expect(reads[known] - changed).toBeGreaterThanOrEqual(5_000);
    await expect(person).toHaveAccessibleName('Inès Autrice, 2 objets');
  } finally { await author.close(); }
});

test('authors already read stay shown while newer ones arrive, until a private round erases them all', async ({ page, browser, baseURL }) => {
  // Chaque réponse sur les auteurs attend d’être rendue à la page : le parcours choisit l’instant où elle arrive.
  await page.addInitScript(() => {
    const { fetch } = window;
    const waiting = [];
    window.authorReplies = { holding: false, waiting: () => waiting.length, release: () => waiting.shift()?.() };
    window.fetch = async (...request) => {
      const reading = window.authorReplies.holding && String(request[0]).includes('/note-last-editors');
      const response = await fetch(...request);
      if (reading) await new Promise(resolve => waiting.push(resolve));
      return response;
    };
  });
  const context = await browser.newContext({ baseURL });
  let author;
  try {
    const malo = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Jules Attente'), registerByApi(malo, 'Malo Attente')]);
    const notes = ['Un', 'Deux', 'Trois'].map((text, index) => ({ id: randomUUID(), type: 'sticky', text, x: index * 300, y: 0, w: 160, h: 160 }));
    const boardId = await importBoard(page, 'Auteurs en retard', notes);
    await grantByApi(page, boardId, email, 'editor');
    author = await writer(malo, baseURL, boardId);
    await author.write(notes[0].id, 'Un, relu');
    await openAtStartView(page, boardId);
    const panel = await openBoardSearch(page);
    const person = searchChoice(panel, 'Dernière modification par', 'Malo Attente');
    await expect(person).toHaveAccessibleName('Malo Attente, 1 objet');
    await person.click();
    await expect(rows(panel)).toHaveCount(1);
    const waiting = () => page.evaluate(() => window.authorReplies.waiting());
    await page.evaluate(() => { window.authorReplies.holding = true; });

    await author.write(notes[1].id, 'Deux, relu');
    await expect.poll(waiting).toBe(1);
    await expect(person).toHaveAccessibleName('Malo Attente, 1 objet');
    // La réponse attendue est déjà dépassée quand elle arrive : elle s’affiche, et la suivante est demandée.
    await author.write(notes[2].id, 'Trois, relu');
    await searchField(panel).fill('relu');
    await expect(person).toHaveAccessibleName('Malo Attente, 1 objet');
    await searchField(panel).fill('');
    await page.evaluate(() => window.authorReplies.release());
    await expect(person).toHaveAccessibleName('Malo Attente, 2 objets');
    await expect(rows(panel)).toHaveCount(2);
    await expect.poll(waiting).toBe(1);

    // Une manche commence pendant cette lecture : tout s’efface, et la réponse en retard ne ramène personne.
    const { user } = await (await page.request.get('/api/auth/me')).json();
    const round = await page.request.post(`/api/boards/${boardId}/private-workshop`, { headers: { 'X-Canevif-Account': user.id },
      data: { action: 'start', anonymous: true, allowOthersToClose: false, allowSelfReveal: false } });
    expect(round.ok()).toBe(true);
    await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
    await openBoardSearch(page);
    const family = searchFamily(panel, 'Dernière modification par');
    await expect(family).toHaveCount(0);
    await expect(rows(panel)).toHaveCount(3);
    await page.evaluate(() => window.authorReplies.release());
    await searchField(panel).fill('relu');
    await expect(resultLine(panel)).toContainText('3 résultats');
    await expect(family).toHaveCount(0);
    await expect(panel).not.toContainText('Malo');
  } finally {
    await author?.close();
    await context.close();
  }
});

test('the last editor filter names nobody during a private round, nor on a note revealed without its author', async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', locale: 'fr-FR', viewport: { width: 1440, height: 900 } });
  try {
    const malo = await context.newPage();
    await page.setViewportSize({ width: 1440, height: 900 });
    const [, email] = await Promise.all([registerByApi(page, 'Jules Animation'), registerByApi(malo, 'Malo Atelier')]);
    const known = { id: randomUUID(), type: 'sticky', text: 'Note relue', x: -500, y: -200, w: 160, h: 160 };
    const boardId = await importBoard(page, 'Auteurs cachés', [known, { ...known, id: randomUUID(), text: 'Note importée', x: -300 }]);
    await grantByApi(page, boardId, email, 'editor');
    const author = await writer(malo, baseURL, boardId);
    try { await author.write(known.id, 'Note relue et corrigée'); }
    finally { await author.close(); }

    let asked = 0;
    const statuses = [];
    const replies = [];
    page.on('request', request => { if (readsAuthors(request)) asked++; });
    page.on('response', response => { if (readsAuthors(response.request())) statuses.push(response.status()); });
    page.on('requestfinished', request => { if (readsAuthors(request)) replies.push(request.response().then(response => response.ok() ? response.json() : { editors: [] })); });
    await openAtStartView(page, boardId);
    await malo.goto(`/?board=${boardId}`);
    await expect(malo.locator('#connection-status')).toContainText('En direct');
    const panel = await openBoardSearch(page);
    const family = searchFamily(panel, 'Dernière modification par');
    const person = name => searchChoice(panel, 'Dernière modification par', name);
    await expect(person('Malo Atelier')).toHaveAccessibleName('Malo Atelier, 1 objet');
    await expect(person('Attribution indisponible')).toHaveAccessibleName('Attribution indisponible, 1 objet');
    await person('Malo Atelier').click();
    await expect(rows(panel)).toHaveCount(1);
    await expect(rows(panel)).toContainText('Note relue et corrigée');

    // La manche commence, volet ouvert et auteur choisi : plus un nom, plus un nombre, et la liste ne trahit rien.
    await openFacilitation(page, 'Mode privé');
    await button(page, 'Lancer le mode privé').click();
    for (const view of [page, malo]) await expect(view.getByRole('region', { name: 'Mode privé en cours', exact: true })).toBeVisible();
    await openBoardSearch(page);
    await expect(family).toHaveCount(0);
    await expect(panel).not.toContainText('Malo');
    await expect(rows(panel)).toHaveCount(2);
    const before = asked;
    await malo.keyboard.press('n');
    await malo.mouse.click(760, 640);
    await malo.keyboard.type('Écrite en privé');
    await malo.keyboard.press('Escape');
    await expect(page.getByTestId('private-outline')).toHaveCount(1);
    await searchField(panel).fill('Écrite en privé');
    await expect(panel.getByText('Aucun objet correspondant.', { exact: true })).toBeVisible();
    await searchField(panel).fill('');
    await expect(rows(panel)).toHaveCount(2);
    await expect(family).toHaveCount(0);
    expect(asked, 'aucune lecture des auteurs pendant la manche').toBe(before);

    await button(page, 'Terminer').click();
    await button(page.getByRole('dialog', { name: 'Terminer le mode privé ?' }), 'Révéler').click();
    await expect(page.getByRole('region', { name: 'Mode privé en cours', exact: true })).toHaveCount(0);
    await openBoardSearch(page);
    // Écrire dans le champ pendant la manche n’a pas effacé l’auteur choisi avant elle : son filtre reprend.
    await expect(person('Malo Atelier')).toHaveAttribute('aria-pressed', 'true');
    await expect(rows(panel)).toHaveCount(1);
    await expect(person('Anonyme')).toHaveAccessibleName('Anonyme, 1 objet');
    // Le nombre de Malo n’a pas bougé : la note révélée ne compte pour personne.
    await expect(person('Malo Atelier')).toHaveAccessibleName('Malo Atelier, 1 objet');
    await expect(person('Attribution indisponible')).toHaveAccessibleName('Attribution indisponible, 1 objet');
    await expect(family.locator('button[aria-pressed]')).toHaveCount(3);
    for (const [name, text] of [['Anonyme', 'Écrite en privé'], ['Malo Atelier', 'Note relue et corrigée'], ['Attribution indisponible', 'Note importée']]) {
      if (await person(name).getAttribute('aria-pressed') === 'false') await person(name).click();
      await expect(rows(panel)).toHaveCount(1);
      await expect(rows(panel)).toContainText(text);
    }
    // Le navigateur lui-même n’a jamais reçu le nom de qui a écrit la note révélée.
    const revealed = (await (await page.request.get(`/api/boards/${boardId}`)).json()).objects.find(({ text }) => text === 'Écrite en privé');
    const received = (await Promise.all(replies)).flatMap(({ editors }) => editors.filter(({ objectId }) => objectId === revealed.id));
    expect(received.length).toBeGreaterThan(0);
    for (const editor of received) expect(editor).toEqual({ objectId: revealed.id, kind: 'anonymous' });
    // Le volet ne demande jamais les auteurs quand le serveur les refuserait.
    expect(statuses).toContain(200);
    expect(statuses).not.toContain(409);
  } finally { await context.close(); }
});

test.describe('touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('a phone keeps every filter within its width, the board in view and the found object in what is left of it', async ({ page }, testInfo) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await registerByApi(page, 'Inès Téléphone');
    const size = { w: 180, h: 140 };
    const notes = Array.from({ length: 24 }, (_, index) => ({ id: randomUUID(), type: 'sticky', text: `Idée ${index + 1}`, x: index * 900, y: 300, ...size,
      fill: `#${(index * 654_321 + 1_118_481).toString(16).padStart(6, '0')}`, tags: [`Étiquette de rangement ${index % 10 + 1}`] }));
    const others = [['text', { text: 'Titre' }], ['rect', { text: 'Bloc' }], ['ellipse', { text: 'Rond' }], ['frame', { text: 'Zone des idées', w: 500, h: 400 }], ['table', { text: 'Lot\tDate', w: 360, h: 160 }],
      ['arrow', { points: [{ x: 0, y: 0 }, { x: 120, y: 80 }] }], ['pen', { points: [{ x: 0, y: 0 }, { x: 90, y: 40 }], color: '#d9413b' }]]
      .map(([type, fields], index) => ({ id: randomUUID(), type, x: index * 700, y: 1_400, ...size, ...fields }));
    const boardId = await importBoard(page, 'Recherche au téléphone', [...notes, ...others]);
    const views = await openAtStartView(page, boardId);
    const panel = await openBoardSearch(page, 'touch');
    const checkWidth = async () => {
      const box = await panel.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      const controls = await panel.locator('.search-panel').evaluate(node => ({
        sideways: [node, ...node.querySelectorAll('.search-panel__head, .search-panel__body')].some(part => part.scrollWidth > part.clientWidth),
        boxes: [...node.querySelectorAll('button, input')].map(item => ({ name: item.getAttribute('aria-label') ?? item.textContent, inList: Boolean(item.closest('.outline-list')),
          ...item.getBoundingClientRect().toJSON() })),
      }));
      expect(controls.sideways, 'rien ne défile de côté').toBe(false);
      for (const { name, left, right, height, inList } of controls.boxes) {
        expect(left, name).toBeGreaterThanOrEqual(box.x);
        expect(right, name).toBeLessThanOrEqual(box.x + box.width);
        if (!inList) expect(height, name).toBeGreaterThanOrEqual(44);
      }
      const bars = await page.locator('.board-bottom').boundingBox();
      expect(bars.y - box.y - box.height, 'tableau visible sous le volet').toBeGreaterThanOrEqual(160);
      return { top: box.y + box.height, bottom: bars.y };
    };
    await checkWidth();
    await page.screenshot({ path: testInfo.outputPath('recherche-telephone.png') });
    for (const family of ['Type', 'Couleur', 'Étiquettes']) await button(searchFamily(panel, family), 'Voir tout').tap();
    await expect(searchFamily(panel, 'Couleur').locator('button[aria-pressed]')).toHaveCount(26);
    await expect(searchFamily(panel, 'Étiquettes').locator('button[aria-pressed]')).toHaveCount(10);
    await checkWidth();

    await searchField(panel).fill('idée 1');
    await button(panel, 'Remplacer du texte').tap();
    await expect(resultLine(panel)).toContainText('11 résultats');
    await button(panel, 'Résultat précédent').tap();
    await expect(resultLine(panel)).toContainText('Résultat 11 sur 11');
    const free = await checkWidth();
    const last = notes[18];
    await expect.poll(async () => {
      const view = views.at(-1);
      const { height, y } = await page.getByTestId('board-canvas').boundingBox();
      return Math.abs((last.y + last.h / 2 - view.y) * view.zoom + y + height / 2 - (free.top + free.bottom) / 2);
    }).toBeLessThan(3);
    await page.screenshot({ path: testInfo.outputPath('remplacer-telephone.png') });

    // Le volet rend la place au tableau : la barre de la sélection se trouve sur les objets.
    await button(panel, 'Tout sélectionner').tap();
    await expect(panel).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toBeVisible();
  });
});
