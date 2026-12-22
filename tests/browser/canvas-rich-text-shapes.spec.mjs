import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { grantByApi, registerByApi, showBoardOptionsGroup } from './support.mjs';

const viewport = { width: 1440, height: 900 };
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const toolbar = page => page.getByRole('group', { name: 'Mise en forme de la sélection', exact: true });
const formatPanel = page => toolbar(page).getByRole('group', { name: 'Format du texte', exact: true });
const editor = page => page.getByTestId('canvas-text-editor');
const startView = { x: 0, y: 0, zoom: 1 };

test.use({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });

/** Règle une marque depuis « Format du texte », puis referme le panneau et rend la main au texte. */
async function toggleFormat(page, name) {
  await button(toolbar(page), 'Format du texte').click();
  const mark = button(formatPanel(page), name);
  await mark.click();
  await expect(mark).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(formatPanel(page)).toHaveCount(0);
}

async function seedBoard(page, name, objects) {
  await registerByApi(page, 'Anne Libellés');
  const { user } = await (await page.request.get('/api/auth/me')).json();
  const headers = { 'X-MonApp-Account': user.id };
  const imported = await page.request.post('/api/boards/import', { headers, data: { name, objects } });
  expect(imported.status()).toBe(201);
  const { board: { id } } = await imported.json();
  const path = `/api/boards/${id}`;
  expect((await page.request.put(`${path}/start-view`, { headers, data: startView })).status()).toBe(200);
  return { id, path, headers };
}

async function archive(page, board) {
  const response = await page.request.get(`${board.path}/native-archive`, { headers: {
    ...board.headers, 'X-MonApp-Native-Archive-Version': '2', 'X-MonApp-Native-Archive-Links': '1',
    'X-MonApp-Native-Archive-Shape-Labels': '1',
  } });
  expect(response.status()).toBe(200);
  return response.json();
}

async function editLabel(page, object) {
  const canvas = page.getByTestId('board-canvas');
  const { width, height } = await canvas.boundingBox();
  await canvas.dblclick({ position: { x: width / 2 + object.x + object.w / 2, y: height / 2 + object.y + object.h / 2 } });
  const field = editor(page);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(object.text);
  return field;
}

async function selectPassage(field, text, label) {
  const start = text.indexOf(label);
  const end = start + label.length;
  expect(start).toBeGreaterThanOrEqual(0);
  await field.focus();
  await field.evaluate((input, [from, to]) => input.setSelectionRange(from, to), [start, end]);
  await field.press('Shift');
  return { start, end };
}

test('a member edits rich rectangle and ellipse labels that a reader actually sees painted', async ({ page, browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });
  try {
    const reader = await context.newPage();
    const email = await registerByApi(reader, 'Camille Lecture des formes');
    const rect = { id: randomUUID(), type: 'rect', text: 'Consulter le guide', x: -250, y: -70, w: 200, h: 140 };
    const ellipse = { id: randomUUID(), type: 'ellipse', text: 'Consulter le bilan', x: 50, y: -70, w: 200, h: 140 };
    const board = await seedBoard(page, 'Libellés de formes', [rect, ellipse]);
    await grantByApi(page, board.id, email, 'viewer');
    await reader.addInitScript(() => {
      window.paintedShapeLabels = {};
      window.paintedShapePoints = {};
      const fillText = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (text, ...coordinates) {
        const canvas = this.canvas;
        if ((text === 'guide' || text === 'bilan') && canvas instanceof HTMLCanvasElement && canvas.dataset.testid === 'board-canvas') {
          window.paintedShapeLabels[text] = this.font;
          const [x, baseline] = coordinates;
          const metrics = this.measureText(text);
          const point = this.getTransform().transformPoint(new DOMPoint(
            x + metrics.width / 2, baseline + (metrics.actualBoundingBoxDescent - metrics.actualBoundingBoxAscent) / 2,
          ));
          const box = canvas.getBoundingClientRect();
          window.paintedShapePoints[text] = { x: box.left + point.x * box.width / canvas.width, y: box.top + point.y * box.height / canvas.height };
        }
        return Reflect.apply(fillText, this, [text, ...coordinates]);
      };
    });
    await Promise.all([page.goto(`/?board=${board.id}`), reader.goto(`/?board=${board.id}#object=${rect.id}`)]);
    for (const actor of [page, reader]) await expect(actor.locator('#connection-status')).toContainText('En direct');

    const destination = 'https://example.test/guide-forme';
    const rectField = await editLabel(page, rect);
    const guide = await selectPassage(rectField, rect.text, 'guide');
    await toggleFormat(page, 'Italique');
    await button(toolbar(page), 'Lien du texte').click();
    await page.getByRole('textbox', { name: 'Adresse du lien', exact: true }).fill(destination);
    await button(toolbar(page), 'Appliquer').click();
    await expect(page.getByRole('textbox', { name: 'Adresse du lien', exact: true })).toHaveCount(0);
    await rectField.press('Escape');
    await expect(rectField).toHaveCount(0);

    const ellipseField = await editLabel(page, ellipse);
    const bilan = await selectPassage(ellipseField, ellipse.text, 'bilan');
    await button(toolbar(page), 'Gras').click();
    await toggleFormat(page, 'Liste à puces');
    await ellipseField.press('Escape');
    await expect(ellipseField).toHaveCount(0);

    const persisted = await archive(page, board);
    expect(persisted.objects).toEqual([rect, ellipse]);
    expect(persisted.textFormats).toEqual(expect.arrayContaining([
      { objectId: rect.id, format: { version: 1, label: { basis: rect.text, runs: [{ ...guide, italic: true, link: destination }] } } },
      { objectId: ellipse.id, format: { version: 1, label: { basis: ellipse.text, runs: [{ ...bilan, bold: true }],
        list: [{ start: 0, depth: 1, kind: 'bullet' }] } } },
    ]));
    await expect.poll(() => reader.evaluate(() => window.paintedShapeLabels.guide)).toMatch(/\bitalic\b/u);
    await expect.poll(() => reader.evaluate(() => window.paintedShapeLabels.bilan)).toMatch(/\b(?:700|bold)\b/u);
    const word = await reader.evaluate(() => window.paintedShapePoints.guide);
    await reader.mouse.click(word.x, word.y);
    await expect(reader.getByRole('link', { name: 'guide', exact: true })).toHaveAttribute('href', destination);
    await button(reader, 'Liens du texte').press('Escape');
    await button(reader, 'Liens du texte').press('Enter');
    await expect(reader.getByRole('link', { name: 'guide', exact: true })).toHaveAttribute('href', destination);
    await expect(editor(reader)).toHaveCount(0);

    await button(page, 'Options du tableau').click();
    const exportMenu = await showBoardOptionsGroup(page, 'Exporter');
    const [download] = await Promise.all([page.waitForEvent('download'), button(exportMenu, 'Exporter le tableau (JSON)').click()]);
    const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
    expect(exported).toMatchObject({ format: 'canevif-board', version: 2, scene: {
      objects: persisted.objects, textFormats: persisted.textFormats,
    } });
  } finally { await context.close(); }
});

test('mind-map Tab and Enter wait for the rich label confirmation before creating a branch', async ({ page }) => {
  const root = { id: randomUUID(), type: 'rect', shape: 'rounded-rectangle', text: 'Stratégie', x: -90, y: -40, w: 180, h: 80,
    mindMapParentId: null };
  const board = await seedBoard(page, 'Carte mentale enrichie', [root]);
  const created = [];
  let gate;
  await page.routeWebSocket(url => url.pathname === `${board.path}/live`, downstream => {
    const upstream = downstream.connectToServer();
    downstream.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (message.type === 'op-rich-text' && message.op.objectId === gate?.objectId) gate.opId = message.op.id;
      if (message.type === 'op' && message.op.kind === 'create' && Object.hasOwn(message.op.object, 'mindMapParentId')) {
        created.push(message.op.object);
      }
      upstream.send(wire);
    });
    upstream.onMessage(wire => {
      const message = JSON.parse(String(wire));
      if (gate?.opId && !gate.released
        && (message.type === 'ack' && message.opId === gate.opId || message.type === 'op' && message.op.id === gate.opId)) {
        gate.frames.push(wire);
        gate.send = frame => downstream.send(frame);
        return;
      }
      downstream.send(wire);
    });
  });
  await page.goto(`/?board=${board.id}`);
  await expect(page.locator('#connection-status')).toContainText('En direct');
  const field = await editLabel(page, root);

  async function createAfterConfirmation(sourceId, text, key, expectedCount) {
    const range = await selectPassage(field, text, text);
    await toggleFormat(page, 'Souligner');
    await expect(field).toBeFocused();
    const expectedFormat = { version: 1, label: { basis: text, runs: [{ ...range, underline: true }] } };
    const before = await archive(page, board);
    gate = { objectId: sourceId, frames: [], released: false };
    await field.press(key);
    try {
      await expect.poll(() => gate.frames.length).toBe(1);
      const held = await archive(page, board);
      expect(held.revision).toBe(before.revision + 1);
      expect(held.objects).toHaveLength(expectedCount);
      expect(held.textFormats).toContainEqual({ objectId: sourceId, format: expectedFormat });
      expect(created).toHaveLength(expectedCount - 1);
    } finally {
      gate.released = true;
      for (const wire of gate.frames) gate.send(wire);
    }
    await expect.poll(() => created.length).toBe(expectedCount);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
    await expect.poll(async () => (await archive(page, board)).objects.length).toBe(expectedCount + 1);
    return created.at(-1);
  }

  const child = await createAfterConfirmation(root.id, root.text, 'Tab', 1);
  expect(child.mindMapParentId).toBe(root.id);
  const childText = 'Étape suivante';
  await field.fill(childText);
  const sibling = await createAfterConfirmation(child.id, childText, 'Enter', 2);
  expect(sibling.mindMapParentId).toBe(root.id);
  await field.press('Escape');
  const final = await archive(page, board);
  expect(final.objects).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: child.id, text: childText, mindMapParentId: root.id }),
    expect.objectContaining({ id: sibling.id, mindMapParentId: root.id }),
  ]));
});
