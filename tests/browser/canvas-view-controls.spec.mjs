import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { contextCommand, expectBoardFocused, grantByApi, registerByApi } from './support.mjs';

const zoom = page => page.getByRole('button', { name: /^Niveau de zoom/u });
const levels = page => page.getByRole('menu', { name: 'Niveaux de zoom', exact: true });
const level = (page, name) => levels(page).getByRole('menuitemradio', { name, exact: true });
const canvas = page => page.getByTestId('board-canvas');
const toolbar = page => page.getByRole('group', { name: /^(Mise en forme|Commandes) de la sélection$/u });
const actions = page => page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
const fit = page => contextCommand(actions(page), 'Zoomer sur la sélection');
const ground = page => page.getByRole('menu', { name: 'Actions du tableau', exact: true });
const grid = page => ground(page).getByRole('menuitemcheckbox', { name: 'Afficher la grille', exact: true });
const snap = page => ground(page).getByRole('menuitemcheckbox', { name: 'Aligner sur la grille', exact: true });

async function boardWithNotes(page) {
  await registerByApi(page, 'Anne Cadrage');
  const first = { id: randomUUID(), type: 'sticky', x: -40, y: -34, w: 105, h: 78, text: 'Idée à relire', color: '#fff4b8' };
  const last = { ...first, id: randomUUID(), x: 1380, y: 920, text: 'Idée éloignée' };
  const response = await page.request.post('/api/boards/import', { data: { name: 'Cadrage de la sélection', objects: [first, last] } });
  expect(response.status()).toBe(201);
  const { id } = (await response.json()).board;
  const start = await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } });
  expect(start.status()).toBe(200);
  return id;
}

async function scene(page, boardId) {
  const response = await page.request.get(`/api/boards/${boardId}`);
  expect(response.ok()).toBe(true);
  const { objects, revision } = await response.json();
  return { objects, revision };
}

async function openBoard(page, boardId) {
  const views = [];
  page.on('websocket', socket => {
    if (new URL(socket.url()).pathname !== `/api/boards/${boardId}/live`) return;
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'view') views.push(message.view);
    });
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`/?board=${boardId}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect.poll(() => views.at(-1)?.zoom).toBe(1);
  return () => views.at(-1);
}

async function center(page) {
  const bounds = await canvas(page).boundingBox();
  return { x: bounds.width / 2, y: bounds.height / 2 };
}

test('le menu du post-it zone la sélection et celui du zoom choisit un niveau précis au clavier', async ({ page }) => {
  const boardId = await boardWithNotes(page);
  const latestView = await openBoard(page, boardId);
  const before = await scene(page, boardId);

  await canvas(page).click({ position: await center(page) });
  await expect(toolbar(page)).toBeVisible();
  await canvas(page).press('Shift+F10');
  await (await fit(page)).press('Enter');
  await expectBoardFocused(page);
  await expect.poll(() => latestView().zoom).toBeGreaterThan(1.5);
  await expect(toolbar(page)).toBeVisible();
  const fitted = latestView();

  await zoom(page).press('Enter');
  await expect(levels(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(levels(page)).toHaveCount(0);
  await expect(zoom(page)).toBeFocused();
  expect(latestView()).toEqual(fitted);

  await zoom(page).press('Enter');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(level(page, '75 %')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(zoom(page)).toHaveText('75%');
  await expect(zoom(page)).toBeFocused();
  await expect.poll(() => latestView().zoom).toBe(0.75);
  expect(latestView().x).toBeCloseTo(fitted.x, 3);
  expect(latestView().y).toBeCloseTo(fitted.y, 3);
  await expect(toolbar(page)).toBeVisible();
  await zoom(page).click();
  await expect(level(page, '75 %')).toHaveAttribute('aria-checked', 'true');
  await expect(level(page, '75 %')).toBeFocused();
  await level(page, '100 % · Taille réelle').click();
  await expect(zoom(page)).toHaveText('100%');
  await expect.poll(() => latestView().zoom).toBe(1);
  expect(latestView().x).toBeCloseTo(fitted.x, 3);
  expect(latestView().y).toBeCloseTo(fitted.y, 3);
  expect(await scene(page, boardId)).toEqual(before);
});

test('à 390 pixels un lecteur zone un post-it au toucher et change le zoom', async ({ page, browser, baseURL }) => {
  const boardId = await boardWithNotes(page);
  const context = await browser.newContext({ baseURL, hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Camille Lecture');
    await grantByApi(page, boardId, email, 'viewer');
    const view = await openBoard(reader, boardId);
    const before = await scene(page, boardId);
    await canvas(reader).tap({ position: await center(reader) });
    await toolbar(reader).getByRole('button', { name: /^Plus d’actions pour la/u }).tap();
    await (await fit(reader)).tap();
    await expect.poll(() => view().zoom).toBeGreaterThan(1.5);
    await zoom(reader).tap();
    const bounds = await levels(reader).boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
    await level(reader, '125 %').tap();
    await expect(zoom(reader)).toHaveText('125%');
    await expect(zoom(reader)).toBeFocused();
    expect(await scene(page, boardId)).toEqual(before);
  } finally { await context.close(); }
});

test('les repères du menu du fond sont personnels et persistent après rechargement', async ({ page, browser, baseURL }) => {
  const boardId = await boardWithNotes(page);
  const context = await browser.newContext({ baseURL });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Camille Grille');
    await grantByApi(page, boardId, email, 'viewer');
    await openBoard(page, boardId);
    await openBoard(reader, boardId);
    const before = await scene(page, boardId);
    const openGround = async view => {
      const { x, y } = await center(view);
      await canvas(view).click({ button: 'right', position: { x: x - 140, y: y - 100 } });
      await expect(ground(view)).toBeVisible();
    };

    await openGround(reader);
    await expect(grid(reader)).toHaveAttribute('aria-checked', 'true');
    await expect(snap(reader)).toHaveAttribute('aria-checked', 'false');
    await snap(reader).press('Enter');
    await expect(canvas(reader)).toBeFocused();
    await openGround(reader);
    await expect(snap(reader)).toHaveAttribute('aria-checked', 'true');
    await grid(reader).click();
    await openGround(reader);
    await expect(grid(reader)).toHaveAttribute('aria-checked', 'false');
    await expect(snap(reader)).toBeEnabled();
    await expect(snap(reader)).toHaveAttribute('aria-checked', 'true');
    await grid(reader).click();

    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await openGround(reader);
    await expect(grid(reader)).toHaveAttribute('aria-checked', 'true');
    await expect(snap(reader)).toHaveAttribute('aria-checked', 'true');
    await openGround(page);
    await expect(snap(page)).toHaveAttribute('aria-checked', 'false');
    expect(await scene(page, boardId)).toEqual(before);
  } finally { await context.close(); }
});
