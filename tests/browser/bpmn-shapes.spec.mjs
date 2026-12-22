import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { armTool, contextCommand, createBoardByApi, expectBoardFocused, grantByApi, openAtStartView, openBoardSearch, registerByApi, showBoardOptionsGroup, showObjectProperties } from './support.mjs';

const button = (view, name) => view.getByRole('button', { name, exact: true });
const properties = view => view.getByRole('complementary', { name: 'Propriétés', exact: true });
const outline = view => view.getByRole('complementary', { name: 'Rechercher', exact: true });
const position = view => properties(view).getByRole('spinbutton', { name: 'Position horizontale', exact: true });
const symbolLabel = 'Événement intermédiaire';
const stepLabel = 'Revu & signé';

async function draw(page, bounds, start, end) {
  await page.mouse.move(bounds.x + start.x, bounds.y + start.y);
  await page.mouse.down();
  await page.mouse.move(bounds.x + end.x, bounds.y + end.y, { steps: 8 });
  await page.mouse.up();
}

async function showOutline(view) {
  if (await outline(view).isVisible()) return;
  await openBoardSearch(view);
  await expect(outline(view)).toBeVisible();
}

async function downloadSvg(view) {
  await button(view, 'Options du tableau').click();
  await showBoardOptionsGroup(view, 'Exporter');
  const [download] = await Promise.all([view.waitForEvent('download'), button(view, 'Exporter en SVG').click()]);
  expect(download.suggestedFilename()).toMatch(/\.svg$/u);
  const xml = await readFile(await download.path(), 'utf8');
  return view.evaluate(({ xml, stepLabel }) => {
    const svg = new DOMParser().parseFromString(xml, 'image/svg+xml');
    const number = (node, attribute) => Number(node.getAttribute(attribute));
    const rings = [...svg.querySelectorAll('ellipse')].map(ring => ({
      x: number(ring, 'cx'), y: number(ring, 'cy'), rx: number(ring, 'rx'), ry: number(ring, 'ry'), fill: ring.getAttribute('fill'),
    })).sort((a, b) => b.rx - a.rx);
    const text = [...svg.querySelectorAll('text')].find(node => node.textContent === stepLabel);
    const span = text?.querySelector('tspan');
    const clipId = /^url\(#([\w-]+)\)$/u.exec(text?.getAttribute('clip-path') ?? '')?.[1];
    const clip = clipId && svg.getElementById(clipId)?.querySelector('rect');
    const paths = [...svg.querySelectorAll('path[stroke]')];
    const [, x1, y1, x2, y2] = /^M ([\d.-]+) ([\d.-]+) L ([\d.-]+) ([\d.-]+)/u.exec(paths[0]?.getAttribute('d') ?? '') ?? [];
    return {
      root: svg.documentElement.localName,
      rings,
      text: span && clip ? { content: text.textContent, alignment: text.getAttribute('text-anchor'),
        x: number(span, 'x'), y: number(span, 'y'), clipY: number(clip, 'y'), clipHeight: number(clip, 'height') } : null,
      pathCount: paths.length,
      connector: x1 === undefined ? null : { start: { x: Number(x1), y: Number(y1) }, end: { x: Number(x2), y: Number(y2) } },
    };
  }, { xml, stepLabel });
}

function expectSymbolInSvg(svg, object) {
  expect(svg.root).toBe('svg');
  expect(svg.rings).toHaveLength(2);
  const [outer, inner] = svg.rings;
  expect(outer.x).toBeCloseTo(object.x + object.w / 2, 3);
  expect(outer.rx).toBeCloseTo(outer.ry, 3);
  expect(inner).toMatchObject({ x: outer.x, y: outer.y, fill: 'none' });
  expect(inner.rx).toBeGreaterThan(0);
  expect(inner.rx).toBeLessThan(outer.rx);
  expect(svg.text).toMatchObject({ content: stepLabel, alignment: 'middle' });
  expect(svg.text.x).toBeCloseTo(outer.x, 3);
  expect(svg.text.clipY).toBeGreaterThan(outer.y + outer.ry);
  expect(svg.text.y).toBeGreaterThan(svg.text.clipY);
  expect(svg.text.y).toBeLessThan(svg.text.clipY + svg.text.clipHeight);
  expect(svg.pathCount).toBe(1);
  expect(svg.connector).not.toBeNull();
  const { start } = svg.connector;
  expect(Math.hypot((start.x - outer.x) / outer.rx, (start.y - outer.y) / outer.ry)).toBeCloseTo(1, 3);
}

test('a BPMN symbol keeps its label and outlined connection on the board and in the SVG', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  try {
    const reader = await context.newPage();
    const [, email] = await Promise.all([registerByApi(page, 'Maëlle'), registerByApi(reader, 'Sacha')]);
    const id = await createBoardByApi(page, 'Processus de validation');
    await grantByApi(page, id, email, 'viewer');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await Promise.all([page, reader].map(async view => {
      await view.goto(`/?board=${id}`);
      await expect(view.locator('#connection-status')).toContainText('En direct');
    }));
    const canvas = page.getByTestId('board-canvas');
    const snapshot = async view => {
      const response = await view.request.get(`/api/boards/${id}`);
      expect(response.ok()).toBeTruthy();
      return response.json();
    };
    await showOutline(page);
    await showOutline(reader);
    await button(page, 'Formes et connecteurs').click();
    const picker = page.getByRole('group', { name: 'Formes et connecteurs', exact: true });
    await picker.locator('summary').getByText('Processus BPMN', { exact: true }).click();
    const symbols = picker.getByRole('group', { name: 'Processus BPMN', exact: true });
    await expect(symbols.getByRole('button')).toHaveCount(8);
    const bounds = await canvas.boundingBox();
    expect(bounds).toBeTruthy();
    const x = Math.round(bounds.width / 2);
    const y = Math.round(bounds.height / 2);
    await button(symbols, symbolLabel).scrollIntoViewIfNeeded();
    const source = await button(symbols, symbolLabel).boundingBox();
    await draw(page, { x: 0, y: 0 }, { x: source.x + source.width / 2, y: source.y + source.height / 2 },
      { x: bounds.x + x - 150, y: bounds.y + y - 55 });
    await expect(picker).toHaveCount(0);
    await expect.poll(async () => (await snapshot(page)).revision).toBe(1);
    const [symbol] = (await snapshot(page)).objects;
    expect(symbol).toMatchObject({ type: 'rect', shape: 'bpmn-intermediate', w: 88, h: 88 });
    await expectBoardFocused(page);
    await expect(page.getByTestId('canvas-text-editor')).toHaveCount(0);
    await expect(outline(reader).getByRole('button', { name: /^Événement intermédiaire/u })).toBeVisible();

    await armTool(page, 'r');
    await draw(page, bounds, { x: x + 65, y: y - 65 }, { x: x + 205, y: y + 35 });
    await expect.poll(async () => (await snapshot(page)).revision).toBe(2);
    const target = (await snapshot(page)).objects.find(object => object.id !== symbol.id);
    expect(target).toMatchObject({ type: 'rect', shape: 'rounded-rectangle' });
    await armTool(page, 'l');
    await draw(page, bounds, { x: x - 150, y: y - 73 }, { x: x + 135, y: y - 15 });
    await expect.poll(async () => (await snapshot(page)).revision).toBe(3);
    const connector = (await snapshot(page)).objects.find(object => object.type === 'connector');
    expect(connector).toMatchObject({ fromId: symbol.id, toId: target.id, lineAnchors: 'outline' });

    await showOutline(page);
    await outline(page).getByRole('button', { name: /^Événement intermédiaire/u }).click();
    const field = (await showObjectProperties(page)).getByRole('textbox', { name: 'Texte', exact: true });
    await field.fill(stepLabel);
    await field.blur();
    await expect.poll(async () => (await snapshot(reader)).objects.find(object => object.id === symbol.id)).toMatchObject({
      id: symbol.id, shape: 'bpmn-intermediate', text: stepLabel,
    });
    await expect(button(reader, 'Sélection (V)')).toBeVisible();
    await expect(button(reader, 'Formes et connecteurs')).toHaveCount(0);
    await outline(reader).getByRole('button', { name: /^Revu & signé/u }).click();
    const viewerText = (await showObjectProperties(reader)).getByRole('textbox', { name: 'Texte', exact: true });
    await expect(viewerText).toHaveValue(stepLabel);
    await expect(viewerText).not.toBeEditable();
    await expect(position(reader)).toBeDisabled();
    const before = await downloadSvg(reader);
    expectSymbolInSvg(before, symbol);

    const nextX = Math.round(symbol.x) - 80;
    await position(page).fill(String(nextX));
    await position(page).blur();
    await expect(position(reader)).toHaveValue(String(nextX));
    const after = await downloadSvg(reader);
    expectSymbolInSvg(after, { ...symbol, x: nextX });
    expect(after.connector.start.x).toBeLessThan(before.connector.start.x - 60);
    const final = await snapshot(reader);
    expect(final.revision).toBe(5);
    expect(final.objects).toHaveLength(3);
    expect(final.objects.find(object => object.id === connector.id)).toMatchObject({ fromId: symbol.id, toId: target.id, lineAnchors: 'outline' });
  } finally {
    await context.close();
  }
});

/** Retient où chaque ligne de texte est réellement peinte, en pixels depuis le coin de son canevas. */
const watchLines = page => page.addInitScript(() => {
  window.__lines = {};
  const { fillText } = CanvasRenderingContext2D.prototype;
  CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
    const surface = this.canvas.dataset?.testid;
    if (surface) {
      const { a, d, e, f } = this.getTransform();
      const ratio = window.devicePixelRatio;
      const { width, actualBoundingBoxAscent: above, actualBoundingBoxDescent: below } = this.measureText(text);
      const start = this.textAlign === 'center' ? x - width / 2 : this.textAlign === 'right' ? x - width : x;
      (window.__lines[surface] ??= {})[text] = { left: (a * start + e) / ratio, right: (a * (start + width) + e) / ratio,
        top: (d * (y - above) + f) / ratio, bottom: (d * (y + below) + f) / ratio };
    }
    return fillText.call(this, text, x, y, ...rest);
  };
});

test('un libellé de plusieurs lignes sous un symbole se clique, se cadre, s’agrandit et s’exporte en entier', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await watchLines(page);
  await registerByApi(page, 'Noé Procédure');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id };
  const label = 'Valider la commande avec le service juridique';
  const zone = { id: randomUUID(), type: 'frame', text: '', x: -300, y: -360, w: 600, h: 720 };
  const start = { id: randomUUID(), type: 'rect', shape: 'bpmn-start', text: 'Début', x: -44, y: -150, w: 88, h: 88, frameParentId: zone.id };
  const below = { id: randomUUID(), type: 'rect', text: '', x: -60, y: -20, w: 120, h: 80, frameParentId: zone.id };
  const end = { id: randomUUID(), type: 'rect', shape: 'bpmn-end', text: label, x: -44, y: 262, w: 88, h: 88 };
  const imported = await page.request.post('/api/boards/import', { headers, data: { name: 'Libellés longs', objects: [zone, start, below, end] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const scene = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects;
  const ids = (await scene()).map(object => object.id);
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  const lines = surface => page.evaluate(({ surface, label }) => Object.entries(window.__lines[surface] ?? {})
    .filter(([text]) => label.includes(text)).map(([text, place]) => ({ text, ...place })).sort((a, b) => a.top - b.top), { surface, label });
  const showAll = async () => {
    await button(page, 'Tout afficher (0)').click();
    let places = [];
    await expect.poll(async () => {
      const before = JSON.stringify(places);
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      places = await lines('board-canvas');
      return places.map(line => line.text).join(' ') === label && JSON.stringify(places) === before;
    }).toBe(true);
    return places;
  };

  // « Tout afficher » laisse le libellé entier au-dessus de la barre du bas.
  const shown = await showAll();
  expect(shown.length).toBeGreaterThan(2);
  const bar = await page.locator('.board-bottom').boundingBox();
  expect(box.y + shown.at(-1).bottom).toBeLessThan(bar.y);

  // La deuxième ligne appartient au symbole : la glisser le déplace, sans emporter la zone.
  const grab = line => ({ x: box.x + (line.left + line.right) / 2, y: box.y + (line.top + line.bottom) / 2 });
  const second = grab(shown[1]);
  await page.mouse.move(second.x, second.y);
  await page.mouse.down();
  await page.mouse.move(second.x + 90, second.y, { steps: 6 });
  await page.mouse.up();
  const place = async index => (await scene()).find(object => object.id === ids[index]);
  await expect.poll(async () => (await place(3)).x).toBeGreaterThan(20);
  expect(await place(0)).toMatchObject({ x: zone.x, y: zone.y });

  // Un double-clic au même endroit corrige le texte, sans poser de post-it.
  await page.mouse.dblclick(second.x + 90, second.y);
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toHaveValue(label);
  await editor.press('Escape');
  await expect(editor).toHaveCount(0);
  expect(await scene()).toHaveLength(4);

  // Pendant la saisie d’un mot, une forme posée dessous reste à portée du clic.
  const word = await page.evaluate(() => window.__lines['board-canvas']['Début']);
  const first = { x: box.x + (word.left + word.right) / 2, y: box.y + (word.top + word.bottom) / 2 };
  await page.mouse.dblclick(first.x, first.y);
  await expect(editor).toHaveValue('Début');
  const field = await editor.boundingBox();
  expect(field.height).toBeLessThan(60);
  await page.mouse.click(first.x, first.y + 75);
  await expect(editor).toHaveCount(0);
  expect(await scene()).toHaveLength(4);

  // L’aperçu agrandi montre toutes les lignes, sans en couper les bords.
  const painted = await showAll();
  await page.mouse.move(grab(painted[0]).x, grab(painted[0]).y - 40);
  await canvas.focus();
  await page.keyboard.down('x');
  const preview = page.getByTestId('canvas-object-preview');
  await expect(preview).toBeVisible();
  const enlarged = await preview.boundingBox();
  const inside = await lines('canvas-object-preview');
  await page.keyboard.up('x');
  expect(inside.map(line => line.text).join(' ')).toBe(label);
  expect(Math.min(...inside.map(line => line.left))).toBeGreaterThan(0);
  expect(Math.max(...inside.map(line => line.right))).toBeLessThan(enlarged.width);
  expect(inside.at(-1).bottom).toBeLessThan(enlarged.height);

  // Sur un canevas délimité, l’image de la sélection garde la dernière ligne.
  const { draftScope } = await (await page.request.get(`/api/boards/${board.id}`)).json();
  const bounds = await page.request.patch(`/api/boards/${board.id}/appearance/canvas-bounds`, {
    headers, data: { expectedVersion: 0, bounds: { width: 1600, height: 1200 }, draftScope },
  });
  expect(bounds.status()).toBe(200);
  await page.reload();
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const framed = await showAll();
  await page.mouse.click(grab(framed[1]).x, grab(framed[1]).y, { button: 'right' });
  const menu = page.getByRole('menu', { name: 'Actions de la sélection', exact: true });
  const image = await contextCommand(menu, 'Image SVG');
  const [file] = await Promise.all([page.waitForEvent('download'), image.press('Enter')]);
  const exported = await page.evaluate(xml => {
    const svg = new DOMParser().parseFromString(xml, 'image/svg+xml');
    const [, top, , height] = svg.documentElement.getAttribute('viewBox').split(/[ ,]+/u).map(Number);
    const spans = [...svg.querySelectorAll('text')].map(text => [...text.querySelectorAll('tspan')]).find(rows => rows.length > 2) ?? [];
    return { bottom: top + height, text: spans.map(span => span.textContent).join(' '), baselines: spans.map(span => Number(span.getAttribute('y'))) };
  }, await readFile(await file.path(), 'utf8'));
  expect(exported.text).toBe(label);
  expect(Math.max(...exported.baselines) + 6).toBeLessThan(exported.bottom);
});

test('sous un symbole, une liaison atteint la forme posée au-dessous et le fond reste libre autour du libellé', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Noé Liaison');
  const task = { id: randomUUID(), type: 'rect', shape: 'bpmn-task', text: 'Contrôler', x: -80, y: 40, w: 160, h: 96 };
  const neighbour = { id: randomUUID(), type: 'rect', text: '', x: 260, y: -70, w: 90, h: 100 };
  const start = { id: randomUUID(), type: 'rect', shape: 'bpmn-start', text: 'Demande document commande paiement', x: -44, y: -108, w: 88, h: 88 };
  const end = { id: randomUUID(), type: 'rect', shape: 'bpmn-end', text: 'Début', fontSize: 36, x: 140, y: -150, w: 88, h: 88 };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Sous le symbole', objects: [task, neighbour, start, end] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  const links = async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.filter(object => object.type === 'connector');
  await openAtStartView(page, board.id);
  const canvas = page.getByTestId('board-canvas');
  const box = await canvas.boundingBox();
  const at = (x, y) => ({ x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y });
  const bar = name => button(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true }), name);
  const click = (x, y) => page.mouse.click(...Object.values(at(x, y)));

  // Le libellé, sur quatre lignes, descend devant le bord haut de la tâche : la liaison vise la tâche.
  await click(0, -70);
  await expect(bar('Changer de type')).toBeVisible();
  const [from, to] = [at(0, -8), at(0, 40)];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(links).toHaveLength(1);
  expect((await links())[0]).toMatchObject({ fromId: start.id, toId: task.id });

  // « Début » n’occupe que le milieu de sa place : à côté, un clic touche ce qui est peint, la forme voisine ou le fond.
  await page.keyboard.press('Escape');
  await click(300, -45);
  await expect(page.getByRole('button', { name: 'Verrouiller la forme', exact: true })).toBeVisible();
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await (await page.request.get(`/api/boards/${board.id}`)).json()).objects.map(object => object.id)).not.toContain(neighbour.id);
  await click(270, -45);
  await expect(page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true })).toHaveCount(0);
  await click(184, -45);
  await expect(bar('Changer de type')).toBeVisible();
});
