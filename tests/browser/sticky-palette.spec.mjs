import { expect, test } from '@playwright/test';
import { armTool, createBoardByApi, grantByApi, openBoardSearch, registerByApi, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const palette = page => page.getByRole('group', { name: 'Créer un post-it', exact: true });
const note = page => button(page, 'Post-it (N)');
const editor = page => page.getByTestId('canvas-text-editor');
const surface = page => page.getByTestId('board-canvas');
const view = { x: 120, y: -70, zoom: 1.5 };

async function open(page, snap = false) {
  await registerByApi(page, 'Anne Palette');
  const id = await createBoardByApi(page, 'Couleurs de l’atelier');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  await page.addInitScript(({ userId, id, snap }) => {
    localStorage.setItem(`monapp.sticky-size.v1:${JSON.stringify([userId, id])}`, JSON.stringify({ w: 212, h: 128 }));
    if (snap) localStorage.setItem(`monapp.grid-preferences.v1:${userId}`, JSON.stringify({ style: 'dots', snap: true }));
  }, { userId: user.id, id, snap });
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: view })).ok()).toBe(true);
  await page.goto(`/?board=${id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('150%');
  return { id, scene: async () => (await page.request.get(`/api/boards/${id}`)).json() };
}

/** Au téléphone, le bouton Post-it pose la note aussitôt. Ses couleurs et formats sont dans « Plus d’outils ». */
async function openPhonePalette(page) {
  await button(page, 'Plus d’outils').tap();
  await button(page, 'Post-it : couleurs et formats').tap();
  await expect(palette(page)).toBeVisible();
}

async function startDrag(page, color, target) {
  const box = await button(palette(page), color).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 6 });
}

test('le connecteur temporaire rend le format du post-it et le focus du canevas', async ({ page }) => {
  const { scene } = await open(page);
  await surface(page).press('n');
  const round = button(palette(page), 'Rond');
  await round.click();
  await page.keyboard.press('Alt+Equal');
  await expect(surface(page)).toBeFocused();
  // Un clic pendant l’appui : relâchée sans avoir servi au connecteur, C passerait au mode commentaire.
  await surface(page).hover();
  await page.keyboard.down('c');
  await expect(palette(page)).toHaveCount(0);
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up('c');
  await expect(round).toHaveAttribute('aria-pressed', 'true');
  await expect(surface(page)).toBeFocused();
  await page.keyboard.down('c');
  await expect(button(page, 'Formes et connecteurs')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.up('c');
  await expect(round).toHaveAttribute('aria-pressed', 'true');
  await expect(surface(page)).toBeFocused();

  const box = await surface(page).boundingBox();
  await startDrag(page, 'Post-it Lilas', { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  await expect(page.locator('.sticky-palette-preview')).toBeVisible();
  await page.keyboard.press('Alt+Equal');
  await page.keyboard.down('c');
  await expect(page.locator('.sticky-palette-preview')).toHaveCount(0);
  // Échap abandonne le connecteur, pas l’outil Post-it.
  await page.keyboard.press('Escape');
  await page.keyboard.up('c');
  await page.mouse.up();
  await expect(round).toHaveAttribute('aria-pressed', 'true');
  await expect(surface(page)).toBeFocused();
  // L’outil Post-it est toujours armé : le clic pose la note sans le reprendre.
  await surface(page).click();
  await expect(editor(page)).toBeFocused();
  await editor(page).fill('Rond');
  await editor(page).press('Control+Enter');
  await expect.poll(async () => (await scene()).objects).toMatchObject([{ type: 'sticky', text: 'Rond', shape: 'ellipse' }]);
});

test('drop a colored note at the pointer using the saved size and current camera, then type immediately', async ({ page }) => {
  const { scene } = await open(page);
  const canvas = await surface(page).boundingBox();
  const target = { x: Math.round(canvas.x + canvas.width / 2 + 150), y: Math.round(canvas.y + canvas.height / 2 - 90) };
  await note(page).click();
  await expect(palette(page)).toBeVisible();
  await expect(palette(page).getByRole('button', { name: /^Post-it / })).toHaveCount(12);
  await page.screenshot({ path: test.info().outputPath('palette.png') });
  await startDrag(page, 'Post-it Lilas', target);
  const preview = page.locator('.sticky-palette-preview');
  await expect(preview).toBeVisible();
  const box = await preview.boundingBox();
  expect(box.width).toBeCloseTo(212 * view.zoom, 0);
  expect(box.height).toBeCloseTo(128 * view.zoom, 0);
  expect(box.x + box.width / 2).toBeCloseTo(target.x, 0);
  expect(box.y + box.height / 2).toBeCloseTo(target.y, 0);
  expect((await scene()).objects).toEqual([]);
  await page.mouse.up();
  await expect(editor(page)).toBeFocused();
  await expect(palette(page)).toHaveCount(0);
  await expect(preview).toHaveCount(0);
  await page.keyboard.insertText('Une idée');
  await editor(page).press('Control+Enter');
  await expect.poll(async () => (await scene()).objects).toMatchObject([
    { type: 'sticky', text: 'Une idée', w: 212, h: 128, color: '#d8d2fc' },
  ]);
  const [sticky] = (await scene()).objects;
  expect(sticky.x + sticky.w / 2).toBeCloseTo(view.x + 100, 0);
  expect(sticky.y + sticky.h / 2).toBeCloseTo(view.y - 60, 0);
});

test('extended note colors support keyboard creation, pointer drag and undo', async ({ page }) => {
  const { scene } = await open(page);
  await note(page).press('Enter');
  const more = button(palette(page), 'Plus de couleurs');
  const extra = palette(page).getByRole('group', { name: 'Couleurs supplémentaires', exact: true });
  await expect(palette(page).getByRole('button', { name: /^Post-it /u })).toHaveCount(12);
  await more.press('Enter');
  await expect(extra.getByRole('button', { name: /^Post-it /u })).toHaveCount(13);
  const mint = button(extra, 'Post-it Menthe');
  await expect(mint).toBeFocused();
  // La flèche passe à la ligne suivante, quel que soit le nombre de colonnes.
  const below = await extra.evaluate(group => {
    const [first, ...others] = [...group.querySelectorAll('button')];
    return others.find(item => item.getBoundingClientRect().top > first.getBoundingClientRect().top).getAttribute('aria-label');
  });
  await mint.press('ArrowDown');
  await expect(button(extra, below)).toBeFocused();
  await button(extra, 'Post-it Glacier').press('Escape');
  await expect(more).toBeFocused();
  await expect(extra).toHaveCount(0);
  await more.press('Enter');
  await mint.press('Enter');
  await expect(editor(page)).toBeFocused();
  await editor(page).press('Escape');
  await expect.poll(async () => (await scene()).objects).toMatchObject([{ type: 'sticky', color: '#bde9e1' }]);
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(async () => (await scene()).objects).toEqual([]);
  await note(page).click();
  await more.click();
  const canvas = await surface(page).boundingBox();
  const target = { x: canvas.x + canvas.width / 2 + 150, y: canvas.y + 170 };
  await startDrag(page, 'Post-it Glacier', target);
  const preview = page.locator('.sticky-palette-preview');
  await expect(preview).toBeVisible();
  await expect(preview).toHaveCSS('background-color', 'rgb(183, 229, 244)');
  await page.mouse.up();
  await expect(editor(page)).toBeFocused();
  await editor(page).press('Escape');
  await expect.poll(async () => (await scene()).objects).toMatchObject([{ type: 'sticky', color: '#b7e5f4' }]);
});

test('expanded creation palette stays within a phone and creates an additional color by touch', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const page = await context.newPage();
    const { scene } = await open(page);
    await openPhonePalette(page);
    await button(palette(page), 'Plus de couleurs').tap();
    const extra = palette(page).getByRole('group', { name: 'Couleurs supplémentaires', exact: true });
    const box = await palette(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    const swatch = button(extra, 'Post-it Framboise');
    expect((await swatch.boundingBox()).height).toBeGreaterThanOrEqual(40);
    await swatch.tap();
    await expect(editor(page)).toBeFocused();
    await editor(page).press('Escape');
    await expect.poll(async () => (await scene()).objects).toMatchObject([{ type: 'sticky', color: '#efa9c4' }]);
  } finally { await context.close(); }
});

test('keyboard and tap create at the center on a phone, preserving the existing tool and batch shortcuts', async ({ browser, browserName, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const page = await context.newPage();
    const { scene } = await open(page);
    await button(page, 'Plus d’outils').press('Enter');
    await button(page, 'Post-it : couleurs et formats').press('Enter');
    await expect(button(palette(page), 'Post-it Jaune')).toBeFocused();
    const box = await palette(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await button(palette(page), 'Rond').press('Enter');
    await page.screenshot({ path: test.info().outputPath('palette-mobile.png') });
    await button(palette(page), 'Post-it Rose').press('Enter');
    await expect(editor(page)).toBeFocused();
    await editor(page).press('Escape');
    await expect.poll(async () => (await scene()).objects).toMatchObject([
      { type: 'sticky', color: '#f5c8d3', shape: 'ellipse', w: 160, h: 160, x: view.x - 80, y: view.y - 80 },
    ]);
    await openPhonePalette(page);
    await button(palette(page), 'Post-it Bleu').tap();
    await expect(editor(page)).toBeFocused();
    await editor(page).press('Escape');
    await expect.poll(async () => (await scene()).objects[1]).toMatchObject({ color: '#cbdcfa', w: 212, h: 128 });
    // Au doigt, le panneau ouvert n’arme pas l’outil : toucher le tableau le referme sans rien poser.
    await openPhonePalette(page);
    await button(palette(page), 'Carré').tap();
    await surface(page).tap({ position: { x: 56, y: 170 } });
    await expect(palette(page)).toHaveCount(0);
    await expect(editor(page)).toHaveCount(0);
    expect((await scene()).objects).toHaveLength(2);
    // N arme l’outil : le toucher suivant pose la note à cet endroit.
    await armTool(page, 'n');
    await button(palette(page), 'Carré').tap();
    await surface(page).tap({ position: { x: 56, y: 170 } });
    await expect(editor(page)).toBeFocused();
    await editor(page).press('Escape');
    await expect.poll(async () => (await scene()).objects[2]).toMatchObject({ w: 160, h: 160 });
    if (browserName === 'chromium') await verifyTouchDrag(page, scene);
    await openPhonePalette(page);
    await button(palette(page), 'Ajouter des post-it en série').tap();
    await expect(page.getByRole('dialog', { name: 'Ajouter des notes en série' })).toBeVisible();
  } finally { await context.close(); }
});

// Playwright exposes native multi-contact input via Chromium DevTools Protocol.
async function verifyTouchDrag(page, scene) {
  await openPhonePalette(page);
  const cdp = await page.context().newCDPSession(page);
  const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await button(palette(page), 'Post-it Lilas').scrollIntoViewIfNeeded();
  const box = await button(palette(page), 'Post-it Lilas').boundingBox();
  const source = { x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 };
  const target = { x: 176, y: 250, id: 1 };
  const before = await scene();
  for (const secondContact of [false, true]) {
    await send('touchStart', source);
    await send('touchMove', target);
    await expect(page.locator('.sticky-palette-preview')).toBeVisible();
    if (secondContact) await send('touchStart', target, { x: 215, y: 191, id: 2 });
    await send(secondContact ? 'touchEnd' : 'touchCancel');
    await expect(page.locator('.sticky-palette-preview')).toHaveCount(0);
    await expect(editor(page)).toHaveCount(0);
    expect((await scene()).revision).toBe(before.revision);
  }
  await send('touchStart', source);
  await send('touchMove', target);
  await send('touchEnd');
  await expect(editor(page)).toBeFocused();
  await editor(page).press('Escape');
  await expect.poll(async () => (await scene()).objects[3]).toMatchObject({ color: '#d8d2fc', w: 212, h: 128 });
  await cdp.detach();
}

async function createGrid(page, scene) {
  await button(page, 'Tableaux et zones').click();
  await button(page.locator('#tables-panel'), 'Zone en grille').click();
  const grid = async () => (await scene()).objects.find(item => item.gridArea);
  await expect.poll(grid).toMatchObject({ gridArea: { noteIds: [] } });
  const area = await grid();
  expect(area.w).toBe(420);
  const center = async () => {
    const box = await surface(page).boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  return { area, grid, center };
}

test('a snap near the grid edge preserves the pointed area and a drawn round sticky stays round', async ({ page }) => {
  const late = [];
  let holding = false;
  await page.routeWebSocket(url => url.pathname.endsWith('/live'), socket => {
    socket.connectToServer().onMessage(message => { if (holding) late.push(() => socket.send(message)); else socket.send(message); });
  });
  const { id, scene } = await open(page);
  const { area, grid, center } = await createGrid(page, scene);
  expect(area.x).toBe(-90);
  // La zone est posée hors de la grille, puis l’aimantation est activée ; le bord gauche sort de sous le panneau.
  const { user } = await (await page.request.get('/api/auth/me')).json();
  await page.evaluate(userId => localStorage.setItem(`monapp.grid-preferences.v1:${userId}`, JSON.stringify({ style: 'dots', snap: true })), user.id);
  const near = { ...view, x: 72 };
  expect((await page.request.put(`/api/boards/${id}/start-view`, { data: near })).ok()).toBe(true);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.locator('.zoom-percent')).toHaveText('150%');
  const point = await center();
  await surface(page).press('n');
  // The left edge is at -90. The point -88 is inside, but its nearest grid line is at -96.
  await page.mouse.click(point.x + (area.x + 2 - near.x) * near.zoom, point.y);
  await expect(editor(page)).toBeFocused();
  await editor(page).press('Escape');
  await expect.poll(async () => (await scene()).objects.find(item => item.type === 'sticky')).toMatchObject({ frameParentId: area.id });
  // La réponse du serveur tarde : la note annulée n’attend déjà plus la frappe, et N reprend l’outil.
  await expect(button(page, 'Annuler (Ctrl+Z)')).toBeEnabled();
  holding = true;
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(grid).toMatchObject({ gridArea: { noteIds: [] } });
  await surface(page).press('n');
  await expect(palette(page)).toBeVisible();
  holding = false;
  for (const send of late.splice(0)) send();
  await button(palette(page), 'Rond').click();
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 100, point.y + 45, { steps: 4 });
  await page.mouse.up();
  await expect(editor(page)).toBeFocused();
  await editor(page).press('Escape');
  const round = (await scene()).objects.find(item => item.type === 'sticky');
  expect(round).toMatchObject({ shape: 'ellipse', frameParentId: area.id, w: 72, h: 72 });
});

async function lockGrid(page, grid) {
  await openBoardSearch(page);
  await page.locator('.outline-list').getByRole('button', { name: /^Zone en grille/ }).click();
  await (await showObjectProperties(page)).getByRole('checkbox', { name: 'Verrouiller l’objet', exact: true }).click();
  await expect.poll(grid).toMatchObject({ locked: true });
}

test('switching from Note to selection mid-draw cancels a stroke in a locked grid even after the palette unmounts', async ({ page }) => {
  const { scene } = await open(page, true);
  const { grid, center } = await createGrid(page, scene);
  await lockGrid(page, grid);
  const before = await scene();
  const point = await center();
  await surface(page).press('n');
  await button(palette(page), 'Rond').click();
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 54, point.y + 21);
  await page.keyboard.press('v');
  await expect(palette(page)).toHaveCount(0);
  await expect(button(page, 'Sélection (V)')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.up();
  await expect(editor(page)).toHaveCount(0);

  // Returning to Note before release must not revive the abandoned gesture on free space either.
  await surface(page).press('n');
  await page.mouse.move(point.x, point.y - 140);
  await page.mouse.down();
  await page.mouse.move(point.x + 54, point.y - 119);
  await page.keyboard.press('v');
  await expect(palette(page)).toHaveCount(0);
  await page.keyboard.press('n');
  await expect(palette(page)).toBeVisible();
  await page.mouse.up();
  await expect(editor(page)).toHaveCount(0);
  const after = await scene();
  expect(after.revision).toBe(before.revision);
  expect(after.objects).toEqual(before.objects);
});

test('drag into a grid, undo and reject another drop after locking the grid', async ({ page }) => {
  const { scene } = await open(page, true);
  const { area, grid, center } = await createGrid(page, scene);
  await note(page).click();
  await button(palette(page), 'Rond').click();
  await startDrag(page, 'Post-it Pistache', await center());
  await page.mouse.up();
  await expect(editor(page)).toBeFocused();
  await editor(page).press('Escape');
  expect((await scene()).objects.find(item => item.type === 'sticky')).toMatchObject({
    color: '#bde4ae', shape: 'ellipse', frameParentId: area.id, x: area.x + 20, y: area.y + 20,
  });
  await button(page, 'Annuler (Ctrl+Z)').click();
  await expect.poll(grid).toMatchObject({ gridArea: { noteIds: [] } });
  await lockGrid(page, grid);
  const before = await scene();
  await note(page).click();
  await startDrag(page, 'Post-it Abricot', await center());
  await page.mouse.up();
  await expect(page.getByText('Cette zone en grille est verrouillée.', { exact: true })).toBeVisible();
  await surface(page).press('n');
  await button(palette(page), 'Rond').click();
  const point = await center();
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 8, point.y + 5);
  await page.mouse.up();
  await expect(note(page)).toHaveAttribute('aria-expanded', 'true');
  await page.mouse.click(point.x + (area.x + 2 - view.x) * view.zoom, point.y);
  await expect(note(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(editor(page)).toHaveCount(0);
  expect((await scene()).revision).toBe(before.revision);
});

test('off-canvas release, Escape and a viewer leave the board unchanged', async ({ page, browser, baseURL }) => {
  const { id, scene } = await open(page);
  const reader = await browser.newPage({ baseURL });
  try {
    await grantByApi(page, id, await registerByApi(reader, 'Camille Lecture'), 'viewer');
    await reader.goto(`/?board=${id}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await expect(note(reader)).toHaveCount(0);
    await surface(reader).press('n');
    await expect(palette(reader)).toHaveCount(0);
    const before = await scene();
    await note(page).click();
    const point = { x: 450, y: 240 };
    await startDrag(page, 'Post-it Abricot', point);
    await page.mouse.move(80, 20);
    await page.mouse.up();
    await expect(editor(page)).toHaveCount(0);
    await expect(palette(page)).toBeVisible();
    await startDrag(page, 'Post-it Rose', point);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(palette(page)).toHaveCount(0);
    await expect(editor(page)).toHaveCount(0);
    await surface(page).press('n');
    await expect(button(palette(page), 'Post-it Jaune')).toBeFocused();
    // La première couleur arrête la flèche gauche : la grille ne boucle pas.
    await page.keyboard.press('ArrowLeft');
    await expect(button(palette(page), 'Post-it Jaune')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(button(palette(page), 'Post-it Abricot')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(surface(page)).toBeFocused();
    expect((await scene()).revision).toBe(before.revision);
  } finally { await reader.close(); }
});
