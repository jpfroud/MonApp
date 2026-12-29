import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { armTool, createBoardByApi, grantByApi, registerByApi, showObjectProperties } from './support.mjs';

async function openBoard(page, board) {
  await page.goto(`/?board=${board}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  return page.getByTestId('board-canvas');
}

async function objects(page, board) {
  const response = await page.request.get(`/api/boards/${board}`);
  expect(response.ok()).toBe(true);
  return (await response.json()).objects;
}

function observeStickyText() {
  window.__stickyTextDraws = [];
  const context = CanvasRenderingContext2D.prototype;
  const clearRect = context.clearRect;
  const fillText = context.fillText;
  context.clearRect = function (...args) {
    if (this.canvas.dataset?.testid === 'board-canvas') window.__stickyTextDraws = [];
    return Reflect.apply(clearRect, this, args);
  };
  context.fillText = function (text, ...args) {
    if (this.canvas.dataset?.testid === 'board-canvas') {
      window.__stickyTextDraws.push({ text, ink: this.fillStyle, size: Number(this.font.match(/([\d.]+)px/u)?.[1]), align: this.textAlign });
    }
    return Reflect.apply(fillText, this, [text, ...args]);
  };
}

function editorMetrics(editor) {
  return editor.evaluate(async element => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const style = getComputedStyle(element);
    return { size: Number.parseFloat(style.fontSize), align: style.textAlign, paddingTop: style.paddingTop, width: element.getBoundingClientRect().width };
  });
}

async function textInkBounds(canvas, { box, editorPng } = {}) {
  return canvas.evaluate(async (element, { box, editorPng }) => {
    let surface = element;
    if (editorPng) {
      const image = new Image();
      image.src = `data:image/png;base64,${editorPng}`;
      await image.decode();
      surface = document.createElement('canvas');
      surface.width = image.naturalWidth;
      surface.height = image.naturalHeight;
      surface.getContext('2d').drawImage(image, 0, 0);
    }
    const rect = element.getBoundingClientRect();
    const scaleX = element.width / rect.width;
    const scaleY = element.height / rect.height;
    const x = box ? Math.round((box.x - rect.x) * scaleX) : 0;
    const y = box ? Math.round((box.y - rect.y) * scaleY) : 0;
    const width = box ? Math.round(box.width * scaleX) : surface.width;
    const height = box ? Math.round(box.height * scaleY) : surface.height;
    const { data } = surface.getContext('2d').getImageData(x, y, width, height);
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let offset = 0; offset < data.length; offset += 4) {
      const red = data[offset];
      const green = data[offset + 1];
      const blue = data[offset + 2];
      const alpha = data[offset + 3];
      // Match the fixture's purple ink, excluding the yellow paper and purple-blue selection outline.
      if (alpha < 200 || red - green < 35 || blue - green < 35 || red > 185 || blue > 180) continue;
      const column = offset / 4 % width;
      const row = Math.floor(offset / 4 / width);
      minX = Math.min(minX, column);
      minY = Math.min(minY, row);
      maxX = Math.max(maxX, column);
      maxY = Math.max(maxY, row);
    }
    return maxX < 0 ? null : { left: minX / width, right: (maxX + 1) / width, top: minY / height, bottom: (maxY + 1) / height };
  }, { box, editorPng });
}

function expectCenteredInk(ink) {
  expect(ink).not.toBeNull();
  expect(ink.left).toBeGreaterThan(0.03);
  expect(ink.right).toBeLessThan(0.97);
  expect(ink.top).toBeGreaterThan(0.03);
  expect(ink.bottom).toBeLessThan(0.97);
  expect(ink.right - ink.left).toBeGreaterThan(0.5);
  expect(ink.bottom - ink.top).toBeGreaterThan(0.22);
  expect((ink.left + ink.right) / 2).toBeCloseTo(0.5, 1);
  expect(Math.abs((ink.top + ink.bottom) / 2 - 0.5)).toBeLessThan(0.11);
}

test('a double click creates and focuses one sticky, and reopens it without creating a duplicate', async ({ page, browser, baseURL }) => {
  await registerByApi(page, 'Anne Recette');
  const board = await createBoardByApi(page, 'Double-clic sur le canevas');
  const canvas = await openBoard(page, board);
  const editor = page.getByTestId('canvas-text-editor');
  const position = { x: 265, y: 205 };

  await canvas.dblclick({ position });
  await expect(editor).toBeFocused();
  await editor.fill('Préparer le compte rendu');
  await editor.press('Control+Enter');
  await expect.poll(() => objects(page, board)).toMatchObject([{ type: 'sticky', text: 'Préparer le compte rendu' }]);

  await canvas.dblclick({ position: { x: position.x + 45, y: position.y + 35 } });
  await expect(editor).toHaveValue('Préparer le compte rendu');
  await editor.fill('Envoyer le compte rendu');
  await editor.press('Control+Enter');
  await expect.poll(() => objects(page, board)).toMatchObject([{ type: 'sticky', text: 'Envoyer le compte rendu' }]);

  const visitor = await browser.newContext({ baseURL });
  try {
    const viewer = await visitor.newPage();
    const email = await registerByApi(viewer, 'Camille Lecture');
    await grantByApi(page, board, email, 'viewer');
    const viewerCanvas = await openBoard(viewer, board);
    await viewerCanvas.dblclick({ position: { x: 65, y: 85 } });
    await expect(viewer.getByTestId('canvas-text-editor')).toHaveCount(0);
    expect(await objects(viewer, board)).toHaveLength(1);
  } finally {
    await visitor.close();
  }
});

test('note creation shortcuts use distinct presets and leave the double-click size preference intact', async ({ page }) => {
  await registerByApi(page, 'Raccourcis post-it');
  const board = await createBoardByApi(page, 'Formats de post-it');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  await page.addInitScript(({ userId, boardId }) => {
    localStorage.setItem(`canevif.sticky-size.v1:${JSON.stringify([userId, boardId])}`, JSON.stringify({ w: 215, h: 128 }));
  }, { userId: user.id, boardId: board });
  expect((await page.request.put(`/api/boards/${board}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const canvas = await openBoard(page, board);
  await expect(page.getByRole('button', { name: 'Fermer le volet', exact: true })).toHaveCount(0);
  const editor = page.getByTestId('canvas-text-editor');
  await canvas.focus();
  await canvas.dispatchEvent('keydown', { key: ',', code: 'KeyM', ctrlKey: true, altKey: true });
  await expect(editor).toHaveCount(0);
  expect(await objects(page, board)).toEqual([]);
  const samples = [
    { shortcut: 'KeyN', text: 'Post-it carré', w: 160, h: 160 },
    { shortcut: 'KeyM', text: 'Post-it large', w: 267, h: 160 },
    { shortcut: 'KeyX', text: 'Post-it rond', w: 160, h: 160, shape: 'ellipse' },
  ];
  for (const { shortcut, text, w, h, shape } of samples) {
    if (shortcut === 'KeyM') {
      await canvas.focus();
      await canvas.dispatchEvent('keydown', { key: 'm', code: 'Semicolon', ctrlKey: true, altKey: true });
    } else await canvas.press(`Control+Alt+${shortcut}`);
    await expect(editor).toBeFocused();
    await editor.fill(text);
    await editor.press('Control+Alt+KeyX');
    await expect(editor).toHaveValue(text);
    await editor.press('Control+Enter');
    await expect(editor).toHaveCount(0);
    await expect.poll(async () => (await objects(page, board)).find(note => note.text === text))
      .toMatchObject({ type: 'sticky', text, w, h, ...(shape && { shape }) });
  }
  // Le premier au milieu de la vue, les suivants à côté, jamais l’un sur l’autre.
  const placed = await objects(page, board);
  expect(placed).toHaveLength(3);
  expect(placed.find(({ text }) => text === 'Post-it carré')).toMatchObject({ x: -80, y: -80 });
  for (const [index, one] of placed.entries()) for (const other of placed.slice(index + 1)) {
    expect(one.x + one.w <= other.x || other.x + other.w <= one.x || one.y + one.h <= other.y || other.y + other.h <= one.y, `${one.text} et ${other.text}`).toBe(true);
  }

  await canvas.dblclick({ position: { x: 230, y: 170 } });
  await expect(editor).toBeFocused();
  await editor.fill('Taille mémorisée');
  await editor.press('Control+Enter');
  await expect.poll(async () => (await objects(page, board)).find(note => note.text === 'Taille mémorisée'))
    .toMatchObject({ type: 'sticky', w: 215, h: 128 });
});

test('sticky text fits the draft and painted note at the same size, while manual and ordinary text styles stay fixed', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 820 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(observeStickyText);
  await registerByApi(page, 'Anne Typographie');
  const phrase = 'C’est quand même pas mal';
  const longText = 'Compte rendu : antidisestablishmentarianism\nRelire et compléter les étapes.\nValidation du groupe avant publication.';
  const automatic = { id: randomUUID(), type: 'sticky', text: '', x: -250, y: -152, w: 188, h: 160, fill: '#fff1a5', textColor: '#711b78' };
  const compact = { ...automatic, id: randomUUID(), x: 65, w: 110, h: 95, text: phrase, textColor: '#29263d' };
  const manual = { ...automatic, id: randomUUID(), x: 65, y: -32, text: phrase, fontSize: 24, textAlign: 'right', textColor: '#345a62' };
  const rectangle = { ...automatic, id: randomUUID(), type: 'rect', y: 62, h: 100, text: 'Titre rectangle', textColor: '#272046' };
  const imported = await page.request.post('/api/boards/import', { data: {
    name: 'Typographie des notes', objects: [automatic, compact, manual, rectangle],
  } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const canvas = await openBoard(page, board.id);
  await expect(page.getByRole('button', { name: 'Fermer le volet', exact: true })).toHaveCount(0);
  const editor = page.getByTestId('canvas-text-editor');
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
  await page.evaluate(async () => { await document.fonts.ready; });
  let scale = 1;
  async function editObject(object) {
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    await canvas.dblclick({ position: { x: box.width / 2 + (object.x + object.w / 2) * scale,
      y: box.height / 2 + (object.y + object.h / 2) * scale } });
    await expect(editor).toBeFocused();
  }
  const paint = (ink = automatic.textColor) => page.evaluate(color => window.__stickyTextDraws.filter(draw => draw.ink === color), ink);
  const withoutSpaces = value => value.replace(/\s/gu, '');
  function expectPaintedText(text) {
    return expect.poll(async () => withoutSpaces((await paint()).map(line => line.text).join(''))).toBe(withoutSpaces(text));
  }

  await editObject(automatic);
  const empty = await editorMetrics(editor);
  await editor.fill(phrase);
  await expect.poll(async () => (await editorMetrics(editor)).paddingTop).not.toBe(empty.paddingTop);
  const short = await editorMetrics(editor);
  expect(short.align).toBe('center');
  expect(short.size).toBeGreaterThan(17);
  const editorPng = (await editor.screenshot({ animations: 'disabled', caret: 'hide' })).toString('base64');
  expectCenteredInk(await textInkBounds(canvas, { editorPng }));
  await editor.fill(longText);
  await expect.poll(async () => (await editorMetrics(editor)).size).toBeLessThan(short.size);
  await editor.press('Control+Enter');
  await expectPaintedText(longText);
  await expect.poll(async () => (await objects(page, board.id)).find(item => item.id === automatic.id)?.text).toBe(longText);

  await editObject(automatic);
  await expect(editor).toHaveValue(longText);
  await editor.fill(phrase);
  await canvas.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    element.dispatchEvent(new WheelEvent('wheel', { deltaY: -28, ctrlKey: true, clientX: bounds.x + bounds.width / 2,
      clientY: bounds.y + bounds.height / 2, bubbles: true, cancelable: true }));
  });
  await expect.poll(async () => Number.parseInt(await page.locator('.zoom-percent').innerText(), 10)).toBeGreaterThan(110);
  await expect(editor).toBeFocused();
  await expect.poll(async () => (await editorMetrics(editor)).width).toBeGreaterThan(short.width * 1.1);
  const zoomed = await editorMetrics(editor);
  scale = zoomed.width / short.width;
  expect(zoomed.size / scale).toBeCloseTo(short.size, 1);
  const noteBox = await editor.boundingBox();
  expect(noteBox).not.toBeNull();
  await editor.press('Control+Enter');
  await expectPaintedText(phrase);
  // Pendant la saisie, le même texte est déjà peint, morceau par morceau et aligné à gauche : attendre la note elle-même.
  await expect.poll(async () => [...new Set((await paint()).map(line => line.align))]).toEqual(['center']);
  for (const line of await paint()) expect(line.size).toBeCloseTo(zoomed.size / scale, 1);
  expectCenteredInk(await textInkBounds(canvas, { box: noteBox }));
  await expect.poll(async () => (await objects(page, board.id)).find(item => item.id === automatic.id)?.text).toBe(phrase);
  const saved = (await objects(page, board.id)).find(item => item.id === automatic.id);
  expect(saved).not.toHaveProperty('fontSize');
  expect(saved).not.toHaveProperty('textAlign');

  await editObject(compact);
  const small = await editorMetrics(editor);
  expect(small.align).toBe('center');
  expect(small.size).toBeLessThan(zoomed.size);
  await editor.press('Escape');
  await editObject(manual);
  expect(await editorMetrics(editor)).toMatchObject({ align: 'right' });
  expect((await editorMetrics(editor)).size / scale).toBeCloseTo(manual.fontSize, 1);
  await editor.fill(`${phrase} !`);
  expect((await editorMetrics(editor)).size / scale).toBeCloseTo(manual.fontSize, 1);
  await editor.press('Control+Enter');
  await expect.poll(async () => (await objects(page, board.id)).find(item => item.id === manual.id)).toMatchObject({
    text: `${phrase} !`, fontSize: 24, textAlign: 'right',
  });
  await expect.poll(() => paint(manual.textColor)).toEqual(expect.arrayContaining([expect.objectContaining({ size: 24, align: 'right' })]));
  await expect.poll(() => paint(rectangle.textColor)).toEqual([expect.objectContaining({ size: 17, align: 'left', text: rectangle.text })]);
  await editObject(rectangle);
  const ordinary = await editorMetrics(editor);
  expect(ordinary.align).toBe('left');
  expect(ordinary.size / scale).toBeCloseTo(17, 1);
  await editor.press('Escape');

  await editObject(manual);
  await editor.press('Escape');
  await showObjectProperties(page, 'Apparence et format du texte');
  const fontMode = page.getByRole('combobox', { name: 'Mode de taille du texte' });
  await expect(fontMode).toHaveValue('manual');
  await fontMode.selectOption('auto');
  await expect(fontMode).toHaveValue('auto');
  await expect.poll(async () => (await objects(page, board.id)).find(item => item.id === manual.id)?.fontSize).toBeUndefined();
  await page.getByRole('button', { name: 'Annuler (Ctrl+Z)', exact: true }).click();
  await expect(fontMode).toHaveValue('manual');
  await expect.poll(async () => (await objects(page, board.id)).find(item => item.id === manual.id)?.fontSize).toBe(24);
  await page.getByRole('button', { name: 'Rétablir (Ctrl+Maj+Z)', exact: true }).click();
  await expect(fontMode).toHaveValue('auto');
  await expect.poll(async () => (await objects(page, board.id)).find(item => item.id === manual.id)?.fontSize).toBeUndefined();
});

test('automatic sticky editing and painting preserve the same whole words', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 820 });
  await page.addInitScript(observeStickyText);
  await registerByApi(page, 'Anne Recette typographie');
  const ink = '#711b78';
  const note = { id: randomUUID(), type: 'sticky', text: '', x: -94, y: -80, w: 188, h: 160, textColor: ink };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Saisie de mots entiers', objects: [note] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const canvas = await openBoard(page, board.id);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await canvas.dblclick();
  const editor = page.getByTestId('canvas-text-editor');
  await expect(editor).toBeFocused();
  await editor.fill('Nouvelle idée');

  const draft = await editor.evaluate(element => {
    const style = getComputedStyle(element);
    const measurer = document.createElement('canvas').getContext('2d');
    measurer.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return { size: parseFloat(style.fontSize), wordWidth: measurer.measureText('Nouvelle').width,
      innerWidth: element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) };
  });
  expect(draft.size).toBeGreaterThan(24);
  expect(draft.wordWidth).toBeLessThanOrEqual(draft.innerWidth);
  await editor.evaluate(element => element.setSelectionRange(0, 0));
  await editor.press('End');
  expect(await editor.evaluate(element => element.value.slice(0, element.selectionEnd).trimEnd())).toBe('Nouvelle');
  await editor.press('Control+Enter');
  await expect(editor).toHaveCount(0);
  await expect.poll(() => page.evaluate(color => window.__stickyTextDraws.filter(draw => draw.ink === color), ink))
    .toEqual(['Nouvelle', 'idée'].map(text => expect.objectContaining({ text, size: draft.size })));
});

test('a double click with the rectangle tool or on its resize handle never adds a sticky', async ({ page }) => {
  await registerByApi(page, 'Alex Recette');
  const board = await createBoardByApi(page, 'Outil actif sur le canevas');
  const canvas = await openBoard(page, board);
  await armTool(page, 'r');
  const position = { x: 265, y: 205 };
  await canvas.dblclick({ position });
  await expect.poll(() => objects(page, board)).toMatchObject([{ type: 'rect' }]);
  await page.keyboard.press('Escape');
  await canvas.click({ position: { x: position.x + 30, y: position.y + 35 } });
  await canvas.dblclick({ position: { x: position.x - 8, y: position.y } });
  const editor = page.getByTestId('canvas-text-editor');
  if (await editor.isVisible()) {
    await editor.fill('Titre du rectangle');
    await editor.press('Control+Enter');
    await expect.poll(() => objects(page, board)).toMatchObject([{ type: 'rect', text: 'Titre du rectangle' }]);
  } else {
    expect(await objects(page, board)).toMatchObject([{ type: 'rect' }]);
  }
});

test('switching from a shape to a note keeps both clicks on the canvas before the next paint', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 820 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await registerByApi(page, 'Anne Doubleclic');
  const shape = { id: randomUUID(), type: 'rect', x: -320, y: 80, w: 240, h: 128, text: 'Rectangle' };
  const note = { id: randomUUID(), type: 'sticky', x: 83, y: -41, w: 240, h: 204, text: 'À modifier' };
  const imported = await page.request.post('/api/boards/import', { data: { name: 'Édition rapide', objects: [shape, note] } });
  expect(imported.status()).toBe(201);
  const { board } = await imported.json();
  expect((await page.request.put(`/api/boards/${board.id}/start-view`, { data: { x: 0, y: 0, zoom: 1 } })).status()).toBe(200);
  const canvas = await openBoard(page, board.id);
  await expect(page.locator('.zoom-percent')).toHaveText('100%');
  const box = await canvas.boundingBox();
  await canvas.click({ position: { x: box.width / 2 - 200, y: box.height / 2 + 144 } });
  const toolbar = page.locator('.canevif-canvas__selection-toolbar');
  await expect(toolbar).toBeVisible();
  const bar = await toolbar.boundingBox();
  const target = { x: box.x + box.width / 2 + 203, y: bar.y + bar.height / 2 };
  await page.mouse.move(target.x, target.y);
  await page.evaluate(() => {
    // Deliver both clicks between paints, even on a fast browser.
    const schedule = window.requestAnimationFrame;
    const queue = [];
    window.requestAnimationFrame = callback => -queue.push(callback);
    window.resumePaints = () => {
      window.requestAnimationFrame = schedule;
      for (const callback of queue) schedule(callback);
    };

    window.targets = [];
    document.addEventListener('pointerdown', event => {
      window.targets.push(event.target.closest('button')?.getAttribute('aria-label') ?? event.target.tagName);
    }, { capture: true });
  });
  try {
    await page.mouse.dblclick(target.x, target.y);
  } finally {
    await page.evaluate(() => window.resumePaints());
  }
  expect(await page.evaluate(() => window.targets)).toEqual(['CANVAS', 'CANVAS']);
  await expect(page.getByTestId('canvas-text-editor')).toBeFocused();
  await expect(page.getByTestId('canvas-text-editor')).toHaveValue(note.text);
});
