import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { createBoardByApi, grantByApi, openAtStartView, openExport, presentTogether, registerByApi } from './support.mjs';

// Sous WebKit, un service worker cache les requêtes à la coupure simulée.
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' });

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const canvasOf = page => page.getByTestId('board-canvas');
const editor = page => page.getByTestId('canvas-text-editor');
const objectsOf = async (page, id, type) => (await (await page.request.get(`/api/boards/${id}`)).json()).objects.filter(object => object.type === type);
const picture = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#4580A0"/></svg>`;

/** Chaque image attend `release` pour finir sa préparation, comme une grande photo. */
async function holdPictures(page) {
  await page.addInitScript(() => {
    const decode = HTMLImageElement.prototype.decode;
    let open;
    window.__gate = { waiting: 0, promise: undefined, hold() { this.promise = new Promise(resolve => { open = resolve; }); }, release() { this.promise = undefined; open?.(); } };
    HTMLImageElement.prototype.decode = async function () {
      if (window.__gate.promise && this.src.startsWith('blob:')) { window.__gate.waiting += 1; await window.__gate.promise; }
      return decode.call(this);
    };
  });
  return {
    hold: () => page.evaluate(() => window.__gate.hold()),
    held: () => expect.poll(() => page.evaluate(() => window.__gate.waiting)).toBeGreaterThan(0),
    release: () => page.evaluate(() => window.__gate.release()),
  };
}

/** Coupe et rétablit le direct de cette page. */
async function cuttable(page) {
  let cut = false;
  const sockets = new Set();
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    if (cut) { void socket.close(); return; }
    socket.connectToServer();
    sockets.add(socket);
  });
  return {
    async cut() { cut = true; for (const socket of sockets) await socket.close(); sockets.clear(); },
    mend() { cut = false; },
  };
}

function send(target, type, count, at = { x: 0.6, y: 0.4 }) {
  return target.evaluate((element, { type, count, at, picture }) => {
    const data = new DataTransfer();
    for (let index = 0; index < count; index += 1) data.items.add(new File([picture], `photo-${index}.svg`, { type: 'image/svg+xml' }));
    const box = element.getBoundingClientRect();
    const event = type === 'drop'
      ? new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.x + box.width * at.x, clientY: box.y + box.height * at.y })
      : new ClipboardEvent('paste', { bubbles: true, cancelable: true });
    if (type === 'paste') Object.defineProperty(event, 'clipboardData', { value: data });
    element.dispatchEvent(event);
  }, { type, count, at, picture });
}

async function boardWith(page, name, objects = []) {
  await registerByApi(page, name);
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Photos', objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  return id;
}
const sticky = () => ({ id: randomUUID(), type: 'sticky', text: 'Idée', x: -400, y: -80, w: 160, h: 160 });

for (const count of [1, 4]) test(`${count} photo${count > 1 ? 's' : ''} en préparation attend${count > 1 ? 'ent' : ''} la fin d’une saisie, puis se pose${count > 1 ? 'nt' : ''}`, async ({ page }) => {
  const note = sticky();
  const pictures = await holdPictures(page);
  const id = await boardWith(page, 'Lou Saisie', [note]);
  await openAtStartView(page, id);
  await pictures.hold();
  await send(canvasOf(page), 'drop', count);
  await pictures.held();
  const box = await canvasOf(page).boundingBox();
  await page.mouse.dblclick(box.x + box.width / 2 - 320, box.y + box.height / 2);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type(' neuve');
  await pictures.release();
  await expect(page.getByText('Les images ajoutées se poseront à la fin de votre saisie.', { exact: true })).toBeVisible();
  // La saisie continue, dans la même note.
  await page.keyboard.type(' et belle');
  await expect(editor(page)).toBeFocused();
  expect(await objectsOf(page, id, 'image')).toHaveLength(0);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await objectsOf(page, id, 'image')).length).toBe(count);
  await expect.poll(async () => (await objectsOf(page, id, 'sticky'))[0].text).toBe('Idée neuve et belle');
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await objectsOf(page, id, 'image')).length).toBe(0);
});

test('« Présenter », ou « Faire suivre » par une autre personne, ne fait perdre aucune photo', async ({ page, browser, baseURL }) => {
  const zone = { id: randomUUID(), type: 'frame', text: 'Étape', x: -300, y: -200, w: 600, h: 400 };
  const id = await boardWith(page, 'Lou Présentation', [zone]);
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  try {
    const other = await context.newPage();
    await grantByApi(page, id, await registerByApi(other, 'Sam Photos'), 'editor');
    const pictures = await holdPictures(other);
    await openAtStartView(page, id);
    await other.goto(`/?board=${id}`);
    await expect(other.locator('#connection-status')).toContainText('En direct');

    await pictures.hold();
    await send(canvasOf(other), 'drop', 2);
    await pictures.held();
    await button(other, 'Présenter').click();
    await expect(button(other, 'Terminer la présentation')).toBeVisible();
    await pictures.release();
    await expect.poll(async () => (await objectsOf(page, id, 'image')).length).toBe(2);
    await button(other, 'Terminer la présentation').click();

    await other.evaluate(() => { window.__gate.waiting = 0; });
    await pictures.hold();
    await send(canvasOf(other), 'drop', 2, { x: 0.2, y: 0.8 });
    await pictures.held();
    await presentTogether(page);
    await expect(button(other, 'Rejoindre la présentation')).toBeVisible();
    await pictures.release();
    await expect.poll(async () => (await objectsOf(page, id, 'image')).length).toBe(4);
  } finally { await context.close(); }
});

for (const [how, count] of [['drop', 1], ['drop', 3], ['paste', 1], ['paste', 3]]) {
  test(`une coupure pendant la préparation garde ${count} image(s), ${how === 'drop' ? 'déposée(s)' : 'collée(s)'}`, async ({ page }) => {
    const pictures = await holdPictures(page);
    const link = await cuttable(page);
    const id = await boardWith(page, 'Lou Coupure');
    await openAtStartView(page, id);
    await pictures.hold();
    await canvasOf(page).focus();
    await send(canvasOf(page), how, count);
    await pictures.held();
    await link.cut();
    await expect(page.locator('#connection-status')).not.toContainText('En direct');
    await pictures.release();
    await page.waitForTimeout(400);
    expect(await objectsOf(page, id, 'image')).toHaveLength(0);
    link.mend();
    await expect(page.locator('#connection-status')).toContainText('En direct', { timeout: 30_000 });
    await expect.poll(async () => (await objectsOf(page, id, 'image')).length).toBe(count);
  });
}

test('un droit d’écrire retiré pendant la préparation se dit', async ({ page, browser, baseURL }) => {
  const id = await boardWith(page, 'Lou Droits');
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  try {
    const other = await context.newPage();
    const email = await registerByApi(other, 'Sam Lecture');
    await grantByApi(page, id, email, 'editor');
    const pictures = await holdPictures(other);
    await openAtStartView(other, id, undefined, page);
    await pictures.hold();
    await send(canvasOf(other), 'drop', 2);
    await pictures.held();
    await grantByApi(page, id, email, 'viewer');
    await expect(button(other, 'Annuler (Ctrl+Z)')).toHaveCount(0);
    await pictures.release();
    await expect(other.getByText('Les images n’ont pas été ajoutées : vous ne pouvez plus modifier ce tableau.', { exact: true })).toBeVisible();
    expect(await objectsOf(page, id, 'image')).toHaveLength(0);
  } finally { await context.close(); }
});

test('déposer sur « Importer une image » ajoute les images, ou dit pourquoi non', async ({ page }) => {
  const link = await cuttable(page);
  const id = await boardWith(page, 'Lou Volet');
  await openAtStartView(page, id);
  const target = page.locator('.images-panel__drop');
  await button(page, 'Images').click();
  await send(target, 'drop', 2);
  await expect.poll(async () => (await objectsOf(page, id, 'image')).length).toBe(2);
  await button(page, 'Images').click();
  await send(target, 'drop', 7);
  await expect(page.getByText('Ajoutez jusqu’à 6 images à la fois', { exact: false })).toBeVisible();
  await button(page, 'Images').click();
  await link.cut();
  await expect(page.locator('#connection-status')).not.toContainText('En direct');
  await send(target, 'drop', 1);
  await expect(page.getByText('Reconnectez-vous au tableau pour ajouter une image.', { exact: true })).toBeVisible();
  expect(await objectsOf(page, id, 'image')).toHaveLength(2);
});

test('recharger pendant l’envoi d’un fichier demande d’abord', async ({ page }) => {
  await registerByApi(page, 'Lou Envoi');
  const id = await createBoardByApi(page, 'Envoi');
  await openAtStartView(page, id);
  let finish;
  const gate = new Promise(resolve => { finish = resolve; });
  let sending = false;
  await page.route(url => /\/attachments\//u.test(url.pathname), async route => {
    if (route.request().method() !== 'PUT') return route.continue();
    sending = true;
    await gate;
    await route.continue().catch(() => {});
  });
  const leaves = () => page.evaluate(() => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; });
  expect(await leaves()).toBe(false);
  await canvasOf(page).evaluate(surface => {
    const data = new DataTransfer();
    data.items.add(new File(['Bonjour'], 'Lisez-moi.txt', { type: 'text/plain' }));
    const box = surface.getBoundingClientRect();
    surface.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.x + 500, clientY: box.y + 300 }));
  });
  await expect.poll(() => sending).toBe(true);
  expect(await leaves()).toBe(true);
  finish();
  await expect.poll(async () => (await objectsOf(page, id, 'video')).length).toBe(1);
  await expect.poll(leaves).toBe(false);
});

test('l’export JSON tient sans indentation, se réimporte et compte les fichiers qu’il n’emporte pas', async ({ page }) => {
  await registerByApi(page, 'Lou Sauvegarde');
  const id = await createBoardByApi(page, 'Sauvegarde');
  await openAtStartView(page, id);
  await canvasOf(page).evaluate(surface => {
    const data = new DataTransfer();
    for (const name of ['Un.txt', 'Deux.txt']) data.items.add(new File([name], name, { type: 'text/plain' }));
    const box = surface.getBoundingClientRect();
    surface.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: box.x + 500, clientY: box.y + 300 }));
  });
  await expect.poll(async () => (await objectsOf(page, id, 'video')).length).toBe(2);
  const dialog = await openExport(page, 'Exporter le tableau (JSON)');
  const [file] = await Promise.all([page.waitForEvent('download'), button(dialog, 'Exporter le tableau (JSON)').click()]);
  const contents = await readFile(await file.path(), 'utf8');
  expect(contents).toBe(JSON.stringify(JSON.parse(contents)));
  await expect(page.getByText('Les 2 fichiers joints du tableau ne sont pas dans cet export : téléchargez-les à part.', { exact: true })).toBeVisible();
  expect((await page.request.post('/api/boards/import', { data: JSON.parse(contents) })).status()).toBe(201);
});

test('un recadrage suit l’image déplacée ailleurs, et dit pourquoi il se ferme quand elle change', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Lou Cadrage');
  const url = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 200 });
    const context = canvas.getContext('2d');
    for (let x = 0; x < 8; x += 1) { context.fillStyle = `hsl(${x * 45} 65% 45%)`; context.fillRect(x * 50, 0, 50, 200); }
    return canvas.toDataURL();
  });
  const image = { id: randomUUID(), type: 'image', url, x: -200, y: -100, w: 400, h: 200, text: 'Nuancier' };
  const { board: { id } } = await (await page.request.post('/api/boards/import', { data: { name: 'Cadrage', objects: [image] } })).json();
  await openAtStartView(page, id);
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, serviceWorkers: 'block' });
  try {
    const other = await context.newPage();
    await grantByApi(page, id, await registerByApi(other, 'Sam Déplace'), 'editor');
    await openAtStartView(other, id, undefined, page);
    const middle = async view => { const box = await canvasOf(view).boundingBox(); return [box.x + box.width / 2, box.y + box.height / 2]; };
    await page.mouse.click(...await middle(page));
    await button(page, 'Recadrer l’image').click();
    const cropper = page.getByTestId('image-cropper');
    const bar = page.getByRole('group', { name: 'Recadrage', exact: true });
    await expect(bar.getByText('400 × 200 px')).toBeVisible();
    await button(page, 'Bord gauche').focus();
    for (let step = 0; step < 5; step += 1) await page.keyboard.press('Shift+ArrowRight');
    await expect(bar.getByText('350 × 200 px')).toBeVisible();

    await other.mouse.click(...await middle(other));
    await other.keyboard.press('Shift+ArrowDown');
    await expect.poll(async () => (await objectsOf(page, id, 'image'))[0].y).toBeGreaterThan(-100);
    const { y } = (await objectsOf(page, id, 'image'))[0];
    await expect(bar.getByText('350 × 200 px')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(cropper).toHaveCount(0);
    await expect.poll(async () => (await objectsOf(page, id, 'image'))[0]).toMatchObject({ w: 350, h: 200, y });

    await button(page, 'Recadrer l’image').click();
    await expect(cropper).toBeVisible();
    await other.keyboard.press('Delete');
    await expect(cropper).toHaveCount(0);
    await expect(page.getByText('Recadrage fermé : une autre personne vient de changer cette image.', { exact: true })).toBeVisible();
  } finally { await context.close(); }
});
