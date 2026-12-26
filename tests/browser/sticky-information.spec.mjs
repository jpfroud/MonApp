import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, grantByApi, registerByApi } from './support.mjs';

const label = 'Informations du post-it';
const command = 'Auteur et modifications';
const objectCommand = 'Auteur et dimensions';
const button = (where, name) => where.getByRole('button', { name, exact: true });
const live = page => expect(page.locator('#connection-status')).toContainText('En direct');

test('a reader inspects one post-it, sees only its confirmed attribution, and returns to the canvas', async ({ page, browser, baseURL }, testInfo) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Benoît'), registerByApi(reader, 'Camille Lecture')]);
    const note = { id: randomUUID(), type: 'sticky', text: 'Intitulé importé', x: -110, y: -70, w: 220, h: 140 };
    const created = await page.request.post('/api/boards/import', {
      data: { name: 'Informations d’une note', objects: [note] },
    });
    expect(created.status()).toBe(201);
    const { board } = await created.json();
    await grantByApi(page, board.id, email, 'viewer');
    const requests = [];
    const attribution = '/api/boards/' + board.id + '/note-last-editors';
    reader.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname.startsWith(attribution)) requests.push(url.pathname);
    });
    const url = '/?board=' + board.id + '#object=' + note.id;
    await Promise.all([page.goto(url), reader.goto(url)]);
    await Promise.all([live(page), live(reader)]);
    const canvas = reader.getByTestId('board-canvas');
    const dialog = reader.getByRole('dialog', { name: label, exact: true });

    async function openInfo() {
      await canvas.press('Shift+F10');
      await (await contextCommand(reader.getByRole('menu', { name: 'Actions de la sélection', exact: true }), command)).press('Enter');
      await expect(dialog).toBeVisible();
    }

    await openInfo();
    await expect(dialog).toContainText('Type Post-it');
    await expect(dialog).toContainText('Libellé Intitulé importé');
    await expect(dialog.getByRole('status')).toContainText('Attribution indisponible');
    expect(requests).toEqual([attribution + '/' + note.id]);
    await reader.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(canvas).toBeFocused();

    await page.getByTestId('board-canvas').press('Enter');
    const input = page.getByTestId('canvas-text-editor');
    await input.fill('Intitulé confirmé');
    await input.press('Control+Enter');
    await expect(input).toHaveCount(0);
    await expect.poll(async () => {
      const read = await page.request.get('/api/boards/' + board.id);
      expect(read.ok()).toBe(true);
      return (await read.json()).objects.find(({ id }) => id === note.id)?.text;
    }).toBe('Intitulé confirmé');

    await openInfo();
    await expect(dialog).toContainText('Libellé Intitulé confirmé');
    await expect(dialog.getByRole('status')).toContainText('Anne Benoît');
    expect(requests.every(path => path === attribution + '/' + note.id)).toBe(true);
    if (testInfo.project.name === 'chromium') await reader.screenshot({ path: testInfo.outputPath('informations-post-it.png') });

    await page.getByTestId('board-canvas').press('Delete');
    await expect(dialog).toBeHidden();
    await expect(canvas).toBeFocused();
  } finally { await readerContext.close(); }
});


test('native text and shape information is targeted, refreshed and closed for readers', async ({ page, browser, baseURL }) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Anne Texte'), registerByApi(reader, 'Lecture des formes')]);
    const text = { id: randomUUID(), type: 'text', text: 'Intitulé importé', x: -180, y: -70, w: 165, h: 110 };
    const shape = { id: randomUUID(), type: 'ellipse', text: 'Forme importée', x: 90, y: -70, w: 150, h: 110 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Informations natives', objects: [text, shape] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(page, board.id, email, 'viewer');
    const base = '/?board=' + board.id + '#object=';
    const requests = [];
    const attribution = '/api/boards/' + board.id + '/note-last-editors';
    reader.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname.startsWith(attribution)) requests.push({ path: url.pathname, native: url.searchParams.get('objects') });
    });
    await Promise.all([page.goto(base + text.id), reader.goto(base + text.id)]);
    await Promise.all([live(page), live(reader)]);
    const canvas = reader.getByTestId('board-canvas');
    const label = 'Informations de l’objet';
    const dialog = reader.getByRole('dialog', { name: label, exact: true });
    async function inspect() {
      await canvas.press('Shift+F10');
      await (await contextCommand(reader.getByRole('menu', { name: 'Actions de la sélection', exact: true }), objectCommand)).press('Enter');
      await expect(dialog).toBeVisible();
    }
    await inspect();
    await expect(dialog).toContainText('Type Texte');
    await expect(dialog).toContainText('Libellé Intitulé importé');
    await expect(dialog.getByRole('status')).toContainText('Attribution indisponible');
    expect(requests).toEqual([{ path: attribution + '/' + text.id, native: '1' }]);

    const ownerCanvas = page.getByTestId('board-canvas');
    await ownerCanvas.press('Enter');
    const input = page.getByTestId('canvas-text-editor');
    await expect(input).toBeFocused();
    await input.fill('Texte confirmé');
    await input.press('Control+Enter');
    await expect(dialog).toContainText('Libellé Texte confirmé');
    await expect(dialog.getByRole('status')).toContainText('Anne Texte');
    expect(requests.every(entry => entry.path === attribution + '/' + text.id && entry.native === '1')).toBe(true);
    await reader.keyboard.press('Escape');
    await expect(canvas).toBeFocused();
    await reader.goto(base + shape.id);
    await live(reader);
    await inspect();
    await expect(dialog).toContainText('Libellé Forme importée');
    await expect(dialog.getByRole('status')).toContainText('Attribution indisponible');
    expect(requests.at(-1)).toEqual({ path: attribution + '/' + shape.id, native: '1' });
    await page.goto(base + shape.id);
    await live(page);
    await ownerCanvas.press('Delete');
    await expect(dialog).toBeHidden();
    await expect(canvas).toBeFocused();
  } finally { await readerContext.close(); }
});


test('native information is absent on a predecessor snapshot while the sticky command remains', async ({ page }) => {
  await registerByApi(page, 'Compatibilité informations');
  const text = { id: randomUUID(), type: 'text', text: 'Texte', x: -180, y: -70, w: 165, h: 110 };
  const sticky = { id: randomUUID(), type: 'sticky', text: 'Note', x: 90, y: -70, w: 150, h: 110 };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Compatibilité informations', objects: [text, sticky] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  let removed = false;
  await page.routeWebSocket(url => url.pathname === `/api/boards/${board.id}/live`, route => {
    route.connectToServer().onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (message.type === 'snapshot') {
        removed = message.nativeObjectInformation === true;
        delete message.nativeObjectInformation;
        route.send(JSON.stringify(message));
      } else route.send(raw);
    });
  });
  const base = '/?board=' + board.id + '#object=';
  const canvas = page.getByTestId('board-canvas');
  await page.goto(base + text.id);
  await live(page);
  await canvas.press('Shift+F10');
  await expect(page.getByRole('menu', { name: 'Actions de la sélection' })).toBeVisible();
  expect(removed).toBe(true);
  await expect(await contextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), 'Auteur et dimensions')).toHaveCount(0);
  await expect(await contextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), command)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goto(base + sticky.id);
  await live(page);
  await canvas.press('Shift+F10');
  await expect(await contextCommand(page.getByRole('menu', { name: 'Actions de la sélection', exact: true }), command)).toBeVisible();
});
