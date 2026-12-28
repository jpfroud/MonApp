import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { connectBoard, temporaryDatabase } from '../product/support.mjs';
import { chooseLibraryImport, grantByApi, openAtStartView, registerByApi, selectFromSearch, openExport, undoReady } from './support.mjs';
import { makeVisitorApp } from './visitor-app.mjs';

test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const red = '#d9413b';
const blue = '#2f66e8';
const green = '#2f9e5b';
const button = (where, name) => where.getByRole('button', { name, exact: true });
const field = (where, name) => where.getByRole('textbox', { name, exact: true });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct');
const note = (text, x, tags) => ({ id: randomUUID(), type: 'sticky', text, x, y: -75, w: 150, h: 150, ...(tags && { tags }) });

/** Couleur de la première puce d’un post-it, telle que l’écran la montre. */
async function chip(page, { x, y, h }, zoom = 1) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  // Avant le nom, qui reste écrit de loin.
  const inside = 16;
  const shot = await page.screenshot({ clip: { x: Math.round(box.x + box.width / 2 + (x + inside) * zoom), y: Math.round(box.y + box.height / 2 + (y + h - 17) * zoom), width: 1, height: 1 } });
  return page.evaluate(async bytes => {
    const context = new OffscreenCanvas(1, 1).getContext('2d');
    context.drawImage(await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' })), 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, [...shot]);
}
const channels = color => [1, 3, 5].map(start => parseInt(color.slice(start, start + 2), 16));
/** Chaque navigateur convertit les couleurs à sa façon : quelques unités d’écart restent la même couleur. */
const shows = (page, target, color, zoom) => expect.poll(async () => {
  const seen = await chip(page, target, zoom);
  return channels(color).every((value, index) => Math.abs(value - seen[index]) <= 8) ? color : seen;
}).toBe(color);
/** La couleur se voit quelque part dans une image PNG. */
const paints = (page, png, color) => page.evaluate(async ([bytes, wanted]) => {
  const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }));
  const context = new OffscreenCanvas(image.width, image.height).getContext('2d');
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);
  let seen = 0;
  for (let index = 0; index < data.length; index += 4) {
    if (wanted.every((value, channel) => Math.abs(value - data[index + channel]) <= 8)) seen++;
  }
  return seen > 40;
}, [[...png], channels(color)]);

async function select(page, { x, y, w, h }) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.click(box.x + box.width / 2 + x + w / 2, box.y + box.height / 2 + y + h / 2);
}

async function importBoard(page, objects, stickyTags) {
  const response = await page.request.post('/api/boards/import', { data: { name: 'Couleurs d’étiquettes', objects, ...(stickyTags && { stickyTags }) } });
  expect(response.status()).toBe(201);
  const { board } = await response.json();
  const scene = async () => {
    const { objects, boardTags } = await (await page.request.get(`/api/boards/${board.id}`)).json();
    return { notes: Object.fromEntries(objects.map(object => [object.text, object.tags ?? []])), tags: boardTags.tags };
  };
  return { board, scene };
}

/** Une autre connexion de la même personne : elle écrit sans passer par l’écran. */
async function elsewhere(page, baseURL, boardId) {
  const session = (await page.context().cookies(baseURL)).find(cookie => cookie.name === 'canevif_session');
  const peer = connectBoard(baseURL, boardId, `canevif_session=${session.value}`);
  await peer.open;
  const { draftScope } = await peer.next(message => message.type === 'snapshot');
  return { close: () => peer.close(), async write(body) {
    const op = { id: randomUUID(), ...body };
    peer.send({ type: 'op', op, draftScope });
    expect(await peer.next(event => event.op?.id === op.id || event.opId === op.id)).toMatchObject({ type: 'op' });
  } };
}

/** Pose la souris sur le bandeau d’étiquettes, à `right` pixels du bord gauche du post-it. */
async function hoverTags(page, { x, y, h }, right) {
  const box = await page.getByTestId('board-canvas').boundingBox();
  await page.mouse.move(box.x + box.width / 2 + x + right, box.y + box.height / 2 + y + h - 17);
}
const hovered = page => page.getByRole('tooltip').locator('.tag-chip');

async function exportFile(page, name) {
  await openExport(page, name);
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, name).click()]);
  return readFile(await file.path());
}

async function pickColor(page, name) {
  await page.getByRole('button', { name: /^Couleur de l’étiquette/u }).click();
  await button(page.getByRole('group', { name: 'Palette', exact: true }), `Appliquer la couleur ${name}`).click();
}

test('une couleur d’étiquette vaut pour tout le tableau, en direct entre deux personnes', async ({ page, browser, baseURL }) => {
  const [first, second, far] = [note('Un', -640), note('Deux', -460), note('Trois', 500)];
  await registerByApi(page, 'Camille');
  const { board, scene } = await importBoard(page, [first, second, far]);
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const peer = await context.newPage();
    await grantByApi(page, board.id, await registerByApi(peer, 'Benoît'), 'editor');
    await openAtStartView(page, board.id);
    await peer.goto(`/?board=${board.id}`);
    await live(peer);

    // Icône, nom, couleur, puis Entrée : l’étiquette naît avec sa couleur, en une seule action.
    await select(page, first);
    await button(page, 'Étiquettes du post-it').click();
    await pickColor(page, 'Rouge');
    await expect(field(page, 'Nouvelle étiquette')).toBeFocused();
    await page.keyboard.type('Urgent');
    await page.keyboard.press('Enter');
    await expect.poll(scene).toEqual({ notes: { Un: ['Urgent'], Deux: [], Trois: [] }, tags: [{ label: 'Urgent', color: red }] });
    await shows(peer, first, red);

    // L’autre personne la retrouve en couleur dans sa liste et la pose d’un clic.
    await select(peer, far);
    await button(peer, 'Étiquettes du post-it').click();
    await expect(button(peer, 'Urgent').locator('.tag-chip')).toHaveCSS('background-color', 'rgb(217, 65, 59)');
    await button(peer, 'Urgent').click();
    await shows(page, far, red);

    // Une nouvelle couleur s’applique partout, sous les yeux de qui modifiait la même étiquette.
    await button(page, 'Modifier ou supprimer l’étiquette Urgent').click();
    await button(page.getByRole('group', { name: 'Actions sur l’étiquette Urgent', exact: true }), 'Modifier').click();
    await field(page, 'Nom de l’étiquette').fill('Prioritaire');
    await button(peer, 'Modifier ou supprimer l’étiquette Urgent').click();
    await button(peer, 'Modifier').click();
    await pickColor(peer, 'Bleu roi');
    await button(peer, 'Enregistrer').click();
    await shows(page, far, blue);
    await shows(peer, first, blue);
    await button(page, 'Enregistrer').click();
    await expect(page.getByRole('alert').filter({ hasText: 'Cette étiquette vient d’être modifiée.' })).toBeVisible();
    await expect.poll(scene).toEqual({ notes: { Un: ['Urgent'], Deux: [], Trois: ['Urgent'] }, tags: [{ label: 'Urgent', color: blue }] });

    // Un nouveau nom garde la couleur ; chacun annule sa propre action.
    await button(page, 'Retour aux étiquettes').click();
    await button(page, 'Modifier ou supprimer l’étiquette Urgent').click();
    await button(page, 'Modifier').click();
    await field(page, 'Nom de l’étiquette').fill('Prioritaire');
    await button(page, 'Enregistrer').click();
    await expect.poll(scene).toEqual({ notes: { Un: ['Prioritaire'], Deux: [], Trois: ['Prioritaire'] }, tags: [{ label: 'Prioritaire', color: blue }] });
    await expect(button(page, 'Prioritaire')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await undoReady(page);
    await page.keyboard.press('Control+z');
    await expect.poll(scene).toEqual({ notes: { Un: ['Urgent'], Deux: [], Trois: ['Urgent'] }, tags: [{ label: 'Urgent', color: blue }] });
    await expect(button(peer, 'Urgent')).toBeVisible();
    await peer.keyboard.press('Escape');
    await undoReady(peer);
    await peer.keyboard.press('Control+z');
    await shows(page, far, red);
    await expect.poll(scene).toEqual({ notes: { Un: ['Urgent'], Deux: [], Trois: ['Urgent'] }, tags: [{ label: 'Urgent', color: red }] });

    // En lecture seule, les couleurs restent.
    await grantByApi(page, board.id, (await (await peer.request.get('/api/auth/me')).json()).user.email, 'viewer');
    await peer.reload();
    await live(peer);
    await shows(peer, first, red);
    await expect(button(peer, 'Étiquettes du post-it')).toHaveCount(0);
  } finally { await context.close(); }
});

test('image, archive et version gardent les couleurs', async ({ page }) => {
  const tagged = note('Un', -300, ['Urgent', 'Client']);
  const stickyTags = [{ label: 'Urgent', color: green }, { label: 'Client' }, { label: 'Plus tard', color: blue }];
  await registerByApi(page, 'Camille');
  const { board } = await importBoard(page, [tagged], stickyTags);
  await openAtStartView(page, board.id);
  await shows(page, tagged, green);
  const svg = (await exportFile(page, 'Exporter en SVG')).toString('utf8');
  expect(svg).toContain(`fill="${green}"`);
  expect(svg).toContain('>Client</text>');

  expect(await paints(page, await exportFile(page, 'Exporter en PNG'), green)).toBe(true);

  const archive = await exportFile(page, 'Exporter le tableau (JSON)');
  expect(JSON.parse(archive.toString('utf8'))).toMatchObject({ format: 'canevif-board', version: 2, scene: { stickyTags } });
  await page.goto('/');
  const thumbnail = page.locator('.board-card').filter({ has: page.getByText('Couleurs d’étiquettes', { exact: true }) }).locator('[data-preview="content"]');
  await expect.poll(async () => paints(page, await thumbnail.screenshot(), green)).toBe(true);
  await chooseLibraryImport(page, 'Tableau Canevif (JSON)');
  const dialog = page.getByRole('dialog', { name: 'Importer un tableau', exact: true });
  await dialog.getByLabel('Fichier JSON', { exact: true }).setInputFiles({ name: 'couleurs.canevif.json', mimeType: 'application/json', buffer: archive });
  await button(dialog, 'Importer').click();
  await expect.poll(() => new URL(page.url()).searchParams.get('board')).not.toBe(null);
  const copy = new URL(page.url()).searchParams.get('board');
  expect(copy).not.toBe(board.id);
  await live(page);
  expect((await (await page.request.get(`/api/boards/${copy}`)).json()).boardTags.tags).toEqual(stickyTags);
  // De loin, la couleur se voit encore.
  await openAtStartView(page, copy, { x: 0, y: 0, zoom: 0.4 });
  await shows(page, tagged, green, 0.4);
});

test('la consultation d’un diagramme et le prototype montrent la couleur du moment', async ({ page, baseURL }) => {
  const frame = { id: randomUUID(), type: 'frame', text: 'Parcours', x: -300, y: -200, w: 420, h: 320 };
  const tagged = { ...note('Un', -200, ['Urgent']), frameParentId: frame.id };
  // Loin de l’écran lu : seule la couleur de l’étiquette change dans l’image.
  const outside = note('Dehors', 900, ['Urgent']);
  await registerByApi(page, 'Camille');
  const { board } = await importBoard(page, [frame, tagged, outside], [{ label: 'Urgent', color: red }]);
  await openAtStartView(page, board.id);
  await live(page);
  await selectFromSearch(page, 'Parcours', { properties: true, input: 'keyboard' });
  await button(page, 'Ouvrir le diagramme').press('Enter');
  const diagram = page.getByRole('main', { name: 'Consultation du diagramme', exact: true });
  await expect.poll(async () => paints(page, await diagram.screenshot(), red)).toBe(true);

  await page.goto(`/?board=${board.id}#prototype=${frame.id}`);
  const screen = page.getByRole('region', { name: 'Lecteur du prototype', exact: true }).locator('.prototype-player__screen');
  await expect.poll(async () => paints(page, await screen.screenshot(), red)).toBe(true);
  const peer = await elsewhere(page, baseURL, board.id);
  try {
    await peer.write({ kind: 'update', objectId: outside.id, patch: { tags: ['Urgent'] }, expectedTags: ['Urgent'],
      boardTags: { expected: [{ label: 'Urgent', color: red }], next: [{ label: 'Urgent', color: blue }] } });
    await expect.poll(async () => paints(page, await screen.screenshot(), blue)).toBe(true);
  } finally { await peer.close(); }
});

test('survoler une étiquette montre son nom entier sans ouvrir le post-it', async ({ page, baseURL }) => {
  const long = note('Un', -400, ['Entretiens avec les clients']);
  const many = note('Deux', -200, ['Urgent', 'Client', 'Recherche utilisateur', 'Idée']);
  const plain = note('Trois', 0, ['Atelier', 'Mardi']);
  const turned = { ...note('Quatre', 200, ['Client']), rotation: 180, rotationActive: true };
  await registerByApi(page, 'Camille');
  const { board } = await importBoard(page, [long, many, plain, turned],
    [{ label: 'Urgent', color: red }, { label: 'Client', color: blue }, { label: 'Entretiens avec les clients', color: green }]);
  await openAtStartView(page, board.id);
  await live(page);
  await shows(page, long, green);

  await hoverTags(page, long, 40);
  await expect(hovered(page)).toHaveText(['Entretiens avec les clients']);
  // De puce en puce, la bulle suit, avec leurs couleurs ; « +2 » donne les autres noms.
  await hoverTags(page, many, 30);
  await expect(hovered(page)).toHaveText(['Urgent']);
  await hoverTags(page, many, 80);
  await expect(hovered(page)).toHaveText(['Client']);
  await expect(hovered(page).first()).toHaveCSS('background-color', 'rgb(47, 102, 232)');
  await hoverTags(page, many, 122);
  await expect(hovered(page)).toHaveText(['Recherche utilisateur', 'Idée']);
  // Sans couleur, chaque étiquette a aussi sa puce.
  await hoverTags(page, plain, 40);
  await expect(hovered(page)).toHaveText(['Atelier']);
  await hoverTags(page, plain, 90);
  await expect(hovered(page)).toHaveText(['Mardi']);
  await expect(button(page, 'Étiquettes du post-it')).toHaveCount(0);
  // Tourné d’un demi-tour, le post-it porte sa puce en haut à droite ; rien ne s’ouvre là où elle serait sans rotation.
  await hoverTags(page, turned, 30);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await hoverTags(page, { ...turned, y: turned.y - turned.h + 34 }, turned.w - 30);
  await expect(hovered(page)).toHaveText(['Client']);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await hoverTags(page, many, 30);
  await expect(hovered(page)).toHaveText(['Urgent']);
  const peer = await elsewhere(page, baseURL, board.id);
  try {
    // La bulle ouverte suit le tableau : nouveau nom, puis post-it supprimé.
    await peer.write({ kind: 'update', objectId: many.id, patch: { tags: ['Pressé', ...many.tags.slice(1)] }, expectedTags: many.tags,
      boardTags: { expected: [{ label: 'Urgent', color: red }], next: [{ label: 'Pressé', color: red }] } });
    await expect(hovered(page)).toHaveText(['Pressé']);
    await peer.write({ kind: 'delete', objectId: many.id });
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  } finally { await peer.close(); }
});

test('une réaction peinte sur une étiquette ne montre que ses personnes', async ({ page }) => {
  const under = note('Dessous', -75, ['Entretiens avec les clients']);
  // Ses réactions s’écrivent sous lui, au début de la puce de l’autre post-it.
  const over = { ...note('Dessus', -75), h: 125 };
  await registerByApi(page, 'Camille');
  const { board } = await importBoard(page, [under, over], [{ label: 'Entretiens avec les clients', color: green }]);
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-Canevif-Account': user.id };
  const path = `/api/boards/${board.id}/sticky-reactions/${over.id}`;
  const { createdRevision } = await (await page.request.get(`${path}?revision=0`, { headers })).json();
  expect((await page.request.put(path, { headers, data: { kind: 'approve', createdRevision, present: true } })).status()).toBe(200);
  await openAtStartView(page, board.id);
  await live(page);
  await hoverTags(page, under, 100);
  await expect(page.getByRole('tooltip')).toHaveText(['Entretiens avec les clients']);
  await hoverTags(page, under, 20);
  await expect(page.getByRole('tooltip')).toHaveText([/Camille|Vous/]);
  // L’outil main lit les étiquettes, pas les réactions : sur l’une d’elles, il ne montre rien.
  await page.keyboard.press('h');
  await hoverTags(page, under, 100);
  await expect(page.getByRole('tooltip')).toHaveText(['Entretiens avec les clients']);
  await hoverTags(page, under, 20);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
});

test('un clic devenu impossible pendant l’appui se dit', async ({ page, baseURL }) => {
  const notes = [note('Un', -400), note('Deux', -200)];
  await registerByApi(page, 'Camille');
  const { board } = await importBoard(page, notes, [{ label: 'Client' }, { label: 'Urgent' }]);
  await openAtStartView(page, board.id);
  await live(page);
  await select(page, notes[0]);
  await page.keyboard.down('Shift');
  await select(page, notes[1]);
  await page.keyboard.up('Shift');
  await button(page, 'Étiquettes de la sélection').click();
  const peer = await elsewhere(page, baseURL, board.id);
  try {
    await button(page, 'Urgent').hover();
    await page.mouse.down();
    await peer.write({ kind: 'update', objectId: notes[1].id, patch: { tags: ['Client'] }, expectedTags: [] });
    await expect(button(page, 'Client')).toHaveAttribute('aria-pressed', 'mixed');
    await button(page, 'Urgent').hover();
    await page.mouse.up();
    await expect(page.getByRole('alert')).toHaveText('Non enregistré : Urgent. Réessayez.');
    await button(page, 'Urgent').click();
    await expect(button(page, 'Urgent')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('alert')).toHaveCount(0);
  } finally { await peer.close(); }
});

test('un visiteur voit les couleurs de ses post-it', async ({ browser }) => {
  const certificates = process.env.CANEVIF_OIDC_BROWSER_CERTS;
  test.skip(!certificates, 'Requires short-lived HTTPS certificates for the loopback fixture.');
  const [key, cert] = await Promise.all(['server.key', 'server.pem'].map(file => readFile(join(certificates, file))));
  const database = await temporaryDatabase();
  let app;
  const tls = createServer({ key, cert }, (request, response) => app.server.emit('request', request, response));
  const contexts = [];
  try {
    tls.listen(0, '127.0.0.1');
    await once(tls, 'listening');
    const baseURL = `https://127.0.0.1:${tls.address().port}`;
    app = makeVisitorApp(baseURL, database.path);
    tls.on('upgrade', (request, socket, head) => app.server.emit('upgrade', request, socket, head));
    const open = async () => {
      contexts.push(await browser.newContext({ baseURL, ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' }));
      return contexts.at(-1).newPage();
    };
    const [owner, guest] = [await open(), await open()];
    await registerByApi(owner, 'Camille');
    const tagged = note('Un', -300, ['Urgent']);
    const { board } = await importBoard(owner, [tagged], [{ label: 'Urgent', color: blue }]);
    const headers = { 'X-Canevif-Account': (await (await owner.request.get('/api/auth/me')).json()).user.id, Origin: baseURL };
    expect((await owner.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 }, headers })).status()).toBe(200);
    const link = await owner.request.post(`/api/boards/${board.id}/visitor-link`, { data: { durationHours: 1 }, headers });
    expect(link.status()).toBe(201);
    await guest.goto(`/visiteur#visiteur=${(await link.json()).token}`);
    await button(guest, 'Entrer en visiteur').click();
    await expect(guest.getByTestId('board-canvas')).toBeVisible();
    await shows(guest, tagged, blue);
    await hoverTags(guest, tagged, 30);
    await expect(hovered(guest)).toHaveText(['Urgent']);
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    tls.closeAllConnections();
    await Promise.all([new Promise(resolve => tls.close(resolve)), app?.close()]);
    await database.close();
  }
});

test('au doigt sur un écran étroit, la palette tient dans l’écran', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const target = note('Un', -75);
    await registerByApi(page, 'Camille');
    const { board, scene } = await importBoard(page, [target]);
    await openAtStartView(page, board.id);
    const box = await page.getByTestId('board-canvas').boundingBox();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await button(page, 'Étiquettes du post-it').tap();
    await field(page, 'Nouvelle étiquette').fill('Terrain');
    for (const target of [button(page, 'Couleur de l’étiquette : aucune'), button(page, 'Ajouter une icône'), button(page, 'Ajouter l’étiquette')]) {
      const box = await target.boundingBox();
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(40);
    }
    await button(page, 'Couleur de l’étiquette : aucune').tap();
    const swatch = button(page.getByRole('group', { name: 'Palette', exact: true }), 'Appliquer la couleur Vert');
    await swatch.scrollIntoViewIfNeeded();
    const size = await swatch.boundingBox();
    expect(size.width).toBeGreaterThanOrEqual(36);
    expect(size.height).toBeGreaterThanOrEqual(36);
    const panel = await page.locator('.tag-picker').boundingBox();
    expect(panel.x).toBeGreaterThanOrEqual(0);
    expect(panel.x + panel.width).toBeLessThanOrEqual(390);
    await swatch.tap();
    await button(page, 'Couleur de l’étiquette : vert').tap();
    await button(page, 'Sans couleur').tap();
    await button(page, 'Couleur de l’étiquette : aucune').tap();
    await button(page.getByRole('group', { name: 'Palette', exact: true }), 'Appliquer la couleur Vert').tap();
    await button(page, 'Ajouter l’étiquette').tap();
    await expect.poll(scene).toEqual({ notes: { Un: ['Terrain'] }, tags: [{ label: 'Terrain', color: green }] });
  } finally { await context.close(); }
});
