import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { startServer } from '../product/support.mjs';
import { grantByApi, registerByApi, openExport } from './support.mjs';

const button = (where, name) => where.getByRole('button', { name, exact: true });

test('a mind-map branch can be selected and styled without changing its nodes', async ({ browser }) => {
  const app = await startServer(':memory:', { mindMapBranchStyles: true });
  const ownerContext = await browser.newContext({ baseURL: app.url, viewport: { width: 1280, height: 760 }, reducedMotion: 'reduce' });
  const readerContext = await browser.newContext({ baseURL: app.url, viewport: { width: 1280, height: 760 }, reducedMotion: 'reduce' });
  try {
    const owner = await ownerContext.newPage();
    const reader = await readerContext.newPage();
    const [, email] = await Promise.all([registerByApi(owner, 'Carte propriétaire'), registerByApi(reader, 'Carte lectrice')]);
    const root = { id: randomUUID(), type: 'rect', mindMapParentId: null, x: -180, y: -28, w: 176, h: 56, text: 'Projet' };
    const child = { ...root, id: randomUUID(), mindMapParentId: root.id, x: 70, text: 'Piste', stroke: '#123456', fill: '#ffffff' };
    const imported = await owner.request.post('/api/boards/import', { data: { name: 'Liaisons', objects: [root, child] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await grantByApi(owner, board.id, email, 'viewer');
    expect((await owner.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await owner.addInitScript(() => {
      const native = window.requestAnimationFrame;
      let holding = false;
      const held = [];
      window.requestAnimationFrame = callback => native.call(window, time => {
        if (holding) held.push(() => callback(time));
        else callback(time);
      });
      window.holdBranchFrames = () => { holding = true; };
      window.releaseBranchFrames = () => {
        holding = false;
        window.requestAnimationFrame = native;
        held.splice(0).forEach(callback => callback());
      };
    });
    await Promise.all([owner, reader].map(page => page.goto(`/?board=${board.id}`)));
    await Promise.all([owner, reader].map(page => expect(page.locator('#connection-status')).toContainText('En direct')));
    await owner.bringToFront();
    const canvas = owner.getByTestId('board-canvas');
    const bounds = await canvas.boundingBox();
    const midpoint = (root.x + root.w + child.x) / 2;
    await owner.mouse.click(bounds.x + bounds.width / 2 + midpoint, bounds.y + bounds.height / 2);
    const toolbar = owner.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    const choose = async (control, choice) => {
      await button(toolbar, control).click();
      await toolbar.getByRole('menu', { name: control, exact: true }).getByRole('menuitemradio', { name: choice, exact: true }).click();
    };
    const shows = async (control, choice) => {
      await button(toolbar, control).click();
      const menu = toolbar.getByRole('menu', { name: control, exact: true });
      await expect(menu.getByRole('menuitemradio', { name: choice, exact: true })).toHaveAttribute('aria-checked', 'true');
      await owner.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    };
    await expect(button(toolbar, 'Style du trait')).toBeVisible();
    const read = async () => (await (await owner.request.get(`/api/boards/${board.id}`)).json()).objects;
    const readStyle = async () => (await read()).find(object => object.id === child.id).mindMapBranchStyle;
    await canvas.press('Delete');
    expect(await read()).toEqual([root, child]);
    // Sans réglage, la branche porte déjà sa couleur et sa flèche ; le premier choix les garde.
    let automatic;
    await owner.evaluate(() => window.holdBranchFrames());
    try {
      await choose('Style du trait', 'Tirets');
      await expect.poll(readStyle).toMatchObject({ linePattern: 'dashed', lineEndArrow: 'arrow' });
      automatic = (await readStyle()).stroke;
      expect(automatic).not.toBe('#334455');
      // A confirmed branch style must reach the controls before the next change,
      // even when a pending canvas paint is delayed.
      await shows('Style du trait', 'Tirets');
      for (const [name, value] of [['Sans flèche', 'none'], ['Flèche', 'arrow']]) {
        await choose('Arrivée du trait', name);
        await expect.poll(readStyle).toMatchObject({ linePattern: 'dashed', lineEndArrow: value });
        await shows('Arrivée du trait', name);
      }
    } finally { await owner.evaluate(() => window.releaseBranchFrames()); }
    await choose('Épaisseur du trait', '4 px');
    await expect.poll(readStyle).toMatchObject({ strokeWidth: 4 });
    const color = button(toolbar, 'Couleur de la liaison de carte mentale');
    await color.press('Enter');
    const palette = toolbar.getByRole('group', { name: 'Couleur de la liaison de carte mentale', exact: true });
    await button(palette, 'Couleur personnalisée').press('Enter');
    const hex = palette.getByRole('textbox', { name: 'Hexadécimal' });
    await hex.fill('#345');
    await hex.press('Enter');
    await expect.poll(readStyle).toMatchObject({ stroke: '#334455', strokeWidth: 4, linePattern: 'dashed', lineEndArrow: 'arrow' });
    const styled = await read();
    expect(styled).toEqual([root, { ...child, mindMapBranchStyle: await readStyle() }]);
    await reader.bringToFront();
    await expect(button(reader, 'Couleur de la liaison de carte mentale')).toHaveCount(0);
    await button(reader, 'Options du tableau').click();
    await openExport(reader, 'Exporter en SVG');
    const [download] = await Promise.all([reader.waitForEvent('download'), button(reader, 'Exporter en SVG').click()]);
    const svg = (await readFile(await download.path())).toString('utf8');
    expect(svg).toContain('#334455');
    await owner.bringToFront();
    await button(owner, 'Annuler (Ctrl+Z)').click();
    await expect.poll(readStyle).toMatchObject({ stroke: automatic });
    await button(owner, 'Rétablir (Ctrl+Maj+Z)').click();
    await expect.poll(readStyle).toMatchObject({ stroke: '#334455' });
    await button(toolbar, 'Réinitialiser la liaison').click();
    await expect.poll(readStyle).toBeUndefined();
    await button(owner, 'Annuler (Ctrl+Z)').click();
    await expect.poll(readStyle).toMatchObject({ stroke: '#334455' });
    await owner.reload();
    await expect(owner.locator('#connection-status')).toContainText('En direct');
    expect(await read()).toEqual(styled);
  } finally { await readerContext.close(); await ownerContext.close(); await app.close(); }
});

test('a narrow tactile branch keeps the color and style controls reachable', async ({ browser }) => {
  const app = await startServer(':memory:', { mindMapBranchStyles: true });
  const context = await browser.newContext({ baseURL: app.url, viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await registerByApi(page, 'Carte tactile');
    const root = { id: randomUUID(), type: 'rect', mindMapParentId: null, x: -180, y: -28, w: 176, h: 56 };
    const child = { ...root, id: randomUUID(), mindMapParentId: root.id, x: 70 };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Liaison tactile', objects: [root, child] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
    await page.goto(`/?board=${board.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const bounds = await page.getByTestId('board-canvas').boundingBox();
    await page.touchscreen.tap(bounds.x + bounds.width / 2 + (root.x + root.w + child.x) / 2, bounds.y + bounds.height / 2);
    const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    const color = button(toolbar, 'Couleur de la liaison de carte mentale');
    await expect(color).toBeVisible();
    const control = await color.boundingBox();
    expect(control.x).toBeGreaterThanOrEqual(0);
    expect(control.x + control.width).toBeLessThanOrEqual(390);
    await color.tap();
    const palette = toolbar.getByRole('group', { name: 'Couleur de la liaison de carte mentale', exact: true });
    await button(palette, 'Appliquer la couleur Menthe').tap();
    const style = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.find(object => object.id === child.id).mindMapBranchStyle;
    await expect.poll(async () => (await style())?.stroke).toBe('#bde9e1');
    // Les autres réglages de la liaison s’ouvrent au doigt, chacun entier dans l’écran.
    for (const [name, choice, field, value] of [['Style du trait', 'Tirets', 'linePattern', 'dashed'], ['Épaisseur du trait', '4 px', 'strokeWidth', 4],
      ['Arrivée du trait', 'Flèche', 'lineEndArrow', 'arrow']]) {
      const setting = button(toolbar, name);
      await setting.scrollIntoViewIfNeeded();
      await setting.tap();
      const choices = toolbar.getByRole('menu', { name, exact: true });
      const box = await choices.boundingBox();
      expect(box.x, name).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, name).toBeLessThanOrEqual(390);
      expect(box.y, name).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, name).toBeLessThanOrEqual(844);
      await choices.getByRole('menuitemradio', { name: choice, exact: true }).tap();
      await expect.poll(async () => (await style())?.[field], name).toBe(value);
    }
  } finally { await context.close(); await app.close(); }
});

const previousDist = process.env.CANEVIF_MIND_MAP_BRANCH_PREVIOUS_DIST;
test('the previous client can move and duplicate a map with a styled branch', async ({ browser }) => {
  test.skip(!previousDist, 'Set CANEVIF_MIND_MAP_BRANCH_PREVIOUS_DIST to the exact 8dcc2f9 client build.');
  const app = await startServer(':memory:', { staticDir: previousDist, mindMapBranchStyles: true });
  const context = await browser.newContext({ baseURL: app.url, viewport: { width: 1280, height: 760 }, reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await registerByApi(page, 'Ancien client');
    const root = { id: randomUUID(), type: 'rect', mindMapParentId: null, x: -180, y: -28, w: 176, h: 56, text: 'Projet' };
    const style = { stroke: '#334455', strokeWidth: 4, linePattern: 'dashed', lineStartArrow: 'none', lineEndArrow: 'arrow' };
    const child = { ...root, id: randomUUID(), mindMapParentId: root.id, x: 70, text: 'Piste', mindMapBranchStyle: style };
    const imported = await page.request.post('/api/boards/import', { data: { name: 'Carte mixte', objects: [root, child] } });
    expect(imported.status()).toBe(201);
    const { board } = await imported.json();
    await page.goto(`/?board=${board.id}#object=${child.id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const canvas = page.getByTestId('board-canvas');
    const read = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
    await expect(button(page, 'Couleur de la liaison de carte mentale')).toHaveCount(0);
    await canvas.press('ArrowRight');
    await expect.poll(async () => (await read()).find(object => object.id === child.id).x).not.toBe(child.x);
    await canvas.press('ControlOrMeta+a');
    await canvas.press('ControlOrMeta+d');
    await expect.poll(async () => (await read()).length).toBe(4);
    const saved = await read();
    expect(saved.find(object => object.id === child.id).mindMapBranchStyle).toEqual(style);
    const duplicates = saved.filter(object => object.id !== root.id && object.id !== child.id);
    expect(duplicates.find(object => object.text === 'Piste').mindMapParentId).toBe(duplicates.find(object => object.text === 'Projet').id);
    expect(duplicates.every(object => object.mindMapBranchStyle === undefined)).toBe(true);
  } finally { await context.close(); await app.close(); }
});
