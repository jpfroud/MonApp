import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import {
  grantByApi, makeBoard, openBoardSearch, openCommandPalette, register,
  registerByApi, registerByApi as registerFresh, selectFromSearch, share, openExport, showObjectProperties, withoutGuides } from './support.mjs';

test.beforeEach(({ page }) => withoutGuides(page));

test('keyboard-built mind-map branches stay attached when a node moves and through export', async ({ page, browser, baseURL }, testInfo) => {
  const readerContext = await browser.newContext({ baseURL });
  try {
    await page.setViewportSize({ width: 1280, height: 760 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const reader = await readerContext.newPage();
    const email = await register(reader, 'Raphaël Besson');
    await register(page, 'Nora Diallo');
    const boardId = await makeBoard(page, 'Carte des pistes');
    await share(page, email, 'viewer');
    await reader.goto(`/?board=${boardId}`);
    await expect(reader.locator('#connection-status')).toContainText('En direct');

    async function searchCommand(view) {
      await openCommandPalette(view);
      await view.getByRole('searchbox', { name: 'Rechercher une action' }).fill('carte mentale');
      return view.getByRole('button', { name: 'Créer une carte mentale', exact: true });
    }

    await expect(await searchCommand(reader)).toHaveCount(0);
    await reader.getByRole('dialog', { name: 'Actions' }).getByRole('button', { name: 'Fermer', exact: true }).click();
    await (await searchCommand(page)).click();
    const field = page.getByTestId('canvas-text-editor');
    await expect(field).toBeFocused();
    await field.fill('Stratégie');
    await field.press('Tab');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
    await field.fill('Retours équipe');
    await field.press('End');
    await field.press('Shift+Enter');
    await page.keyboard.insertText('Besoins');
    const childText = 'Retours équipe\nBesoins';
    await expect(field).toHaveValue(childText);
    await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })
      .getByRole('button', { name: 'Format du texte', exact: true })).toBeVisible();
    await field.press('Enter');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
    await field.press('Escape');

    const boardPath = `/api/boards/${boardId}`;
    const persisted = async () => {
      const response = await page.request.get(boardPath);
      expect(response.ok()).toBeTruthy();
      return (await response.json()).objects;
    };
    await expect.poll(async () => (await persisted()).length).toBe(3);
    const objects = await persisted();
    expect(objects.map(object => object.type)).toEqual(['rect', 'rect', 'rect']);
    const root = objects.find(object => object.text === 'Stratégie');
    const child = objects.find(object => object.text === childText);
    const sibling = objects.find(object => object.id !== root.id && object.id !== child.id);
    expect(root.mindMapParentId).toBeNull();
    expect(child.mindMapParentId).toBe(root.id);
    expect(sibling.mindMapParentId).toBe(root.id);
    await openBoardSearch(reader);
    await expect(reader.locator('.outline-list').getByRole('button', { name: /Retours équipe Besoins/ })).toBeVisible();

    await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
    await expect.poll(async () => (await persisted()).map(object => object.id)).toEqual([root.id, child.id]);
    await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
    await expect.poll(async () => (await persisted()).length).toBe(3);

    // « 100 % » garde le centre de la vue : la carte s’y place d’abord.
    await page.getByRole('button', { name: 'Tout afficher (0)', exact: true }).click();
    await page.getByRole('button', { name: /^Niveau de zoom/ }).click();
    await page.getByRole('menuitemradio', { name: '100 % · Taille réelle', exact: true }).click();
    await expect(page.locator('.zoom-percent')).toHaveText('100%');
    const bounds = await page.getByTestId('board-canvas').boundingBox();
    expect(bounds).toBeTruthy();
    const x = boardToScreen('x', 'w', bounds.x, bounds.width, objects, child);
    const y = boardToScreen('y', 'h', bounds.y, bounds.height, objects, child);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 45, y + 30, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await persisted()).find(object => object.id === child.id)).toMatchObject({ x: child.x + 45, y: child.y + 30, mindMapParentId: root.id });

    async function svgFrom(view, filename) {
      await view.getByRole('button', { name: 'Options du tableau', exact: true }).click();
      await openExport(view, 'Exporter en SVG');
      const [download] = await Promise.all([
        view.waitForEvent('download'), view.getByRole('button', { name: 'Exporter en SVG', exact: true }).click(),
      ]);
      const destination = testInfo.outputPath(filename);
      await download.saveAs(destination);
      return readFile(destination, 'utf8');
    }

    const branches = svg => [...svg.matchAll(/<path d="([^"]+)" fill="none" stroke="#[\da-f]{6}" stroke-width="2\.5"/g)].map(match => match[1]);
    const ownerBranches = branches(await svgFrom(page, 'carte-editeur.svg'));
    expect(ownerBranches).toHaveLength(2);
    // La courbe quitte le parent par le milieu du côté tourné vers l’enfant et arrive au milieu du côté d’en face.
    const from = { x: root.x + root.w, y: root.y + root.h / 2 };
    const to = { x: child.x + 45, y: child.y + 30 + child.h / 2 };
    const middle = (from.x + to.x) / 2;
    const expected = [from.x, from.y, middle, from.y, middle, to.y, to.x, to.y];
    const reaches = path => {
      const curve = path.match(/^M (\S+) (\S+) C (\S+) (\S+),? (\S+) (\S+),? (\S+) (\S+)/)?.slice(1).map(Number.parseFloat);
      return Boolean(curve?.every((value, index) => Math.abs(value - expected[index]) < .1));
    };
    expect(ownerBranches.filter(reaches)).toHaveLength(1);
    await selectFromSearch(reader, /Retours équipe Besoins/, { properties: true });
    await expect(reader.getByLabel('Position horizontale', { exact: true })).toHaveValue(String(Math.round((child.x + 45) * 10) / 10));
    expect(branches(await svgFrom(reader, 'carte-lecteur.svg'))).toEqual(ownerBranches);
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    expect(branches(await svgFrom(page, 'carte-rechargee.svg'))).toEqual(ownerBranches);
  } finally { await readerContext.close(); }
});

function boardToScreen(axis, dimension, screenStart, screenLength, objects, target) {
  const start = Math.min(...objects.map(object => object[axis]));
  const end = Math.max(...objects.map(object => object[axis] + object[dimension]));
  return screenStart + screenLength / 2 + target[axis] + target[dimension] / 2 - (start + end) / 2;
}

test('mind-map nodes expose independent fill, contour and text sizes without altering their branches', async ({ page, browser, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerFresh(page, 'Membre carte stylée');
  const root = { id: randomUUID(), type: 'rect', mindMapParentId: null, shape: 'rounded-rectangle', text: 'Projet central',
    x: -180, y: -70, w: 176, h: 56, fill: '#dff8f5', stroke: '#438b87', strokeWidth: 1.5 };
  const child = { ...root, id: randomUUID(), mindMapParentId: root.id, text: 'Piste enfant', x: 70, fill: '#ffffff', fontSize: 22 };
  const locked = { ...child, id: randomUUID(), text: 'Piste verrouillée', y: 80, locked: true };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Carte mentale personnalisée', objects: [root, child, locked] } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const boardPath = `/api/boards/${id}`;
  const read = async () => (await (await page.request.get(boardPath)).json()).objects;
  const button = (where, name) => where.getByRole('button', { name, exact: true });
  const toolbar = view => view.getByRole('group', { name: /^(?:Mise en forme|Commandes) de la sélection$/u });
  const properties = view => view.getByRole('complementary', { name: 'Propriétés', exact: true });
  async function select(view, object) {
    await view.getByTestId('board-canvas').press('Control+f');
    await view.getByRole('searchbox', { name: 'Rechercher un objet', exact: true }).fill(object.text);
    await view.getByRole('complementary', { name: 'Rechercher', exact: true }).getByRole('button', { name: new RegExp(`^${object.text}`) }).click();
    await showObjectProperties(view);
    await expect(properties(view).getByRole('textbox', { name: 'Texte' })).toHaveValue(object.text);
  }
  // Le nœud suit la taille de son texte et écarte ses enfants : places et tailles se comparent à part.
  const look = objects => objects.map(({ x, y, w, h, ...object }) => object.locked ? { ...object, x, y, w, h } : object);
  const places = objects => objects.map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));
  async function change(patch, before) {
    const expected = before.map(object => object.id === root.id ? { ...object, ...patch } : object);
    await expect.poll(async () => look(await read())).toEqual(look(expected));
    return expected;
  }
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1280, height: 760 }, reducedMotion: 'reduce' });
  try {
    const reader = await readerContext.newPage();
    const email = await registerFresh(reader, 'Lectrice carte stylée');
    await grantByApi(page, id, email, 'viewer');
    await Promise.all([page, reader].map(view => view.goto(`/?board=${id}`)));
    await Promise.all([page, reader].map(view => expect(view.locator('#connection-status')).toContainText('En direct')));
    await select(page, root);
    const rootBefore = await read();
    let expected = rootBefore;
    const fill = button(toolbar(page), 'Couleur de remplissage');
    const contour = button(toolbar(page), 'Couleur du contour');
    await fill.press('Enter');
    const fillPanel = toolbar(page).getByRole('group', { name: 'Couleur de remplissage', exact: true });
    await button(fillPanel, 'Appliquer la couleur Glacier').click();
    await expect(fill).toBeFocused();
    expected = await change({ fill: '#b7e5f4' }, expected);
    await contour.press('Enter');
    const outlinePanel = toolbar(page).getByRole('group', { name: 'Couleur du contour', exact: true });
    await button(outlinePanel, 'Couleur personnalisée').click();
    const hex = outlinePanel.getByRole('textbox', { name: 'Hexadécimal' });
    await expect(hex).toBeFocused();
    await hex.fill('#234567');
    await hex.press('Enter');
    await expect(contour).toBeFocused();
    expected = await change({ stroke: '#234567' }, expected);
    const size = toolbar(page).getByRole('spinbutton', { name: 'Taille du texte du nœud' });
    await expect(size).toHaveValue('17');
    await button(toolbar(page), 'Augmenter la taille du texte').click();
    expected = await change({ fontSize: 24 }, expected);
    await button(toolbar(page), 'Réduire la taille du texte').click();
    expected = await change({ fontSize: 16 }, expected);
    await size.fill('31');
    await size.press('Enter');
    expected = await change({ fontSize: 31 }, expected);
    await button(toolbar(page), 'Gras').click();
    expected = await change({ fontWeight: 'bold' }, expected);
    await expect(button(toolbar(page), 'Format du texte')).toBeVisible();
    await expect(button(toolbar(page), 'Épaisseur du contour')).toBeVisible();

    // Undo and redo each edit, including the original implicit font size as its effective 17 units.
    const original = rootBefore.map(object => object.id === root.id ? { ...object, fontSize: 17, fontWeight: 'normal' } : object);
    for (const patch of [{ fontWeight: 'normal' }, { fontSize: 16 }, { fontSize: 24 }, { fontSize: 17 }, { stroke: root.stroke }, { fill: root.fill }]) {
      await button(page, 'Annuler (Ctrl+Z)').click();
      expected = await change(patch, expected);
    }
    expect(expected).toEqual(original);
    await expect.poll(async () => places(await read())).toEqual(places(original));
    for (const patch of [{ fill: '#b7e5f4' }, { stroke: '#234567' }, { fontSize: 24 }, { fontSize: 16 }, { fontSize: 31 }, { fontWeight: 'bold' }]) {
      await button(page, 'Rétablir (Ctrl+Maj+Z)').click();
      expected = await change(patch, expected);
    }
    await select(reader, root);
    await expect(properties(reader).getByRole('button', { name: 'Couleur', exact: true })).toBeDisabled();
    await expect(button(toolbar(reader), 'Couleur du contour')).toHaveCount(0);
    await expect(toolbar(reader).getByRole('spinbutton', { name: 'Taille du texte du nœud' })).toHaveCount(0);
    await expect(button(reader, 'Replier la branche')).toBeVisible();
    await grantByApi(page, id, email, 'editor');
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await select(reader, root);
    await button(toolbar(reader), 'Couleur du contour').press('Enter');
    const sharedPanel = toolbar(reader).getByRole('group', { name: 'Couleur du contour', exact: true });
    await button(sharedPanel, 'Couleur personnalisée').click();
    await sharedPanel.getByRole('textbox', { name: 'Hexadécimal' }).fill('#341122');
    await grantByApi(page, id, email, 'viewer');
    await expect(sharedPanel).toHaveCount(0);
    await expect(button(toolbar(reader), 'Couleur du contour')).toHaveCount(0);
    expect(look(await read())).toEqual(look(expected));
    await select(page, locked);
    await expect(fill).toHaveCount(0);
    await expect(contour).toHaveCount(0);
    await expect(size).toHaveCount(0);
    await select(page, child);
    await expect(size).toHaveValue('22');
    await page.reload();
    await expect(page.locator('#connection-status')).toContainText('En direct');
    await select(page, root);
    await expect(size).toHaveValue('31');
    expect(look(await read())).toEqual(look(expected));
  } finally { await readerContext.close(); }
});

test.describe('mind-map node formatting on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('the complete palette and direct font size remain reachable by touch', async ({ page }) => {
    await registerFresh(page, 'Carte mentale tactile');
    const node = { id: randomUUID(), type: 'rect', mindMapParentId: null, shape: 'rounded-rectangle', text: 'Idée principale',
      x: -88, y: -28, w: 176, h: 56, fill: '#dff8f5', stroke: '#438b87', strokeWidth: 1.5 };
    const response = await page.request.post('/api/boards/import', { data: { name: 'Carte tactile', objects: [node] } });
    expect(response.status()).toBe(201);
    const { board: { id } } = await response.json();
    expect((await page.request.put(`/api/boards/${id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).ok()).toBe(true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`/?board=${id}`);
    await expect(page.locator('#connection-status')).toContainText('En direct');
    const closePanel = page.getByRole('button', { name: 'Fermer le volet', exact: true });
    if (await closePanel.isVisible()) await closePanel.click();
    const canvas = page.getByTestId('board-canvas');
    const box = await canvas.boundingBox();
    await canvas.tap({ position: { x: box.width / 2, y: box.height / 2 } });
    const toolbar = page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
    const button = (where, name) => where.getByRole('button', { name, exact: true });
    const contour = button(toolbar, 'Couleur du contour');
    await contour.tap();
    const palette = toolbar.getByRole('group', { name: 'Couleur du contour', exact: true });
    await button(palette, 'Appliquer la couleur Iris').tap();
    const getNode = async () => (await (await page.request.get(`/api/boards/${id}`)).json()).objects[0];
    await expect.poll(getNode).toEqual({ ...node, stroke: '#b7c2ef' });
    await button(toolbar, 'Réduire la taille du texte').tap();
    await expect.poll(getNode).toEqual({ ...node, stroke: '#b7c2ef', fontSize: 16 });
    const bounds = await toolbar.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(-1);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(391);
  });
});

test('readers fold branches locally and reveal the updated descendant through its comment', async ({ page, browser, baseURL }, testInfo) => {
  const readerContext = await browser.newContext({ baseURL, viewport: { width: 1280, height: 760 }, reducedMotion: 'reduce' });
  try {
    await page.setViewportSize({ width: 1280, height: 760 });
    const reader = await readerContext.newPage();
    const [email] = await Promise.all([registerByApi(reader, 'Lou Renard'), registerByApi(page, 'Sam Dumas')]);
    const node = (text, x, y, parent = null) => ({
      id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', x, y, w: 170, h: 56, text,
      mindMapParentId: parent?.id ?? null,
    });
    const root = node('Carte quotidienne', 50, 180);
    const branch = node('Questions', 280, 100, root);
    const child = node('Hypothèses', 510, 100, branch);
    const leaf = node('Exemple chiffré', 740, 100, child);
    const sibling = node('Décisions', 280, 260, root);
    const otherLeaf = node('Suivi distinct', 510, 260, sibling);
    const line = { id: randomUUID(), type: 'connector', x: 280, y: 100, w: 460, h: 160,
      fromId: sibling.id, toId: leaf.id, text: 'Lien vers le détail' };
    const imported = await page.request.post('/api/boards/import', {
      data: { name: 'Carte à replier', objects: [root, branch, child, leaf, sibling, otherLeaf, line] },
    });
    expect(imported.status()).toBe(201);
    const { board: { id: boardId } } = await imported.json();
    await grantByApi(page, boardId, email, 'viewer');
    const boardPath = '/api/boards/' + boardId;
    const commentText = 'Relire la valeur du détail';
    const posted = await page.request.post(boardPath + '/comments', { data: { text: commentText, objectId: leaf.id } });
    expect(posted.status()).toBe(201);
    const comment = (await posted.json()).comment;
    expect(comment?.id).toBeTruthy();
    await Promise.all([page.goto('/?board=' + boardId), reader.goto('/?board=' + boardId)]);
    await Promise.all([page, reader].map(view => expect(view.locator('#connection-status')).toContainText('En direct')));

    const button = (view, name) => view.getByRole('button', { name, exact: true });
    const outline = view => view.getByRole('complementary', { name: 'Rechercher', exact: true });
    const row = (view, label) => outline(view).getByRole('button', { name: label });
    const horizontal = view => view.getByRole('spinbutton', { name: 'Position horizontale', exact: true });
    const snapshot = async () => {
      const response = await page.request.get(boardPath);
      expect(response.ok()).toBeTruthy();
      const { revision, objects } = await response.json();
      return { revision, objects };
    };
    async function select(view, label) {
      await openBoardSearch(view);
      await row(view, label).click();
      await showObjectProperties(view);
      await expect(horizontal(view)).toBeVisible();
    }
    async function exportSvg(filename) {
      await button(reader, 'Options du tableau').click();
      await openExport(reader, 'Exporter en SVG');
      const [download] = await Promise.all([reader.waitForEvent('download'), button(reader, 'Exporter en SVG').click()]);
      const output = testInfo.outputPath(filename);
      await download.saveAs(output);
      return readFile(output, 'utf8');
    }

    const before = await snapshot();
    const svgBefore = await exportSvg('carte-depliee.svg');
    await select(reader, /Décisions/);
    await button(reader, 'Replier la branche').click();
    await select(reader, /Hypothèses/);
    await button(reader, 'Replier la branche').click();
    await select(reader, /Questions/);
    const foldBranch = button(reader, 'Replier la branche');
    await expect(foldBranch).toHaveAttribute('aria-expanded', 'true');
    await foldBranch.focus();
    await foldBranch.press('Space');
    const expandBranch = button(reader, 'Déplier la branche (2 nœuds masqués)');
    await expect(expandBranch).toHaveAttribute('aria-expanded', 'false');
    await expect(expandBranch).toBeFocused();
    expect(await snapshot()).toEqual(before);
    expect(await exportSvg('carte-repliee.svg')).toBe(svgBefore);

    await expandBranch.press('Enter');
    await select(reader, /Hypothèses/);
    await expect(button(reader, 'Déplier la branche (1 nœud masqué)')).toBeVisible();
    await select(reader, /Questions/);
    await button(reader, 'Replier la branche').click();
    await openBoardSearch(reader);
    await expect(row(reader, /Questions/)).toBeVisible();
    await expect(row(reader, /Décisions/)).toBeVisible();
    await expect(row(reader, /Hypothèses|Exemple chiffré|Suivi distinct|Lien vers le détail/)).toHaveCount(0);
    await openBoardSearch(page);
    await expect(row(page, /Exemple chiffré/)).toBeVisible();
    await expect(row(page, /Suivi distinct/)).toBeVisible();
    await button(reader, 'Commentaires').click();
    await expect(reader.getByText(commentText, { exact: true })).toHaveCount(0);

    await select(page, /Exemple chiffré/);
    const nextX = leaf.x + 123;
    await horizontal(page).fill(String(nextX));
    await horizontal(page).press('Tab');
    await expect.poll(async () => (await snapshot()).objects.find(object => object.id === leaf.id)?.x).toBe(nextX);

    await reader.evaluate(id => { window.location.hash = new URLSearchParams({ comment: id }).toString(); }, comment.id);
    await expect(reader.getByText(commentText, { exact: true })).toBeVisible();
    await openBoardSearch(reader);
    await expect(row(reader, /Hypothèses/)).toBeVisible();
    await expect(row(reader, /Exemple chiffré/)).toBeVisible();
    await expect(row(reader, /Lien vers le détail/)).toBeVisible();
    await expect(row(reader, /Suivi distinct/)).toHaveCount(0);
    await row(reader, /Exemple chiffré/).click();
    await showObjectProperties(reader);
    await expect(horizontal(reader)).toHaveValue(String(nextX));
    await expect(button(reader, 'Replier la branche')).toHaveCount(0);
    await reader.reload();
    await expect(reader.locator('#connection-status')).toContainText('En direct');
    await openBoardSearch(reader);
    await expect(row(reader, /Exemple chiffré/)).toBeVisible();
    // Le repli de cette personne se retrouve au chargement suivant.
    await expect(row(reader, /Suivi distinct/)).toHaveCount(0);
  } finally { await readerContext.close(); }
});

test('keyboard movement translates a frame and a locally hidden mind-map descendant together', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await registerByApi(page, 'Jules Lenoir');
  const frame = { id: randomUUID(), type: 'frame', text: 'Zone à déplacer', x: 40, y: 80, w: 600, h: 320 };
  const branch = { id: randomUUID(), type: 'rect', text: 'Branche de la zone', x: 100, y: 160, w: 170, h: 56,
    mindMapParentId: null, frameParentId: frame.id };
  const leaf = { ...branch, id: randomUUID(), text: 'Détail de la zone', x: 340, mindMapParentId: branch.id };
  const imported = await page.request.post('/api/boards/import', {
    data: { name: 'Déplacement et repli', objects: [frame, branch, leaf] },
  });
  expect(imported.status()).toBe(201);
  const { board: { id: boardId } } = await imported.json();
  await page.goto('/?board=' + boardId);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const outline = page.getByRole('complementary', { name: 'Rechercher', exact: true });
  const button = name => page.getByRole('button', { name, exact: true });
  await selectFromSearch(page, /Branche de la zone/, { properties: true });
  await button('Replier la branche').press('Enter');
  await openBoardSearch(page);
  await expect(outline.getByRole('button', { name: /Détail de la zone/ })).toHaveCount(0);
  await outline.getByRole('button', { name: /Zone à déplacer/ }).click();
  await page.getByTestId('board-canvas').press('Shift+ArrowRight');
  await expect.poll(async () => {
    const response = await page.request.get('/api/boards/' + boardId);
    expect(response.ok()).toBeTruthy();
    const { objects } = await response.json();
    return [frame, branch, leaf].map(source => objects.find(object => object.id === source.id)?.x);
  }).toEqual([frame.x + 10, branch.x + 10, leaf.x + 10]);
  await openBoardSearch(page);
  await expect(outline.getByRole('button', { name: /Détail de la zone/ })).toHaveCount(0);
});

test('keyboard group movement preserves a partial selection and moves the folded member with the full group', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await registerByApi(page, 'Kim Laurent');
  const groupId = randomUUID();
  const branch = { id: randomUUID(), type: 'rect', text: 'Branche du groupe', x: 80, y: 120, w: 170, h: 56,
    mindMapParentId: null, groupId };
  const leaf = { ...branch, id: randomUUID(), text: 'Détail groupé', x: 350, mindMapParentId: branch.id };
  const other = { ...leaf, id: randomUUID(), text: 'Détail distinct', x: 590, groupId: randomUUID(), locked: true };
  const companion = { id: randomUUID(), type: 'rect', text: 'Autre élément du groupe', x: 80, y: 260, w: 170, h: 56, groupId };
  const guardedCompanion = { ...companion, id: randomUUID(), x: 550, text: 'Autre élément protégé', groupId: other.groupId };
  const objects = [branch, leaf, other, companion, guardedCompanion];
  const imported = await page.request.post('/api/boards/import', {
    data: { name: 'Déplacement du groupe replié', objects },
  });
  expect(imported.status()).toBe(201);
  const { board: { id: boardId } } = await imported.json();
  await page.goto('/?board=' + boardId);
  await expect(page.locator('#connection-status')).toContainText('En direct');

  const canvas = page.getByTestId('board-canvas');
  await canvas.press('Control+f');
  const search = page.getByRole('searchbox', { name: 'Rechercher un objet' });
  await expect(search).toBeFocused();
  await search.fill(branch.text);
  await search.press('Enter');
  await expect(page.getByRole('navigation', { name: 'Résultats de recherche', exact: true })).toContainText('Résultat 1 sur 1');
  await expect(search).toBeFocused();
  await (await showObjectProperties(page)).getByRole('heading', { name: 'Propriétés', exact: true }).focus();
  const fold = page.getByRole('button', { name: 'Replier la branche', exact: true });
  for (let count = 0; count < 18 && !await fold.evaluate(button => button === document.activeElement); count++) {
    await page.keyboard.press('Tab');
  }
  await expect(fold).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Déplier la branche (2 nœuds masqués)', exact: true })).toBeFocused();
  async function positions() {
    const result = await page.request.get('/api/boards/' + boardId);
    expect(result.ok()).toBeTruthy();
    const snapshot = await result.json();
    return objects.map(object => snapshot.objects.find(current => current.id === object.id)?.x);
  }

  await canvas.press('Shift+ArrowRight');
  // Le nœud emporte son descendant replié ; celui qui est verrouillé reste, comme le reste du groupe.
  const partialMove = [branch.x + 10, leaf.x + 10, other.x, companion.x, guardedCompanion.x];
  await expect.poll(positions).toEqual(partialMove);
  await canvas.press('Control+a');
  const properties = page.getByRole('complementary', { name: 'Propriétés', exact: true });
  await expect(properties.getByText('2 objets', { exact: true })).toBeVisible();
  await canvas.press('Shift+ArrowRight');
  await expect.poll(positions).toEqual([branch.x + 20, leaf.x + 20, other.x, companion.x + 10, guardedCompanion.x]);
  await expect(page.locator('#connection-status')).toHaveText('En direct');
  await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
  await canvas.press('Control+z');
  await expect.poll(positions).toEqual(partialMove);
});

test('successive keyboard movements calculate from the immediately preceding local position', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 760 });
  await registerByApi(page, 'Clavier rapide');
  const object = { id: randomUUID(), type: 'rect', text: 'Étape à déplacer', x: -80, y: -40, w: 160, h: 80 };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Déplacements successifs', objects: [object] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const path = `/api/boards/${board.id}`;
  const read = async () => (await (await page.request.get(path)).json()).objects.find(item => item.id === object.id);
  const moves = [];
  await page.routeWebSocket(url => url.pathname === `${path}/live`, route => {
    const peer = route.connectToServer();
    route.onMessage(raw => {
      const message = JSON.parse(String(raw));
      if (message.type === 'op' && message.op?.objectId === object.id && Object.hasOwn(message.op.patch ?? {}, 'x')) moves.push(message.op.patch);
      peer.send(raw);
    });
  });
  await page.goto(`/?board=${board.id}#object=${object.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  await expect(page.getByRole('complementary', { name: 'Propriétés', exact: true })).toHaveCount(0);
  await expect((await showObjectProperties(page)).getByRole('textbox', { name: 'Texte', exact: true })).toHaveValue(object.text);
  const canvas = page.getByTestId('board-canvas');
  const handled = await canvas.evaluate(surface => {
    surface.focus();
    return ['ArrowRight', 'ArrowRight', 'ArrowDown'].map(key => !surface.dispatchEvent(new KeyboardEvent('keydown', {
      key, shiftKey: true, bubbles: true, cancelable: true,
    })));
  });
  expect(handled).toEqual([true, true, true]);
  await expect.poll(async () => { const { x, y } = await read(); return { x, y }; }).toEqual({ x: object.x + 20, y: object.y + 10 });
  expect(moves).toEqual([{ x: object.x + 10, y: object.y }, { x: object.x + 20, y: object.y }, { x: object.x + 20, y: object.y + 10 }]);
  await expect(page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true })).toBeEnabled();
  await canvas.press('Control+z');
  await expect.poll(async () => { const { x, y } = await read(); return { x, y }; }).toEqual({ x: object.x + 20, y: object.y });
});
